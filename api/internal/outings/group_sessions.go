package outings

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

type groupSession struct {
	ID                  pgtype.UUID
	Day, City, Location string
	Start, End          time.Time
}

// Resolve a real, still accessible window from the same authoritative program
// used in the calendar. No day or session is inferred across multiple matches.
// The group is already locked, so never wait behind an organizer editing the
// event and waiting for that group. A lost race requires a fresh decision.
func resolveGroupSession(ctx context.Context, q queryer, event pgtype.UUID, day, city, sessionID string) (groupSession, error) {
	var selected groupSession
	var requested pgtype.UUID
	var err error
	if sessionID != "" {
		if requested, err = uuid(sessionID); err != nil {
			return selected, err
		}
	}
	if day != "" {
		if _, _, err = nightBounds(day); err != nil {
			return selected, invalid("INVALID_PLAN_CONTEXT")
		}
	}
	rows, err := q.Query(ctx, `SELECT s.session_id,s.night_date::text,e.city,public_venue_name(e.id,e.location_name),s.start_time,s.end_time
 FROM events e CROSS JOIN LATERAL event_night_sessions(e,NULLIF($2,'')::date) s
 WHERE e.id=$1 AND e.status='published' AND LEAST(s.end_time,s.last_entry_at)>clock_timestamp()
 AND ($3::uuid IS NULL OR s.session_id=$3) LIMIT 2 FOR SHARE OF e NOWAIT`, event, day, requested)
	if err != nil {
		return selected, err
	}
	defer rows.Close()
	for rows.Next() {
		if selected.Day != "" {
			return groupSession{}, invalid("SESSION_REQUIRED")
		}
		err = rows.Scan(&selected.ID, &selected.Day, &selected.City, &selected.Location, &selected.Start, &selected.End)
		if err != nil {
			return groupSession{}, err
		}
	}
	if err = rows.Err(); err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "55P03" {
			return groupSession{}, conflict("PLAN_CHANGED")
		}
		return groupSession{}, err
	}
	selected.City = canonicalCity(selected.City)
	if selected.Day == "" || selected.City == "" || city != "" && canonicalCity(city) != selected.City {
		return groupSession{}, invalid("EVENT_UNAVAILABLE")
	}
	return selected, nil
}

func eventFitsPlan(ctx context.Context, q queryer, event pgtype.UUID, day, city string) (bool, error) {
	_, err := resolveGroupSession(ctx, q, event, day, city, "")
	if errors.Is(err, invalid("EVENT_UNAVAILABLE")) || errors.Is(err, invalid("SESSION_REQUIRED")) {
		return false, nil
	}
	return err == nil, err
}

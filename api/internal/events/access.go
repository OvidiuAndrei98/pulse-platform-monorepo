package events

import (
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	db "pulse-api/db/generated"
)

func accessTime(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}

// Old clients omit both limits. Preserve a legacy window on edit, including
// the absence of a lower bound. Newly created events always have both limits.
func admissionWindow(open, close *time.Time, start, end time.Time, saved *db.Events, program *EventProgram) (pgtype.Timestamptz, pgtype.Timestamptz, bool) {
	if open == nil && close == nil {
		if saved == nil {
			open, close = &start, &end
		} else if !saved.AccessStartsAt.Valid && !saved.AccessEndsAt.Valid {
			return saved.AccessStartsAt, saved.AccessEndsAt, true
		} else {
			open, close = accessTime(saved.AccessStartsAt), accessTime(saved.AccessEndsAt)
		}
	}
	var zero pgtype.Timestamptz
	if open == nil || close == nil || !open.Truncate(time.Microsecond).Before(close.Truncate(time.Microsecond)) || close.After(end) {
		return zero, zero, false
	}
	// No active session may be left without a usable interval.
	if program != nil {
		for _, session := range program.Sessions {
			if session.Cancelled {
				continue
			}
			limit := session.EndTime
			if session.LastEntryAt != nil {
				limit = *session.LastEntryAt
			}
			if !open.Before(limit) || !session.StartTime.Before(*close) {
				return zero, zero, false
			}
		}
	}
	return pgtype.Timestamptz{Time: *open, Valid: true}, pgtype.Timestamptz{Time: *close, Valid: true}, true
}

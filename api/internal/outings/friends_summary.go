package outings

import (
	"context"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"pulse-api/internal/router"
)

const friendsOutingPageSize = 24

type friendsOutingDestination struct {
	Title     string    `json:"title"`
	ImageURL  string    `json:"imageUrl,omitempty"`
	StartTime time.Time `json:"startTime"`
}

type friendsOutingSummary struct {
	City           string                     `json:"city,omitempty"`
	Location       string                     `json:"location,omitempty"`
	ConfirmedCount int                        `json:"confirmedCount"`
	ProposalCount  int                        `json:"proposalCount"`
	Proposals      []friendsOutingDestination `json:"proposals,omitempty"`
	MyTicketState  string                     `json:"myTicketState,omitempty"`
	GroupID        string                     `json:"groupId"`
	OutingID       string                     `json:"outingId"`
	GroupName      string                     `json:"groupName"`
	Members        []groupMember              `json:"members"`
	OutingDate     string                     `json:"outingDate"`
	EndsAt         time.Time                  `json:"endsAt"`
	Stage          string                     `json:"stage"`
	Destination    *friendsOutingDestination  `json:"destination,omitempty"`
}

type friendsOutingPage struct {
	Items   []friendsOutingSummary `json:"items"`
	HasMore bool                   `json:"hasMore"`
}

func (h *Handler) friendsSummary(w http.ResponseWriter, r *http.Request, actor pgtype.UUID) error {
	var offset int64
	if raw := r.URL.Query().Get("offset"); raw != "" {
		var err error
		offset, err = strconv.ParseInt(raw, 10, 32)
		if err != nil || offset < 0 {
			return invalid("INVALID_CURSOR")
		}
	}
	page, err := readFriendsOutings(r.Context(), h.Pool, actor, time.Now(), int32(offset))
	if err != nil {
		return err
	}
	router.RespondWithJSON(w, http.StatusOK, page)
	return nil
}

// Project only the actor's current, dated outings, independently of inbox order.
// The night boundary matches NightBounds: 06:00 local, including DST nights.
// Determine active event intervals from the real occurrence, never from ticket stock.
func readFriendsOutings(ctx context.Context, q queryer, actor pgtype.UUID, now time.Time, offset int32) (friendsOutingPage, error) {
	page := friendsOutingPage{Items: []friendsOutingSummary{}}
	rows, err := q.Query(ctx, `
		WITH candidates AS (
			SELECT p.id, g.id AS group_id, g.name, p.outing_date,p.city,p.chosen_event_id,p.destination_session_id,p.decision_round,e.location_name,e.external_ticket_url,
				e.title, e.banner_url, session.start_time, session.end_time, p.expires_at,
				e.status='published' AND NOT p.destination_invalid AND session.end_time>session.start_time
                 AND outing_location_key(p.city)=outing_location_key(e.city) AS valid_event,
				(p.outing_date::timestamp + interval '6 hours') AT TIME ZONE 'Europe/Bucharest' AS night_start,
				((p.outing_date+1)::timestamp + interval '6 hours') AT TIME ZONE 'Europe/Bucharest' AS night_end,
				p.chosen_event_id IS NOT NULL AS has_destination
			FROM friend_group_members gm
			JOIN users actor ON actor.id=gm.user_id AND actor.is_active
			JOIN friend_groups g ON g.id=gm.group_id AND g.owner_id IS NOT NULL
			JOIN outing_plans p ON p.group_id=g.id AND p.owner_id IS NOT NULL
			JOIN outing_plan_members pm ON pm.plan_id=p.id AND pm.user_id=gm.user_id AND pm.status='accepted'
			LEFT JOIN events e ON e.id=p.chosen_event_id
            LEFT JOIN LATERAL event_night_sessions(e,p.outing_date) session ON session.session_id IS NOT DISTINCT FROM p.destination_session_id
			WHERE gm.user_id=$1 AND gm.status='accepted' AND p.outing_date IS NOT NULL AND p.expires_at>$2
				AND NOT EXISTS (
					SELECT 1 FROM outing_attendance a WHERE a.plan_id=p.id AND a.user_id=gm.user_id
					AND a.decision_round=p.decision_round AND a.responded_at>=gm.joined_at AND a.answer='no'
				)
		), ranked AS (
			SELECT *, CASE WHEN valid_event THEN
				CASE WHEN start_time<=$2 THEN 'ongoing' ELSE 'upcoming' END
				WHEN has_destination THEN 'replace_destination' ELSE 'choosing' END AS stage,
				CASE WHEN valid_event THEN end_time ELSE LEAST(night_end,expires_at) END AS ends_at,
				CASE WHEN valid_event THEN start_time ELSE GREATEST(night_start,$2) END AS sort_at
			FROM candidates
		), page AS (
			SELECT * FROM ranked WHERE ends_at>$2
			ORDER BY (stage='ongoing') DESC,sort_at,group_id,id
			LIMIT $3 OFFSET $4
		)
		SELECT page.group_id::text,page.id::text,page.name,page.outing_date::text,page.ends_at,page.stage,
			CASE WHEN page.valid_event THEN page.title END,
			CASE WHEN page.valid_event THEN page.banner_url END,
			CASE WHEN page.valid_event THEN page.start_time END,
			COALESCE(members.items,'[]'::jsonb),COALESCE(page.city,''),CASE WHEN page.valid_event THEN page.location_name ELSE '' END,members.confirmed,
			proposals.total, COALESCE(proposals.previews,'[]'::jsonb),
            CASE WHEN page.valid_event THEN CASE
              WHEN admission.usable THEN 'valid' WHEN admission.offered THEN 'offered' WHEN admission.processing THEN 'processing'
              WHEN admission.entered THEN 'used' WHEN admission.uncertain OR admission.reserved THEN 'unknown'
              WHEN page.external_ticket_url IS NULL AND EXISTS (SELECT FROM ticket_types tt WHERE tt.event_id=page.chosen_event_id
                 AND ((page.destination_session_id IS NULL AND tt.session_ids IS NULL) OR page.destination_session_id=ANY(tt.session_ids))) THEN 'none'
              ELSE 'unknown' END ELSE '' END
		FROM page
		CROSS JOIN LATERAL (
			SELECT count(*) AS total,
				jsonb_agg(jsonb_build_object('title',option.title,'imageUrl',COALESCE(option.banner_url,''),
					'startTime',option.start_time) ORDER BY option.rank)
					FILTER (WHERE page.stage='choosing' AND option.rank<=2) AS previews
			FROM (
				SELECT e.title,e.banner_url,s.start_time,row_number() OVER (ORDER BY o.position) AS rank
				FROM outing_plan_options o JOIN events e ON e.id=o.event_id
				CROSS JOIN LATERAL event_night_sessions(e,page.outing_date) s
				WHERE o.plan_id=page.id AND e.status='published' AND outing_location_key(page.city)=outing_location_key(e.city)
					AND s.session_id IS NOT DISTINCT FROM o.session_id AND LEAST(s.end_time,s.last_entry_at)>$2
			) option
		) proposals
        LEFT JOIN LATERAL outing_admission(page.chosen_event_id,$1,page.destination_session_id) admission ON page.valid_event
		LEFT JOIN LATERAL (
			SELECT jsonb_agg(jsonb_build_object('userId',u.id,'username',u.username,
				'avatarUrl',COALESCE(u.avatar_url,''),'status','accepted') ORDER BY gm.joined_at,u.id) AS items,
              count(*) FILTER(WHERE a.answer='yes') AS confirmed
			FROM friend_group_members gm JOIN users u ON u.id=gm.user_id AND u.is_active
            LEFT JOIN outing_attendance a ON a.plan_id=page.id AND a.user_id=gm.user_id AND a.decision_round=page.decision_round AND a.responded_at>=gm.joined_at
			WHERE gm.group_id=page.group_id AND gm.status='accepted'
		) members ON TRUE
		ORDER BY (page.stage='ongoing') DESC,page.sort_at,page.group_id,page.id`,
		actor, now, friendsOutingPageSize+1, offset)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	for rows.Next() {
		var row friendsOutingSummary
		var title, image *string
		var start *time.Time
		if err := rows.Scan(&row.GroupID, &row.OutingID, &row.GroupName, &row.OutingDate,
			&row.EndsAt, &row.Stage, &title, &image, &start, &row.Members, &row.City, &row.Location,
			&row.ConfirmedCount, &row.ProposalCount, &row.Proposals, &row.MyTicketState); err != nil {
			return page, err
		}
		if title != nil && start != nil {
			row.Destination = &friendsOutingDestination{Title: *title, StartTime: *start}
			if image != nil {
				row.Destination.ImageURL = *image
			}
		}
		page.Items = append(page.Items, row)
	}
	if err := rows.Err(); err != nil {
		return page, err
	}
	if len(page.Items) > friendsOutingPageSize {
		page.Items = page.Items[:friendsOutingPageSize]
		page.HasMore = true
	}
	return page, nil
}

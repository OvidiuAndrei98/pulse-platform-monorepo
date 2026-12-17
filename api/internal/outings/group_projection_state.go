package outings

import (
	"context"
	"github.com/jackc/pgx/v5/pgtype"
	"time"
)

func loadGroupPlanBatched(ctx context.Context, q queryer, id, actor pgtype.UUID, p *plan) error {
	if p.GroupID == "" {
		return nil
	}
	group, err := uuid(p.GroupID)
	if err != nil {
		return err
	}
	event := pgtype.UUID{}
	if p.ChosenEventID != "" {
		event, err = uuid(p.ChosenEventID)
		if err != nil {
			return err
		}
	}
	p.Lifecycle = "choosing_date"
	if p.OutingDate != "" {
		p.Lifecycle = "choosing_event"
	}
	if event.Valid {
		p.Lifecycle = "event_selected"
	}
	if !p.ExpiresAt.After(time.Now()) {
		p.Lifecycle = "completed"
	}
	for _, option := range p.Options {
		if option.EventID == p.ChosenEventID && option.EventStatus == "cancelled" {
			p.Lifecycle = "cancelled"
		}
	}
	rows, err := q.Query(ctx, `SELECT m.user_id::text,COALESCE(a.answer,'unanswered'),
 admission.usable,admission.entered,admission.offered,admission.processing,admission.reserved,
 admission.uncertain,admission.private_status,admission.access_version,
 EXISTS(SELECT 1 FROM ticket_types tt JOIN events e ON e.id=tt.event_id
   WHERE tt.event_id=$3 AND e.external_ticket_url IS NULL AND
    (p.destination_session_id IS NULL AND tt.session_ids IS NULL OR p.destination_session_id=ANY(tt.session_ids)))
 FROM outing_plan_members m JOIN friend_group_members gm ON gm.group_id=$4 AND gm.user_id=m.user_id AND gm.status='accepted'
 JOIN outing_plans p ON p.id=m.plan_id
 LEFT JOIN outing_attendance a ON a.plan_id=m.plan_id AND a.user_id=m.user_id AND a.decision_round=$2 AND a.responded_at>=gm.joined_at
 CROSS JOIN LATERAL outing_admission($3,m.user_id,p.destination_session_id) admission
 WHERE m.plan_id=$1 AND m.status='accepted'`, id, p.DecisionRound, event, group)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var uid, answer, privateStatus, version string
		var usable, entered, offered, processing, reserved, uncertain, internal bool
		if err = rows.Scan(&uid, &answer, &usable, &entered, &offered, &processing, &reserved, &uncertain, &privateStatus, &version, &internal); err != nil {
			return err
		}
		for i := range p.Members {
			m := &p.Members[i]
			if m.UserID != uid {
				continue
			}
			m.Attendance = answer
			m.HasTicket = nil
			m.TicketState = "unknown"
			if !event.Valid {
				continue
			}
			// An entry scan and a remaining entitlement can coexist. Only the holder
			// sees a version for the separate individual checkout or prior history.
			m.HasEntered = entered
			m.Reserved = reserved
			if uid == sid(actor) {
				m.MyAccessStatus = privateStatus
				if usable && !uncertain && !reserved && !offered {
					m.MyAccessVersion = version
				}
			}
			switch {
			case usable && p.Lifecycle == "completed":
				m.TicketState = "expired"
			case usable:
				m.TicketState = "valid"
			case offered:
				m.TicketState = "offered"
			case processing:
				m.TicketState = "processing"
			case entered:
				m.TicketState = "used"
			case internal && !uncertain:
				m.TicketState = "none"
			}
			if m.TicketState != "unknown" {
				m.HasTicket = &usable
			}
			if answer == "yes" {
				p.ConfirmedCount++
				if (usable || entered) && p.Lifecycle == "event_selected" {
					p.ReadyCount++
				}
			}
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	p.AllConfirmedReady = p.ConfirmedCount > 0 && p.ReadyCount == p.ConfirmedCount && p.Lifecycle == "event_selected"
	return nil
}

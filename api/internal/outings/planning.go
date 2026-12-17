package outings

import (
	"context"
	"math"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"pulse-api/internal/common"
	"pulse-api/internal/router"
)

type planReaction struct {
	UserID string `json:"userId"`
	Answer string `json:"answer"`
}
type planDateOption struct {
	Date      string         `json:"date"`
	Responses []planReaction `json:"responses"`
}
type previousPlanEvent struct {
	DecisionRound int       `json:"decisionRound,omitempty"`
	OutingDate    string    `json:"outingDate,omitempty"`
	EventID       string    `json:"eventId"`
	SessionID     string    `json:"sessionId,omitempty"`
	HasTicket     bool      `json:"hasTicket,omitempty"`
	Title         string    `json:"title"`
	ChangedAt     time.Time `json:"changedAt"`
}

func validPlanAnswer(answer string) bool {
	return answer == "yes" || answer == "maybe" || answer == "no"
}
func nightBounds(day string) (time.Time, time.Time, error) {
	return common.NightBounds(day)
}
func validDecisionAt(at time.Time, lastDay string) bool {
	_, end, err := nightBounds(lastDay)
	return err == nil && at.After(time.Now()) && at.Before(end)
}

type lockedPlanning struct {
	id, owner, chosen, membership pgtype.UUID
	day, city                     string
	deadline                      *time.Time
	revision                      int64
	reopened                      *int64
}

func lockPlanning(ctx context.Context, tx pgx.Tx, id, actor pgtype.UUID) (lockedPlanning, error) {
	p := lockedPlanning{id: id}
	if err := lockGroupForPlan(ctx, tx, id, actor); err != nil {
		return p, err
	}
	err := tx.QueryRow(ctx, `SELECT p.owner_id,p.chosen_event_id,COALESCE(p.outing_date::text,''),p.decision_at,p.revision,p.reopened_from_revision,gm.membership_id,p.city
  FROM outing_plans p JOIN outing_plan_members m ON m.plan_id=p.id JOIN friend_group_members gm ON gm.group_id=p.group_id AND gm.user_id=m.user_id AND gm.status='accepted' JOIN users u ON u.id=m.user_id AND u.is_active
  WHERE p.id=$1 AND m.user_id=$2 AND m.status='accepted' AND p.closed_at IS NULL AND p.expires_at>clock_timestamp() FOR UPDATE OF p,m`, id, actor).
		Scan(&p.owner, &p.chosen, &p.day, &p.deadline, &p.revision, &p.reopened, &p.membership, &p.city)
	return p, err
}
func (h *Handler) planningMutation(w http.ResponseWriter, r *http.Request, actor pgtype.UUID, action string) error {
	id, err := uuid(chi.URLParam(r, "planID"))
	if err != nil {
		return err
	}
	var req struct {
		MembershipID  string     `json:"membershipId,omitempty"`
		DecisionRound int        `json:"decisionRound,omitempty"`
		Date          string     `json:"date,omitempty"`
		Answer        string     `json:"answer,omitempty"`
		BudgetRon     *float64   `json:"budgetRon,omitempty"`
		DecisionAt    *time.Time `json:"decisionAt,omitempty"`
		Revision      int64      `json:"revision,omitempty"`
		Reason        string     `json:"reason,omitempty"`
		Place         string     `json:"place,omitempty"`
		At            *time.Time `json:"at,omitempty"`
		Status        string     `json:"status,omitempty"`
	}
	if err = body(r, &req); err != nil {
		return err
	}
	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	p, err := lockPlanning(r.Context(), tx, id, actor)
	if err != nil {
		return err
	}
	owner := p.owner == actor
	if action != "reopen" && req.Revision > 0 && req.Revision != p.revision {
		return conflict("PLAN_CHANGED")
	}
	if action == "meeting" || action == "arrival" {
		if req.MembershipID == "" || req.DecisionRound < 1 {
			return conflict("PLAN_CHANGED")
		}
		if err = requireOpenDestination(r.Context(), tx, id, p.chosen); err != nil {
			return err
		}
	}
	scopeRevision := req.Revision
	if action == "reopen" && !p.chosen.Valid && p.reopened != nil && *p.reopened == req.Revision {
		scopeRevision = p.revision
	}
	if err = checkPlanScope(r.Context(), tx, id, actor, req.MembershipID, req.DecisionRound, scopeRevision); err != nil {
		return err
	}
	var now time.Time
	if err = tx.QueryRow(r.Context(), "SELECT clock_timestamp()").Scan(&now); err != nil {
		return err
	}
	votingClosed := p.deadline != nil && !p.deadline.After(now)
	switch action {
	case "availability":
		if p.chosen.Valid || p.day != "" && p.day != req.Date {
			return conflict("DATE_DECIDED")
		}
		if votingClosed {
			return conflict("VOTING_CLOSED")
		}
		if !validPlanAnswer(req.Answer) {
			return invalid("INVALID_REACTION")
		}
		var exists bool
		if err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM outing_plan_dates WHERE plan_id=$1 AND outing_date=$2::date)`, id, req.Date).Scan(&exists); err != nil {
			return invalid("INVALID_PLAN_CONTEXT")
		}
		if !exists || !validPlanningDate(req.Date, now) {
			return invalid("INVALID_PLAN_CONTEXT")
		}
		_, err = tx.Exec(r.Context(), `INSERT INTO outing_plan_availability(plan_id,outing_date,user_id,answer) VALUES($1,$2::date,$3,$4)
   ON CONFLICT(plan_id,outing_date,user_id) DO UPDATE SET answer=EXCLUDED.answer WHERE outing_plan_availability.answer IS DISTINCT FROM EXCLUDED.answer`, id, req.Date, actor, req.Answer)
	case "date":
		if !owner {
			return missing()
		}
		if p.chosen.Valid {
			return conflict("PLAN_DECIDED")
		}
		if p.day != "" && p.day != req.Date {
			return conflict("DATE_DECIDED")
		}
		var exists bool
		if err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM outing_plan_dates WHERE plan_id=$1 AND outing_date=$2::date)`, id, req.Date).Scan(&exists); err != nil {
			return invalid("INVALID_PLAN_CONTEXT")
		}
		if !exists || !validPlanningDate(req.Date, now) {
			return invalid("INVALID_PLAN_CONTEXT")
		}
		if _, err = tx.Exec(r.Context(), `UPDATE outing_plans other SET closed_at=other.expires_at FROM outing_plans p WHERE p.id=$1 AND p.group_id=other.group_id AND other.outing_date=$2::date AND other.closed_at IS NULL AND other.expires_at<=clock_timestamp()`, id, req.Date); err != nil {
			return err
		}
		var duplicate bool
		if err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM outing_plans other JOIN outing_plans current ON current.group_id=other.group_id WHERE current.id=$1 AND other.id<>$1 AND other.outing_date=$2::date AND other.closed_at IS NULL)`, id, req.Date).Scan(&duplicate); err != nil {
			return err
		}
		if duplicate {
			return conflict("OUTING_EXISTS")
		}
		if p.day == "" {
			options, compatible, e := compatibleProposals(r.Context(), tx, id, "", []string{req.Date}, p.city)
			if e != nil {
				return e
			}
			if e = applyCompatibleProposals(r.Context(), tx, id, options, compatible); e != nil {
				return e
			}
		}
		_, err = tx.Exec(r.Context(), `UPDATE outing_plans SET outing_date=$2::date,expires_at=(($2::date+1)::timestamp+interval '6 hours') AT TIME ZONE 'Europe/Bucharest' WHERE id=$1 AND outing_date IS DISTINCT FROM $2::date`, id, req.Date)
	case "preferences":
		var bani any
		if req.BudgetRon != nil {
			amount := *req.BudgetRon * 100
			if math.IsNaN(amount) || math.IsInf(amount, 0) || amount < 0 || amount > 100000000 || math.Abs(amount-math.Round(amount)) > 0.000001 {
				return invalid("INVALID_BUDGET")
			}
			bani = int64(math.Round(amount))
		}
		_, err = tx.Exec(r.Context(), `UPDATE outing_plan_members SET budget_bani=$3 WHERE plan_id=$1 AND user_id=$2 AND budget_bani IS DISTINCT FROM $3::integer`, id, actor, bani)
	case "deadline":
		if !owner {
			return missing()
		}
		if p.chosen.Valid {
			return conflict("PLAN_DECIDED")
		}
		var lastDay string
		if err = tx.QueryRow(r.Context(), `SELECT COALESCE(MAX(outing_date)::text,$2) FROM outing_plan_dates WHERE plan_id=$1`, id, p.day).Scan(&lastDay); err != nil {
			return err
		}
		if req.DecisionAt == nil || !validDecisionAt(*req.DecisionAt, lastDay) {
			return invalid("INVALID_DEADLINE")
		}
		_, err = tx.Exec(r.Context(), `UPDATE outing_plans SET decision_at=$2,deadline_reminded_at=NULL,deadline_closed_notified_at=NULL WHERE id=$1 AND decision_at IS DISTINCT FROM $2`, id, req.DecisionAt)
	case "reopen":
		if !owner {
			return missing()
		}
		if !p.chosen.Valid && p.reopened != nil && *p.reopened == req.Revision {
			router.RespondWithJSON(w, 200, map[string]bool{"ok": true})
			return nil
		}
		if req.Revision != p.revision {
			return conflict("PLAN_CHANGED")
		}
		if !p.chosen.Valid {
			return conflict("PLAN_NOT_DECIDED")
		}
		if req.Reason != "sold_out" && req.Reason != "cancelled" && req.Reason != "other" {
			return invalid("INVALID_REQUEST")
		}
		if err = requireMutableIdentity(r.Context(), tx, id, p.chosen); err != nil {
			return err
		}
		_, end, e := nightBounds(p.day)
		if e != nil || !end.After(now) {
			return conflict("EVENT_UNAVAILABLE")
		}
		if _, err = tx.Exec(r.Context(), `UPDATE outing_plan_decisions SET reopened_at=CURRENT_TIMESTAMP,reopen_reason=$2
    WHERE plan_id=$1 AND round=(SELECT decision_round FROM outing_plans WHERE id=$1) AND reopened_at IS NULL`, id, req.Reason); err != nil {
			return err
		}
		if _, err = tx.Exec(r.Context(), `UPDATE outing_plans SET chosen_event_id=NULL,decision_round=decision_round+1,reopened_from_revision=$2,
    decision_at=NULL,deadline_reminded_at=NULL,deadline_closed_notified_at=NULL,meeting_point=NULL,meeting_at=NULL,
    expires_at=$3,destination_start_time=NULL,destination_location=NULL,destination_session_id=NULL,destination_invalid=false WHERE id=$1`, id, req.Revision, end); err != nil {
			return err
		}
		if _, err = tx.Exec(r.Context(), `DELETE FROM outing_plan_votes WHERE plan_id=$1`, id); err != nil {
			return err
		}
		// Current members keep independent support for the same night.
		if _, err = tx.Exec(r.Context(), `UPDATE outing_plan_members SET arrival_status='not_set',arrival_updated_at=NULL,needs_ticket=FALSE WHERE plan_id=$1`, id); err != nil {
			return err
		}
		err = notifyGroupDecision(r.Context(), tx, id, actor, pgtype.UUID{}, "friend_group_changed", "reopened", "", "")
	case "meeting":
		if !owner {
			return missing()
		}
		if !p.chosen.Valid {
			return conflict("PLAN_NOT_DECIDED")
		}
		req.Place = strings.TrimSpace(req.Place)
		if utf8.RuneCountInString(req.Place) > 160 || req.Place == "" && req.At != nil {
			return invalid("INVALID_MEETING")
		}
		if req.At != nil {
			start, end, e := nightBounds(p.day)
			var deadline time.Time
			if err = tx.QueryRow(r.Context(), `SELECT LEAST(p.expires_at,s.end_time,s.last_entry_at) FROM outing_plans p JOIN events e ON e.id=p.chosen_event_id CROSS JOIN LATERAL event_night_sessions(e,p.outing_date) s WHERE p.id=$1 AND s.session_id IS NOT DISTINCT FROM p.destination_session_id`, id).Scan(&deadline); err != nil {
				return err
			}
			if e != nil || req.At.Before(start) || !req.At.Before(end) || !req.At.Before(deadline) {
				return invalid("INVALID_MEETING")
			}
		}
		_, err = tx.Exec(r.Context(), `UPDATE outing_plans SET meeting_point=NULLIF($2,''),meeting_at=$3 WHERE id=$1`, id, req.Place, req.At)
	case "arrival":
		if !p.chosen.Valid {
			return conflict("PLAN_NOT_DECIDED")
		}
		if req.Status == "on_way" || req.Status == "leaving_soon" {
			var declined bool
			if err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT FROM outing_attendance a JOIN outing_plans p ON p.id=a.plan_id JOIN friend_group_members m ON m.group_id=p.group_id AND m.user_id=a.user_id WHERE a.plan_id=$1 AND a.user_id=$2 AND a.decision_round=p.decision_round AND a.responded_at>=m.joined_at AND a.answer='no')`, id, actor).Scan(&declined); err != nil {
				return err
			}
			if declined {
				return conflict("PLAN_CHANGED")
			}
		}
		switch req.Status {
		case "not_set", "leaving_soon", "on_way", "arrived", "not_coming":
		default:
			return invalid("INVALID_REQUEST")
		}
		_, err = tx.Exec(r.Context(), `UPDATE outing_plan_members SET arrival_status=$3,arrival_updated_at=CURRENT_TIMESTAMP
    WHERE plan_id=$1 AND user_id=$2 AND arrival_status IS DISTINCT FROM $3`, id, actor, req.Status)
	default:
		return invalid("INVALID_REQUEST")
	}
	if err != nil {
		return err
	}
	if err = tx.Commit(r.Context()); err != nil {
		return err
	}
	router.RespondWithJSON(w, 200, map[string]bool{"ok": true})
	return nil
}

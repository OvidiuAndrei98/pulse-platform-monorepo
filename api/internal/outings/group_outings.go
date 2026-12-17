package outings

import (
	"context"
	"errors"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"net/http"
	"pulse-api/internal/router"
	"strings"
	"time"
)

func (h *Handler) createGroupOuting(w http.ResponseWriter, r *http.Request, actor pgtype.UUID) error {
	group, err := uuid(chi.URLParam(r, "groupID"))
	if err != nil {
		return err
	}
	var req struct {
		PredecessorID       string   `json:"predecessorId,omitempty"`
		PredecessorRevision int64    `json:"predecessorRevision,omitempty"`
		ProposalOnly        bool     `json:"proposalOnly,omitempty"`
		RequestID           string   `json:"requestId"`
		Title               string   `json:"title,omitempty"`
		City                string   `json:"city,omitempty"`
		Date                string   `json:"date,omitempty"`
		Dates               []string `json:"dates,omitempty"`
		EventID             string   `json:"eventId,omitempty"`
		SourceMessageID     string   `json:"sourceMessageId,omitempty"`
		SessionID           string   `json:"sessionId,omitempty"`
		MembershipID        string   `json:"membershipId,omitempty"`
	}
	if err = body(r, &req); err != nil {
		return err
	}
	if (req.SourceMessageID != "" || req.SessionID != "" || req.ProposalOnly) && req.EventID == "" {
		return invalid("INVALID_MESSAGE")
	}
	key, err := uuid(req.RequestID)
	if err != nil {
		return err
	}
	tx, err := h.Pool.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context())
	g, err := groupAccess(r.Context(), tx, group, actor, true)
	if err != nil {
		return err
	}
	if g.Status != "accepted" {
		return missing()
	}
	if req.MembershipID != "" && req.MembershipID != g.MembershipID {
		return conflict("PLAN_CHANGED")
	}
	if req.MembershipID == "" {
		var fresh bool
		if err = tx.QueryRow(r.Context(), "SELECT outing_membership_fresh($1,$2)", group, actor).Scan(&fresh); err != nil {
			return err
		}
		if !fresh {
			return conflict("PLAN_CHANGED")
		}
	}
	fingerprint := groupFingerprint([]any{sid(group), req})
	var id pgtype.UUID
	var original *string
	err = tx.QueryRow(r.Context(), `SELECT id,request_fingerprint FROM outing_plans WHERE group_id=$1 AND request_id=$2`, group, key).Scan(&id, &original)
	if err == nil {
		if original == nil || *original != fingerprint {
			return conflict("REQUEST_REUSED")
		}
		p, e := readPlan(r.Context(), tx, id, actor)
		if e != nil {
			return e
		}
		router.RespondWithJSON(w, 200, p)
		return nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	event := pgtype.UUID{}
	knownOngoing := false
	var session groupSession
	if req.EventID != "" {
		if len(req.Dates) > 0 {
			return invalid("INVALID_PLAN_CONTEXT")
		}
		event, err = uuid(req.EventID)
		if err != nil {
			return err
		}
		session, err = resolveGroupSession(r.Context(), tx, event, req.Date, req.City, req.SessionID)
		if err != nil {
			return err
		}
		req.Date, req.City = session.Day, session.City
		knownOngoing = !session.Start.After(time.Now())
	}
	req.City = canonicalCity(req.City)
	if req.City == "" {
		return invalid("INVALID_PLAN_CONTEXT")
	}
	dates := req.Dates
	if req.Date != "" {
		if len(dates) != 0 {
			return invalid("INVALID_PLAN_CONTEXT")
		}
		dates = []string{req.Date}
	}
	if len(dates) < 1 || len(dates) > 3 {
		return invalid("INVALID_PLAN_CONTEXT")
	}
	seen := map[string]bool{}
	last := ""
	for _, day := range dates {
		// An explicit still-running occurrence retains its actual original night.
		// Manual night searches remain future/current-night only and never gain
		// unrelated multi-day events just because their intervals overlap.
		if !validPlanningDate(day, time.Now()) && !knownOngoing || seen[day] {
			return invalid("INVALID_PLAN_CONTEXT")
		}
		seen[day] = true
		if day > last {
			last = day
		}
	}
	// A single choice is already a fixed night, never an artificial date poll.
	var day any
	var predecessor pgtype.UUID
	if req.PredecessorID != "" {
		if req.MembershipID == "" || req.PredecessorRevision < 1 || len(dates) != 1 {
			return conflict("PLAN_CHANGED")
		}
		predecessor, err = uuid(req.PredecessorID)
		if err != nil {
			return err
		}
		if err = confirmPredecessor(r.Context(), tx, group, actor, predecessor, req.PredecessorRevision, dates[0]); err != nil {
			return err
		}
	}
	if len(dates) == 1 {
		day = dates[0]
		if err = closeExpiredNight(r.Context(), tx, group, dates[0]); err != nil {
			return err
		}
		var existingCity string
		err = tx.QueryRow(r.Context(), `SELECT id,city FROM outing_plans WHERE group_id=$1 AND outing_date=$2::date AND closed_at IS NULL FOR UPDATE`, group, day).Scan(&id, &existingCity)
		if err == nil {
			if predecessor.Valid || existingCity != req.City {
				return contextConflict{Code: "OUTING_EXISTS", ExistingPlanID: sid(id)}
			}
			if event.Valid {
				var differentSlot, selected bool
				err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT FROM outing_plan_options
				 WHERE plan_id=p.id AND event_id=$2 AND session_id IS DISTINCT FROM $3::uuid),p.chosen_event_id IS NOT NULL
				 FROM outing_plans p WHERE p.id=$1`, id, event, session.ID).Scan(&differentSlot, &selected)
				if err != nil {
					return err
				}
				if differentSlot {
					return contextConflict{Code: "SESSION_EXISTS", ExistingPlanID: sid(id)}
				}
				if req.ProposalOnly && selected {
					return contextConflict{Code: "PLAN_DECIDED", ExistingPlanID: sid(id)}
				}
			}
			// Reusing a night is explicit. Bind only an already proposed occurrence;
			// the client can deliberately propose a different one next.
			if req.SourceMessageID != "" {
				var proposed bool
				if err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM outing_plan_options WHERE plan_id=$1 AND event_id=$2 AND session_id IS NOT DISTINCT FROM $3::uuid)`, id, event, session.ID).Scan(&proposed); err != nil {
					return err
				}
				if proposed {
					err = bindGroupEventReference(r.Context(), tx, group, id, event, actor, req.SourceMessageID)
				} else {
					_, _, err = groupEventSource(r.Context(), tx, group, id, event, actor, req.SourceMessageID)
				}
				if err != nil {
					return err
				}
			}
			p, e := readPlan(r.Context(), tx, id, actor)
			if e != nil {
				return e
			}
			if err = tx.Commit(r.Context()); err != nil {
				return err
			}
			router.RespondWithJSON(w, 200, p)
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
	}
	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = dates[0]
	}
	if len([]rune(title)) > 80 {
		return invalid("INVALID_TITLE")
	}
	_, expiry, err := nightBounds(last)
	if err != nil {
		return err
	}
	var start *time.Time
	var chosen pgtype.UUID
	var selected groupSession
	if event.Valid && !req.ProposalOnly {
		chosen = event
		selected = session
		expiry = session.End
		start = &session.Start
	}
	err = tx.QueryRow(r.Context(), `INSERT INTO outing_plans(group_id,owner_id,request_id,request_fingerprint,title,city,outing_date,chosen_event_id,expires_at,destination_start_time,destination_location,destination_session_id,predecessor_id)
 VALUES($1,$2,$3,$4,$5,$6,$7::date,$8,$9,$10,NULLIF($11,''),$12,$13) RETURNING id`, group, actor, key, fingerprint, title, req.City, day, chosen, expiry, start, selected.Location, selected.ID, predecessor).Scan(&id)
	if err != nil {
		return err
	}
	_, err = tx.Exec(r.Context(), `INSERT INTO outing_plan_members(plan_id,user_id,status,ticket_status_shared) SELECT $1,user_id,'accepted',TRUE FROM friend_group_members WHERE group_id=$2 AND status='accepted'`, id, group)
	if err != nil {
		return err
	}
	for _, date := range dates {
		if _, err = tx.Exec(r.Context(), `INSERT INTO outing_plan_dates(plan_id,outing_date) VALUES($1,$2::date)`, id, date); err != nil {
			return err
		}
	}
	if event.Valid {
		if _, err = tx.Exec(r.Context(), `INSERT INTO outing_plan_options(plan_id,event_id,position,proposed_by,session_id) VALUES($1,$2,0,$3,$4)`, id, event, actor, session.ID); err != nil {
			return err
		}
		if chosen.Valid {
			if err = lockIdentityParticipants(r.Context(), tx, id, chosen); err != nil {
				return err
			}
			if _, err = tx.Exec(r.Context(), `INSERT INTO outing_protected_decisions(plan_id,first_round) SELECT id,decision_round FROM outing_plans p WHERE id=$1 AND outing_has_issued_right(p) ON CONFLICT DO NOTHING`, id); err != nil {
				return err
			}
			if _, err = tx.Exec(r.Context(), `INSERT INTO outing_plan_decisions(plan_id,round,event_id) VALUES($1,1,$2)`, id, event); err != nil {
				return err
			}
		}
	}
	if req.SourceMessageID != "" {
		if err = bindGroupEventReference(r.Context(), tx, group, id, event, actor, req.SourceMessageID); err != nil {
			return err
		}
	} else if err = appendGroupMessage(r.Context(), tx, group, actor, key, "outing", "", event, id); err != nil {
		return err
	}
	if _, err = tx.Exec(r.Context(), `INSERT INTO notifications(user_id,type,title,body,actor_id,friend_group_id,outing_plan_id)
 SELECT user_id,'friend_group_outing','A new night','A friend proposed an outing in your group.',$2,$1,$3 FROM friend_group_members WHERE group_id=$1 AND status='accepted' AND user_id<>$2 AND NOT muted`, group, actor, id); err != nil {
		return err
	}
	if err = tx.Commit(r.Context()); err != nil {
		return err
	}
	p, err := readPlan(r.Context(), h.Pool, id, actor)
	if err != nil {
		return err
	}
	router.RespondWithJSON(w, 201, p)
	return nil
}
func (h *Handler) attendance(w http.ResponseWriter, r *http.Request, actor pgtype.UUID) error {
	id, err := uuid(chi.URLParam(r, "planID"))
	if err != nil {
		return err
	}
	var req struct {
		Answer        string `json:"answer"`
		DecisionRound int    `json:"decisionRound"`
		MembershipID  string `json:"membershipId,omitempty"`
		RequestID     string `json:"requestId,omitempty"`
	}
	if err = body(r, &req); err != nil {
		return err
	}
	if !validPlanAnswer(req.Answer) && req.Answer != "unanswered" {
		return invalid("INVALID_REACTION")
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
	if !p.chosen.Valid || req.MembershipID != "" && req.MembershipID != sid(p.membership) {
		return conflict("PLAN_CHANGED")
	}
	var round int
	if err = tx.QueryRow(r.Context(), `SELECT decision_round FROM outing_plans WHERE id=$1`, id).Scan(&round); err != nil {
		return err
	}
	if round != req.DecisionRound {
		return conflict("PLAN_CHANGED")
	}
	if err = checkPlanScope(r.Context(), tx, id, actor, req.MembershipID, req.DecisionRound, 0); err != nil {
		return err
	}
	if err = requireOpenDestination(r.Context(), tx, id, p.chosen); err != nil {
		return err
	}
	if req.RequestID != "" {
		key, e := uuid(req.RequestID)
		if e != nil {
			return e
		}
		tag, e := tx.Exec(r.Context(), `INSERT INTO outing_attendance_requests(plan_id,user_id,request_id,membership_id,decision_round,answer)
		 VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, id, actor, key, p.membership, round, req.Answer)
		if e != nil {
			return e
		}
		if tag.RowsAffected() == 0 {
			var same bool
			if e = tx.QueryRow(r.Context(), `SELECT membership_id=$4 AND decision_round=$5 AND answer=$6 FROM outing_attendance_requests
			 WHERE plan_id=$1 AND user_id=$2 AND request_id=$3`, id, actor, key, p.membership, round, req.Answer).Scan(&same); e != nil {
				return e
			}
			if !same {
				return conflict("REQUEST_REUSED")
			}
			router.RespondWithJSON(w, 200, map[string]bool{"ok": true})
			return nil
		}
	}
	var changed bool
	if req.Answer == "unanswered" {
		result, e := tx.Exec(r.Context(), `DELETE FROM outing_attendance a USING outing_plans p,friend_group_members m WHERE a.plan_id=$1 AND a.user_id=$2 AND a.decision_round=$3 AND p.id=a.plan_id AND m.group_id=p.group_id AND m.user_id=a.user_id AND a.responded_at>=m.joined_at`, id, actor, round)
		err = e
		changed = result.RowsAffected() > 0
	} else {
		result, e := tx.Exec(r.Context(), `INSERT INTO outing_attendance(plan_id,user_id,decision_round,answer) VALUES($1,$2,$3,$4)
 ON CONFLICT(plan_id,user_id,decision_round) DO UPDATE SET answer=EXCLUDED.answer,responded_at=clock_timestamp()
 WHERE outing_attendance.answer IS DISTINCT FROM EXCLUDED.answer OR outing_attendance.responded_at<
 (SELECT m.joined_at FROM friend_group_members m JOIN outing_plans p ON p.group_id=m.group_id WHERE p.id=$1 AND m.user_id=$2)`, id, actor, round, req.Answer)
		err = e
		changed = result.RowsAffected() > 0
	}
	if err != nil {
		return err
	}
	// Retrying an already saved answer must not manufacture a context revision
	// or replace its original response time. A real change still invalidates reads.
	if req.Answer == "no" || req.Answer == "yes" {
		if _, err = tx.Exec(r.Context(), `UPDATE outing_plan_members SET arrival_status='not_set',arrival_updated_at=NULL WHERE plan_id=$1 AND user_id=$2 AND
    (($3='no' AND arrival_status IN ('on_way','leaving_soon')) OR ($3='yes' AND arrival_status='not_coming'))`, id, actor, req.Answer); err != nil {
			return err
		}
	}
	if changed {
		if _, err = tx.Exec(r.Context(), `UPDATE outing_plans SET revision=revision+1 WHERE id=$1`, id); err != nil {
			return err
		}
	}
	if err = tx.Commit(r.Context()); err != nil {
		return err
	}
	router.RespondWithJSON(w, 200, map[string]bool{"ok": true})
	return nil
}

func notifyGroupDecision(ctx context.Context, q queryer, id, actor, event pgtype.UUID, kind, change, previousDate, previousCity string) error {
	var group, key pgtype.UUID
	if err := q.QueryRow(ctx, `SELECT group_id,gen_random_uuid() FROM outing_plans WHERE id=$1`, id).Scan(&group, &key); err != nil {
		return err
	}
	if !group.Valid {
		return nil
	}
	if err := appendGroupMessage(ctx, q, group, actor, key, "outing", "", event, id); err != nil {
		return err
	}
	_, err := q.Exec(ctx, `UPDATE friend_group_messages SET outing_context=outing_context||jsonb_strip_nulls(jsonb_build_object(
	'changeId',request_id,'source','member','change',$4::text,'previousDate',NULLIF($5,''),'previousCity',NULLIF($6,'')))
	WHERE group_id=$1 AND sender_id=$2 AND request_id=$3`, group, actor, key, change, previousDate, previousCity)
	if err != nil {
		return err
	}
	_, err = q.Exec(ctx, `INSERT INTO notifications(user_id,type,title,body,actor_id,event_id,friend_group_id,outing_plan_id)
 SELECT m.user_id,$4,'Your outing changed','Open your group to see the destination.',$2,$3,$5,$1 FROM friend_group_members m JOIN users u ON u.id=m.user_id AND u.is_active WHERE m.group_id=$5 AND m.status='accepted' AND NOT m.muted AND m.user_id<>$2`, id, actor, event, kind, group)
	return err
}
func groupPlanAccess(ctx context.Context, q queryer, id, actor pgtype.UUID) error {
	var group pgtype.UUID
	if err := q.QueryRow(ctx, `SELECT group_id FROM outing_plans WHERE id=$1`, id).Scan(&group); err != nil {
		return err
	}
	if !group.Valid {
		return nil
	}
	g, err := groupAccess(ctx, q, group, actor, false)
	if err != nil {
		return err
	}
	if g.Status != "accepted" {
		return missing()
	}
	var included bool
	err = q.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM outing_plan_members WHERE plan_id=$1 AND user_id=$2 AND status='accepted')`, id, actor).Scan(&included)
	if err == nil && !included {
		return missing()
	}
	return err
}

// All writes take the same group -> plan lock order as invitations/leave and
// checkout. Membership cannot be revoked between authorization and commit.
func lockGroupForPlan(ctx context.Context, tx pgx.Tx, id, actor pgtype.UUID) error {
	var group pgtype.UUID
	if err := tx.QueryRow(ctx, `SELECT group_id FROM outing_plans WHERE id=$1`, id).Scan(&group); err != nil {
		return err
	}
	if group.Valid {
		g, err := groupAccess(ctx, tx, group, actor, true)
		if err != nil {
			return err
		}
		if g.Status != "accepted" {
			return missing()
		}
	}
	return groupPlanAccess(ctx, tx, id, actor)
}

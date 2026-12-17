package outings

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

type historyOption struct {
	StartTime   *time.Time `json:"startTime,omitempty"`
	EndTime     *time.Time `json:"endTime,omitempty"`
	Unavailable bool       `json:"unavailable,omitempty"`
	EventID     string     `json:"eventId"`
	SessionID   string     `json:"sessionId,omitempty"`
	Votes       int        `json:"votes"`
}

type planHistory struct {
	StartTime         *time.Time      `json:"startTime,omitempty"`
	EndTime           *time.Time      `json:"endTime,omitempty"`
	LastEntryAt       *time.Time      `json:"lastEntryAt,omitempty"`
	DestinationStatus string          `json:"destinationStatus,omitempty"`
	Reason            string          `json:"reason"`
	DecisionRound     int             `json:"decisionRound"`
	OutingDate        string          `json:"outingDate,omitempty"`
	EventID           string          `json:"eventId,omitempty"`
	SessionID         string          `json:"sessionId,omitempty"`
	ProposalCount     *int            `json:"proposalCount,omitempty"`
	ConfirmedCount    *int            `json:"confirmedCount,omitempty"`
	Options           []historyOption `json:"options,omitempty"`
}

type planIdentity struct {
	PredecessorID       string       `json:"predecessorId,omitempty"`
	SuccessorID         string       `json:"successorId,omitempty"`
	ClosedAt            *time.Time   `json:"closedAt,omitempty"`
	Locked              bool         `json:"locked"`
	LockReason          string       `json:"lockReason,omitempty"`
	DeclaredTicket      bool         `json:"declaredTicket"`
	NeedsReconfirmation bool         `json:"needsReconfirmation"`
	History             *planHistory `json:"history,omitempty"`
}

// Only return links to plans in which the current membership participated.
// Read the archived totals, never the number of people still in the group.
func loadPlanIdentity(ctx context.Context, q queryer, id, actor pgtype.UUID, p *plan) error {
	err := q.QueryRow(ctx, `SELECT p.closed_at,COALESCE(prior.id::text,''),COALESCE(next.id::text,''),
   outing_identity_lock(p),me.declared_ticket,outing_reconfirm(p.id,$2),
   CASE WHEN m.joined_at<=COALESCE(p.closed_at,p.expires_at) AND (p.closed_at IS NOT NULL OR p.expires_at<=clock_timestamp())
     THEN COALESCE(a.snapshot,outing_final_state(p)) END
  FROM outing_plans p JOIN friend_group_members m ON m.group_id=p.group_id AND m.user_id=$2 AND m.status='accepted'
  JOIN outing_plan_members me ON me.plan_id=p.id AND me.user_id=m.user_id AND me.status='accepted'
  LEFT JOIN outing_final_snapshots a ON a.plan_id=p.id
  LEFT JOIN outing_plans prior ON prior.id=p.predecessor_id AND prior.group_id=p.group_id AND prior.created_at>=m.joined_at
    AND EXISTS (SELECT FROM outing_plan_members pm WHERE pm.plan_id=prior.id AND pm.user_id=$2 AND pm.status='accepted')
  LEFT JOIN LATERAL (
    SELECT n.id FROM outing_plans n JOIN outing_plan_members nm ON nm.plan_id=n.id AND nm.user_id=$2 AND nm.status='accepted'
      WHERE n.predecessor_id=p.id AND n.group_id=p.group_id AND n.created_at>=m.joined_at
      ORDER BY (n.outing_date=p.outing_date) DESC,n.created_at,n.id LIMIT 1
  ) next ON TRUE WHERE p.id=$1 AND m.membership_id=$3::uuid`, id, actor, p.MembershipID).Scan(
		&p.ClosedAt, &p.PredecessorID, &p.SuccessorID, &p.LockReason, &p.DeclaredTicket, &p.NeedsReconfirmation, &p.History)
	if err != nil {
		return err
	}
	p.Locked = p.LockReason != ""
	// A later withdrawal cannot expose a private schedule from the archive.
	// Aggregates, round and identity stay historical even after publication.
	if p.History != nil {
		visible := make(map[string]bool, len(p.Options))
		for _, option := range p.Options {
			visible[option.EventID] = option.EventStatus == "published" || option.EventStatus == "cancelled"
		}
		if !visible[p.History.EventID] {
			p.History.StartTime, p.History.EndTime, p.History.LastEntryAt = nil, nil, nil
			if p.History.EventID != "" {
				p.History.DestinationStatus = "unavailable"
			}
		}
		for i, option := range p.History.Options {
			if !visible[option.EventID] {
				p.History.Options[i].StartTime, p.History.Options[i].EndTime = nil, nil
			}
		}
	}
	if p.ClosedAt != nil {
		p.Lifecycle = "completed"
		p.AllConfirmedReady = false
	}
	return nil
}

// Group and plan are already locked. Avoid waiting on an organizer that
// acquired the event first. Take the checkout advisory locks in UUID order,
// then use a new statement snapshot to see any reservation we waited for.
func lockIdentityParticipants(ctx context.Context, tx pgx.Tx, id, event pgtype.UUID) error {
	if !event.Valid {
		return nil
	}
	if _, err := tx.Exec(ctx, `SELECT id FROM events WHERE id=$1 FOR SHARE NOWAIT`, event); err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "55P03" {
			return conflict("PLAN_CHANGED")
		}
		return err
	}
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('outing-admission:'||$2::uuid::text||':'||m.user_id::text,0))
    FROM outing_plan_members m WHERE m.plan_id=$1 AND m.status='accepted' ORDER BY m.user_id`, id, event)
	return err
}

func requireMutableIdentity(ctx context.Context, tx pgx.Tx, id, event pgtype.UUID) error {
	if err := lockIdentityParticipants(ctx, tx, id, event); err != nil {
		return err
	}
	var reason string
	var ended bool
	err := tx.QueryRow(ctx, `SELECT outing_identity_lock(p),p.expires_at<=clock_timestamp() OR p.closed_at IS NOT NULL FROM outing_plans p WHERE p.id=$1`, id).Scan(&reason, &ended)
	if err != nil {
		return err
	}
	if ended {
		return conflict("OUTING_COMPLETED")
	}
	if reason != "" {
		return conflict("OUTING_LOCKED")
	}
	return nil
}

// Legacy unversioned commands cannot target a recycled membership or an
// entirely different round. A revision still identifies an exact decision.
func checkPlanScope(ctx context.Context, tx pgx.Tx, id, actor pgtype.UUID, membership string, round int, revision int64) error {
	var same bool
	err := tx.QueryRow(ctx, `SELECT (m.membership_id::text=$3 OR ($3='' AND NOT m.recycled))
 AND (p.decision_round=$4 OR ($4=0 AND (p.decision_round=1 OR p.revision=$5)))
 AND p.closed_at IS NULL AND p.expires_at>clock_timestamp() AND p.owner_id IS NOT NULL
 FROM outing_plans p JOIN friend_group_members m ON m.group_id=p.group_id AND m.user_id=$2 AND m.status='accepted'
 JOIN users u ON u.id=p.owner_id AND u.is_active WHERE p.id=$1`, id, actor, membership, round, revision).Scan(&same)
	if err != nil {
		return err
	}
	if !same {
		return conflict("PLAN_CHANGED")
	}
	return nil
}

func requireOpenDestination(ctx context.Context, tx pgx.Tx, id, event pgtype.UUID) error {
	if !event.Valid {
		return conflict("PLAN_NOT_DECIDED")
	}
	var ok bool
	err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM outing_plans p JOIN events e ON e.id=p.chosen_event_id
 CROSS JOIN LATERAL event_night_sessions(e,p.outing_date) s
 JOIN outing_plan_options o ON o.plan_id=p.id AND o.event_id=e.id AND o.session_id IS NOT DISTINCT FROM s.session_id
 WHERE p.id=$1 AND NOT p.destination_invalid AND p.closed_at IS NULL AND e.status='published'
 AND LEAST(p.expires_at,s.end_time,s.last_entry_at)>clock_timestamp()
 AND s.session_id IS NOT DISTINCT FROM p.destination_session_id AND outing_location_key(p.city)=outing_location_key(e.city)
 FOR SHARE OF e NOWAIT)`, id).Scan(&ok)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "55P03" {
			return conflict("PLAN_CHANGED")
		}
		return err
	}
	if !ok {
		return conflict("EVENT_UNAVAILABLE")
	}
	return nil
}

// Recheck after any wait for concurrent checkout. Group, plan and event are
// already locked, so this statement sees the final session and wall clock.
func requireLiveSession(ctx context.Context, tx pgx.Tx, id, event, session pgtype.UUID) error {
	var ok bool
	err := tx.QueryRow(ctx, `SELECT EXISTS(
 SELECT FROM outing_plans p JOIN events e ON e.id=$2
 CROSS JOIN LATERAL event_night_sessions(e,p.outing_date) s
 WHERE p.id=$1 AND s.session_id IS NOT DISTINCT FROM $3::uuid
 AND LEAST(p.expires_at,s.end_time,s.last_entry_at)>clock_timestamp()
 AND e.status='published' AND p.closed_at IS NULL)`, id, event, session).Scan(&ok)
	if err != nil {
		return err
	}
	if !ok {
		return conflict("EVENT_UNAVAILABLE")
	}
	return nil
}

// Only an unavailable slot can be reused for a different event. Replacing
// a specific session of the same event is a separate, explicit operation.
func replaceProposal(ctx context.Context, tx pgx.Tx, id, target pgtype.UUID, sameEvent bool) error {
	result, err := tx.Exec(ctx, `DELETE FROM outing_plan_options o USING outing_plans p
 WHERE o.plan_id=p.id AND p.id=$1 AND o.event_id=$2 AND p.chosen_event_id IS NULL
 AND ($3::boolean OR NOT EXISTS (
   SELECT FROM events e CROSS JOIN LATERAL event_night_sessions(e,p.outing_date) s
   WHERE e.id=o.event_id AND e.status='published' AND outing_location_key(p.city)=outing_location_key(e.city)
   AND s.session_id IS NOT DISTINCT FROM o.session_id AND LEAST(s.end_time,s.last_entry_at)>clock_timestamp()))`, id, target, sameEvent)
	if err != nil {
		return err
	}
	if result.RowsAffected() == 0 {
		return conflict("PLAN_CHANGED")
	}
	return nil
}

// Expired predecessors no longer own the partial unique slot. Closing and
// snapshotting must roll back together if the replacement cannot be saved.
func closeExpiredNight(ctx context.Context, tx pgx.Tx, group pgtype.UUID, day string) error {
	_, err := tx.Exec(ctx, `UPDATE outing_plans SET closed_at=expires_at WHERE group_id=$1 AND outing_date=$2::date
   AND closed_at IS NULL AND expires_at<=clock_timestamp()`, group, day)
	return err
}

func confirmPredecessor(ctx context.Context, tx pgx.Tx, group, actor, prior pgtype.UUID, revision int64, day string) error {
	var owner, event pgtype.UUID
	var sameDay bool
	var closed *time.Time
	var current int64
	err := tx.QueryRow(ctx, `SELECT p.owner_id,p.outing_date=$3::date,p.closed_at,p.revision,p.chosen_event_id
   FROM outing_plans p JOIN outing_plan_members m ON m.plan_id=p.id AND m.user_id=$4 AND m.status='accepted'
   WHERE p.id=$1 AND p.group_id=$2 AND p.outing_date IS NOT NULL FOR UPDATE OF p`, prior, group, day, actor).Scan(&owner, &sameDay, &closed, &current, &event)
	if err != nil {
		return err
	}
	if owner != actor {
		return fault{403, "OUTING_EDIT_FORBIDDEN"}
	}
	if revision != current || !event.Valid {
		return conflict("PLAN_CHANGED")
	}
	if err = lockIdentityParticipants(ctx, tx, prior, event); err != nil {
		return err
	}
	var waiting bool
	if err = tx.QueryRow(ctx, `SELECT p.expires_at>clock_timestamp() AND outing_identity_lock(p) IN ('payment','checking') FROM outing_plans p WHERE p.id=$1`, prior).Scan(&waiting); err != nil {
		return err
	}
	if waiting {
		return conflict("OUTING_LOCKED")
	}
	var existing string
	err = tx.QueryRow(ctx, `SELECT id::text FROM outing_plans WHERE predecessor_id=$1 AND outing_date=$2::date`, prior, day).Scan(&existing)
	if err == nil {
		return contextConflict{Code: "OUTING_EXISTS", ExistingPlanID: existing}
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if !sameDay || closed != nil {
		return nil
	}
	_, err = tx.Exec(ctx, `UPDATE outing_plans SET closed_at=LEAST(clock_timestamp(),expires_at) WHERE id=$1`, prior)
	return err
}

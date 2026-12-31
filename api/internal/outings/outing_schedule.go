package outings

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

type outingClock struct {
	ServerNow        *time.Time `json:"serverNow,omitempty"`
	NextTransitionAt *time.Time `json:"nextTransitionAt,omitempty"`
	SnapshotVersion  string     `json:"snapshotVersion,omitempty"`
}

// These fields are emitted only for an accepted group member. The snapshot
// version below includes the requesting member's access, not only plan edits.
type planSummary struct {
	outingClock
	Phase                   string     `json:"phase,omitempty"`
	Outcome                 string     `json:"outcome,omitempty"`
	DestinationStatus       string     `json:"destinationStatus,omitempty"`
	ViewerResponse          string     `json:"viewerResponse,omitempty"`
	HasConflict             bool       `json:"hasConflict"`
	EligibleProposalCount   int        `json:"eligibleProposalCount"`
	HistoricalProposalCount *int       `json:"historicalProposalCount,omitempty"`
	StartTime               *time.Time `json:"startTime,omitempty"`
	EndsAt                  *time.Time `json:"endsAt,omitempty"`
	LastEntryAt             *time.Time `json:"lastEntryAt,omitempty"`
	CanVote                 bool       `json:"canVote"`
	CanDecide               bool       `json:"canDecide"`
	CanRespond              bool       `json:"canRespond"`
	CanChangeContext        bool       `json:"canChangeContext"`
	CanReopen               bool       `json:"canReopen"`
	CanCreateSuccessor      bool       `json:"canCreateSuccessor"`
	CanBuy                  bool       `json:"canBuy"`
	CanGift                 bool       `json:"canGift"`
	Reason                  string     `json:"reason,omitempty"`
}

func projectionVersion(snapshot any) (string, error) {
	raw, err := json.Marshal(snapshot)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(raw)
	return hex.EncodeToString(hash[:]), nil
}

// All three reads use one occurrence resolver and the same half-open windows.
// $1 is the viewer, $2 the clock, $3 scopes to a group, and $4 includes a
// specific archival plan. No history is loaded for ranking or conflict hints.
const outingScheduleSQL = `
 WITH candidates AS (
  SELECT p.id,g.id group_id,g.name,p.outing_date,p.city,p.chosen_event_id,p.destination_session_id,
   p.decision_round,p.revision,p.decision_at,p.owner_id,p.closed_at,p.expires_at,p.destination_invalid,
   gm.membership_id,COALESCE(a.answer,'unanswered') answer,
   public_venue_name(e.id,e.location_name) as location_name,e.external_ticket_url,e.title,e.banner_url,
   session.start_time,session.end_time,session.last_entry_at,
   ((p.outing_date + 1)+time '06:00') AT TIME ZONE 'Europe/Bucharest' night_end,
   dates.first_open_date,dates.date_transition,options.eligible,options.total,options.option_transition,
   CASE WHEN p.chosen_event_id IS NULL THEN 'none'
     WHEN e.status='cancelled' OR EXISTS (
       SELECT FROM jsonb_array_elements(e.program->'sessions') x
       WHERE x->>'id'=p.destination_session_id::text AND (x->>'cancelled')::boolean
     ) THEN 'cancelled'
     WHEN e.status::text IN ('cancel_pending','refunding') THEN 'cancel_pending'
     WHEN e.status::text='postponed' THEN 'postponed'
     WHEN e.status IS DISTINCT FROM 'published' OR btrim(e.title)='' THEN 'unavailable'
     WHEN p.destination_invalid OR outing_location_key(p.city)<>outing_location_key(e.city)
       THEN 'moved'
     WHEN session.end_time IS NULL OR NOT EXISTS (
       SELECT FROM outing_plan_options o WHERE o.plan_id=p.id AND o.event_id=p.chosen_event_id
        AND o.session_id IS NOT DISTINCT FROM p.destination_session_id
     ) THEN 'session_unavailable'
     ELSE 'valid' END AS destination_status
  FROM friend_group_members gm
  JOIN users viewer ON viewer.id=gm.user_id AND viewer.is_active
  JOIN friend_groups g ON g.id=gm.group_id AND g.owner_id IS NOT NULL
  JOIN outing_plans p ON p.group_id=g.id
  JOIN outing_plan_members pm ON pm.plan_id=p.id AND pm.user_id=gm.user_id AND pm.status='accepted'
  LEFT JOIN outing_attendance a ON a.plan_id=p.id AND a.user_id=gm.user_id
   AND a.decision_round=p.decision_round AND a.responded_at>=gm.joined_at
  LEFT JOIN events e ON e.id=p.chosen_event_id
  LEFT JOIN LATERAL event_night_sessions(e,p.outing_date) session
   ON session.session_id IS NOT DISTINCT FROM p.destination_session_id
  LEFT JOIN LATERAL (
   SELECT min(d.outing_date) first_open_date,
     min(((d.outing_date + 1)+time '06:00') AT TIME ZONE 'Europe/Bucharest') date_transition
   FROM outing_plan_dates d WHERE p.outing_date IS NULL AND d.plan_id=p.id
    AND ((d.outing_date + 1)+time '06:00') AT TIME ZONE 'Europe/Bucharest' > $2
  ) dates ON true
  CROSS JOIN LATERAL (
   SELECT count(*) total,count(*) FILTER(WHERE valid) eligible,
     min(cutoff) FILTER(WHERE valid) option_transition
   FROM (
    SELECT (e.status='published' AND btrim(e.title)<>'' AND outing_location_key(p.city)=outing_location_key(e.city)
      AND s.end_time IS NOT NULL AND LEAST(s.end_time,s.last_entry_at)>$2) valid,
      LEAST(s.end_time,s.last_entry_at) cutoff
    FROM outing_plan_options o JOIN events e ON e.id=o.event_id
    LEFT JOIN LATERAL event_night_sessions(e,p.outing_date) s ON s.session_id IS NOT DISTINCT FROM o.session_id
    WHERE o.plan_id=p.id
   ) options
  ) options
  WHERE gm.user_id=$1 AND gm.status='accepted' AND ($3::uuid IS NULL OR g.id=$3)
   AND (($4::uuid IS NULL AND p.owner_id IS NOT NULL AND p.expires_at>$2 AND p.closed_at IS NULL)
        OR p.id=$4)
 ), windows AS (
  SELECT *,CASE WHEN destination_status='valid' THEN LEAST(end_time,expires_at)
    ELSE LEAST(night_end,expires_at) END ends_at,
    destination_status='valid' valid_event
  FROM candidates
 ), classified AS (
  SELECT *, CASE WHEN closed_at IS NOT NULL OR owner_id IS NULL OR ends_at<=$2 THEN 'history'
    WHEN outing_date IS NULL THEN CASE WHEN first_open_date IS NULL THEN 'history' ELSE 'choosing_date' END
    WHEN valid_event THEN CASE WHEN start_time<=$2 THEN 'ongoing' ELSE 'upcoming' END
    WHEN chosen_event_id IS NOT NULL THEN 'replace_destination'
    ELSE 'choosing' END AS stage
  FROM windows
 ), schedule AS (
  SELECT *,
   CASE WHEN stage='ongoing' THEN 0 WHEN stage='choosing_date' THEN 2 ELSE 1 END sort_class,
   CASE WHEN stage='choosing_date' THEN first_open_date WHEN stage<>'ongoing' THEN outing_date END sort_date,
   CASE WHEN valid_event THEN 0 WHEN chosen_event_id IS NOT NULL THEN 1 WHEN eligible>0 THEN 2 ELSE 3 END sort_stage,
   CASE WHEN valid_event THEN start_time ELSE decision_at END sort_at,
   LEAST(ends_at,date_transition,
    CASE WHEN chosen_event_id IS NULL AND decision_at>$2 THEN decision_at END,
    CASE WHEN chosen_event_id IS NULL THEN option_transition END,
    CASE WHEN valid_event AND start_time>$2 THEN start_time END,
    CASE WHEN valid_event AND last_entry_at>$2 THEN last_entry_at END,
    CASE WHEN night_end>$2 THEN night_end END) next_transition
  FROM classified
 )`

// A conflict reveals neither the name of the other group nor its membership.
// Repeated plans for the very same occurrence and touching intervals are safe.
const scheduleConflictSQL = `
 (s.valid_event AND s.stage<>'history' AND s.answer<>'no' AND EXISTS (
   SELECT FROM outing_attendance a
   JOIN outing_plans p ON p.id=a.plan_id AND p.decision_round=a.decision_round
   JOIN friend_groups g ON g.id=p.group_id AND g.owner_id IS NOT NULL
   JOIN friend_group_members gm ON gm.group_id=p.group_id AND gm.user_id=a.user_id
    AND gm.status='accepted' AND gm.joined_at<=a.responded_at
   JOIN outing_plan_members pm ON pm.plan_id=p.id AND pm.user_id=a.user_id AND pm.status='accepted'
   JOIN outing_plan_options o ON o.plan_id=p.id AND o.event_id=p.chosen_event_id
    AND o.session_id IS NOT DISTINCT FROM p.destination_session_id
   JOIN events e ON e.id=p.chosen_event_id AND e.status='published' AND btrim(e.title)<>''
    AND outing_location_key(e.city)=outing_location_key(p.city)
   JOIN LATERAL event_night_sessions(e,p.outing_date) win ON win.session_id IS NOT DISTINCT FROM p.destination_session_id
   WHERE a.user_id=$1 AND a.answer='yes' AND p.owner_id IS NOT NULL AND p.closed_at IS NULL
    AND NOT p.destination_invalid AND p.expires_at>$2 AND win.end_time>$2 AND p.id<>s.id
    AND (p.chosen_event_id,p.destination_session_id) IS DISTINCT FROM (s.chosen_event_id,s.destination_session_id)
    AND win.start_time<s.ends_at AND s.start_time<LEAST(win.end_time,p.expires_at)
 ))`

// The primary ID is independent of the 20 most recently created rows.
func loadGroupSchedule(ctx context.Context, q queryer, group, actor pgtype.UUID, g *friendGroup, now time.Time) (pgtype.UUID, error) {
	var primary pgtype.UUID
	g.ServerNow = &now
	err := q.QueryRow(ctx, outingScheduleSQL+`
 , active AS (SELECT * FROM schedule WHERE stage<>'history'),
 first_plan AS (
  SELECT * FROM active ORDER BY sort_class,sort_date,sort_stage,sort_at,group_id,id LIMIT 1
 )
 SELECT (SELECT id FROM first_plan), COALESCE((SELECT COALESCE(outing_date,first_open_date)::text FROM first_plan),''),
 count(*),min(next_transition),
 encode(sha256(convert_to(COALESCE(string_agg(concat_ws(':',id,revision,stage,eligible,answer,membership_id),',' ORDER BY id),''),'UTF8')),'hex')
 FROM active`, actor, now, group, nil).Scan(&primary, &g.NextOutingDate, &g.ActiveOutingCount, &g.NextTransitionAt, &g.SnapshotVersion)
	return primary, err
}

// A group and all its plans must refer to the same side of each time boundary.
type projectionTimeKey struct{}

func applyPlanSummary(ctx context.Context, q queryer, id, actor pgtype.UUID, p *plan) error {
	now, ok := ctx.Value(projectionTimeKey{}).(time.Time)
	if !ok {
		now = time.Now().UTC()
	}
	p.ServerNow = &now
	var nightEnd *time.Time
	var historical int
	var eligibleGift bool
	err := q.QueryRow(ctx, outingScheduleSQL+`
 SELECT stage,destination_status,answer,eligible,total,
  CASE WHEN valid_event THEN start_time END,ends_at,CASE WHEN valid_event THEN last_entry_at END,
  CASE WHEN stage<>'history' THEN next_transition END,night_end,`+scheduleConflictSQL+`,
  valid_event AND EXISTS (SELECT 1 FROM ticket_types tt JOIN events event ON event.id=tt.event_id
   WHERE tt.event_id=s.chosen_event_id AND NOT event.ticket_transfers_locked
    AND event.external_ticket_url IS NULL AND tt.capacity>tt.tickets_sold
    AND tt.start_sales<=$2 AND tt.end_sales>$2
    AND ((s.destination_session_id IS NULL AND tt.session_ids IS NULL) OR s.destination_session_id=ANY(tt.session_ids))
    AND ticket_transfer_deadline(event.id,tt.id)>$2)
 FROM schedule s`, actor, now, nil, id).Scan(&p.Phase, &p.DestinationStatus, &p.ViewerResponse, &p.EligibleProposalCount, &historical,
		&p.StartTime, &p.EndsAt, &p.LastEntryAt, &p.NextTransitionAt, &nightEnd, &p.HasConflict, &eligibleGift)
	if err != nil {
		return err
	}
	p.HistoricalProposalCount = &historical
	setPlanCapabilities(p, actor, now, nightEnd, eligibleGift)
	// Keep refresh tokens stable over time until a fact or a capability changes.
	snapshot := *p
	snapshot.ServerNow = nil
	snapshot.SnapshotVersion = ""
	p.SnapshotVersion, err = projectionVersion(snapshot)
	return err
}

func setPlanCapabilities(p *plan, actor pgtype.UUID, now time.Time, nightEnd *time.Time, eligibleGift bool) {
	owner := p.OwnerID == sid(actor)
	p.Reason = p.LockReason
	if p.Phase == "history" {
		p.EligibleProposalCount = 0
		p.HistoricalProposalCount = nil
		p.Outcome = "unknown"
		if p.History != nil {
			p.Outcome = p.History.Reason
			p.HistoricalProposalCount = p.History.ProposalCount
			if p.History.DestinationStatus != "" {
				p.DestinationStatus = p.History.DestinationStatus
			}
			if p.History.StartTime != nil {
				p.StartTime = p.History.StartTime
			}
			if p.History.EndTime != nil {
				p.EndsAt = p.History.EndTime
			}
			p.LastEntryAt = p.History.LastEntryAt
		}
		p.Lifecycle = "completed"
		if p.DestinationStatus == "cancelled" {
			p.Lifecycle = "cancelled"
		}
		p.ReadyCount = 0
		p.AllConfirmedReady = false
		p.NeedsReconfirmation = false
		p.Reason = "closed"
		return
	}
	nightOpen := nightEnd == nil || nightEnd.After(now)
	p.CanChangeContext = owner && !p.Locked && nightOpen
	p.CanCreateSuccessor = owner && p.ChosenEventID != "" && p.LockReason != "payment" && p.LockReason != "checking"
	p.CanReopen = p.CanChangeContext && p.ChosenEventID != ""
	if p.ChosenEventID == "" {
		options := p.Phase == "choosing_date" || p.EligibleProposalCount > 0
		p.CanVote = options && (p.DecisionAt == nil || now.Before(*p.DecisionAt))
		p.CanDecide = owner && options
		if options && !p.CanVote {
			p.Reason = "voting_closed"
		}
		return
	}
	// The event can remain live after last entry, without admitting new arrivals.
	p.CanRespond = p.DestinationStatus == "valid" && (p.LastEntryAt == nil || now.Before(*p.LastEntryAt))
	if !p.CanRespond {
		p.Reason = "entry_closed"
		if p.DestinationStatus != "valid" {
			p.Reason = p.DestinationStatus
			p.DestinationInvalid = true
		}
		p.ReadyCount = 0
		p.AllConfirmedReady = false
		p.NeedsReconfirmation = false
		return
	}
	if p.MyCheckoutReservation != nil || p.MyPendingPayment != nil || p.LockReason == "checking" {
		return
	}
	for _, opt := range p.Options {
		if opt.EventID != p.ChosenEventID || opt.SessionID != p.SessionID || !opt.Available || opt.TicketAvailability != "on_sale" {
			continue
		}
		for _, m := range p.Members {
			if m.Status != "accepted" || m.TicketState != "none" || m.Reserved {
				continue
			}
			if m.UserID == sid(actor) {
				p.CanBuy = true
			} else if eligibleGift {
				p.CanGift = true
			}
		}
	}
}

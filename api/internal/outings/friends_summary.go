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
	MembershipID            string                     `json:"membershipId,omitempty"`
	EventID                 string                     `json:"eventId,omitempty"`
	SessionID               string                     `json:"sessionId,omitempty"`
	Revision                int64                      `json:"revision"`
	DecisionRound           int32                      `json:"decisionRound"`
	DecisionAt              *time.Time                 `json:"decisionAt,omitempty"`
	LastEntryAt             *time.Time                 `json:"lastEntryAt,omitempty"`
	StartTime               *time.Time                 `json:"startTime,omitempty"`
	Phase                   string                     `json:"phase"`
	DestinationStatus       string                     `json:"destinationStatus"`
	ViewerResponse          string                     `json:"viewerResponse"`
	NeedsReconfirmation     bool                       `json:"needsReconfirmation"`
	HasConflict             bool                       `json:"hasConflict"`
	EligibleProposalCount   int                        `json:"eligibleProposalCount"`
	HistoricalProposalCount int                        `json:"historicalProposalCount"`
	ConfirmedMembers        []groupMember              `json:"confirmedMembers"`
	City                    string                     `json:"city,omitempty"`
	Location                string                     `json:"location,omitempty"`
	ConfirmedCount          int                        `json:"confirmedCount"`
	ProposalCount           int                        `json:"proposalCount"`
	Proposals               []friendsOutingDestination `json:"proposals,omitempty"`
	MyTicketState           string                     `json:"myTicketState,omitempty"`
	GroupID                 string                     `json:"groupId"`
	OutingID                string                     `json:"outingId"`
	GroupName               string                     `json:"groupName"`
	Members                 []groupMember              `json:"members"`
	OutingDate              string                     `json:"outingDate"`
	EndsAt                  time.Time                  `json:"endsAt"`
	Stage                   string                     `json:"stage"`
	Destination             *friendsOutingDestination  `json:"destination,omitempty"`
}

type privateOutingAlert struct {
	GroupID   string `json:"groupId"`
	OutingID  string `json:"outingId"`
	EventID   string `json:"eventId"`
	SessionID string `json:"sessionId,omitempty"`
	Kind      string `json:"kind"`
}

type friendsOutingPage struct {
	outingClock
	Alerts  []privateOutingAlert   `json:"alerts,omitempty"`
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
	page := friendsOutingPage{outingClock: outingClock{ServerNow: &now}}
	// Compute a version for the complete ordered set, including actor-specific
	// rights used for tie breaking. If an earlier page changes, the client can
	// restart instead of silently skipping the new first row of the next page.
	err := q.QueryRow(ctx, outingScheduleSQL+`
 , visible AS (
  SELECT s.*,
   CASE WHEN s.valid_event THEN CASE
    WHEN a.usable THEN 'valid' WHEN a.offered THEN 'offered' WHEN a.processing THEN 'processing'
    WHEN a.entered THEN 'used' WHEN a.uncertain OR a.reserved THEN 'unknown'
    WHEN s.external_ticket_url IS NULL AND EXISTS (SELECT FROM ticket_types tt WHERE tt.event_id=s.chosen_event_id
      AND ((s.destination_session_id IS NULL AND tt.session_ids IS NULL) OR s.destination_session_id=ANY(tt.session_ids))) THEN 'none'
    ELSE 'unknown' END ELSE '' END ticket_state
  FROM schedule s
  LEFT JOIN LATERAL outing_admission(s.chosen_event_id,$1,s.destination_session_id) a ON s.valid_event
  WHERE s.stage<>'history' AND s.outing_date IS NOT NULL AND s.answer<>'no'
 ), ranked AS MATERIALIZED (
  SELECT *,row_number() OVER (ORDER BY sort_class,
    (stage='ongoing' AND answer='yes') DESC,(stage='ongoing' AND ticket_state IN ('valid','used')) DESC,
    sort_date,sort_stage,sort_at,group_id,id) AS position
  FROM visible
 ), data AS (
  SELECT s.position, jsonb_strip_nulls(jsonb_build_object(
   'groupId',s.group_id,'outingId',s.id,'groupName',s.name,'outingDate',s.outing_date,'endsAt',s.ends_at,
   'stage',s.stage,'phase',s.stage,'city',COALESCE(s.city,''),'membershipId',s.membership_id,
   'decisionAt',s.decision_at,'decisionRound',s.decision_round,'revision',s.revision,'viewerResponse',s.answer,
   'needsReconfirmation',s.valid_event AND LEAST(s.end_time,s.last_entry_at)>$2 AND outing_reconfirm(s.id,$1),
   'hasConflict',`+scheduleConflictSQL+`,'destinationStatus',s.destination_status,
   'location',CASE WHEN s.valid_event THEN s.location_name END,
   'eventId',s.chosen_event_id,'sessionId',s.destination_session_id,
   'startTime',CASE WHEN s.valid_event THEN s.start_time END,
   'lastEntryAt',CASE WHEN s.valid_event THEN s.last_entry_at END,
   'destination',CASE WHEN s.valid_event THEN jsonb_build_object('title',s.title,'imageUrl',s.banner_url,'startTime',s.start_time) END,
   'members',COALESCE(members.items,'[]'::jsonb),'confirmedCount',members.confirmed,
   'confirmedMembers',COALESCE(members.going,'[]'::jsonb),
   'proposalCount',s.eligible,'eligibleProposalCount',s.eligible,'historicalProposalCount',s.total,
   'proposals',proposals.previews,'myTicketState',s.ticket_state
  )) AS item
  FROM (SELECT * FROM ranked WHERE position>$6 AND position<=$6+$5) s
  LEFT JOIN LATERAL (
   SELECT jsonb_agg(jsonb_build_object('title',o.title,'imageUrl',o.banner_url,'startTime',o.start_time) ORDER BY o.position) previews
   FROM (
    SELECT e.title,e.banner_url,win.start_time,po.position FROM outing_plan_options po
    JOIN events e ON e.id=po.event_id AND e.status='published' AND btrim(e.title)<>''
    JOIN LATERAL event_night_sessions(e,s.outing_date) win ON win.session_id IS NOT DISTINCT FROM po.session_id
    WHERE po.plan_id=s.id AND outing_location_key(s.city)=outing_location_key(e.city)
     AND LEAST(win.end_time,win.last_entry_at)>$2
    ORDER BY po.position LIMIT 2
   ) o
  ) proposals ON s.stage='choosing'
  CROSS JOIN LATERAL (
   SELECT jsonb_agg(m.item ORDER BY m.joined_at,m.user_id) items,
    jsonb_agg(m.item ORDER BY m.joined_at,m.user_id) FILTER(WHERE m.answer='yes') going,
    count(*) FILTER(WHERE m.answer='yes') confirmed
   FROM (
    SELECT jsonb_build_object('userId',u.id,'username',u.username,'avatarUrl',COALESCE(u.avatar_url,''),'status','accepted') item,
     gm.joined_at,gm.user_id,a.answer
    FROM friend_group_members gm JOIN users u ON u.id=gm.user_id AND u.is_active
    JOIN outing_plan_members pm ON pm.plan_id=s.id AND pm.user_id=gm.user_id AND pm.status='accepted'
    LEFT JOIN outing_attendance a ON a.plan_id=s.id AND a.user_id=gm.user_id AND a.decision_round=s.decision_round
     AND a.responded_at>=gm.joined_at
    WHERE gm.group_id=s.group_id AND gm.status='accepted'
   ) m
  ) members
 ), alerts AS (
  SELECT p.id,p.group_id,p.chosen_event_id,p.destination_session_id,p.expires_at,
   CASE WHEN EXISTS(
     SELECT FROM orders o WHERE o.user_id=$1 AND o.event_id=p.chosen_event_id
      AND o.status IN ('pending','failed') AND NOT EXISTS(SELECT FROM checkout_closed_payments c WHERE c.order_id=o.id)
      AND (o.status='pending' OR o.stripe_payment_intent_id IS NOT NULL OR o.stripe_checkout_session_id IS NOT NULL
       OR EXISTS(SELECT FROM checkout_payment_attempts a WHERE a.order_id=o.id))
      AND (EXISTS(SELECT FROM outing_ticket_recipients tr WHERE tr.order_id=o.id AND tr.plan_id=p.id)
       OR (NOT EXISTS(SELECT FROM outing_ticket_recipients tr WHERE tr.order_id=o.id)
        AND (p.destination_session_id IS NULL OR EXISTS(
         SELECT FROM order_items i JOIN ticket_types tt ON tt.id=i.ticket_type_id
         WHERE i.order_id=o.id AND p.destination_session_id=ANY(tt.session_ids)))))
    ) THEN 'payment'
    WHEN p.closed_at IS NOT NULL AND p.expires_at>$2 AND EXISTS(
     SELECT FROM outing_admission(p.chosen_event_id,$1,p.destination_session_id) a WHERE a.usable
    ) THEN 'replaced'
    WHEN p.destination_invalid AND p.expires_at>$2 AND p.closed_at IS NULL AND EXISTS(
     SELECT FROM outing_admission(p.chosen_event_id,$1,p.destination_session_id) a WHERE a.usable OR a.entered OR a.offered OR a.uncertain
    ) THEN 'changed' END kind
  FROM outing_plans p
  JOIN friend_groups g ON g.id=p.group_id AND g.owner_id IS NOT NULL
  JOIN friend_group_members gm ON gm.group_id=p.group_id AND gm.user_id=$1 AND gm.status='accepted'
  JOIN outing_plan_members pm ON pm.plan_id=p.id AND pm.user_id=$1 AND pm.status='accepted'
  JOIN users viewer ON viewer.id=gm.user_id AND viewer.is_active
  WHERE p.chosen_event_id IS NOT NULL AND p.owner_id IS NOT NULL AND $6=0
   AND (p.expires_at>$2 OR EXISTS (SELECT FROM orders o WHERE o.user_id=$1 AND o.event_id=p.chosen_event_id AND o.status IN ('pending','failed')))
 )
 SELECT COALESCE((SELECT jsonb_agg(item ORDER BY position) FROM data),'[]'::jsonb),
  count(*)>$6+$5,min(next_transition),
  encode(sha256(convert_to(COALESCE(string_agg(concat_ws(':',id,revision,decision_round,stage,membership_id,
   ticket_state,answer,eligible,ends_at,last_entry_at,start_time),',' ORDER BY position),''),'UTF8')),'hex'),
  COALESCE((SELECT jsonb_agg(jsonb_build_object('groupId',group_id,'outingId',id,'eventId',chosen_event_id,
    'sessionId',destination_session_id,'kind',kind) ORDER BY expires_at,id)
    FROM (SELECT * FROM alerts WHERE kind IS NOT NULL ORDER BY expires_at,id LIMIT 24) a),'[]'::jsonb)
 FROM ranked`, actor, now, nil, nil, int64(friendsOutingPageSize), int64(offset)).Scan(&page.Items, &page.HasMore, &page.NextTransitionAt, &page.SnapshotVersion, &page.Alerts)
	return page, err
}

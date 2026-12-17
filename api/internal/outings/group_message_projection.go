package outings

import (
	"github.com/jackc/pgx/v5"
	"time"
)

// Reference pins also exist on messages from before history snapshots. Expose
// their canonical ID separately without serializing an empty historical round.
// Compute the private effect for the viewer. Stored message snapshots never
// contain member IDs or their answers. A later response dismisses the prompt.
const visibleOutingContext = `NULLIF(CASE WHEN msg.event_id IS NULL OR e.status IN ('published','cancelled')
 THEN msg.outing_context ELSE msg.outing_context - ARRAY['eventTitle','location','startTime','endTime','eventDate','eventCity',
 'previousStartTime','previousLocation','previousDate','previousCity','sessionId']::text[] END - 'referenceMessageId','{}'::jsonb)`

const viewerOutingContext = visibleOutingContext + ` ||
 CASE WHEN msg.outing_context->>'change' IN ('context','time','schedule','location') AND EXISTS (
 SELECT 1 FROM outing_attendance prior JOIN outing_plans current ON current.id=prior.plan_id
 WHERE prior.plan_id=msg.outing_id AND prior.user_id=member.user_id AND prior.responded_at>=member.joined_at
 AND prior.answer='yes' AND prior.decision_round=(msg.outing_context->>'decisionRound')::integer-1
 AND current.decision_round=prior.decision_round+1 AND NOT current.destination_invalid
 AND NOT EXISTS (SELECT 1 FROM outing_attendance a WHERE a.plan_id=current.id AND a.user_id=prior.user_id
   AND a.decision_round=current.decision_round AND a.responded_at>=member.joined_at))
 THEN '{"reconfirm":true}'::jsonb ELSE '{}'::jsonb END`

const groupMessageProjection = `SELECT msg.id::text,msg.request_id::text,msg.seq,COALESCE(msg.sender_id::text,'00000000-0000-4000-8000-000000000000'),COALESCE(u.username,''),COALESCE(u.avatar_url,''),msg.kind,msg.content,COALESCE(msg.event_id::text,''),COALESCE(msg.outing_id::text,''),msg.created_at,` + viewerOutingContext + `,COALESCE(reference.id::text,''),
 e.id::text,COALESCE(e.title,''),COALESCE(e.banner_url,''),COALESCE(e.location_name,''),COALESCE(e.city,''),e.start_time,e.end_time,COALESCE(e.status::text,''),e.program
 FROM friend_group_messages msg LEFT JOIN users u ON u.id=msg.sender_id LEFT JOIN events e ON e.id=msg.event_id AND e.status IN ('published','cancelled')
 JOIN friend_group_members member ON member.group_id=msg.group_id AND member.user_id=$2 AND member.status='accepted'
 LEFT JOIN LATERAL(SELECT original.id FROM friend_group_messages original WHERE original.group_id=msg.group_id AND original.outing_id=msg.outing_id AND original.event_id=msg.event_id AND original.seq>member.visible_after_seq
 ORDER BY (original.outing_context->>'referenceMessageId'=original.id::text) DESC NULLS LAST,original.seq LIMIT 1) reference ON TRUE
 WHERE msg.group_id=$1 AND msg.seq>member.visible_after_seq`

func scanGroupMessages(rows pgx.Rows) ([]groupMessage, error) {
	defer rows.Close()
	result := []groupMessage{}
	for rows.Next() {
		var m groupMessage
		var event sharedEvent
		var eventID *string
		var start, end *time.Time
		if err := rows.Scan(&m.ID, &m.RequestID, &m.Seq, &m.SenderID, &m.Username, &m.AvatarURL, &m.Kind, &m.Content, &m.EventID, &m.OutingID, &m.CreatedAt, &m.OutingContext, &m.ReferenceMessageID,
			&eventID, &event.Title, &event.ImageURL, &event.Location, &event.City, &start, &end, &event.Status, &event.Program); err != nil {
			return nil, err
		}
		if eventID != nil && start != nil && end != nil {
			event.ID, event.StartTime, event.EndTime = *eventID, *start, *end
			m.Event = &event
		}
		result = append(result, m)
	}
	return result, rows.Err()
}

package outings

import (
	"context"
	"github.com/jackc/pgx/v5/pgtype"
)

// Permanent-group snapshots use batch projections. Query count does not grow
// with the eight members or eight proposals, and no QR/order rows are returned.
func loadPermanentPlanDetails(ctx context.Context, q queryer, id, actor pgtype.UUID, p *plan) error {
	if p.ChosenEventID != "" {
		var gifts bool
		var paymentID pgtype.UUID
		var session *string
		var attempted bool
		err := q.QueryRow(ctx, `SELECT e.status='published' AND NOT p.destination_invalid AND NOT e.ticket_transfers_locked AND e.external_ticket_url IS NULL
 AND EXISTS(SELECT 1 FROM ticket_types tt WHERE tt.event_id=e.id AND
    ((p.destination_session_id IS NULL AND tt.session_ids IS NULL) OR p.destination_session_id=ANY(tt.session_ids)) AND ticket_transfer_deadline(e.id,tt.id)>CURRENT_TIMESTAMP),
 COALESCE((SELECT o.id::text FROM orders o WHERE o.user_id=$2 AND o.event_id=e.id AND o.status IN ('completed','refunded')
  AND (p.destination_session_id IS NULL OR EXISTS (SELECT 1 FROM order_items i JOIN ticket_types tt ON tt.id=i.ticket_type_id
    WHERE i.order_id=o.id AND p.destination_session_id=ANY(tt.session_ids)))
  ORDER BY o.created_at DESC,o.id LIMIT 1),''),
 (SELECT `+viewerOutingContext+` FROM friend_group_messages msg
    JOIN friend_group_members member ON member.group_id=msg.group_id AND member.user_id=$2 AND member.status='accepted'
    WHERE msg.group_id=p.group_id AND msg.outing_id=p.id AND msg.seq>member.visible_after_seq
    AND msg.outing_context->>'source'='organizer' AND msg.outing_context->>'decisionRound'=p.decision_round::text
    ORDER BY msg.seq DESC LIMIT 1),
   payment.id,payment.stripe_checkout_session_id,COALESCE(payment.attempted,FALSE) FROM events e JOIN outing_plans p ON p.id=$3 AND p.chosen_event_id=e.id LEFT JOIN LATERAL(
    SELECT o.id,o.stripe_checkout_session_id,EXISTS(SELECT 1 FROM checkout_payment_attempts attempt WHERE attempt.order_id=o.id) attempted FROM orders o
    WHERE o.user_id=$2 AND o.event_id=e.id AND o.status IN ('pending','failed') AND NOT EXISTS(SELECT 1 FROM checkout_closed_payments c WHERE c.order_id=o.id)
    AND (p.destination_session_id IS NULL OR EXISTS(SELECT 1 FROM order_items i JOIN ticket_types tt ON tt.id=i.ticket_type_id
      WHERE i.order_id=o.id AND p.destination_session_id=ANY(tt.session_ids)))
    AND (o.status='pending' OR o.stripe_payment_intent_id IS NOT NULL OR o.stripe_checkout_session_id IS NOT NULL)
    ORDER BY o.created_at DESC LIMIT 1) payment ON TRUE WHERE e.id=$1::uuid`, p.ChosenEventID, actor, id).Scan(&gifts, &p.MyOrderID, &p.DestinationChange, &paymentID, &session, &attempted)
		if err != nil {
			return err
		}
		p.GiftPurchasesAvailable = &gifts
		if paymentID.Valid {
			payment := &pendingPlanPayment{OrderID: sid(paymentID)}
			if session != nil {
				payment.SessionID = *session
			}
			if attempted {
				p.MyPendingPayment = payment
			} else {
				p.MyCheckoutReservation = payment
			}
		}
	}
	rows, err := q.Query(ctx, `SELECT m.user_id::text,COALESCE(u.avatar_url,'')
  FROM outing_plan_members m JOIN users u ON u.id=m.user_id WHERE m.plan_id=$1`, id)
	if err != nil {
		return err
	}
	for rows.Next() {
		var uid, avatar string
		if err = rows.Scan(&uid, &avatar); err != nil {
			break
		}
		for i := range p.Members {
			if p.Members[i].UserID == uid {
				p.Members[i].AvatarURL = avatar
			}
		}
	}
	rows.Close()
	if err != nil {
		return err
	}
	if rows.Err() != nil {
		return rows.Err()
	}
	rows, err = q.Query(ctx, `SELECT e.id::text,CASE WHEN e.status IN ('published','cancelled') THEN COALESCE(e.banner_url,'') ELSE '' END,tt.price_ron::float8,
  (tt.bani+CASE WHEN tt.bani=0 OR e.organizer_absorbs_service_fee THEN 0 ELSE
    (tt.bani*COALESCE(c.rate_bps,s.rate_bps)+9999)/10000+COALESCE(c.per_order_bani,c.per_ticket_bani,s.per_order_bani,s.per_ticket_bani) END)::float8/100
  FROM outing_plan_options option JOIN events e ON e.id=option.event_id CROSS JOIN platform_commission_settings s
  LEFT JOIN effective_organizer_commissions c ON c.organizer_id=e.organizer_id
  LEFT JOIN LATERAL(SELECT price_ron,round(price_ron*100)::bigint bani FROM ticket_types WHERE event_id=e.id AND access_policy IS NULL AND e.status='published' AND ((option.session_id IS NULL AND session_ids IS NULL) OR option.session_id=ANY(session_ids)) AND capacity>tickets_sold AND end_sales>CURRENT_TIMESTAMP ORDER BY (start_sales<=CURRENT_TIMESTAMP) DESC,price_ron LIMIT 1) tt ON TRUE
  WHERE option.plan_id=$1`, id)
	if err != nil {
		return err
	}
	for rows.Next() {
		var event, uri string
		var base, total *float64
		if err = rows.Scan(&event, &uri, &base, &total); err != nil {
			break
		}
		for i := range p.Options {
			if p.Options[i].EventID == event {
				p.Options[i].ImageURL = uri
				p.Options[i].PriceRon = base
				p.Options[i].TotalPriceRon = total
				p.Options[i].Reactions = []planReaction{}
			}
		}
	}
	rows.Close()
	if err != nil {
		return err
	}
	if rows.Err() != nil {
		return rows.Err()
	}
	rows, err = q.Query(ctx, `SELECT a.event_id::text,a.user_id::text,a.answer FROM outing_plan_reactions a JOIN outing_plan_members m USING(plan_id,user_id) JOIN users u ON u.id=m.user_id AND u.is_active WHERE a.plan_id=$1 AND m.status='accepted' ORDER BY a.user_id`, id)
	if err != nil {
		return err
	}
	for rows.Next() {
		var event string
		var reaction planReaction
		if err = rows.Scan(&event, &reaction.UserID, &reaction.Answer); err != nil {
			break
		}
		for i := range p.Options {
			if p.Options[i].EventID == event {
				p.Options[i].Reactions = append(p.Options[i].Reactions, reaction)
			}
		}
	}
	rows.Close()
	if err != nil {
		return err
	}
	if rows.Err() != nil {
		return rows.Err()
	}
	rows, err = q.Query(ctx, `SELECT d.event_id::text,CASE WHEN e.status IN ('published','cancelled') THEN e.title ELSE '' END,d.reopened_at,
  COALESCE(d.session_id::text,''), (a.usable OR a.entered) AND (d.session_id IS NOT NULL OR e.program IS NULL OR e.program->>'mode'='single'),d.round,COALESCE(d.outing_date::text,'')
  FROM outing_plan_decisions d JOIN events e ON e.id=d.event_id JOIN outing_plans p ON p.id=d.plan_id
 JOIN friend_group_members member ON member.group_id=p.group_id AND member.user_id=$2 AND member.status='accepted' AND member.joined_at<=d.chosen_at
  CROSS JOIN LATERAL outing_admission(d.event_id,$2,d.session_id) a
  WHERE d.plan_id=$1 AND d.reopened_at IS NOT NULL ORDER BY d.round DESC`, id, actor)
	if err != nil {
		return err
	}
	for rows.Next() {
		var prior previousPlanEvent
		if err = rows.Scan(&prior.EventID, &prior.Title, &prior.ChangedAt, &prior.SessionID, &prior.HasTicket, &prior.DecisionRound, &prior.OutingDate); err != nil {
			break
		}
		p.PreviousEvents = append(p.PreviousEvents, prior)
		// Older clients use the viewer-only aggregate, newer clients select the
		// matching event and session before displaying a wallet shortcut.
		if prior.HasTicket {
			for i := range p.Members {
				if p.Members[i].UserID == sid(actor) {
					p.Members[i].HasPreviousTicket = true
				}
			}
		}
	}
	rows.Close()
	if err != nil {
		return err
	}
	return rows.Err()
}

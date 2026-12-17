package payments

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"net/http"
	"pulse-api/internal/common"
	"pulse-api/internal/router"
	"sort"
)

// This is a snapshot of an explicit checkout choice, never a group payment pot.
type OutingRecipientsRequest struct {
	MembershipID   string                  `json:"membershipId,omitempty"`
	SessionID      string                  `json:"sessionId,omitempty"`
	SelfExtra      *selfTicketConfirmation `json:"selfExtra,omitempty"`
	PlanID         string                  `json:"planId,omitempty"`
	DecisionRound  int                     `json:"decisionRound"`
	RecipientIDs   []string                `json:"recipientIds"`
	ExtraConfirmed bool                    `json:"extraConfirmed,omitempty"`
}

// ExtraConfirmed remains decodable for retries from older clients. It has no
// authority over the purchase, even if a single recipient has been selected.
type selfTicketConfirmation struct {
	AccessVersion string `json:"accessVersion"`
	TicketTypeID  string `json:"ticketTypeId"`
}
type outingPurchaseKey struct{}

type checkoutSelectionError struct {
	cause   *checkoutRequestError
	reason  string
	orderID string
}

func (e *checkoutSelectionError) Error() string { return e.cause.Error() }
func (e *checkoutSelectionError) Unwrap() error { return e.cause }

func recipientConflict(reason ...string) error {
	cause := &checkoutRequestError{http.StatusConflict, "OUTING_RECIPIENTS_CHANGED"}
	if len(reason) == 0 {
		return cause
	}
	return &checkoutSelectionError{cause: cause, reason: reason[0]}
}

// Keep the existing public error code for older clients. The bounded reason
// distinguishes recovery actions without exposing another member's order.
func respondCheckoutRequestError(w http.ResponseWriter, err error) bool {
	var known *checkoutRequestError
	if !errors.As(err, &known) {
		return false
	}
	if known.status == http.StatusTooManyRequests {
		w.Header().Set("Retry-After", "300")
	}
	var selection *checkoutSelectionError
	if errors.As(err, &selection) {
		payload := map[string]string{"error": known.message, "reason": selection.reason}
		if selection.orderID != "" {
			payload["orderId"] = selection.orderID
		}
		router.RespondWithJSON(w, known.status, payload)
	} else {
		router.RespondWithError(w, known.status, known.message)
	}
	return true
}

func pendingRecipientConflict(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, event, buyer pgtype.UUID, recipient string, sessions ...pgtype.UUID) error {
	err := recipientConflict("pending_access").(*checkoutSelectionError)
	// Only the purchaser can receive an order reference. A friend learns only
	// that admission is pending, never the buyer's identity or payment details.
	var order string
	var session pgtype.UUID
	if len(sessions) > 0 {
		session = sessions[0]
	}
	queryErr := q.QueryRow(ctx, `SELECT order_id::text FROM outing_pending_admission($1,$2::uuid,$3)
 WHERE purchaser=$4 LIMIT 1`, event, recipient, session, buyer).Scan(&order)
	if queryErr != nil && !errors.Is(queryErr, pgx.ErrNoRows) {
		return queryErr
	}
	if order != "" {
		err.reason = "existing_payment"
		err.orderID = order
	}
	return err
}

// Group mutations acquire the same parent lock before touching outings. Take
// it before inventory/event locks so leaving or changing a destination cannot
// race a purchase snapshot, and so event->group / group->event cannot deadlock.
func lockPurchaseGroup(ctx context.Context, tx pgx.Tx, buyer pgtype.UUID) error {
	selection, _ := ctx.Value(outingPurchaseKey{}).(*OutingRecipientsRequest)
	if selection == nil || selection.PlanID == "" {
		return nil
	}
	var planID pgtype.UUID
	if planID.Scan(selection.PlanID) != nil || !planID.Valid || !buyer.Valid {
		return recipientConflict()
	}
	var groupID pgtype.UUID
	err := tx.QueryRow(ctx, `SELECT g.id FROM outing_plans p JOIN friend_groups g ON g.id=p.group_id
 JOIN friend_group_members m ON m.group_id=g.id AND m.user_id=$2 AND m.status='accepted'
 WHERE p.id=$1 AND ($3::text='' OR m.membership_id::text=$3) FOR SHARE OF g,m`, planID, buyer, selection.MembershipID).Scan(&groupID)
	if err == pgx.ErrNoRows {
		return recipientConflict("review_recipients")
	}
	return err
}

// Event is locked by the caller before these locks. Normal self purchases take
// the same per-event account locks, closing the self-versus-gift race without
// globally prohibiting legitimate multi-ticket purchases.
func lockCheckoutRecipients(ctx context.Context, tx pgx.Tx, event, buyer pgtype.UUID, count int32, requested map[string]int32) ([]string, error) {
	selection, _ := ctx.Value(outingPurchaseKey{}).(*OutingRecipientsRequest)
	ids := []string{}
	var session pgtype.UUID
	var admissionSessions []pgtype.UUID
	var tierID string
	// A single named selection corresponds to exactly one offer. The server
	// derives the session from the saved plan and checks any explicit scope.
	if selection != nil {
		if len(requested) != 1 {
			return nil, recipientConflict()
		}
		for id := range requested {
			tierID = id
		}
		if selection.SessionID != "" && (session.Scan(selection.SessionID) != nil || !session.Valid) {
			return nil, recipientConflict("outing_changed")
		}
		if !buyer.Valid || len(selection.RecipientIDs) < 1 || len(selection.RecipientIDs) > 8 || int32(len(selection.RecipientIDs)) != count {
			return nil, recipientConflict()
		}
		var activeBuyer bool
		if err := tx.QueryRow(ctx, `SELECT is_active FROM users WHERE id=$1`, buyer).Scan(&activeBuyer); err != nil {
			if err == pgx.ErrNoRows {
				return nil, recipientConflict()
			}
			return nil, err
		}
		if !activeBuyer {
			return nil, recipientConflict()
		}
		seen := map[string]bool{}
		for _, raw := range selection.RecipientIDs {
			var id pgtype.UUID
			if id.Scan(raw) != nil || !id.Valid || id.Bytes == [16]byte{} {
				return nil, recipientConflict()
			}
			s := common.UUIDToString(id)
			if seen[s] {
				return nil, recipientConflict()
			}
			seen[s] = true
			ids = append(ids, s)
		}
		if selection.PlanID != "" {
			var planID pgtype.UUID
			if planID.Scan(selection.PlanID) != nil || !planID.Valid || planID.Bytes == [16]byte{} || selection.DecisionRound < 1 {
				return nil, recipientConflict()
			}
			var valid bool
			// FOR SHARE prevents reopening the destination while its purchase snapshot
			// is committed. Later fulfillment always uses the saved event/round.
			err := tx.QueryRow(ctx, `SELECT COALESCE(p.chosen_event_id=$2 AND p.decision_round=$3 AND p.expires_at>CURRENT_TIMESTAMP
    AND NOT p.destination_invalid AND p.destination_session_id IS NOT DISTINCT FROM $5::uuid
    AND (p.destination_session_id IS NULL OR EXISTS(
      SELECT 1 FROM events e CROSS JOIN LATERAL event_night_sessions(e,p.outing_date) s
      WHERE e.id=$2 AND s.session_id=p.destination_session_id AND LEAST(s.end_time,s.last_entry_at)>CURRENT_TIMESTAMP)),false)
    FROM outing_plans p JOIN outing_plan_members m ON m.plan_id=p.id AND m.user_id=$4 AND m.status='accepted'
    JOIN friend_group_members membership ON membership.group_id=p.group_id AND membership.user_id=$4 AND membership.status='accepted'
    JOIN users buyer ON buyer.id=m.user_id AND buyer.is_active
    WHERE p.id=$1::uuid FOR SHARE OF p`, selection.PlanID, event, selection.DecisionRound, buyer, session).Scan(&valid)
			if err == pgx.ErrNoRows || err == nil && !valid {
				return nil, recipientConflict("outing_changed")
			}
			if err != nil {
				return nil, err
			}
		} else if selection.DecisionRound != 0 {
			return nil, recipientConflict()
		}
	}
	locks := append([]string{}, ids...)
	if buyer.Valid {
		locks = append(locks, common.UUIDToString(buyer))
	}
	sort.Strings(locks)
	previous := ""
	for _, id := range locks {
		if id == previous {
			continue
		}
		previous = id
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, "outing-admission:"+common.UUIDToString(event)+":"+id); err != nil {
			return nil, err
		}
	}
	// The same physical ticket can cover more than one session, but remains a
	// single credential. For generic purchases check all included tiers.
	for raw := range requested {
		var tier pgtype.UUID
		if tier.Scan(raw) != nil || !tier.Valid {
			return nil, &checkoutRequestError{http.StatusBadRequest, "INVALID_TICKET_TYPE"}
		}
		var scoped bool
		var transferable bool
		var sessions []pgtype.UUID
		err := tx.QueryRow(ctx, `SELECT tt.session_ids,
    tt.session_ids IS NULL AND $3::uuid IS NULL AND COALESCE(e.program->>'mode','single')='single' OR
    EXISTS(SELECT 1 FROM event_night_sessions(e) s WHERE s.session_id=ANY(tt.session_ids)
      AND ($3::uuid IS NULL OR $3=s.session_id) AND LEAST(s.end_time,s.last_entry_at)>CURRENT_TIMESTAMP),
    NOT e.ticket_transfers_locked AND ticket_transfer_deadline(e.id,tt.id)>CURRENT_TIMESTAMP
    FROM ticket_types tt JOIN events e ON e.id=tt.event_id WHERE e.id=$1 AND tt.id=$2`, event, tier, session).Scan(&sessions, &scoped, &transferable)
		if errors.Is(err, pgx.ErrNoRows) && selection == nil {
			continue
		} // Preserve normal tier lookup errors.
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, recipientConflict("review_recipients")
		}
		if err != nil {
			return nil, err
		}
		if !scoped {
			return nil, recipientConflict("outing_changed")
		}
		if selection == nil {
			if !buyer.Valid {
				continue
			}
			if len(sessions) == 0 {
				sessions = []pgtype.UUID{{}}
			}
			for _, target := range sessions {
				var held bool
				err = tx.QueryRow(ctx, `SELECT a.offered OR EXISTS(SELECT 1 FROM outing_pending_admission($1,$2,$3) WHERE named OR attempted)
        FROM outing_admission($1,$2,$3) a`, event, buyer, target).Scan(&held)
				if err != nil {
					return nil, err
				}
				if held {
					return nil, pendingRecipientConflict(ctx, tx, event, buyer, common.UUIDToString(buyer), target)
				}
			}
			continue
		}
		if len(sessions) > 0 && !session.Valid {
			if selection.PlanID != "" {
				return nil, recipientConflict("outing_changed")
			}
			if len(sessions) == 1 {
				session = sessions[0]
			}
		}
		// The chosen night scopes the outing, but a named pass reserves every
		// session it covers. Keep the NULL scope for single-night editions.
		admissionSessions = sessions
		if len(admissionSessions) == 0 {
			admissionSessions = []pgtype.UUID{{}}
		}
		for _, id := range ids {
			if id != common.UUIDToString(buyer) && !transferable {
				return nil, &checkoutRequestError{http.StatusConflict, "TICKET_GIFT_WINDOW_CLOSED"}
			}
		}
	}
	if selection == nil {
		return ids, nil
	}
	for _, id := range ids {
		var memberAllowed, hasAdmission, uncertain, held, otherAdmission bool
		var heldSession pgtype.UUID
		var version string
		err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM users u WHERE u.id=$2::uuid AND u.is_active AND (
    CASE WHEN NULLIF($1::text,'') IS NOT NULL THEN EXISTS(SELECT 1 FROM outing_plans p
      JOIN outing_plan_members pm ON pm.plan_id=p.id AND pm.user_id=u.id AND pm.status='accepted'
      JOIN friend_group_members gm ON gm.group_id=p.group_id AND gm.user_id=u.id AND gm.status='accepted'
      WHERE p.id=NULLIF($1::text,'')::uuid)
    ELSE u.id=$4::uuid OR EXISTS(SELECT 1 FROM friendships f WHERE f.status='accepted' AND
      ((f.user_id=$4::uuid AND f.friend_id=u.id) OR (f.friend_id=$4::uuid AND f.user_id=u.id))) END)),
    bool_or(a.usable OR a.entered), bool_or(a.uncertain), bool_or(a.reserved OR a.offered),
    (array_agg(s.id ORDER BY a.reserved DESC, a.offered DESC, s.id))[1],
    bool_or((a.usable OR a.entered) AND s.id IS DISTINCT FROM $5::uuid),
    COALESCE(max(a.access_version) FILTER (WHERE s.id IS NOT DISTINCT FROM $5::uuid),'')
    FROM unnest($6::uuid[]) s(id)
    CROSS JOIN LATERAL outing_admission($3,$2::uuid,s.id) a`, selection.PlanID, id, event, buyer, session, admissionSessions).
			Scan(&memberAllowed, &hasAdmission, &uncertain, &held, &heldSession, &otherAdmission, &version)
		if err != nil {
			return nil, err
		}
		if !memberAllowed {
			return nil, recipientConflict("review_recipients")
		}
		if held {
			return nil, pendingRecipientConflict(ctx, tx, event, buyer, id, heldSession)
		}
		if uncertain {
			return nil, recipientConflict("access_unknown")
		}
		extra := selection.SelfExtra
		if extra != nil {
			// Paid individual supplement only. The reviewed total, fees and any
			// promo are rechecked by reserveOrder before inventory is changed.
			if selection.PlanID != "" || len(ids) != 1 || id != common.UUIDToString(buyer) || !hasAdmission || otherAdmission ||
				extra.TicketTypeID != tierID || version == "" || extra.AccessVersion != version {
				return nil, recipientConflict("review_recipients")
			}
		} else if hasAdmission {
			return nil, recipientConflict("already_has_access")
		}
	}
	return ids, nil
}

func saveCheckoutRecipients(ctx context.Context, tx pgx.Tx, order, event pgtype.UUID, ids []string) error {
	selection, _ := ctx.Value(outingPurchaseKey{}).(*OutingRecipientsRequest)
	if selection == nil {
		return nil
	}
	for i, id := range ids {
		if _, err := tx.Exec(ctx, `INSERT INTO outing_ticket_recipients(order_id,ordinal,plan_id,decision_round,event_id,recipient_id,recipient_name)
	   SELECT $1,$2,NULLIF($3::text,'')::uuid,$4,$5,u.id,u.username FROM users u WHERE u.id=$6::uuid`, order, i, selection.PlanID, selection.DecisionRound, event, id); err != nil {
			return err
		}
	}
	return nil
}

// Called under the existing paid-order row lock, inside ticket issuance. Retry
// webhooks cannot duplicate tickets, offers or the existing notification outbox.
func bindCheckoutRecipient(ctx context.Context, tx pgx.Tx, order, ticket, buyer pgtype.UUID, ordinal int) error {
	var recipient pgtype.UUID
	err := tx.QueryRow(ctx, `UPDATE outing_ticket_recipients SET ticket_id=$3 WHERE order_id=$1 AND ordinal=$2 RETURNING recipient_id`, order, ordinal, ticket).Scan(&recipient)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	if !recipient.Valid || recipient == buyer {
		return nil
	}
	_, err = tx.Exec(ctx, `INSERT INTO ticket_transfers(ticket_id,sender_id,recipient_id,recipient_email,request_id,expires_at)
   SELECT $1,$2,u.id,lower(u.email),gen_random_uuid(),ticket_transfer_deadline(e.id,t.ticket_type_id) FROM users u,orders o JOIN events e ON e.id=o.event_id JOIN tickets t ON t.id=$1 AND t.order_id=o.id
   WHERE u.id=$3 AND o.id=$4`, ticket, buyer, recipient, order)
	return err
}

func closeCheckoutPayment(ctx context.Context, tx pgx.Tx, order pgtype.UUID) error {
	_, err := tx.Exec(ctx, `INSERT INTO checkout_closed_payments(order_id) VALUES($1) ON CONFLICT DO NOTHING`, order)
	return err
}

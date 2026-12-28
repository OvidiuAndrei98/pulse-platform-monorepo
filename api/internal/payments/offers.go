package payments

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	db "pulse-api/db/generated"
	"pulse-api/internal/offers"
	"pulse-api/internal/router"
)

type offerContextKey struct{}

func offerSelection(ctx context.Context, tier pgtype.UUID) CheckoutItemRequest {
	items, _ := ctx.Value(offerContextKey{}).([]CheckoutItemRequest)
	var selected CheckoutItemRequest
	for _, item := range items {
		var id pgtype.UUID
		if id.Scan(item.TicketTypeID) != nil || id != tier {
			continue
		}
		selected.GroupCount += item.GroupCount
		if item.UnlockToken != "" {
			selected.UnlockToken = item.UnlockToken
		}
	}
	return selected
}

func buyerScope(id pgtype.UUID) string {
	if id.Valid {
		return id.String()
	}
	return "guest"
}

// Each guest session receives its own short-lived bearer. Signed-in sessions
// must also match the account. Rotating or removing a code invalidates grants.
func (h *CheckoutHandler) unlockKey(event, tier, generation pgtype.UUID) []byte {
	return h.abuse.SubjectDigest("ticket_offer_grant", event.String()+":"+tier.String()+":"+generation.String())
}

func (h *CheckoutHandler) HandleUnlockTicket(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	if h.abuse == nil {
		router.RespondWithError(w, 503, "TICKET_OFFERS_UNAVAILABLE")
		return
	}
	event, ok := pathUUID(w, r, "id", "INVALID_EVENT")
	if !ok {
		return
	}
	user := optionalUserID(r.Context())
	actor := buyerScope(user)
	if !user.Valid {
		actor = h.abuse.ClientIP(r)
	}
	if !h.abuse.Enforce(r.Context(), w, "ticket_unlock_event", actor+":"+event.String(), 6, 10*time.Minute) {
		return
	}
	var body struct {
		Code string `json:"code"`
	}
	if !router.DecodeJSON(w, r, &body, 512) {
		return
	}
	deny := func() { router.RespondWithError(w, 403, "TICKET_CODE_UNAVAILABLE") }
	digest := offers.CodeDigest(h.abuse, event, body.Code)
	if len(digest) == 0 {
		deny()
		return
	}
	var ticket json.RawMessage
	var tier, generation pgtype.UUID
	var expires time.Time
	err := h.db.QueryRow(r.Context(), `SELECT tt.id,c.generation,
	  LEAST(clock_timestamp()+interval '15 minutes',tt.end_sales,e.end_time,(tt.access_policy->>'endsAt')::timestamptz),
	  jsonb_strip_nulls(jsonb_build_object('id',tt.id,'name',tt.name,'description',tt.description,'priceRon',tt.price_ron,
	    'capacity',tt.capacity,'ticketsSold',tt.tickets_sold,'startSales',tt.start_sales,'endSales',tt.end_sales,
	    'sessionIds',tt.session_ids,'groupOffer',tt.group_offer,'groupCount',ticket_groups_reserved(tt.id),'accessPolicy',tt.access_policy))
	  FROM ticket_offer_codes c JOIN ticket_types tt ON tt.id=c.ticket_type_id AND tt.event_id=c.event_id
	  JOIN events e ON e.id=c.event_id
	  WHERE c.event_id=$1 AND c.code_digest=$2 AND e.status='published' AND e.end_time>clock_timestamp()
	    AND e.external_ticket_url IS NULL AND tt.end_sales>clock_timestamp()
	    AND (tt.access_policy->>'startsAt')::timestamptz<=clock_timestamp()
	    AND (tt.access_policy->>'endsAt')::timestamptz>clock_timestamp()
	    AND tt.tickets_sold<LEAST(tt.capacity,(tt.access_policy->>'limit')::int)`, event, digest).
		Scan(&tier, &generation, &expires, &ticket)
	if errors.Is(err, pgx.ErrNoRows) {
		deny()
		return
	}
	if err != nil {
		router.RespondWithError(w, 503, "TICKET_OFFERS_UNAVAILABLE")
		return
	}
	claims := jwt.RegisteredClaims{ID: rand.Text(), Subject: buyerScope(user), ExpiresAt: jwt.NewNumericDate(expires)}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(h.unlockKey(event, tier, generation))
	if err != nil {
		router.RespondWithError(w, 503, "TICKET_OFFERS_UNAVAILABLE")
		return
	}
	router.RespondWithJSON(w, 200, map[string]any{"ticket": ticket, "unlockToken": token, "expiresAt": claims.ExpiresAt.Time})
}

func offerConflict() error { return &checkoutRequestError{409, "TICKET_OFFER_UNAVAILABLE"} }

// Called only after locking the tier. This check is shared by paid, free and
// named-recipient reservations. The unlock endpoint never modifies inventory.
func (h *CheckoutHandler) quoteOffer(ctx context.Context, tx pgx.Tx, tier db.TicketTypes, user pgtype.UUID, quantity int32, promo bool) (checkoutItem, error) {
	item := checkoutItem{ticketType: tier, quantity: quantity, unitPrice: tier.PriceRon}
	selected := offerSelection(ctx, tier.ID)
	if len(tier.AccessPolicy) == 0 && len(tier.GroupOffer) == 0 && selected.GroupCount == 0 && selected.UnlockToken == "" {
		return item, nil
	}
	terms, err := offers.Decode(tier.GroupOffer, tier.AccessPolicy)
	if err != nil {
		return item, offerConflict()
	}
	var now time.Time
	var reserved int32
	var generation pgtype.UUID
	err = tx.QueryRow(ctx, `SELECT clock_timestamp(),ticket_groups_reserved($1),
	  (SELECT generation FROM ticket_offer_codes WHERE ticket_type_id=$1 AND event_id=$2)`, tier.ID, tier.EventID).
		Scan(&now, &reserved, &generation)
	if err != nil {
		return item, err
	}
	if p := terms.AccessPolicy; p != nil {
		if !p.Open(now) || quantity > p.PerOrder || int64(tier.TicketsSold)+int64(quantity) > int64(p.Limit) || !generation.Valid || h.abuse == nil {
			return item, offerConflict()
		}
		claims := &jwt.RegisteredClaims{}
		_, err = jwt.ParseWithClaims(selected.UnlockToken, claims, func(*jwt.Token) (any, error) {
			return h.unlockKey(tier.EventID, tier.ID, generation), nil
		}, jwt.WithValidMethods([]string{"HS256"}), jwt.WithExpirationRequired(), jwt.WithSubject(buyerScope(user)), jwt.WithTimeFunc(func() time.Time { return now }))
		if err != nil || claims.ExpiresAt == nil {
			return item, offerConflict()
		}
		item.grantExpiry = claims.ExpiresAt.Time
	} else if selected.UnlockToken != "" {
		return item, offerConflict()
	}
	if selected.GroupCount != 0 {
		if promo {
			return item, &checkoutRequestError{409, "GROUP_PROMO_CONFLICT"}
		}
		g := terms.GroupOffer
		if g == nil || !g.Open(now) || int64(selected.GroupCount)+int64(reserved) > int64(g.Limit) {
			return item, offerConflict()
		}
		var valid bool
		item.amounts, valid = g.Amounts(tier.PriceRon, quantity, selected.GroupCount)
		if !valid {
			return item, offerConflict()
		}
		item.groups = selected.GroupCount
	} else if terms.GroupOffer != nil && !terms.GroupOffer.IndividualSales {
		return item, offerConflict()
	}
	item.terms = &terms
	return item, nil
}

func (item checkoutItem) save(ctx context.Context, q *db.Queries, tx pgx.Tx, order pgtype.UUID) error {
	if err := q.CreateOrderItem(ctx, db.CreateOrderItemParams{OrderID: order, TicketTypeID: item.ticketType.ID, Quantity: item.quantity, UnitPriceRon: item.unitPrice}); err != nil {
		return err
	}
	if item.terms == nil {
		return nil
	}
	_, err := tx.Exec(ctx, `UPDATE order_items SET group_count=$3,offer_terms=$4,unit_amounts_bani=$5
	    WHERE order_id=$1 AND ticket_type_id=$2`, order, item.ticketType.ID, item.groups, item.terms, item.amounts)
	return err
}

// A late payment that lost its reservation must reacquire all limits, along
// with the base inventory, or follow the existing refund-review path.
func restoreOffer(ctx context.Context, tx pgx.Tx, item db.OrderItems) (bool, error) {
	// RestoreReleasedTicketReservation already holds the tier lock.
	var ok bool
	err := tx.QueryRow(ctx, `SELECT (access_policy IS NULL OR tickets_sold <= (access_policy->>'limit')::int)
	  AND ($2::int=0 OR group_offer IS NOT NULL AND ticket_groups_reserved(id)+$2::int <= (group_offer->>'limit')::int)
	  FROM ticket_types WHERE id=$1`, item.TicketTypeID, item.GroupCount).Scan(&ok)
	return ok, err
}

type priceLine struct {
	amount   int64
	quantity int32
}

func (item checkoutItem) lines() []priceLine {
	if len(item.amounts) == 0 {
		return []priceLine{{int64(item.unitPrice) * 100, item.quantity}}
	}
	var lines []priceLine
	for _, amount := range item.amounts {
		if len(lines) > 0 && lines[len(lines)-1].amount == amount {
			lines[len(lines)-1].quantity++
			continue
		}
		lines = append(lines, priceLine{amount, 1})
	}
	return lines
}

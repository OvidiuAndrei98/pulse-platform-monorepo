package payments

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stripe/stripe-go/v87"
	db "pulse-api/db/generated"
	"pulse-api/internal/abuse"
	"pulse-api/internal/auth"
	"pulse-api/internal/offers"
)

func TestCommercialOfferAllocation(t *testing.T) {
	group := offers.Group{Size: 3, TotalPriceRon: 100, IndividualSales: true, Limits: offers.Limits{PerOrder: 2}}
	amounts, ok := group.Amounts(50, 7, 2)
	if !ok || !slices.Equal(amounts, []int64{3334, 3333, 3333, 3334, 3333, 3333, 5000}) {
		t.Fatalf("allocation %v", amounts)
	}
	group.TotalPriceRon = 0
	group.DiscountPercent = 20
	if group.PriceBani(100) != 24000 {
		t.Fatal("percentage price")
	}
	if _, ok := group.Amounts(100, 5, 2); ok {
		t.Fatal("not enough units")
	}
	group.IndividualSales = false
	if _, ok := group.Amounts(100, 7, 2); ok {
		t.Fatal("individuals disabled")
	}
}

func TestCommercialOfferReservation(t *testing.T) {
	dsn := os.Getenv("TICKET_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires migrated local spottr_ticket_test")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || cfg.ConnConfig.Database != "spottr_ticket_test" {
		t.Fatal("refusing non-isolated database")
	}
	ctx := context.Background()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	f := seedFreeBookingFixture(t, pool)
	protection, err := abuse.NewProtection(pool, []byte(rand.Text()+rand.Text()), "")
	if err != nil {
		t.Fatal(err)
	}
	h := &CheckoutHandler{db: pool, queries: db.New(pool), abuse: protection}
	now := time.Now()
	limits := offers.Limits{StartsAt: now.Add(-time.Hour), EndsAt: now.Add(time.Hour), PerOrder: 1, Limit: 1}
	access := limits
	access.Limit, access.PerOrder = 7, 7
	var code string
	save := func() {
		t.Helper()
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		code = rand.Text()
		if _, err = tx.Exec(ctx, "UPDATE ticket_types SET price_ron=100,capacity=7 WHERE id=$1", f.paidTicketID); err != nil {
			t.Fatal(err)
		}
		err = offers.Save(ctx, tx, protection, f.eventID, f.paidTicketID, offers.Input{Terms: offers.Terms{
			GroupOffer:   &offers.Group{Size: 4, TotalPriceRon: 320, IndividualSales: true, Limits: limits},
			AccessPolicy: &access}, AccessCode: code})
		if err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	}
	save()
	public, err := h.queries.GetEventByID(ctx, db.GetEventByIDParams{ID: f.eventID})
	catalog, _ := json.Marshal(public.TicketTypes)
	if err != nil || !public.HasLockedTickets || strings.Contains(string(catalog), "Paid") {
		t.Fatalf("protected catalog %v", err)
	}
	tiers, err := h.queries.GetTicketTypesForEvent(ctx, f.eventID)
	if err != nil || len(tiers) != 1 || tiers[0].ID != f.freeTicketID {
		t.Fatal("public tier leaked")
	}
	unlock := func(user pgtype.UUID, denied bool) string {
		t.Helper()
		router := chi.NewRouter()
		router.Post("/{id}", h.HandleUnlockTicket)
		req := httptest.NewRequest("POST", "/"+f.eventID.String(), strings.NewReader(`{"code":"`+code+`"}`))
		if user.Valid {
			req = req.WithContext(context.WithValue(ctx, auth.UserIDKey, user.String()))
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if denied {
			if w.Code != 403 || strings.Contains(w.Body.String(), "Paid") || strings.Contains(w.Body.String(), code) {
				t.Fatalf("private tier exposed on denial %d", w.Code)
			}
			return ""
		}
		var body struct {
			UnlockToken string `json:"unlockToken"`
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &body) != nil || body.UnlockToken == "" || strings.Contains(w.Body.String(), code) || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
			t.Fatalf("unlock failed %d", w.Code)
		}
		return body.UnlockToken
	}
	id := f.paidTicketID.String()
	reserve := func(user pgtype.UUID, email, token string, quantity int32, promo ...string) (db.Orders, error) {
		amount := int64(320+(quantity-4)*100) * 100
		fee := calculateCommissionBani(amount, 1, 550, 150)
		gross := amount + fee
		run := testQuote(t, h, ctx, f, &gross, fee)
		run = context.WithValue(run, offerContextKey{}, []CheckoutItemRequest{{TicketTypeID: id, Quantity: quantity, GroupCount: 1, UnlockToken: token}})
		order, _, _, _, _, _, err := h.reserveOrder(run, f.eventID, user, email, nil, map[string]int32{id: quantity}, quantity, strings.Join(promo, ""), BillingDetailsRequest{Type: "individual", Country: "RO"})
		return order, err
	}
	correct := code
	code = rand.Text()
	unlock(f.secondBuyerID, true)
	code = correct
	first := unlock(f.buyerID, false)
	if _, err := reserve(f.secondBuyerID, f.secondBuyerEmail, first, 4); err == nil {
		t.Fatal("grant crossed buyers")
	}
	access.EndsAt = now.Add(-time.Minute)
	save()
	unlock(f.secondBuyerID, true)
	access.EndsAt = limits.EndsAt
	save()
	if _, err := reserve(f.buyerID, f.buyerEmail, first, 4); err == nil {
		t.Fatal("old grant survived rotation")
	}
	one, two := unlock(f.buyerID, false), unlock(pgtype.UUID{}, false)
	if _, err := reserve(f.buyerID, f.buyerEmail, one, 4, "promo"); err == nil || !strings.Contains(err.Error(), "GROUP_PROMO_CONFLICT") {
		t.Fatal("group and promo stacking")
	}
	// Lower just the access limit. The group and base inventory still fit.
	access.Limit, access.PerOrder = 4, 4
	updateLimits := func() {
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		err = offers.Save(ctx, tx, protection, f.eventID, f.paidTicketID, offers.Input{Terms: offers.Terms{AccessPolicy: &access}})
		if err != nil {
			t.Fatal(err)
		}
		if err = tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	}
	updateLimits()
	if _, err := reserve(f.buyerID, f.buyerEmail, one, 5); err == nil {
		t.Fatal("access cap exceeded")
	}
	access.Limit, access.PerOrder = 7, 7
	updateLimits()
	outcomes := make(chan db.Orders, 2)
	start := make(chan struct{})
	go func() { <-start; o, _ := reserve(f.buyerID, f.buyerEmail, one, 5); outcomes <- o }()
	go func() { <-start; o, _ := reserve(pgtype.UUID{}, f.secondBuyerEmail, two, 5); outcomes <- o }()
	close(start)
	a, b := <-outcomes, <-outcomes
	if a.ID.Valid == b.ID.Valid {
		t.Fatal("expected exactly one reservation")
	}
	if b.ID.Valid {
		a = b
	}
	items, err := h.queries.GetOrderItems(ctx, a.ID)
	if err != nil || len(items) != 1 || items[0].Quantity != 5 || items[0].GroupCount != 1 || a.TotalAmount != 420 ||
		!slices.Equal(items[0].UnitAmountsBani, []int64{8000, 8000, 8000, 8000, 10000}) {
		t.Fatal("mixed order not conserved")
	}
	if err := h.failOrder(ctx, a.ID, "", a.StripeConnectedAccountID.String); err != nil {
		t.Fatal(err)
	}
	for _, quantity := range []int32{4, 5} {
		order, err := reserve(f.buyerID, f.buyerEmail, one, quantity)
		if err != nil {
			t.Fatal(err)
		}
		// Changing the price and rotating the code cannot change accepted terms.
		save()
		if _, err = pool.Exec(ctx, `UPDATE ticket_types SET group_offer=jsonb_set(group_offer,'{totalPriceRon}','319') WHERE id=$1`, f.paidTicketID); err != nil {
			t.Fatal(err)
		}
		h.expectedLiveModeKnown = true
		total := int64(order.TotalAmount)*100 + int64(order.CustomerTicketingFeeBani)
		intent := stripe.PaymentIntent{ID: "pi_test_" + rand.Text(), Amount: total, AmountReceived: total, Currency: stripe.CurrencyRON,
			ApplicationFeeAmount: int64(order.PlatformFeeBani), CaptureMethod: stripe.PaymentIntentCaptureMethodAutomatic,
			Status: stripe.PaymentIntentStatusSucceeded, Metadata: map[string]string{
				"spottr_order_id": order.ID.String(), "spottr_event_id": order.EventID.String(), "spottr_client": checkoutClientNativeSheet}}
		if _, err = pool.Exec(ctx, `UPDATE orders SET stripe_livemode=false,stripe_payment_intent_id=$2 WHERE id=$1`, order.ID, intent.ID); err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, `INSERT INTO native_payment_sheet_orders(order_id,expires_at) VALUES($1,clock_timestamp()+interval '30 minutes')`, order.ID); err != nil {
			t.Fatal(err)
		}
		for range 2 {
			if err = h.fulfillPaidOrder(ctx, "", intent.ID, order.ID.String(), order.StripeConnectedAccountID.String, false, &intent); err != nil {
				t.Fatal(err)
			}
		}
		tickets, err := h.queries.GetUserTickets(ctx, f.buyerID)
		if err != nil {
			t.Fatal(err)
		}
		hashes := make(map[string]bool)
		var subtotal int64
		for _, ticket := range tickets {
			if ticket.OrderID != order.ID {
				continue
			}
			if ticket.TicketPriceBani != 8000 && ticket.TicketPriceBani != 10000 || ticket.ValidationHash == "" || hashes[ticket.ValidationHash] {
				t.Fatal("ticket amount or independent validation credential")
			}
			subtotal += ticket.TicketPriceBani
			hashes[ticket.ValidationHash] = true
		}
		if int32(len(hashes)) != quantity || subtotal != int64(order.TotalAmount)*100 {
			t.Fatalf("issuance %d tickets %d bani", len(hashes), subtotal)
		}
		// Confirm a synthetic customer refund twice, using the Express ledger.
		op, err := h.queries.UpsertManualRefundOperation(ctx, db.UpsertManualRefundOperationParams{
			OrderID: order.ID, FeePolicy: "review", Status: "needs_review", RefundAmountBani: total})
		if err != nil {
			t.Fatal(err)
		}
		snapshot := refundSnapshot{charge: &stripe.Charge{ID: "ch_test_" + rand.Text(), Amount: total}, confirmed: total,
			refunds: []*stripe.Refund{{ID: "re_test_" + rand.Text(), Amount: total, Status: stripe.RefundStatusSucceeded}}}
		conn, err := pool.Acquire(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for range 2 {
			if err = recordCustomer(ctx, conn, order, op, snapshot); err != nil {
				conn.Release()
				t.Fatal(err)
			}
		}
		conn.Release()
		var sold, groups int32
		var refunded int64
		if err = pool.QueryRow(ctx, `SELECT tickets_sold,ticket_groups_reserved(id),
		(SELECT SUM(amount_bani) FROM refund_ledger WHERE order_id=$2 AND kind='customer')
		FROM ticket_types WHERE id=$1`, f.paidTicketID, order.ID).Scan(&sold, &groups, &refunded); err != nil || sold != 0 || groups != 0 || refunded != total {
			t.Fatalf("refund %d tickets %d groups %d bani %v", sold, groups, refunded, err)
		}
		if quantity == 4 {
			save()
			one = unlock(f.buyerID, false)
		}
	}
	// A public group and an unrelated, protected free tier remain independent.
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	err = offers.Save(ctx, tx, protection, f.eventID, f.paidTicketID, offers.Input{ClearAccessPolicy: true})
	if err != nil {
		t.Fatal(err)
	}
	code = rand.Text()
	err = offers.Save(ctx, tx, protection, f.eventID, f.freeTicketID, offers.Input{
		AccessCode: code, Terms: offers.Terms{AccessPolicy: &limits}})
	if err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	tiers, err = h.queries.GetTicketTypesForEvent(ctx, f.eventID)
	if err != nil || len(tiers) != 1 || tiers[0].ID != f.paidTicketID || len(tiers[0].GroupOffer) == 0 {
		t.Fatal("public group catalog")
	}
	freeID := f.freeTicketID.String()
	free := map[string]int32{freeID: 1}
	if _, _, err = h.bookFreeTicket(ctx, f.eventID, f.secondBuyerID, f.secondBuyerEmail, free); err == nil {
		t.Fatal("free ticket without unlock")
	}
	run := context.WithValue(ctx, offerContextKey{}, []CheckoutItemRequest{{
		TicketTypeID: freeID, Quantity: 1, UnlockToken: unlock(f.secondBuyerID, false)}})
	if _, reused, err := h.bookFreeTicket(run, f.eventID, f.secondBuyerID, f.secondBuyerEmail, free); err != nil || reused {
		t.Fatalf("free protected booking %v", err)
	}
	unlock(f.buyerID, true)
}

package payments

import (
	"context"
	"github.com/stripe/stripe-go/v85"
	db "pulse-api/db/generated"
	"testing"
)

func TestExpressReservationAmounts(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	ctx := context.Background()
	h := &CheckoutHandler{db: pool, queries: db.New(pool)}
	for _, v := range []struct {
		name                            string
		price, n, other                 int32
		promo                           string
		absorbed                        bool
		subtotal, fee, gross, organizer int64
	}{
		{"100", 100, 1, 0, "", false, 10000, 700, 10700, 10000},
		{"2x50", 50, 2, 0, "", false, 10000, 700, 10700, 10000},
		{"2x100", 100, 2, 0, "", false, 20000, 1250, 21250, 20000},
		{"4x100", 100, 4, 0, "", false, 40000, 2350, 42350, 40000},
		{"99", 99, 1, 0, "", false, 9900, 695, 10595, 9900},
		{"promo20", 100, 1, 0, "SAVE20", false, 8000, 590, 8590, 8000},
		{"absorbed100", 100, 1, 0, "", true, 10000, 700, 10000, 9300},
		{"absorbed2x50", 50, 2, 0, "", true, 10000, 700, 10000, 9300},
		{"absorbed2x100", 100, 2, 0, "", true, 20000, 1250, 20000, 18750},
		{"mixed", 60, 1, 1, "", false, 10000, 700, 10700, 10000},
		{"max", 60, 8, 8, "", false, 80000, 4550, 84550, 80000},
		{"too small", 1, 1, 0, "", true, 100, 156, 100, -56},
	} {
		t.Run(v.name, func(t *testing.T) {
			f := seedFreeBookingFixture(t, pool)
			exec := func(sql string, args ...any) {
				if _, err := pool.Exec(ctx, sql, args...); err != nil {
					t.Fatal(err)
				}
			}
			exec("UPDATE events SET organizer_absorbs_service_fee=$2 WHERE id=$1", f.eventID, v.absorbed)
			exec("UPDATE ticket_types SET price_ron=$2 WHERE id=$1", f.paidTicketID, v.price)
			items := map[string]int32{f.paidTicketID.String(): v.n}
			if v.other > 0 {
				exec("UPDATE ticket_types SET price_ron=40 WHERE id=$1", f.freeTicketID)
				items[f.freeTicketID.String()] = v.other
			}
			if v.promo != "" {
				exec("INSERT INTO promo_codes(event_id,code,discount_percent) VALUES($1,$2,20)", f.eventID, v.promo)
			}
			reserve := func(fee int64) (db.Orders, error) {
				req := testQuote(t, h, ctx, f, &v.gross, fee)
				o, _, _, _, _, _, err := h.reserveOrder(req, f.eventID, f.buyerID, f.buyerEmail, nil, items, v.n+v.other, v.promo, BillingDetailsRequest{Type: "individual", Country: "RO"})
				return o, err
			}
			if v.absorbed && v.organizer > 0 {
				if _, err := reserve(v.fee - 1); err == nil || err.Error() != "CHECKOUT_PRICE_CHANGED" {
					t.Fatalf("absorbed fee changed silently %v", err)
				}
			}
			o, err := reserve(v.fee)
			if v.organizer <= 0 {
				if err == nil {
					t.Fatal("nonpositive balance")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if !policyAccepted(o) || o.CommissionBasis.String != "per_order" || o.CommissionRateBps.Int32 != 550 || o.CommissionFixedBani.Int32 != 150 || o.FeeAbsorbed.Bool != v.absorbed || int64(o.TotalAmount)*100 != v.subtotal || customerGross(o) != v.gross || int64(o.PlatformFeeBani) != v.fee || customerGross(o)-int64(o.PlatformFeeBani) != v.organizer {
				t.Fatal("settlement mismatch")
			}
			params := h.nativePaymentIntentParams(o, o.StripeConnectedAccountID.String)
			if *params.Amount != v.gross || *params.ApplicationFeeAmount != v.fee || params.TransferData != nil || *params.StripeAccount != o.StripeConnectedAccountID.String {
				t.Fatal("incorrect direct charge")
			}
			o.StripeCheckoutSessionID.String = "cs_test"
			meta := map[string]string{"spottr_order_id": o.ID.String(), "spottr_event_id": o.EventID.String()}
			pi := &stripe.PaymentIntent{ID: "pi_fixture", Amount: v.gross, AmountReceived: v.gross, Currency: "ron", Status: "succeeded", ApplicationFeeAmount: v.fee, Metadata: meta}
			session := &stripe.CheckoutSession{ID: "cs_test", Status: "complete", PaymentStatus: "paid", Mode: "payment", AmountTotal: v.gross, Currency: "ron", ClientReferenceID: o.ID.String(), Metadata: meta, PaymentIntent: pi}
			if !verifiedHostedPayment(o, session, pi.ID, false) {
				t.Fatal("valid session")
			}
			pi.ApplicationFeeAmount--
			if verifiedHostedPayment(o, session, pi.ID, false) {
				t.Fatal("wrong fee accepted")
			}
		})
	}
}

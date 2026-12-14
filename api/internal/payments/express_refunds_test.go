package payments

import (
	"context"
	"testing"
)

func testQuote(t *testing.T, h *CheckoutHandler, ctx context.Context, f freeBookingFixture, total *int64, fee int64) context.Context {
	t.Helper()
	p, err := h.queries.GetOrganizerProfile(ctx, f.ownerID)
	if err != nil {
		t.Fatal(err)
	}
	return context.WithValue(context.WithValue(ctx, verifiedSaleKey{}, verifiedSale{account: p.StripeAccountID.String, fee: fee}), expectedCheckoutTotalKey{}, total)
}
func TestSettlementConservation(t *testing.T) {
	// All values in bani, for a 10 RON ticket and a 2.05 RON buyer fee.
	for _, tc := range []struct {
		kind, payer        string
		debit, credit, net int64
	}{
		{"buyer", "organizer", 1000, 0, 0},
		{"standard", "organizer", 1205, 0, -205},
		{"rescheduled", "organizer", 1205, 0, -205},
		{"technical", "spottr", 1205, 205, 0},
	} {
		a := refundAdjustment(tc.kind, 205, 0, tc.payer, true)
		if a.delta != tc.credit || 1205-205-tc.debit+a.delta != tc.net || a.state == "review" {
			t.Fatal(tc, a)
		}
		done := refundAdjustment(tc.kind, 205, tc.credit, tc.payer, true)
		if done.delta != 0 || done.state != "settled" {
			t.Fatal(tc, done)
		}
	}
	for _, a := range []adjustment{
		refundAdjustment("standard", 205, 0, "spottr", true),
		refundAdjustment("rescheduled", 205, 25, "organizer", true),
		refundAdjustment("technical", 205, 0, "spottr", false),
		refundAdjustment("technical", 205, 0, "organizer", true),
	} {
		if a.delta != 0 || a.state != "review" {
			t.Fatal(a)
		}
	}
}

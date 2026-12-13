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
	return context.WithValue(context.WithValue(ctx, verifiedSaleKey{}, verifiedSale{p.StripeAccountID.String, fee}), expectedCheckoutTotalKey{}, total)
}
func TestSettlementConservation(t *testing.T) {
	for _, v := range []struct {
		p, f, c, already, target, delta, organization, platform, short int64
		who                                                            string
	}{
		{10700, 700, 261, 0, 439, 439, -261, 0, 0, "organizer"},
		{10700, 700, 261, 100, 439, 339, -261, 0, 0, "organizer"},
		{10700, 700, 261, 439, 439, 0, -261, 0, 0, "organizer"},
		{10700, 700, 261, 439, 700, 261, 0, -261, 0, "spottr"},
		{10000, 700, 250, 0, 450, 450, -250, 0, 0, "organizer"},
		{10700, 700, 0, 0, 700, 700, 0, 0, 0, "organizer"},
		{10700, 700, 800, 0, 0, 0, -700, -100, 100, "organizer"},
		{10700, 700, 261, 700, 439, 0, 0, -261, 261, "organizer"},
	} {
		a := feeAdjustment(v.f, v.already, &v.c, v.who, true)
		returned := v.already + a.delta
		if a.target != v.target || a.delta != v.delta || a.shortfall != v.short || v.p-v.f-(v.p-returned) != v.organization || v.f-returned-v.c != v.platform {
			t.Fatal(v, a)
		}
	}
	if feeAdjustment(700, 0, nil, "organizer", true).state != "pending_cost" || feeAdjustment(700, 0, nil, "spottr", false).state != "review" {
		t.Fatal("unconfirmed cost")
	}
}

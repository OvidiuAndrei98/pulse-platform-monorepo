package promotions

import (
	"context"
	"encoding/json"
	"net/http"
	"sync/atomic"
	"testing"
	"time"
)

func TestPromotionLocalMidnightAcrossCalendarChanges(t *testing.T) {
	loc := bucharestLocation()
	year := time.Now().In(loc).Year() + 1
	for month, duration := range map[time.Month]time.Duration{
		time.March: 23 * time.Hour, time.October: 25 * time.Hour,
	} {
		lastDay := time.Date(year, month+1, 0, 0, 0, 0, 0, loc)
		sunday := lastDay.AddDate(0, 0, -int(lastDay.Weekday()))
		start, end, err := campaignInterval("one_day", sunday.Format(time.DateOnly))
		if err != nil || !start.Equal(sunday) || !end.Equal(sunday.AddDate(0, 0, 1)) || end.Sub(start) != duration {
			t.Fatalf("local day in %v: %v to %v, %v", month, start, end, err)
		}
	}
	last := time.Date(year, time.December, 31, 0, 0, 0, 0, loc)
	start, end, err := campaignInterval("full_week", last.Format(time.DateOnly))
	if err != nil || !start.Equal(last) || !end.Equal(time.Date(year+1, time.January, 7, 0, 0, 0, 0, loc)) {
		t.Fatalf("year boundary: %v to %v, %v", start, end, err)
	}
}

func TestStudioPromotionCheckoutRequiresCurrentOfferVerifiedOwnerAndFullPeriod(t *testing.T) {
	pool := promotionSecurityTestPool(t)
	f := promotionCheckoutOrganizer(t, pool)
	other := promotionCheckoutOrganizer(t, pool)
	ctx := context.Background()
	t.Cleanup(func() {
		if _, err := pool.Exec(ctx, "DELETE FROM promotion_campaigns WHERE event_id=$1 AND id<>$2", f.eventID, f.campaignID); err != nil {
			t.Error(err)
		}
	})
	t.Setenv("PROMOTION_FEED_ONE_DAY_PRICE_RON", "17")
	date := time.Now().In(bucharestLocation()).AddDate(0, 0, 12).Format(time.DateOnly)
	_, end, err := campaignInterval("one_day", date)
	if err != nil {
		t.Fatal(err)
	}
	var calls atomic.Int32
	h := promotionCheckoutMock(t, pool, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		_ = r.ParseForm()
		campaign := r.Form.Get("metadata[pulse_promotion_campaign_id]")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id": "cs_studio_" + campaign, "url": "https://checkout.stripe.com/c/test/" + campaign,
		})
	})
	check := func(actor promotionInvoiceFixture, total int64, want int) {
		t.Helper()
		r := callPromotionCheckout(ctx, h, actor, "", date, "feed", total)
		if r.Code != want {
			t.Fatalf("want %d got %d: %s", want, r.Code, r.Body.String())
		}
	}
	setEvent := func(status string, deadline time.Time) {
		t.Helper()
		if _, err := pool.Exec(ctx, "UPDATE events SET status=$2,end_time=$3 WHERE id=$1", f.eventID, status, deadline); err != nil {
			t.Fatal(err)
		}
	}
	setEvent("draft", end)
	check(f, 1700, http.StatusConflict)
	setEvent("published", end.Add(-time.Microsecond))
	check(f, 1700, http.StatusConflict)
	setEvent("published", end)
	check(f, 1600, http.StatusConflict)
	other.eventID = f.eventID
	check(other, 1700, http.StatusForbidden)
	if _, err := pool.Exec(ctx, "UPDATE organizer_profiles SET is_verified=false WHERE user_id=$1", f.ownerID); err != nil {
		t.Fatal(err)
	}
	check(f, 1700, http.StatusForbidden)
	var extra int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM promotion_campaigns WHERE event_id=$1 AND id<>$2", f.eventID, f.campaignID).Scan(&extra); err != nil || extra != 0 || calls.Load() != 0 {
		t.Fatalf("ineligible checkout reserved %d slots and called provider %d times: %v", extra, calls.Load(), err)
	}
	if _, err := pool.Exec(ctx, "UPDATE organizer_profiles SET is_verified=true WHERE user_id=$1", f.ownerID); err != nil {
		t.Fatal(err)
	}
	check(f, 1700, http.StatusCreated)
	check(f, 1700, http.StatusConflict)
	if calls.Load() != 1 {
		t.Fatalf("expected one provider call, got %d", calls.Load())
	}
}

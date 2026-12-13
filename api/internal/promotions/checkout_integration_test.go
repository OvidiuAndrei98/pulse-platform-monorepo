package promotions

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stripe/stripe-go/v87"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/common"
	"pulse-api/internal/router"
)

func promotionCheckoutOrganizer(t *testing.T, pool *pgxpool.Pool) promotionInvoiceFixture {
	t.Helper()
	f := seedPromotionInvoiceFixture(t, pool, false)
	_, err := pool.Exec(context.Background(), `INSERT INTO organizer_profiles(user_id,cui,company_name,fiscal_address,is_verified,verification_status)
VALUES($1,$2,'Checkout Test SRL','Test address',TRUE,'approved')`, f.ownerID, "TEST"+common.UUIDToString(f.ownerID)[:8])
	if err != nil {
		t.Fatal(err)
	}
	return f
}

func promotionCheckoutMock(t *testing.T, pool *pgxpool.Pool, provider http.HandlerFunc) *Handler {
	t.Helper()
	server := httptest.NewServer(provider)
	t.Cleanup(server.Close)
	client := stripe.NewClient("sk_test_fixture", stripe.WithBackends(stripe.NewBackendsWithConfig(&stripe.BackendConfig{
		URL: stripe.String(server.URL), HTTPClient: server.Client(), MaxNetworkRetries: stripe.Int64(0),
	})))
	return &Handler{pool: pool, queries: db.New(pool), client: client, configured: true, appURL: "https://spottr.test", modeKnown: true}
}

func callPromotionCheckout(ctx context.Context, h *Handler, f promotionInvoiceFixture, key, date, placement string, expectedTotal ...int64) *httptest.ResponseRecorder {
	payload := map[string]any{
		"eventId": common.UUIDToString(f.eventID), "plan": "one_day", "placement": placement, "startDate": date,
		"billingDetails": map[string]string{"address": "Test Street 1", "city": "Cluj", "county": "Cluj", "country": "Romania"},
	}
	if len(expectedTotal) > 0 {
		payload["expectedTotalBani"] = expectedTotal[0]
	}
	body, _ := json.Marshal(payload)
	r := httptest.NewRequest(http.MethodPost, "/dashboard/promotions/checkout", bytes.NewReader(body))
	r.Header.Set("Idempotency-Key", key)
	w := httptest.NewRecorder()
	h.HandleCreateCheckout(w, r.WithContext(context.WithValue(ctx, auth.UserIDKey, common.UUIDToString(f.ownerID))))
	return w
}

func TestPromotionCatalogAdvertisesCheckoutPriceValidation(t *testing.T) {
	w := httptest.NewRecorder()
	new(Handler).HandleListPlans(w, httptest.NewRequest(http.MethodGet, "/dashboard/promotions/plans", nil))
	var catalog []PlanResponse
	if err := json.Unmarshal(w.Body.Bytes(), &catalog); err != nil || w.Code != http.StatusOK || len(catalog) == 0 {
		t.Fatalf("invalid promotion catalog (status %d): %v", w.Code, err)
	}
	for _, plan := range catalog {
		if !plan.AcceptsExpectedTotal {
			t.Errorf("price validation not advertised for %s/%s", plan.Placement, plan.ID)
		}
		if time.Duration(plan.ReservationSeconds)*time.Second != promotionReservationDuration {
			t.Errorf("incorrect reservation duration for %s/%s", plan.Placement, plan.ID)
		}
	}
}

func TestNativeWebPromotionCheckoutWithConfirmedPrice(t *testing.T) {
	pool := promotionSecurityTestPool(t)
	fixture := promotionCheckoutOrganizer(t, pool)
	t.Setenv("PROMOTION_FULL_WEEK_PRICE_RON", "200")
	ctx := context.WithValue(context.Background(), auth.UserIDKey, common.UUIDToString(fixture.ownerID))
	if _, err := pool.Exec(ctx, "UPDATE users SET preferred_language='ro' WHERE id=$1", fixture.ownerID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE events SET end_time=now()+interval '14 days' WHERE id=$1`, fixture.eventID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `DELETE FROM promotion_campaigns WHERE id=$1`, fixture.campaignID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM promotion_campaigns WHERE event_id=$1`, fixture.eventID)
	})
	day := time.Now().In(bucharestLocation()).AddDate(0, 0, 1).Format("2006-01-02")
	body := fmt.Sprintf(`{"eventId":%q,"plan":"full_week","placement":"home_banner","startDate":%q,"client":"native-preview","expectedTotalBani":20000,"billingDetails":{"address":"Test Street 1","city":"Cluj","county":"Cluj","country":"Romania"}}`, fixture.eventID.String(), day)
	request := func() *http.Request {
		r := httptest.NewRequest(http.MethodPost, "/api/v1/dashboard/promotions/checkout", strings.NewReader(body))
		r.Header.Set("Idempotency-Key", "c1111111-2222-4333-8444-555555555556")
		r.Header.Set("Content-Type", "application/json")
		return r.WithContext(ctx)
	}
	// The previous deployment's strict decoder fails before reserving a slot.
	var previousBody struct {
		EventID        string                         `json:"eventId"`
		Client         string                         `json:"client"`
		Plan           string                         `json:"plan"`
		Placement      string                         `json:"placement"`
		StartDate      string                         `json:"startDate"`
		BillingDetails promotionBillingDetailsRequest `json:"billingDetails"`
	}
	previous := httptest.NewRecorder()
	if router.DecodeJSON(previous, request(), &previousBody, maxPromotionJSONBytes) || previous.Code != http.StatusBadRequest || previous.Body.String() != `{"error":"Request body invalid"}` {
		t.Fatal("unexpected response from previous promotion request decoder")
	}
	var providerCalls atomic.Int32
	const stripeURL = "https://checkout.stripe.com/c/pay/cs_test_nativepreview"
	h := promotionCheckoutMock(t, pool, func(w http.ResponseWriter, r *http.Request) {
		providerCalls.Add(1)
		if err := r.ParseForm(); err != nil {
			t.Error(err)
		}
		if r.Form.Get("allowed_payment_method_types[0]") != "card" || r.Form.Has("payment_method_types[0]") {
			t.Error("expected Endive card-only checkout")
		}
		redirect, err := url.Parse(r.Form.Get("success_url"))
		if r.Method != http.MethodPost || r.URL.Path != "/v1/checkout/sessions" || r.Form.Get("line_items[0][price_data][unit_amount]") != "20000" ||
			err != nil || redirect.Path != "/organizers/native-return" || redirect.Query().Get("client") != "preview" {
			t.Error("incorrect native web Stripe request")
		}
		if name := r.Form.Get("line_items[0][price_data][product_data][name]"); name != "Promovare SPOTTR · Toată săptămâna" {
			t.Errorf("unexpected Stripe item name %q", name)
		}
		if description := r.Form.Get("line_items[0][price_data][product_data][description]"); description != "Invoice snapshot event · Banner pe pagina principală" {
			t.Errorf("unexpected Stripe item description %q", description)
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"id": "cs_test_nativepreview", "url": stripeURL, "status": "open"})
	})
	current := httptest.NewRecorder()
	h.HandleCreateCheckout(current, request())
	var result struct {
		CampaignID string `json:"campaignId"`
		URL        string `json:"checkoutUrl"`
	}
	if err := json.Unmarshal(current.Body.Bytes(), &result); err != nil || current.Code != http.StatusCreated || result.CampaignID == "" || result.URL != stripeURL || providerCalls.Load() != 1 {
		t.Fatalf("current API failed to prepare the native web promotion: %d %s", current.Code, current.Body.String())
	}
}

func TestPromotionCheckoutRecoversOriginalProviderRequest(t *testing.T) {
	pool := promotionSecurityTestPool(t)
	f := promotionCheckoutOrganizer(t, pool)
	ctx := context.Background()
	key := "90111111-2222-4333-8444-555555555556"
	day := time.Now().In(bucharestLocation()).Format("2006-01-02")
	t.Setenv("PROMOTION_FEED_ONE_DAY_PRICE_RON", "10")
	var providerCalls atomic.Int32
	var original struct{ key, form, campaignID string }
	h := promotionCheckoutMock(t, pool, func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			_ = r.ParseForm()
			if providerCalls.Add(1) == 1 {
				if description := r.Form.Get("line_items[0][price_data][product_data][description]"); description != "Invoice snapshot event · Standard promotion" {
					t.Errorf("unexpected Stripe item description %q", description)
				}
				original.key = r.Header.Get("Idempotency-Key")
				original.form = r.PostForm.Encode()
				original.campaignID = r.Form.Get("metadata[pulse_promotion_campaign_id]")
				expiry, _ := strconv.ParseInt(r.Form.Get("expires_at"), 10, 64)
				if time.Until(time.Unix(expiry, 0)) < 40*time.Minute {
					t.Error("missing margin above Stripe's minimum expiry")
				}
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusInternalServerError)
				_, _ = w.Write([]byte(`{"error":{"type":"api_error","message":"provider response lost"}}`))
				return
			}
			if r.Header.Get("Stripe-Version") != stripe.APIVersion || original.key != r.Header.Get("Idempotency-Key") || original.form != r.PostForm.Encode() {
				t.Error("recovery modified the original Stripe request")
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id": "cs_test_recovery", "status": "open", "payment_status": "unpaid", "mode": "payment", "currency": "ron",
			"amount_total": 1000, "url": "https://checkout.stripe.com/c/recovery",
			"metadata": map[string]string{"pulse_promotion_campaign_id": original.campaignID},
		})
	})
	if stale := callPromotionCheckout(ctx, h, f, key, day, "feed", 900); stale.Code != http.StatusConflict || !strings.Contains(stale.Body.String(), "PROMOTION_PRICE_CHANGED") || providerCalls.Load() != 0 {
		t.Fatalf("stale displayed price was accepted: %d %s", stale.Code, stale.Body)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM promotion_campaigns WHERE event_id=$1 AND id<>$2`, f.eventID, f.campaignID)
	})
	if declined := callPromotionCheckout(ctx, h, f, key, day, "feed", 1000); declined.Code != http.StatusBadGateway {
		t.Fatalf("provider error: %d %s", declined.Code, declined.Body)
	}
	if _, err := pool.Exec(ctx, `UPDATE promotion_campaigns SET created_at=now()-interval '1 minute' WHERE id=$1`, original.campaignID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE events SET title='Changed event after checkout' WHERE id=$1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "UPDATE users SET preferred_language='ro' WHERE id=$1", f.ownerID); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PROMOTION_FEED_ONE_DAY_PRICE_RON", "12")
	h.recoverUnpublishedPromotionCheckouts(ctx, pgtype.Timestamptz{Time: time.Now().Add(-promotionReservationDuration), Valid: true})
	resumed := callPromotionCheckout(ctx, h, f, key, day, "feed", 1000)
	if resumed.Code != http.StatusCreated || !strings.Contains(resumed.Body.String(), "https://checkout.stripe.com/c/recovery") || providerCalls.Load() != 2 {
		t.Fatalf("original checkout wasn't resumed: %d %s; provider calls=%d", resumed.Code, resumed.Body, providerCalls.Load())
	}
}

func TestPromotionCheckoutRecoveryAcrossEndiveUpgrade(t *testing.T) {
	pool := promotionSecurityTestPool(t)
	ctx := context.Background()
	for _, tc := range []struct {
		name, versionField string
		wantCalls          int32
	}{
		{"unversioned Dahlia snapshot", "", 1},
		{"unsupported snapshot", `,"StripeAPIVersion":"unknown"`, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := seedPromotionInvoiceFixture(t, pool, false)
			snapshot := `{"SuccessURL":"https://spottr.test/ok","CancelURL":"https://spottr.test/cancel",
"CustomerEmail":"qa@example.invalid","Name":"Promotion","Description":"Fixture","AmountBani":5000,"AllowLive":false` + tc.versionField + "}"
			if _, err := pool.Exec(ctx, `UPDATE promotion_campaigns SET stripe_checkout_request=$2::jsonb,
stripe_checkout_session_id=NULL, created_at=now()-interval '1 minute', stripe_checkout_expires_at=now()+interval '50 minutes'
WHERE id=$1`, f.campaignID, snapshot); err != nil {
				t.Fatal(err)
			}
			var calls atomic.Int32
			h := promotionCheckoutMock(t, pool, func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if err := r.ParseForm(); err != nil {
					t.Error(err)
				}
				if r.Method != "POST" || r.URL.Path != "/v1/checkout/sessions" ||
					r.Header.Get("Idempotency-Key") != "pulse-promotion-"+f.campaignID.String() ||
					r.Header.Get("Stripe-Version") != "2026-05-27.dahlia" ||
					r.PostForm.Get("payment_method_types[0]") != "card" || r.PostForm.Has("allowed_payment_method_types[0]") {
					t.Error("recovery changed the pre-upgrade Stripe request")
				}
				w.Header().Set("Content-Type", "application/json")
				fmt.Fprintf(w, `{"id":%q,"livemode":false}`, f.sessionID)
			})
			h.recoverUnpublishedPromotionCheckouts(ctx, pgtype.Timestamptz{Time: time.Now().Add(-promotionReservationDuration), Valid: true})
			if calls.Load() != tc.wantCalls {
				t.Fatalf("got %d provider calls, want %d", calls.Load(), tc.wantCalls)
			}
		})
	}
}

func TestExpiredUnpublishedPromotionReleasesCapacity(t *testing.T) {
	pool := promotionSecurityTestPool(t)
	ctx := context.Background()
	unpublished := seedPromotionInvoiceFixture(t, pool, false)
	published := seedPromotionInvoiceFixture(t, pool, false)
	if _, err := pool.Exec(ctx, `UPDATE promotion_campaigns SET stripe_checkout_request='{}'::jsonb,
stripe_checkout_expires_at=now()-interval '2 minutes', stripe_checkout_session_id=CASE WHEN id=$1 THEN NULL ELSE stripe_checkout_session_id END
WHERE id IN ($1,$2)`, unpublished.campaignID, published.campaignID); err != nil {
		t.Fatal(err)
	}
	if err := db.New(pool).CancelExpiredUnpublishedPromotionCheckouts(ctx); err != nil {
		t.Fatal(err)
	}
	for _, check := range []struct {
		fixture promotionInvoiceFixture
		want    string
	}{{unpublished, "cancelled"}, {published, "pending_payment"}} {
		var status string
		if err := pool.QueryRow(ctx, `SELECT status::text FROM promotion_campaigns WHERE id=$1`, check.fixture.campaignID).Scan(&status); err != nil || status != check.want {
			t.Fatalf("status=%s want=%s err=%v", status, check.want, err)
		}
	}
}

func callPromotionReconcile(h *Handler, f promotionInvoiceFixture, campaignID string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/dashboard/promotions/"+campaignID+"/reconcile", nil)
	route := chi.NewRouteContext()
	route.URLParams.Add("id", campaignID)
	ctx := context.WithValue(r.Context(), chi.RouteCtxKey, route)
	w := httptest.NewRecorder()
	h.HandleReconcileCheckout(w, r.WithContext(context.WithValue(ctx, auth.UserIDKey, common.UUIDToString(f.ownerID))))
	return w
}

func TestPromotionCheckoutRetryDoesNotExposeLinkAfterCancellation(t *testing.T) {
	for _, tc := range []struct {
		name     string
		cancel   string
		eventRow bool
	}{
		{"event cancellation requested", `UPDATE events SET status='cancel_pending' WHERE id=$1`, true},
		{"campaign expired", `UPDATE promotion_campaigns SET status='cancelled' WHERE id=$1`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			pool := promotionSecurityTestPool(t)
			f := promotionCheckoutOrganizer(t, pool)
			t.Setenv("PROMOTION_FEED_ONE_DAY_PRICE_RON", "10")
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			const key = "90111111-2222-4333-8444-555555555557"
			const checkoutURL = "https://checkout.stripe.com/c/test/cancelled-promotion"
			day := time.Now().In(bucharestLocation()).Format("2006-01-02")
			retrieving, release := make(chan struct{}), make(chan struct{})
			var once sync.Once
			unblock := func() { once.Do(func() { close(release) }) }
			defer unblock()
			var campaignID string
			h := promotionCheckoutMock(t, pool, func(w http.ResponseWriter, r *http.Request) {
				switch r.Method {
				case http.MethodPost:
					_ = r.ParseForm()
					campaignID = r.Form.Get("metadata[pulse_promotion_campaign_id]")
				case http.MethodGet:
					close(retrieving)
					<-release
				}
				w.Header().Set("Content-Type", "application/json")
				_ = json.NewEncoder(w).Encode(map[string]any{
					"id": "cs_test_cancel_during_retry", "status": "open", "mode": "payment", "currency": "ron",
					"amount_total": 1000, "url": checkoutURL,
					"metadata": map[string]string{"pulse_promotion_campaign_id": campaignID},
				})
			})
			t.Cleanup(func() {
				_, _ = pool.Exec(context.Background(), `DELETE FROM promotion_campaigns WHERE event_id=$1 AND id<>$2`, f.eventID, f.campaignID)
			})
			if response := callPromotionCheckout(ctx, h, f, key, day, "feed", 1000); response.Code != http.StatusCreated {
				t.Fatalf("initial checkout: %d %s", response.Code, response.Body)
			}
			retry := make(chan *httptest.ResponseRecorder, 1)
			go func() { retry <- callPromotionCheckout(ctx, h, f, key, day, "feed", 1000) }()
			select {
			case <-retrieving:
			case response := <-retry:
				t.Fatalf("retry before Stripe: %d %s", response.Code, response.Body)
			case <-ctx.Done():
				t.Fatal("retry never reached Stripe")
			}
			target := campaignID
			if tc.eventRow {
				target = f.eventID.String()
			}
			if _, err := pool.Exec(ctx, tc.cancel, target); err != nil {
				t.Fatal(err)
			}
			unblock()
			response := <-retry
			if response.Code != http.StatusConflict || strings.Contains(response.Body.String(), checkoutURL) {
				t.Fatalf("retry exposed a cancelled checkout: %d %s", response.Code, response.Body)
			}
		})
	}
}

func TestPromotionCheckoutReusesReservationAfterDisconnectAndRequiresVerifiedPayment(t *testing.T) {
	pool := promotionSecurityTestPool(t)
	f := promotionCheckoutOrganizer(t, pool)
	key := "90111111-2222-4333-8444-555555555555"
	day := time.Now().In(bucharestLocation()).Format("2006-01-02")
	start, release := make(chan struct{}), make(chan struct{})
	var releaseOnce sync.Once
	unblock := func() { releaseOnce.Do(func() { close(release) }) }
	defer unblock()
	var created atomic.Int32
	var paid atomic.Bool
	var campaignID string
	var amount int64
	h := promotionCheckoutMock(t, pool, func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			if created.Add(1) != 1 {
				t.Error("duplicate Stripe session creation")
				w.WriteHeader(http.StatusConflict)
				return
			}
			_ = r.ParseForm()
			campaignID = r.Form.Get("metadata[pulse_promotion_campaign_id]")
			amount, _ = strconv.ParseInt(r.Form.Get("line_items[0][price_data][unit_amount]"), 10, 64)
			returnURL, err := url.Parse(r.Form.Get("success_url"))
			if err != nil || returnURL.Query().Get("campaignId") != campaignID || r.Header.Get("Idempotency-Key") != "pulse-promotion-"+campaignID {
				t.Error("Stripe request is not tied to the original campaign")
			}
			close(start)
			<-release
		}
		status, paymentStatus := "open", "unpaid"
		if paid.Load() {
			status, paymentStatus = "complete", "paid"
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id": "cs_test_promotion_retry", "object": "checkout.session", "status": status, "payment_status": paymentStatus,
			"url": "https://checkout.stripe.com/c/test", "mode": "payment", "currency": "ron", "amount_total": amount,
			"payment_intent": "pi_test_promotion_retry", "metadata": map[string]string{"pulse_promotion_campaign_id": campaignID},
		})
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	first := make(chan *httptest.ResponseRecorder, 1)
	go func() { first <- callPromotionCheckout(ctx, h, f, key, day, "feed") }()
	select {
	case <-start:
	case response := <-first:
		t.Fatalf("failed before Stripe: %d %s", response.Code, response.Body)
	case <-time.After(10 * time.Second):
		t.Fatal("Stripe create was not called")
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM promotion_campaigns WHERE id=$1`, campaignID)
	})
	if response := callPromotionCheckout(context.Background(), h, f, key, day, "feed"); response.Code != http.StatusTooEarly {
		t.Fatalf("concurrent retry: %d %s", response.Code, response.Body)
	}
	if response := callPromotionCheckout(context.Background(), h, f, key, day, "home_banner"); response.Code != http.StatusConflict {
		t.Fatalf("same key with changed payload: %d %s", response.Code, response.Body)
	}
	cancel()
	unblock()
	response := <-first
	if response.Code != http.StatusCreated {
		t.Fatalf("checkout persistence after disconnect: %d %s", response.Code, response.Body)
	}
	replayed := callPromotionCheckout(context.Background(), h, f, key, day, "feed")
	if replayed.Code != http.StatusCreated || replayed.Body.String() != response.Body.String() || created.Load() != 1 {
		t.Fatalf("retry did not return the original checkout: %d %s", replayed.Code, replayed.Body)
	}
	if response := callPromotionReconcile(h, f, campaignID); response.Code != http.StatusOK || !strings.Contains(response.Body.String(), `"status":"pending_payment"`) {
		t.Fatalf("open Stripe session was not pending: %d %s", response.Code, response.Body)
	}
	assertVisible := func(want bool) {
		t.Helper()
		w := httptest.NewRecorder()
		h.HandleListActive(w, httptest.NewRequest(http.MethodGet, "/promotions/active", nil))
		if w.Code != http.StatusOK || strings.Contains(w.Body.String(), campaignID) != want {
			t.Fatalf("visibility want %v: %d %s", want, w.Code, w.Body)
		}
		if want && !strings.Contains(w.Body.String(), `"endsAt":`) {
			t.Fatal("active promotion is missing its delivery deadline")
		}
	}
	assertVisible(false)
	paid.Store(true)
	if response := callPromotionReconcile(h, f, campaignID); response.Code != http.StatusOK || !strings.Contains(response.Body.String(), `"status":"active"`) {
		t.Fatalf("confirmed Stripe session did not activate: %d %s", response.Code, response.Body)
	}
	assertVisible(true)
	track := func(metric string) {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, "/promotions/"+campaignID+"/track",
			strings.NewReader(`{"metric":"`+metric+`","viewerKey":"unique-viewer"}`))
		route := chi.NewRouteContext()
		route.URLParams.Add("id", campaignID)
		w := httptest.NewRecorder()
		h.HandleTrackMetric(w, r.WithContext(context.WithValue(r.Context(), chi.RouteCtxKey, route)))
		if w.Code != http.StatusNoContent {
			t.Fatalf("track %s: %d %s", metric, w.Code, w.Body)
		}
	}
	for range 2 {
		track("impression")
		track("click")
	}
	var impressions, clicks int
	if err := pool.QueryRow(context.Background(), `SELECT impressions_count, clicks_count FROM promotion_campaigns WHERE id=$1`, campaignID).Scan(&impressions, &clicks); err != nil || impressions != 1 || clicks != 1 {
		t.Fatalf("promotion counters impressions=%d clicks=%d err=%v", impressions, clicks, err)
	}
	var invoices int
	if err := pool.QueryRow(context.Background(), `SELECT count(*) FROM promotion_invoices WHERE campaign_id=$1`, campaignID).Scan(&invoices); err != nil || invoices != 0 {
		t.Fatalf("test Stripe transaction generated a fiscal invoice: count=%d err=%v", invoices, err)
	}
	if response := callPromotionCheckout(context.Background(), h, f, key, day, "feed"); response.Code != http.StatusConflict || created.Load() != 1 {
		t.Fatalf("retry after payment created a new transaction: %d %s", response.Code, response.Body)
	}
	if _, err := pool.Exec(context.Background(), `UPDATE promotion_campaigns SET starts_at=now()-interval '2 days', ends_at=now()-interval '1 day' WHERE id=$1`, campaignID); err != nil {
		t.Fatal(err)
	}
	assertVisible(false)
	var status string
	if err := pool.QueryRow(context.Background(), `SELECT status::text FROM promotion_campaigns WHERE id=$1`, campaignID).Scan(&status); err != nil || status != "completed" {
		t.Fatalf("expired promotion status=%s err=%v", status, err)
	}
}

func TestPromotionBannerCapacityUnderConcurrentCheckout(t *testing.T) {
	pool := promotionSecurityTestPool(t)
	ctx := context.Background()
	start := time.Now().In(bucharestLocation()).AddDate(0, 0, 45)
	day := start.Format("2006-01-02")
	fixtures := make([]promotionInvoiceFixture, homeBannerCapacity+1)
	for i := range fixtures {
		f := promotionCheckoutOrganizer(t, pool)
		fixtures[i] = f
		if _, err := pool.Exec(ctx, `UPDATE events SET end_time=$1 WHERE id=$2`, start.AddDate(0, 0, 3), f.eventID); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			_, _ = pool.Exec(ctx, `DELETE FROM promotion_campaigns WHERE event_id=$1 AND id<>$2`, f.eventID, f.campaignID)
		})
	}
	var stripeCalls atomic.Int32
	h := promotionCheckoutMock(t, pool, func(w http.ResponseWriter, r *http.Request) {
		stripeCalls.Add(1)
		_ = r.ParseForm()
		campaignID := r.Form.Get("metadata[pulse_promotion_campaign_id]")
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id": "cs_banner_" + campaignID, "url": "https://checkout.stripe.com/c/test/" + campaignID,
		})
	})
	var wg sync.WaitGroup
	var accepted atomic.Int32
	for i, f := range fixtures {
		wg.Go(func() {
			key := fmt.Sprintf("90111111-2222-4333-8444-%012d", i)
			response := callPromotionCheckout(ctx, h, f, key, day, "home_banner")
			switch response.Code {
			case http.StatusCreated:
				accepted.Add(1)
			case http.StatusConflict:
				if !strings.Contains(response.Body.String(), "5 locuri") {
					t.Errorf("unexpected conflict: %s", response.Body)
				}
			default:
				t.Errorf("unexpected response: %d %s", response.Code, response.Body)
			}
		})
	}
	wg.Wait()
	if accepted.Load() != homeBannerCapacity || stripeCalls.Load() != homeBannerCapacity {
		t.Fatalf("accepted %d checkouts, sent %d requests to Stripe", accepted.Load(), stripeCalls.Load())
	}
	checkAvailable := func(want int) {
		t.Helper()
		w := httptest.NewRecorder()
		h.HandleAvailability(w, httptest.NewRequest(http.MethodGet, "/dashboard/promotions/availability?plan=one_day&startDate="+day, nil))
		var response struct{ AvailableSlots int }
		if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &response) != nil || response.AvailableSlots != want {
			t.Fatalf("expected %d slots: %d %s", want, w.Code, w.Body)
		}
	}
	checkAvailable(0)
	var id, sessionID string
	if err := pool.QueryRow(ctx, `SELECT id, stripe_checkout_session_id FROM promotion_campaigns
WHERE placement='home_banner' AND status='pending_payment' AND starts_at=$1 ORDER BY id LIMIT 1`,
		time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, bucharestLocation())).Scan(&id, &sessionID); err != nil {
		t.Fatal(err)
	}
	if err := h.CancelCampaign(ctx, id, sessionID); err != nil {
		t.Fatal(err)
	}
	checkAvailable(1)
}

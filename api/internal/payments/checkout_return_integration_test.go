package payments

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/common"
	"pulse-api/internal/router"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stripe/stripe-go/v85"
)

func TestCreateCheckoutPreservesReturnClientAndReservationOnRetry(t *testing.T) {
	for _, clientName := range []string{"", checkoutClientNative, checkoutClientNativeWeb} {
		origin := ""
		if clientName == checkoutClientNativeWeb {
			origin = "http://localhost:8082"
		}
		name := clientName
		if name == "" {
			name = "web"
		}
		t.Run(name, func(t *testing.T) {
			pool := paymentSecurityTestPool(t)
			f := seedFreeBookingFixture(t, pool)
			ctx := context.Background()
			var key pgtype.UUID
			if err := pool.QueryRow(ctx, "SELECT gen_random_uuid()").Scan(&key); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() {
				_, _ = pool.Exec(context.Background(), "DELETE FROM checkout_requests WHERE request_key=$1", key)
			})
			eventID := common.UUIDToString(f.eventID)
			sessionID := "cs_test_return_" + eventID
			h := &CheckoutHandler{queries: db.New(pool), db: pool, appURL: "https://app.example.test", configured: true, expectedLiveModeKnown: true}
			var creates, retrievals atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method == http.MethodGet && r.URL.Path == "/v1/checkout/sessions/"+sessionID {
					retrievals.Add(1)
					if r.Header.Get("Stripe-Account") == "" {
						t.Error("connected account missing from Stripe replay")
					}
					w.Header().Set("Content-Type", "application/json")
					_ = json.NewEncoder(w).Encode(map[string]any{"id": sessionID, "url": "https://checkout.stripe.com/test", "status": "open", "livemode": false})
					return
				}
				creates.Add(1)
				if err := r.ParseForm(); err != nil {
					t.Error(err)
				}
				if r.Method != http.MethodPost || r.URL.Path != "/v1/checkout/sessions" || r.Header.Get("Stripe-Account") == "" || !strings.HasPrefix(r.Header.Get("Idempotency-Key"), "pulse-checkout-") {
					t.Errorf("unexpected Stripe checkout context: %s %s", r.Method, r.URL.Path)
				}
				if got, want := r.Form.Get("success_url"), h.checkoutSuccessURL(clientName, eventID, "{CHECKOUT_SESSION_ID}", origin); got != want {
					t.Errorf("success URL: got %q want %q", got, want)
				}
				if got, want := r.Form.Get("cancel_url"), h.checkoutCancelURL(clientName, eventID, origin); got != want {
					t.Errorf("cancel URL: got %q want %q", got, want)
				}
				if got := r.Form.Get("payment_intent_data[application_fee_amount]"); got != "400" {
					t.Errorf("Stripe commission: got %q want 400", got)
				}
				if got := r.Form.Get("line_items[1][price_data][unit_amount]"); got != "400" {
					t.Errorf("buyer ticketing fee: got %q want 400", got)
				}
				w.Header().Set("Content-Type", "application/json")
				_ = json.NewEncoder(w).Encode(map[string]any{"id": sessionID, "url": "https://checkout.stripe.com/test", "livemode": false})
			}))
			defer server.Close()
			h.client = stripe.NewClient("sk_test_fixture", stripe.WithBackends(stripe.NewBackendsWithConfig(&stripe.BackendConfig{URL: stripe.String(server.URL), HTTPClient: server.Client(), MaxNetworkRetries: stripe.Int64(0)})))
			expectedTotal := int64(5400)
			body, err := json.Marshal(CreateCheckoutRequest{
				Email: f.buyerEmail, Client: clientName, ReturnOrigin: origin,
				ExpectedTotalBani: &expectedTotal,
				Items:             []CheckoutItemRequest{{TicketTypeID: common.UUIDToString(f.paidTicketID), Quantity: 1}},
				BillingDetails:    BillingDetailsRequest{Type: "individual", Name: "Buyer", Address: "Address", City: "City", County: "County", Country: "RO"},
			})
			if err != nil {
				t.Fatal(err)
			}
			var original CreateCheckoutResponse
			for attempt := range 2 {
				r := httptest.NewRequest(http.MethodPost, "/events/"+eventID+"/checkout", strings.NewReader(string(body)))
				r.Header.Set("Idempotency-Key", common.UUIDToString(key))
				route := chi.NewRouteContext()
				route.URLParams.Add("id", eventID)
				r = r.WithContext(context.WithValue(ctx, chi.RouteCtxKey, route))
				w := httptest.NewRecorder()
				h.HandleCreateCheckout(w, r)
				if w.Code != http.StatusCreated {
					t.Fatalf("attempt %d: %d %s", attempt, w.Code, w.Body.String())
				}
				var response CreateCheckoutResponse
				if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
					t.Fatal(err)
				}
				if response.SessionID != sessionID || response.OrderID == "" || response.CheckoutURL != "https://checkout.stripe.com/test" {
					t.Fatalf("checkout identity missing: %+v", response)
				}
				if attempt == 0 {
					original = response
				} else if response != original {
					t.Fatalf("retry changed the checkout: %+v != %+v", response, original)
				}
			}
			var orders, sold int
			if err := pool.QueryRow(ctx, "SELECT count(*) FROM orders WHERE event_id=$1", f.eventID).Scan(&orders); err != nil {
				t.Fatal(err)
			}
			if err := pool.QueryRow(ctx, "SELECT tickets_sold FROM ticket_types WHERE id=$1", f.paidTicketID).Scan(&sold); err != nil {
				t.Fatal(err)
			}
			if creates.Load() != 1 || retrievals.Load() != 1 || orders != 1 || sold != 1 {
				t.Fatalf("retry changed checkout: Stripe creates=%d reads=%d orders=%d reserved=%d", creates.Load(), retrievals.Load(), orders, sold)
			}
		})
	}
}

func TestPreviousCheckoutWithoutQuoteOnlyProceedsWhenOrganizerAbsorbsFee(t *testing.T) {
	for _, test := range []struct {
		name          string
		nativeSheet   bool
		absorbsFee    bool
		wantStatus    int
		wantPurchases int
	}{
		{"web/buyer pays fee", false, false, http.StatusConflict, 0},
		{"web/organizer absorbs fee", false, true, http.StatusCreated, 1},
		{"native/buyer pays fee", true, false, http.StatusConflict, 0},
		{"native/organizer absorbs fee", true, true, http.StatusCreated, 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			pool := paymentSecurityTestPool(t)
			f := seedFreeBookingFixture(t, pool)
			ctx := context.Background()
			if _, err := pool.Exec(ctx, `UPDATE events SET organizer_absorbs_service_fee=$2 WHERE id=$1`, f.eventID, test.absorbsFee); err != nil {
				t.Fatal(err)
			}
			suffix := strings.ReplaceAll(f.eventID.String(), "-", "")
			accountID := "acct_" + suffix
			if _, err := pool.Exec(ctx, `UPDATE organizer_profiles SET stripe_account_id=$2 WHERE user_id=$1`, f.ownerID, accountID); err != nil {
				t.Fatal(err)
			}
			var key pgtype.UUID
			if err := pool.QueryRow(ctx, `SELECT gen_random_uuid()`).Scan(&key); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _, _ = pool.Exec(ctx, `DELETE FROM checkout_requests WHERE request_key=$1`, key) })
			var creates atomic.Int32
			sessionID := "cs_test_" + suffix
			intentID := "pi_" + suffix
			clientSecret := intentID + "_secret_previous"
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				creates.Add(1)
				if err := r.ParseForm(); err != nil || r.Method != http.MethodPost || r.Header.Get("Stripe-Account") != accountID {
					t.Errorf("unexpected Stripe request: %s %s %v", r.Method, r.URL.Path, err)
				}
				w.Header().Set("Content-Type", "application/json")
				if test.nativeSheet {
					if r.URL.Path != "/v1/payment_intents" || r.Form.Get("amount") != "5000" || r.Form.Get("application_fee_amount") != "400" {
						t.Error("native Stripe amount or fee changed")
					}
					_ = json.NewEncoder(w).Encode(stripe.PaymentIntent{
						ID: intentID, Amount: 5000, ApplicationFeeAmount: 400, Currency: stripe.CurrencyRON,
						CaptureMethod: stripe.PaymentIntentCaptureMethodAutomatic, Status: stripe.PaymentIntentStatusRequiresPaymentMethod,
						ClientSecret: clientSecret, Metadata: map[string]string{
							"spottr_order_id": r.Form.Get("metadata[spottr_order_id]"),
							"spottr_event_id": r.Form.Get("metadata[spottr_event_id]"),
							"spottr_client":   r.Form.Get("metadata[spottr_client]"),
						},
					})
					return
				}
				if r.URL.Path != "/v1/checkout/sessions" || r.Form.Get("line_items[0][price_data][unit_amount]") != "5000" || r.Form.Get("line_items[1][price_data][unit_amount]") != "" {
					t.Error("charged a price the previous client never confirmed")
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"id": sessionID, "url": "https://checkout.stripe.com/test"})
			}))
			defer server.Close()
			h := &CheckoutHandler{queries: db.New(pool), db: pool, configured: true, appURL: "https://app.example.test", expectedLiveModeKnown: true, publishableKey: "pk_test_previous"}
			h.client = stripe.NewClient("sk_test_fixture", stripe.WithBackends(stripe.NewBackendsWithConfig(&stripe.BackendConfig{
				URL: stripe.String(server.URL), HTTPClient: server.Client(), MaxNetworkRetries: stripe.Int64(0),
			})))
			// CheckoutScreen.tsx at 338c6f1 sends the same body on both platforms,
			// adding native_sheet on iOS/Android without a confirmed total on either.
			clientField := ""
			if test.nativeSheet {
				clientField = `,"client":"native_sheet"`
			}
			body := fmt.Sprintf(`{"email":%q,"items":[{"ticketTypeId":%q,"quantity":1}],"billingDetails":{"type":"individual","name":"Buyer","address":"Address","city":"City","county":"County","country":"RO"}%s}`, f.buyerEmail, f.paidTicketID.String(), clientField)
			r := httptest.NewRequest(http.MethodPost, "/api/v1/events/"+f.eventID.String()+"/tickets/purchase", strings.NewReader(body))
			r.Header.Set("Content-Type", "application/json")
			r.Header.Set("Idempotency-Key", key.String())
			w := httptest.NewRecorder()
			router.SetupRouter(router.HandlersConfig{PurchaseTickets: h.HandleCreateCheckout}).ServeHTTP(w, r)
			if w.Code != test.wantStatus {
				t.Fatalf("previous checkout returned %d, want %d: %s", w.Code, test.wantStatus, w.Body.String())
			}
			switch {
			case !test.absorbsFee:
				if !strings.Contains(w.Body.String(), "CHECKOUT_PRICE_CHANGED") {
					t.Fatalf("price rejection missing from response: %s", w.Body.String())
				}
			case test.nativeSheet:
				var response struct {
					Mode            string `json:"mode"`
					OrderID         string `json:"orderId"`
					PaymentIntentID string `json:"paymentIntentId"`
					ClientSecret    string `json:"paymentIntentClientSecret"`
					AccountID       string `json:"stripeAccountId"`
					PublishableKey  string `json:"publishableKey"`
					ExpiresAt       string `json:"expiresAt"`
				}
				if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil || response.Mode != "payment_sheet" || response.OrderID == "" || response.PaymentIntentID != intentID || response.ClientSecret != clientSecret || response.AccountID != accountID || response.PublishableKey != "pk_test_previous" {
					t.Fatal("previous native client could not read PaymentSheet response")
				}
				if _, err := time.Parse(time.RFC3339, response.ExpiresAt); err != nil {
					t.Fatal("previous native client could not read reservation expiry")
				}
			default:
				var response struct {
					CheckoutURL string `json:"checkoutUrl"`
					OrderID     string `json:"orderId"`
					SessionID   string `json:"sessionId"`
				}
				if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil || response.CheckoutURL == "" || response.OrderID == "" || response.SessionID != sessionID {
					t.Fatalf("previous client could not read checkout response: %+v %v", response, err)
				}
			}
			var orders, reserved int
			if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM orders WHERE event_id=$1), tickets_sold FROM ticket_types WHERE id=$2`, f.eventID, f.paidTicketID).Scan(&orders, &reserved); err != nil {
				t.Fatal(err)
			}
			if int(creates.Load()) != test.wantPurchases || orders != test.wantPurchases || reserved != test.wantPurchases {
				t.Fatalf("checkout side effects: Stripe sessions=%d orders=%d reserved=%d", creates.Load(), orders, reserved)
			}
		})
	}
}

func TestCheckoutReplayChecksStripeEvenWithFreshLegacyResponse(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	f := seedFreeBookingFixture(t, pool)
	h := &CheckoutHandler{queries: db.New(pool), db: pool, appURL: "https://app.example.test"}
	ctx := context.Background()
	var key pgtype.UUID
	if err := pool.QueryRow(ctx, "SELECT gen_random_uuid()").Scan(&key); err != nil {
		t.Fatal(err)
	}
	requestID, _, err := h.claimCheckoutRequest(ctx, key, f.buyerEmail, []byte("native-return-test"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(context.Background(), "DELETE FROM checkout_requests WHERE id=$1", requestID) })
	requestCtx := context.WithValue(ctx, checkoutRequestContextKey{}, requestID)
	expectedTotal := int64(5400)
	requestCtx = context.WithValue(requestCtx, expectedCheckoutTotalKey{}, &expectedTotal)
	order, _, _, _, account, _, err := h.reserveOrder(requestCtx, f.eventID, f.buyerID, f.buyerEmail, nil, map[string]int32{common.UUIDToString(f.paidTicketID): 1}, 1, "", BillingDetailsRequest{Type: "individual", Name: "Buyer", Address: "Address", City: "City", County: "County", Country: "RO"})
	if err != nil {
		t.Fatal(err)
	}
	sessionID := "cs_test_native_return_" + common.UUIDToString(order.ID)
	if _, err = pool.Exec(ctx, "UPDATE orders SET stripe_checkout_session_id=$1 WHERE id=$2", sessionID, order.ID); err != nil {
		t.Fatal(err)
	}
	legacy, _ := json.Marshal(map[string]string{"checkoutUrl": "https://checkout.stripe.com/test", "orderId": common.UUIDToString(order.ID)})
	if _, err = pool.Exec(ctx, "UPDATE checkout_requests SET response=$1 WHERE id=$2", legacy, requestID); err != nil {
		t.Fatal(err)
	}
	retrievals := 0
	status := stripe.CheckoutSessionStatusOpen
	var retrieveErr error
	h.retrieveSession = func(_ context.Context, id, connectedAccount string) (*stripe.CheckoutSession, error) {
		retrievals++
		if id != sessionID || connectedAccount != account {
			t.Fatalf("wrong Stripe context: %q %q", id, connectedAccount)
		}
		return &stripe.CheckoutSession{
			ID: id, URL: "https://checkout.stripe.com/current", Status: status,
			Metadata: map[string]string{"spottr_order_id": order.ID.String()},
		}, retrieveErr
	}
	replay := func(client string) (CreateCheckoutResponse, int) {
		w := httptest.NewRecorder()
		h.replayCheckoutRequest(w, httptest.NewRequest(http.MethodPost, "/checkout", nil), requestID, client)
		var result CreateCheckoutResponse
		if w.Code == http.StatusCreated {
			if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if result.OrderID != common.UUIDToString(order.ID) || result.SessionID != sessionID {
				t.Fatalf("replay lost checkout identity: %+v", result)
			}
		}
		return result, w.Code
	}
	if result, code := replay(""); code != http.StatusCreated || retrievals != 1 || result.CheckoutURL != "https://checkout.stripe.com/current" {
		t.Fatalf("open replay reused cached URL: %d %+v, calls=%d", code, result, retrievals)
	}
	status = stripe.CheckoutSessionStatusComplete
	for _, client := range []string{"", checkoutClientNative} {
		result, code := replay(client)
		if code != http.StatusCreated || result.CheckoutURL != h.checkoutSuccessURL(client, common.UUIDToString(f.eventID), sessionID) {
			t.Fatalf("completed replay used the wrong return route: %d %+v", code, result)
		}
	}
	if _, err = pool.Exec(ctx, "UPDATE orders SET stripe_charge_type='destination' WHERE id=$1", order.ID); err != nil {
		t.Fatal(err)
	}
	account = ""
	status = stripe.CheckoutSessionStatusOpen
	if result, code := replay(""); code != http.StatusCreated || result.CheckoutURL != "https://checkout.stripe.com/current" {
		t.Fatalf("destination checkout could not be resumed: %d %+v", code, result)
	}
	if state, _, err := h.reconcileCheckoutSession(ctx, sessionID, f.eventID.String()); err != nil || state != "pending" {
		t.Fatalf("destination return used the wrong Stripe context: status=%s err=%v", state, err)
	}
	retrieveErr = errors.New("provider unavailable")
	if _, code := replay(""); code != http.StatusTooEarly {
		t.Fatalf("unavailable provider should preserve original request: %d", code)
	}
	retrieveErr = nil
	status = stripe.CheckoutSessionStatusExpired
	if _, code := replay(checkoutClientNative); code != http.StatusConflict {
		t.Fatalf("expired session response: %d", code)
	}
	var orderStatus string
	var reserved int
	if err = pool.QueryRow(ctx, `SELECT o.status::text, t.tickets_sold FROM orders o JOIN ticket_types t ON t.event_id=o.event_id WHERE o.id=$1 AND t.id=$2`, order.ID, f.paidTicketID).Scan(&orderStatus, &reserved); err != nil || orderStatus != "failed" || reserved != 0 {
		t.Fatalf("expired checkout kept inventory: order=%s reserved=%d err=%v", orderStatus, reserved, err)
	}
	retrieveErr = errors.New("provider unavailable")
	if _, err = pool.Exec(ctx, "UPDATE orders SET status='completed' WHERE id=$1", order.ID); err != nil {
		t.Fatal(err)
	}
	if result, code := replay(""); code != http.StatusCreated || result.CheckoutURL != h.checkoutSuccessURL("", common.UUIDToString(f.eventID), sessionID) {
		t.Fatalf("locally completed order did not return to the app: %d %+v", code, result)
	}
}

func TestCheckoutIdempotencyRejectsSwitchingReturnClient(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	f := seedFreeBookingFixture(t, pool)
	h := &CheckoutHandler{queries: db.New(pool), db: pool}
	var key pgtype.UUID
	if err := pool.QueryRow(context.Background(), "SELECT gen_random_uuid()").Scan(&key); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/checkout", nil)
	req.Header.Set("Idempotency-Key", common.UUIDToString(key))
	payload := CreateCheckoutRequest{Email: f.buyerEmail}
	_, id, proceed := h.beginCheckoutRequest(httptest.NewRecorder(), req, f.eventID, f.buyerID, payload)
	if !proceed {
		t.Fatal("initial web request was not claimed")
	}
	t.Cleanup(func() { h.releaseUnreservedRequest(id) })
	payload.Client = checkoutClientNative
	w := httptest.NewRecorder()
	_, _, proceed = h.beginCheckoutRequest(w, req, f.eventID, f.buyerID, payload)
	if proceed || w.Code != http.StatusConflict {
		t.Fatalf("changed return client reused an intent: %d %s", w.Code, w.Body.String())
	}
}

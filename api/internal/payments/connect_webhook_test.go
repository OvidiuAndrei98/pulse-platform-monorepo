package payments

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stripe/stripe-go/v87"

	db "pulse-api/db/generated"
)

func TestConnectWebhookAcceptsSignedUnhandledEvent(t *testing.T) {
	secret := "whsec_connect_test_secret"
	signedPayload := stripe.GenerateTestSignedPayload(&stripe.UnsignedPayload{
		Payload: []byte(`{"id":"evt_connect_test","object":"event","api_version":"2025-01-27.acacia","type":"customer.created"}`),
		Secret:  secret,
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/stripe/connect/webhook", strings.NewReader(string(signedPayload.Payload)))
	req.Header.Set("Stripe-Signature", signedPayload.Header)
	response := httptest.NewRecorder()

	NewConnectWebhookHandler(nil, secret, nil).HandleStripeConnectWebhook(response, req)

	if response.Code != http.StatusOK {
		t.Fatalf("expected status %d, got %d", http.StatusOK, response.Code)
	}
}

// A delivery can be retried after both the API and the Snapshot destination
// have been upgraded. Keep the fixture independent of the installed SDK types.
func TestSignedPaymentSnapshotsAcrossEndiveUpgrade(t *testing.T) {
	deliver := func(t *testing.T, h *CheckoutHandler, f checkoutRetryFixture, kind, object, version string) {
		t.Helper()
		payload := fmt.Sprintf(`{"id":"evt_upgrade","object":"event","api_version":%q,"livemode":true,
"account":%q,"type":%q,"data":{"object":%s}}`, version, f.accountID, kind, object)
		signed := stripe.GenerateTestSignedPayload(&stripe.UnsignedPayload{Payload: []byte(payload), Secret: connectedTestSecret})
		req := httptest.NewRequest(http.MethodPost, "/api/v1/stripe/connect/webhook", strings.NewReader(payload))
		req.Header.Set("Stripe-Signature", signed.Header)
		w := httptest.NewRecorder()
		NewConnectWebhookHandler(h.queries, connectedTestSecret, h).HandleStripeConnectWebhook(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("%s snapshot %s returned %d", kind, version, w.Code)
		}
		assertCheckoutRetryState(t, h.db, f, "completed", 2, 2, false)
	}
	for _, snapshot := range []struct{ version, methods string }{
		{"2026-05-27.dahlia", `"payment_method_types":["card"]`},
		{"2026-11-18.endive", `"allowed_payment_method_types":["card"],"payment_method_types":["card"]`},
	} {
		t.Run("hosted/"+snapshot.version, func(t *testing.T) {
			pool := paymentSecurityTestPool(t)
			f := seedCheckoutRetryFixture(t, pool, "pending", 2, 10)
			h := &CheckoutHandler{db: pool, queries: db.New(pool), expectedLiveMode: true, expectedLiveModeKnown: true}
			object := fmt.Sprintf(`{"id":%q,"object":"checkout.session","livemode":true,"payment_status":"paid",
%s,"payment_intent":%q,"metadata":{"spottr_order_id":%q}}`, f.sessionID, snapshot.methods, f.paymentID, f.orderID.String())
			for range 2 {
				deliver(t, h, f, "checkout.session.completed", object, snapshot.version)
			}
		})
		t.Run("native/"+snapshot.version, func(t *testing.T) {
			_, h, f, _, _ := seedNativePaymentFixture(t)
			object := fmt.Sprintf(`{"id":%q,"object":"payment_intent","livemode":true,"status":"succeeded","amount":10000,
"amount_received":10000,"currency":"ron",%s,"capture_method":"automatic",
"metadata":{"spottr_order_id":%q,"spottr_event_id":%q,"spottr_client":"native_sheet"}}`, f.paymentID, snapshot.methods, f.orderID.String(), f.eventID.String())
			for range 2 {
				deliver(t, h, f, "payment_intent.succeeded", object, snapshot.version)
			}
		})
	}
}

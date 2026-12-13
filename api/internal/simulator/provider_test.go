package simulator

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/stripe/stripe-go/v87"
)

func TestDrainRetriesUnacknowledgedPaymentsWithoutReplayingHistory(t *testing.T) {
	p := NewProvider("http://127.0.0.1:8091")
	defer p.Close()
	for i := 0; i < 15000; i++ {
		id := fmt.Sprintf("already-delivered-%d", i)
		p.sessions[id] = &providerSession{ID: id, PaymentStatus: "paid", Delivered: true}
	}
	for _, id := range []string{"pending-a", "pending-b"} {
		p.sessions[id] = &providerSession{ID: id, PaymentStatus: "paid"}
	}
	p.sessions["unpaid"] = &providerSession{ID: "unpaid", PaymentStatus: "unpaid"}
	calls := map[string]int{}
	failA := true
	p.webhook = http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var event struct {
			Data struct {
				Object struct{ ID string } `json:"object"`
			} `json:"data"`
		}
		if err := json.NewDecoder(req.Body).Decode(&event); err != nil {
			t.Error(err)
			w.WriteHeader(400)
			return
		}
		id := event.Data.Object.ID
		calls[id]++
		if id == "pending-a" && failA {
			w.WriteHeader(500)
		}
	})
	if err := p.DrainPaid(context.Background()); err == nil {
		t.Fatal("failed delivery was silently accepted")
	}
	if len(calls) != 2 || calls["pending-a"] != 1 || calls["pending-b"] != 1 || p.sessions["pending-a"].Delivered || !p.sessions["pending-b"].Delivered {
		t.Fatalf("history replayed or one failure blocked another payment: %v", calls)
	}
	failA = false
	if err := p.DrainPaid(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(calls) != 2 || calls["pending-a"] != 2 || calls["pending-b"] != 1 || !p.sessions["pending-a"].Delivered {
		t.Fatalf("retry included already acknowledged results: %v", calls)
	}
}

func TestExplicitDuplicateConfirmationStillExercisesIdempotency(t *testing.T) {
	p := NewProvider("http://127.0.0.1:8091")
	defer p.Close()
	p.sessions["purchase"] = &providerSession{ID: "purchase", PaymentStatus: "unpaid"}
	calls := 0
	p.webhook = http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) { calls++ })
	if paid, err := p.ConfirmFault(context.Background(), "purchase", "duplicate-confirmation"); err != nil || !paid || calls != 2 {
		t.Fatalf("explicit duplicate was skipped: paid=%v calls=%d err=%v", paid, calls, err)
	}
	if err := p.DrainPaid(context.Background()); err != nil || calls != 2 {
		t.Fatalf("shutdown repeated a completed idempotency test: calls=%d err=%v", calls, err)
	}
}

func TestDrainHonorsCancellationAndPreservesUndeliveredResult(t *testing.T) {
	p := NewProvider("http://127.0.0.1:8091")
	defer p.Close()
	p.sessions["purchase"] = &providerSession{ID: "purchase", PaymentStatus: "paid"}
	calls := 0
	p.webhook = http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) { calls++ })
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := p.DrainPaid(ctx); !errors.Is(err, context.Canceled) || calls != 0 || p.sessions["purchase"].Delivered {
		t.Fatalf("cancelled drain lost its pending result: calls=%d err=%v", calls, err)
	}
}

func TestSimulatorReadsOnlySyntheticV2Accounts(t *testing.T) {
	p := &Provider{}
	id := "acct_sim_0123456789abcdef0123456789abcdef"
	for _, acct := range []string{id, "acct_other", "acct_sim_not_a_seed", "acct_sim_0123456789abcdef0123456789abcdeg"} {
		w := httptest.NewRecorder()
		p.serve(w, httptest.NewRequest(http.MethodGet, "/v2/core/accounts/"+acct, nil))
		if acct != id {
			if w.Code == 200 {
				t.Fatal("unexpected account lookup")
			}
			continue
		}
		var a stripe.V2CoreAccount
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &a) != nil || a.ID != id || a.Livemode || a.Configuration == nil || a.Configuration.Merchant == nil || a.Configuration.Recipient == nil {
			t.Fatal("missing sandbox account capabilities")
		}
	}
}

func TestSimulatorExpandsPaymentOnlyOnRequestAfterConfirmation(t *testing.T) {
	p := NewProvider("http://127.0.0.1:8091")
	defer p.Close()
	form := url.Values{
		"line_items[0][price_data][unit_amount]":         {"5000"},
		"line_items[0][quantity]":                        {"2"},
		"line_items[1][price_data][unit_amount]":         {"700"},
		"line_items[1][quantity]":                        {"1"},
		"metadata[spottr_order_id]":                      {"session-order"},
		"metadata[spottr_event_id]":                      {"session-event"},
		"payment_intent_data[application_fee_amount]":    {"700"},
		"payment_intent_data[metadata][spottr_order_id]": {"intent-order"},
		"payment_intent_data[metadata][spottr_event_id]": {"intent-event"},
	}
	request := func(method, path, body string) stripe.CheckoutSession {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Stripe-Account", "acct_sim_checkout")
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		req.Header.Set("Idempotency-Key", "simulation-fixture")
		w := httptest.NewRecorder()
		p.serve(w, req)
		var session stripe.CheckoutSession
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &session) != nil || session.PaymentIntent == nil {
			t.Fatalf("invalid simulated session response %d", w.Code)
		}
		return session
	}
	const path = "/v1/checkout/sessions"
	created := request(http.MethodPost, path, form.Encode())
	lookup := path + "/" + created.ID
	pi := request(http.MethodGet, lookup+"?expand%5B%5D=payment_intent", "").PaymentIntent
	if pi.Status == "succeeded" || pi.AmountReceived != 0 {
		t.Fatal("an unpaid session should not report money received")
	}
	p.webhook = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var event stripe.Event
		if json.NewDecoder(r.Body).Decode(&event) != nil || event.Data == nil || event.Data.Object["payment_intent"] != created.PaymentIntent.ID {
			t.Error("event must carry only the PaymentIntent reference")
		}
	})
	if ok, err := p.Confirm(context.Background(), created.ID, false); !ok || err != nil {
		t.Fatalf("confirm=%t err=%v", ok, err)
	}
	if ref := request(http.MethodGet, lookup, "").PaymentIntent; ref.ID != created.PaymentIntent.ID || ref.Status != "" {
		t.Fatal("unexpected expansion without expand parameter")
	}
	paid := request(http.MethodGet, lookup+"?expand%5B0%5D=payment_intent", "")
	pi = paid.PaymentIntent
	if paid.PaymentStatus != "paid" || paid.Status != "complete" || pi.ID != created.PaymentIntent.ID || pi.Livemode || pi.Status != "succeeded" ||
		pi.Currency != "ron" || pi.Amount != 10700 || pi.AmountReceived != pi.Amount || pi.ApplicationFeeAmount != 700 ||
		pi.Metadata["spottr_order_id"] != "intent-order" || pi.Metadata["spottr_event_id"] != "intent-event" ||
		paid.Metadata["spottr_order_id"] != "session-order" || paid.Metadata["spottr_event_id"] != "session-event" {
		t.Fatal("missing or fabricated payment details in simulator")
	}
}

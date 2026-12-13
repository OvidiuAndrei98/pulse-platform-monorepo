package payments

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stripe/stripe-go/v85"
	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
)

const thinTestSecret = "whsec_thin_fixture"
const connectedTestSecret = "whsec_snapshot_fixture"

func accountNotification(id, kind string) string {
	return fmt.Sprintf(`{"id":"evt_thin_fixture","object":"v2.core.event","type":%q,"livemode":false,"created":"2026-03-09T13:00:28.435Z","context":null,"related_object":{"type":"v2.core.account","id":%q,"url":"/v2/core/accounts/%s"}}`, kind, id, id)
}

func deliverAccountEvent(t *testing.T, handler http.HandlerFunc, secret, body string, want int, age time.Duration) {
	t.Helper()
	signed := stripe.GenerateTestSignedPayload(&stripe.UnsignedPayload{Payload: []byte(body), Secret: secret, Timestamp: time.Now().Add(-age)})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/stripe/connect/v2/webhook", strings.NewReader(body))
	req.Header.Set("Stripe-Signature", signed.Header)
	w := httptest.NewRecorder()
	handler(w, req)
	if w.Code != want {
		t.Fatalf("expected %d, got %d: %s", want, w.Code, w.Body.String())
	}
}

func TestConnectThinWebhookBoundary(t *testing.T) {
	h := NewConnectHandler(nil, "sk_test_fixture", "")
	valid := accountNotification("acct_fixture", "v2.core.account[requirements].updated")
	for _, disabled := range []http.HandlerFunc{
		h.AccountWebhook(""), h.AccountWebhook(thinTestSecret, connectedTestSecret, thinTestSecret),
		NewConnectHandler(nil, "", "").AccountWebhook(thinTestSecret),
	} {
		deliverAccountEvent(t, disabled, thinTestSecret, valid, 503, 0)
	}
	handler := h.AccountWebhook(thinTestSecret, connectedTestSecret)
	deliverAccountEvent(t, handler, connectedTestSecret, valid, 400, 0)
	deliverAccountEvent(t, handler, thinTestSecret, valid, 400, time.Hour)
	for _, body := range []string{
		"not json", `{"object":"event","type":"account.updated"}`,
		strings.Repeat("x", maxWebhookBodyBytes+1),
		strings.Replace(valid, `"livemode":false,`, "", 1),
		strings.Replace(valid, `"context":null`, `"context":"acct_other"`, 1),
		strings.Replace(valid, "/v2/core/accounts/acct_fixture", "/v2/core/accounts/acct_other", 1),
		strings.Replace(valid, `"type":"v2.core.account"`, `"type":"v2.core.account_person"`, 1),
		accountNotification("acct_../wrong", "v2.core.account.updated"),
	} {
		deliverAccountEvent(t, handler, thinTestSecret, body, 400, 0)
	}
	// Wrong environment and unrelated notifications have no database/API effects.
	deliverAccountEvent(t, handler, thinTestSecret, strings.Replace(valid, "false", "true", 1), 200, 0)
	deliverAccountEvent(t, handler, thinTestSecret, accountNotification("acct_unused", "v2.core.event_destination.ping"), 200, 0)
	deliverAccountEvent(t, handler, thinTestSecret, accountNotification("acct_unused", "v1.payment_intent.succeeded"), 200, 0)
	snapshot := NewConnectWebhookHandler(nil, connectedTestSecret, nil)
	deliverAccountEvent(t, snapshot.HandleStripeConnectWebhook, connectedTestSecret, valid, 400, 0)
}

func TestConnectThinAccountRefresh(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	f := seedFreeBookingFixture(t, pool)
	ctx := context.Background()
	q := db.New(pool)
	get := func() db.OrganizerProfiles {
		p, err := q.GetOrganizerProfile(ctx, f.ownerID)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	initial := get()
	id := initial.StripeAccountID.String
	var reads atomic.Int32
	var body atomic.Value
	valid := expressFixture(id)
	body.Store(strings.Replace(valid, `"status":"active"`, `"status":"restricted"`, 1))
	checkout := &CheckoutHandler{expectedLiveModeKnown: true}
	useNativeStripeMock(t, checkout, func(w http.ResponseWriter, r *http.Request) {
		reads.Add(1)
		if r.URL.Path != "/v2/core/accounts/"+id || r.Method != "GET" || r.Header.Get("Stripe-Context") != "" || r.Header.Get("Stripe-Account") != "" {
			t.Errorf("wrong target %s", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		response := body.Load().(string)
		if response == "" {
			w.WriteHeader(404)
			fmt.Fprint(w, `{"error":{"code":"resource_missing"}}`)
			return
		}
		fmt.Fprint(w, response)
	})
	h := NewConnectHandler(q, "sk_test_fixture", "")
	h.client = checkout.client
	handler := h.AccountWebhook(thinTestSecret, connectedTestSecret)
	event := accountNotification(id, "v2.core.account[configuration.merchant].capability_status_updated")
	deliverAccountEvent(t, handler, thinTestSecret, accountNotification("acct_unrelated", "v2.core.account.updated"), 200, 0)
	if reads.Load() != 0 {
		t.Fatal("retrieved an unrelated account")
	}
	deliverAccountEvent(t, handler, thinTestSecret, event, 200, 0)
	if p := get(); p.StripeChargesEnabled || !p.StripePayoutsEnabled || !p.StripeDetailsSubmitted {
		t.Fatal("capability change ignored")
	}
	snapshot := NewConnectWebhookHandler(q, connectedTestSecret, checkout)
	obsolete := fmt.Sprintf(`{"id":"evt_old","object":"event","type":"account.updated","account":%q,"data":{"object":{"id":%q,"charges_enabled":true,"deleted":true}}}`, id, id)
	deliverAccountEvent(t, snapshot.HandleStripeConnectWebhook, connectedTestSecret, obsolete, 200, 0)
	if p := get(); p.StripeChargesEnabled || p.StripeAccountID.String != id {
		t.Fatal("snapshot overwrote v2 account")
	}
	body.Store(valid)
	// A duplicate/late notification re-reads current state, never replays old flags.
	deliverAccountEvent(t, handler, thinTestSecret, event, 200, 0)
	if !get().StripeChargesEnabled {
		t.Fatal("disabled despite restoration")
	}
	for _, bad := range []string{"", expressFixture("acct_other"), strings.Replace(valid, `"livemode": false`, `"livemode": true`, 1)} {
		body.Store(bad)
		deliverAccountEvent(t, handler, thinTestSecret, event, 500, 0)
		if p := get(); !p.StripeChargesEnabled || p.StripeAccountID != initial.StripeAccountID {
			t.Fatal("lost association after failed read")
		}
	}
	body.Store(strings.Replace(valid, `"express"`, `"full"`, 1))
	req := httptest.NewRequest("GET", "/", nil).WithContext(context.WithValue(ctx, auth.UserIDKey, f.ownerID.String()))
	w := httptest.NewRecorder()
	h.HandleGetAccountStatus(w, req)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"stripeReconnectRequired":true`) || get().StripeChargesEnabled {
		t.Fatal("incompatible account not flagged")
	}
	w = httptest.NewRecorder()
	h.HandleCreateDashboardLoginLink(w, req)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "https://dashboard.stripe.com/test/"+id+"/dashboard") || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
		t.Fatalf("unexpected full dashboard response %d", w.Code)
	}
	w = httptest.NewRecorder()
	h.HandleCreateAccountLink(w, req)
	if w.Code != 409 {
		t.Fatalf("Full account could start Express onboarding: %d", w.Code)
	}
	body.Store(fmt.Sprintf(`{"object":"v2.core.account","id":%q,"livemode":false,"closed":true}`, id))
	closed := accountNotification(id, "v2.core.account.closed")
	deliverAccountEvent(t, handler, thinTestSecret, closed, 200, 0)
	cleared := get()
	if cleared.StripeAccountID.Valid || cleared.ConnectGeneration == initial.ConnectGeneration {
		t.Fatal("closed account still attached")
	}
	count := reads.Load()
	deliverAccountEvent(t, handler, thinTestSecret, closed, 200, 0)
	if reads.Load() != count || get().ConnectGeneration != cleared.ConnectGeneration {
		t.Fatal("duplicate closed event changed state")
	}
}

func TestConnectRevocationDuringAccountRefresh(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	f := seedFreeBookingFixture(t, pool)
	ctx := context.Background()
	q := db.New(pool)
	initial, err := q.GetOrganizerProfile(ctx, f.ownerID)
	if err != nil {
		t.Fatal(err)
	}
	id := initial.StripeAccountID.String
	revoked := fmt.Sprintf(`{"id":"evt_revoke","object":"event","type":"account.application.deauthorized","account":%q,"livemode":false,"data":{"object":{}}}`, id)
	checkout := &CheckoutHandler{expectedLiveModeKnown: true}
	started, release := make(chan struct{}), make(chan struct{}, 1)
	useNativeStripeMock(t, checkout, func(w http.ResponseWriter, r *http.Request) {
		close(started)
		select {
		case <-release:
		case <-r.Context().Done():
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, expressFixture(id))
	})
	h := NewConnectHandler(q, "sk_test_fixture", "")
	h.client = checkout.client
	pending := make(chan error, 1)
	go func() { _, _, e := h.syncAccount(ctx, initial); pending <- e }()
	defer close(release)
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("account refresh did not start")
	}
	snapshot := NewConnectWebhookHandler(q, connectedTestSecret, checkout)
	deliverAccountEvent(t, snapshot.HandleStripeConnectWebhook, connectedTestSecret, revoked, 200, 0)
	detached, err := q.GetOrganizerProfile(ctx, f.ownerID)
	if err != nil || detached.StripeAccountID.Valid || detached.ConnectGeneration == initial.ConnectGeneration {
		t.Fatal("revocation did not detach the account", err)
	}
	newID := initial.StripeAccountID
	newID.String += "_new"
	_, err = q.SetOrganizerStripeAccount(ctx, db.SetOrganizerStripeAccountParams{
		UserID: f.ownerID, ConnectGeneration: detached.ConnectGeneration,
		StripeAccountID: newID, StripeChargeType: initial.StripeChargeType,
	})
	if err != nil {
		t.Fatal(err)
	}
	// A repeated revocation and an old, successful account response must
	// neither detach nor enable the replacement account.
	deliverAccountEvent(t, snapshot.HandleStripeConnectWebhook, connectedTestSecret, revoked, 200, 0)
	release <- struct{}{}
	if err := <-pending; !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("previous association's refresh should be ignored: %v", err)
	}
	current, err := q.GetOrganizerProfile(ctx, f.ownerID)
	if err != nil || current.StripeAccountID != newID || current.StripeChargesEnabled || current.StripePayoutsEnabled {
		t.Fatal("replacement account was changed by an outdated delivery", err)
	}
}

func TestConnectDelayedStatusCannotUndoNewerSync(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	f := seedFreeBookingFixture(t, pool)
	ctx := context.Background()
	q := db.New(pool)
	profile, err := q.GetOrganizerProfile(ctx, f.ownerID)
	if err != nil {
		t.Fatal(err)
	}
	initial := expressFixture(profile.StripeAccountID.String)
	disabled := strings.Replace(initial, `"status":"active"`, `"status":"restricted"`, 1)
	checkout := &CheckoutHandler{}
	started, release := make(chan struct{}), make(chan struct{})
	var reads atomic.Int32
	useNativeStripeMock(t, checkout, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if reads.Add(1) == 1 {
			close(started)
			select {
			case <-release:
			case <-r.Context().Done():
				return
			}
			fmt.Fprint(w, initial)
			return
		}
		fmt.Fprint(w, disabled)
	})
	h := NewConnectHandler(q, "sk_test_fixture", "")
	h.client = checkout.client
	done := make(chan error, 1)
	go func() { _, _, e := h.syncAccount(ctx, profile); done <- e }()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		close(release)
		t.Fatal("slow read did not start")
	}
	_, _, err = h.syncAccount(ctx, profile)
	close(release)
	if err != nil {
		t.Fatal(err)
	}
	if err = <-done; err != nil {
		t.Fatal(err)
	}
	current, err := q.GetOrganizerProfile(ctx, f.ownerID)
	if err != nil || current.StripeChargesEnabled || reads.Load() != 3 {
		t.Fatalf("stale read won or retry missing: reads=%d err=%v", reads.Load(), err)
	}
}

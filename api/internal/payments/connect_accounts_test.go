package payments

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/stripe/stripe-go/v87"
	db "pulse-api/db/generated"
)

func expressFixture(id string) string {
	return expressFixtureForMode(id, false)
}

func expressFixtureForMode(id string, live bool) string {
	return fmt.Sprintf(`{
  "object": "v2.core.account", "id": %q, "livemode": %t, "dashboard": "express",
  "identity": {"country":"RO","entity_type":"company"},
  "defaults": {"currency":"ron", "responsibilities":{"fees_collector":"application","losses_collector":"stripe","requirements_collector":"stripe"}},
  "applied_configurations":["merchant","recipient"],
  "configuration": {
   "merchant":{"applied":true,"capabilities":{"card_payments":{"status":"active"},"stripe_balance":{"payouts":{"status":"active"}}}},
   "recipient":{"applied":true,"capabilities":{"stripe_balance":{"stripe_transfers":{"status":"active"},"payouts":{"status":"active"}}}}
  },
  "requirements":{"entries":[],"summary":{"minimum_deadline":null}}
 }`, id, live)
}

func mockExpressAccount(w http.ResponseWriter, r *http.Request) bool {
	id, ok := strings.CutPrefix(r.URL.Path, "/v2/core/accounts/")
	if r.Method != http.MethodGet || !ok || !connectAccountID.MatchString(id) {
		return false
	}
	w.Header().Set("Content-Type", "application/json")
	fmt.Fprint(w, expressFixture(id))
	return true
}

func checkIncludes(t *testing.T, fields []string) {
	t.Helper()
	for _, required := range []string{"identity", "defaults", "configuration.merchant", "configuration.recipient", "requirements"} {
		if !slices.Contains(fields, required) {
			t.Errorf("missing included field %s in %v", required, fields)
		}
	}
}

func TestConnectAccountCapabilities(t *testing.T) {
	t.Setenv("STRIPE_CONNECT_COUNTRY", "RO")
	type account = stripe.V2CoreAccount
	for _, tc := range []struct {
		name              string
		change            func(*account)
		compatible, ready bool
	}{
		{"verified", func(*account) {}, true, true},
		{"full", func(a *account) { a.Dashboard = "full" }, false, false},
		{"legacy fees", func(a *account) { a.Defaults.Responsibilities.FeesCollector = "application_express" }, false, false},
		{"organizer pays", func(a *account) { a.Defaults.Responsibilities.FeesCollector = "stripe" }, false, false},
		{"platform losses", func(a *account) { a.Defaults.Responsibilities.LossesCollector = "application" }, false, false},
		{"wrong collector", func(a *account) { a.Defaults.Responsibilities.RequirementsCollector = "application" }, false, false},
		{"closed", func(a *account) { a.Closed = true }, false, false},
		{"individual", func(a *account) { a.Identity.EntityType = "individual" }, false, false},
		{"country", func(a *account) { a.Identity.Country = "GB" }, false, false},
		{"currency", func(a *account) { a.Defaults.Currency = "eur" }, false, false},
		{"missing defaults", func(a *account) { a.Defaults = nil }, false, false},
		{"missing recipient", func(a *account) { a.Configuration.Recipient = nil }, false, false},
		{"removed merchant", func(a *account) { a.Configuration.Merchant.Applied = false }, false, false},
		{"missing card", func(a *account) { a.Configuration.Merchant.Capabilities.CardPayments = nil }, true, false},
		{"transfer disabled", func(a *account) {
			a.Configuration.Recipient.Capabilities.StripeBalance.StripeTransfers.Status = "inactive"
		}, true, false},
		{"payouts restricted", func(a *account) { a.Configuration.Merchant.Capabilities.StripeBalance.Payouts.Status = "restricted" }, true, false},
		{"recipient payouts pending", func(a *account) { a.Configuration.Recipient.Capabilities.StripeBalance.Payouts.Status = "pending" }, true, false},
		{"no requirements included", func(a *account) { a.Requirements = nil }, true, false},
		{"verification overdue", func(a *account) {
			a.Requirements.Summary.MinimumDeadline = &stripe.V2CoreAccountRequirementsSummaryMinimumDeadline{Status: "past_due"}
		}, true, false},
		{"entry due now", func(a *account) {
			a.Requirements.Entries = []*stripe.V2CoreAccountRequirementsEntry{{MinimumDeadline: &stripe.V2CoreAccountRequirementsEntryMinimumDeadline{Status: "currently_due"}}}
		}, true, false},
		{"future threshold", func(a *account) {
			a.Requirements.Summary.MinimumDeadline = &stripe.V2CoreAccountRequirementsSummaryMinimumDeadline{Status: "eventually_due"}
		}, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var a account
			if err := json.Unmarshal([]byte(expressFixture("acct_test")), &a); err != nil {
				t.Fatal(err)
			}
			tc.change(&a)
			s := accountStatus(&a, "direct")
			if s.compatible != tc.compatible || (s.charges && s.payouts && s.submitted) != tc.ready {
				t.Fatalf("unexpected status %+v", s)
			}
			if accountStatus(&a, "destination").compatible {
				t.Fatal("wrong charge type allowed")
			}
		})
	}
}

func TestConnectCheckoutRevalidatesV2(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	f := seedFreeBookingFixture(t, pool)
	ctx := context.Background()
	q := db.New(pool)
	p, err := q.GetOrganizerProfile(ctx, f.ownerID)
	if err != nil {
		t.Fatal(err)
	}
	id := p.StripeAccountID.String
	testAccount := expressFixture(id)
	liveAccount := expressFixtureForMode(id, true)
	for _, tc := range []struct {
		name, secret, body string
		want               bool
	}{
		{"test", "sk_test_fixture", testAccount, true},
		{"live", "sk_live_fixture", liveAccount, true},
		{"missing key", "", testAccount, false},
		{"unknown key", "unknown", testAccount, false},
		{"wrong account", "sk_test_fixture", expressFixture("acct_other"), false},
		{"live account in test", "sk_test_fixture", liveAccount, false},
		{"test account in live", "sk_live_fixture", testAccount, false},
		{"restricted card", "sk_live_fixture", strings.Replace(liveAccount, `"active"`, `"restricted"`, 1), false},
		{"organizer pays", "sk_live_fixture", strings.Replace(liveAccount, `"fees_collector":"application"`, `"fees_collector":"stripe"`, 1), false},
		{"platform losses", "sk_live_fixture", strings.Replace(liveAccount, `"losses_collector":"stripe"`, `"losses_collector":"application"`, 1), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := NewCheckoutHandler(q, pool, tc.secret, "", nil, nil, nil)
			useNativeStripeMock(t, h, func(w http.ResponseWriter, r *http.Request) {
				if r.Method != "GET" || r.URL.Path != "/v2/core/accounts/"+id || r.Header.Get("Stripe-Account") != "" {
					t.Errorf("wrong account read: %s %s", r.Method, r.URL.Path)
				}
				var fields []string
				for key, vals := range r.URL.Query() {
					if strings.HasPrefix(key, "include") {
						fields = append(fields, vals...)
					}
				}
				checkIncludes(t, fields)
				w.Header().Set("Content-Type", "application/json")
				fmt.Fprint(w, tc.body)
			})
			found, ok := h.verifySaleAccount(ctx, f.eventID)
			if ok != tc.want || (ok && found != id) {
				t.Fatalf("got eligible=%t, want %t", ok, tc.want)
			}
		})
	}
}

func TestConnectURLs(t *testing.T) {
	for _, raw := range []string{"https://accounts.stripe.com/r/abc#secret", "https://connect.stripe.com/setup/test"} {
		if !validStripeLink(raw, true) {
			t.Fatal(raw)
		}
	}
	for _, raw := range []string{"https://connect.stripe.com.evil.test/r", "http://accounts.stripe.com/r", "https://accounts.stripe.com@evil.test/r", "https://user@connect.stripe.com/express", "https://accounts.stripe.com:123/r", "//connect.stripe.com/"} {
		if validStripeLink(raw, true) {
			t.Fatal("accepted invalid Stripe URL")
		}
	}
	if validStripeLink("https://accounts.stripe.com/r/abc", false) {
		t.Fatal("accepted an onboarding link for a dashboard session")
	}
}

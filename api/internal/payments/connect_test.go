package payments

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
)

func TestExpressCreationRetry(t *testing.T) {
	t.Run("test", func(t *testing.T) { testExpressCreationRetry(t, "sk_test_fixture", false) })
	t.Run("live", func(t *testing.T) { testExpressCreationRetry(t, "sk_live_fixture", true) })
}

func testExpressCreationRetry(t *testing.T, secret string, live bool) {
	pool := paymentSecurityTestPool(t)
	f := seedFreeBookingFixture(t, pool)
	q := db.New(pool)
	ctx := context.WithValue(context.Background(), auth.UserIDKey, f.ownerID.String())
	ctx = context.WithValue(ctx, auth.RoleKey, "organizer")
	profile, err := q.GetOrganizerProfile(ctx, f.ownerID)
	if err != nil {
		t.Fatal(err)
	}
	cleared, err := q.ClearOrganizerStripeAccount(ctx, profile.StripeAccountID)
	if err != nil || cleared.ConnectGeneration == profile.ConnectGeneration {
		t.Fatal("disconnect", err)
	}
	account := "acct_" + f.ownerID.String()
	h := &CheckoutHandler{}
	attempts, links := 0, 0
	useNativeStripeMock(t, h, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if got := r.Header.Values("Stripe-Version"); len(got) != 1 || got[0] != "2026-11-18.endive" {
			t.Errorf("Express with Stripe-managed losses requires Endive on %s, got %v", r.URL.Path, got)
		}
		switch r.URL.Path {
		case "/v2/core/accounts":
			attempts++
			if r.Header.Get("Idempotency-Key") != "spottr-express-v2-"+cleared.ConnectGeneration.String() {
				t.Error("wrong generation")
			}
			var body struct {
				ContactEmail string `json:"contact_email"`
				Display      string `json:"display_name"`
				Dashboard    string
				Identity     struct {
					Country  string
					Entity   string `json:"entity_type"`
					Business struct {
						Name string `json:"registered_name"`
					} `json:"business_details"`
				}
				Configuration struct {
					Merchant struct {
						Capabilities map[string]struct{ Requested bool }
					}
					Recipient struct {
						Capabilities struct {
							Balance map[string]struct{ Requested bool } `json:"stripe_balance"`
						}
					}
				}
				Defaults struct {
					Currency         string
					Responsibilities map[string]string
				}
				Include  []string
				Metadata map[string]string
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Error(err)
			}
			if r.Method != "POST" || r.Header.Get("Stripe-Account") != "" || !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") ||
				body.Identity.Country != "RO" || body.Identity.Entity != "company" || body.Identity.Business.Name != profile.CompanyName ||
				body.Display != profile.CompanyName || body.ContactEmail == "" || body.Defaults.Currency != "ron" ||
				body.Metadata["spottr_organizer_id"] != f.ownerID.String() || body.Metadata["spottr_charge_type"] != "direct" ||
				body.Dashboard != "express" || len(body.Defaults.Responsibilities) != 2 || body.Defaults.Responsibilities["fees_collector"] != "application" ||
				body.Defaults.Responsibilities["losses_collector"] != "stripe" || !body.Configuration.Merchant.Capabilities["card_payments"].Requested ||
				!body.Configuration.Recipient.Capabilities.Balance["stripe_transfers"].Requested {
				t.Error("unexpected v2 create request")
			}
			checkIncludes(t, body.Include)
			if attempts == 1 {
				w.WriteHeader(400)
				fmt.Fprint(w, `{"error":{"type":"invalid_request_error","code":"account_controller_unsupported_configuration","message":"provider-only diagnostic"}}`)
				return
			}
			fmt.Fprint(w, expressFixtureForMode(account, live))
		case "/v2/core/account_links":
			links++
			var link struct {
				Account string
				UseCase struct {
					Type    string
					Onboard struct {
						Configurations json.RawMessage `json:"configurations"`
						Return         string          `json:"return_url"`
						Refresh        string          `json:"refresh_url"`
					} `json:"account_onboarding"`
				} `json:"use_case"`
			}
			if err := json.NewDecoder(r.Body).Decode(&link); err != nil {
				t.Error(err)
			}
			onboard := link.UseCase.Onboard
			if r.Method != "POST" || link.Account != account || link.UseCase.Type != "account_onboarding" || onboard.Configurations != nil || !strings.Contains(onboard.Return, "complete") || !strings.Contains(onboard.Refresh, "refresh") {
				t.Error("bad onboarding")
			}
			fmt.Fprintf(w, `{"object":"v2.core.account_link","account":%q,"livemode":%t,"url":"https://accounts.stripe.com/r/fixture#test"}`, account, live)
		default:
			if r.Method != http.MethodGet || r.URL.Path != "/v2/core/accounts/"+account {
				t.Errorf("unexpected Stripe request %s %s", r.Method, r.URL.Path)
			}
			w.WriteHeader(404)
			fmt.Fprint(w, `{"error":{"code":"resource_missing"}}`)
		}
	})
	handler := NewConnectHandler(q, secret, "https://example.test")
	handler.client = h.client
	call := func(fn http.HandlerFunc, want int) {
		w := httptest.NewRecorder()
		fn(w, httptest.NewRequest("POST", "/", nil).WithContext(ctx))
		if strings.Contains(w.Body.String(), "provider-only diagnostic") {
			t.Fatal("raw Stripe error propagated to organizer")
		}
		if w.Code != want {
			t.Fatalf("expected %d, got %d %s", want, w.Code, w.Body.String())
		}
	}
	if !live {
		for _, badKey := range []string{"", "unknown"} {
			unavailable := NewConnectHandler(q, badKey, "https://example.test")
			unavailable.client = h.client
			call(unavailable.HandleCreateAccountLink, http.StatusServiceUnavailable)
		}
	}
	if _, err = pool.Exec(ctx, `UPDATE organizer_profiles SET organizer_agreement_accepted_at=NULL WHERE user_id=$1`, f.ownerID); err != nil {
		t.Fatal(err)
	}
	call(handler.HandleCreateAccountLink, 403)
	if attempts != 0 || links != 0 {
		t.Fatal("sent onboarding request without recorded agreement")
	}
	if _, err = pool.Exec(ctx, `UPDATE organizer_profiles SET organizer_agreement_accepted_at=now() WHERE user_id=$1`, f.ownerID); err != nil {
		t.Fatal(err)
	}
	call(handler.HandleCreateAccountLink, 502)
	rejected, err := q.GetOrganizerProfile(ctx, f.ownerID)
	if err != nil || rejected.StripeAccountID.Valid || rejected.ConnectGeneration != cleared.ConnectGeneration ||
		attempts != 1 || links != 0 {
		t.Fatal("Stripe rejection must not change the association or trigger alternate onboarding", err)
	}
	call(handler.HandleCreateAccountLink, 200)
	if links != 1 {
		t.Fatal("expected exactly one onboarding link after successful retry")
	}
	call(handler.HandleGetAccountStatus, 502)
	current, err := q.GetOrganizerProfile(ctx, f.ownerID)
	if err != nil || current.StripeAccountID.String != account {
		t.Fatal("lost association", err)
	}
	next, err := q.ClearOrganizerStripeAccount(ctx, current.StripeAccountID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `INSERT INTO connect_creation_attempts(generation, started_at, accounts_api_version) VALUES($1,now()-interval '25 hours',2)`, next.ConnectGeneration); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM connect_creation_attempts WHERE generation IN ($1,$2)`, next.ConnectGeneration, cleared.ConnectGeneration)
	})
	call(handler.HandleCreateAccountLink, 409)
	// Even an unexpired attempt on the previous endpoint must not be replayed.
	if _, err = pool.Exec(ctx, `UPDATE connect_creation_attempts SET accounts_api_version=NULL,started_at=now() WHERE generation=$1`, next.ConnectGeneration); err != nil {
		t.Fatal(err)
	}
	call(handler.HandleCreateAccountLink, 409)
	if attempts != 2 {
		t.Fatal("created another account after ambiguous attempt")
	}
}

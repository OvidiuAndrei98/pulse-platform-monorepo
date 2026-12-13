package payments

import (
	"context"
	"errors"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stripe/stripe-go/v85"

	db "pulse-api/db/generated"
)

// Include-dependent fields are null by default, even on a successful create.
func connectIncludes() []*string {
	return stripe.StringSlice([]string{"configuration.merchant", "configuration.recipient", "defaults", "identity", "requirements"})
}

func connectCountry() string {
	if country := strings.TrimSpace(os.Getenv("STRIPE_CONNECT_COUNTRY")); country != "" {
		return strings.ToUpper(country)
	}
	return "RO"
}

func expressAccountParams(profile db.OrganizerProfiles, email string) *stripe.V2CoreAccountCreateParams {
	params := &stripe.V2CoreAccountCreateParams{
		ContactEmail: stripe.String(email),
		DisplayName:  stripe.String(profile.CompanyName),
		Dashboard:    stripe.String("express"),
		Identity: &stripe.V2CoreAccountCreateIdentityParams{
			Country: stripe.String(connectCountry()), EntityType: stripe.String("company"),
			BusinessDetails: &stripe.V2CoreAccountCreateIdentityBusinessDetailsParams{RegisteredName: stripe.String(profile.CompanyName)},
		},
		Defaults: &stripe.V2CoreAccountCreateDefaultsParams{
			Currency: stripe.String("ron"),
			Profile:  &stripe.V2CoreAccountCreateDefaultsProfileParams{DoingBusinessAs: stripe.String(profile.CompanyName)},
			// Stripe derives requirements_collector. Never substitute application losses.
			Responsibilities: &stripe.V2CoreAccountCreateDefaultsResponsibilitiesParams{
				FeesCollector: stripe.String("application"), LossesCollector: stripe.String("stripe"),
			},
		},
		Configuration: &stripe.V2CoreAccountCreateConfigurationParams{
			Merchant: &stripe.V2CoreAccountCreateConfigurationMerchantParams{
				Capabilities: &stripe.V2CoreAccountCreateConfigurationMerchantCapabilitiesParams{
					CardPayments: &stripe.V2CoreAccountCreateConfigurationMerchantCapabilitiesCardPaymentsParams{Requested: stripe.Bool(true)},
				},
			},
			Recipient: &stripe.V2CoreAccountCreateConfigurationRecipientParams{
				Capabilities: &stripe.V2CoreAccountCreateConfigurationRecipientCapabilitiesParams{
					StripeBalance: &stripe.V2CoreAccountCreateConfigurationRecipientCapabilitiesStripeBalanceParams{
						StripeTransfers: &stripe.V2CoreAccountCreateConfigurationRecipientCapabilitiesStripeBalanceStripeTransfersParams{Requested: stripe.Bool(true)},
					},
				},
			},
		},
		Metadata: map[string]string{
			"spottr_organizer_id": organizerIDString(profile.UserID),
			"spottr_charge_type":  directChargeType,
		},
		Include: connectIncludes(),
	}
	params.SetIdempotencyKey("spottr-express-v2-" + profile.ConnectGeneration.String())
	return params
}

var connectAccountID = regexp.MustCompile(`^acct_[a-zA-Z0-9_-]{1,250}$`)
var errInvalidConnectAccount = errors.New("invalid Stripe account response")

func validAccount(a *stripe.V2CoreAccount, live bool) bool {
	return a != nil && a.Object == "v2.core.account" && connectAccountID.MatchString(a.ID) && a.Livemode == live
}

func retrieveConnectAccount(ctx context.Context, client *stripe.Client, id string, live bool) (*stripe.V2CoreAccount, error) {
	if !connectAccountID.MatchString(id) {
		return nil, errInvalidConnectAccount
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	a, err := client.V2CoreAccounts.Retrieve(ctx, id, &stripe.V2CoreAccountRetrieveParams{Include: connectIncludes()})
	if err != nil {
		return nil, err
	}
	if !validAccount(a, live) || a.ID != id {
		return nil, errInvalidConnectAccount
	}
	return a, nil
}

func expressConfiguration(a *stripe.V2CoreAccount) bool {
	if a == nil || a.Closed || a.Dashboard != "express" || a.Identity == nil || !strings.EqualFold(a.Identity.Country, connectCountry()) ||
		a.Identity.EntityType != "company" || a.Defaults == nil || a.Defaults.Currency != stripe.CurrencyRON ||
		a.Configuration == nil || a.Configuration.Merchant == nil || !a.Configuration.Merchant.Applied ||
		a.Configuration.Recipient == nil || !a.Configuration.Recipient.Applied {
		return false
	}
	r := a.Defaults.Responsibilities
	return r != nil && r.FeesCollector == "application" && r.LossesCollector == "stripe" && r.RequirementsCollector == "stripe"
}

// Accounts v2 has no details_submitted. Only outstanding current or past
// requirements block onboarding. Future thresholds are not due yet.
func requirementsMet(r *stripe.V2CoreAccountRequirements) bool {
	if r == nil {
		return false
	}
	if r.Summary != nil && r.Summary.MinimumDeadline != nil && r.Summary.MinimumDeadline.Status != "eventually_due" {
		return false
	}
	for _, entry := range r.Entries {
		if entry == nil || entry.MinimumDeadline == nil || entry.MinimumDeadline.Status != "eventually_due" {
			return false
		}
	}
	return r.Summary != nil || r.Entries != nil
}

type connectStatus struct {
	compatible, charges, payouts, submitted bool
}

func accountStatus(a *stripe.V2CoreAccount, chargeType string) connectStatus {
	if chargeType != directChargeType || !expressConfiguration(a) {
		return connectStatus{}
	}
	status := connectStatus{compatible: true, submitted: requirementsMet(a.Requirements)}
	merchant := a.Configuration.Merchant.Capabilities
	recipient := a.Configuration.Recipient.Capabilities
	if merchant == nil || recipient == nil || recipient.StripeBalance == nil {
		return status
	}
	balance := recipient.StripeBalance
	status.charges = status.submitted && merchant.CardPayments != nil && merchant.CardPayments.Status == "active"
	status.payouts = merchant.StripeBalance != nil && merchant.StripeBalance.Payouts != nil && merchant.StripeBalance.Payouts.Status == "active" &&
		balance.StripeTransfers != nil && balance.StripeTransfers.Status == "active" && balance.Payouts != nil && balance.Payouts.Status == "active"
	return status
}

// Both the authenticated status refresh and Thin notifications read current
// state from Stripe. A delayed response must not overwrite a newer sync or a
// new association. Retry one conflict with a fresh read, never a cached result.
func (h *ConnectHandler) syncAccount(ctx context.Context, profile db.OrganizerProfiles) (db.OrganizerProfiles, bool, error) {
	id := profile.StripeAccountID
	for attempt := 0; attempt < 2; attempt++ {
		a, err := retrieveConnectAccount(ctx, h.client, id.String, h.live)
		if err != nil {
			return profile, false, err
		}
		if a.Closed {
			cleared, err := h.clearStripeAccount(ctx, id.String)
			return cleared, false, err
		}
		status := accountStatus(a, profile.StripeChargeType.String)
		updated, err := h.queries.UpdateOrganizerStripeAccountStatus(ctx, db.UpdateOrganizerStripeAccountStatusParams{
			StripeAccountID: id, ConnectGeneration: profile.ConnectGeneration, UpdatedAt: profile.UpdatedAt,
			StripeChargesEnabled: status.charges, StripePayoutsEnabled: status.payouts, StripeDetailsSubmitted: status.submitted,
		})
		if !errors.Is(err, pgx.ErrNoRows) {
			return updated, !status.compatible, err
		}
		current, err := h.queries.GetOrganizerByStripeAccount(ctx, id)
		if err != nil {
			return profile, false, err
		}
		if current.UserID != profile.UserID || current.ConnectGeneration != profile.ConnectGeneration {
			return profile, false, pgx.ErrNoRows
		}
		profile = current
	}
	return profile, false, errors.New("concurrent Stripe status update")
}

func validStripeLink(raw string, onboarding bool) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Path == "" {
		return false
	}
	return u.Host == "connect.stripe.com" || (onboarding && u.Host == "accounts.stripe.com")
}

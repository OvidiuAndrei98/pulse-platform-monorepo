package payments

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stripe/stripe-go/v85"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/common"
	"pulse-api/internal/organizer"
	"pulse-api/internal/router"
)

type ConnectHandler struct {
	queries   *db.Queries
	client    *stripe.Client
	appURL    string
	live      bool
	modeKnown bool
}

type ConnectAccountLinkResponse struct {
	URL string `json:"url"`
}

const directChargeType = "direct"

func NewConnectHandler(queries *db.Queries, stripeSecret, appURL string) *ConnectHandler {
	if appURL == "" {
		appURL = "http://localhost:3000"
	}
	live, known := stripeSecretLiveMode(stripeSecret)
	return &ConnectHandler{
		queries:   queries,
		client:    stripe.NewClient(stripeSecret, stripe.WithBackends(stripe.NewBackendsWithConfig(&stripe.BackendConfig{LeveledLogger: &stripe.LeveledLogger{Level: stripe.LevelNull}}))),
		appURL:    strings.TrimRight(appURL, "/"),
		live:      live,
		modeKnown: known,
	}
}

func (h *ConnectHandler) HandleCreateAccountLink(w http.ResponseWriter, r *http.Request) {
	client := r.URL.Query().Get("client")
	if !common.ValidOrganizerClient(client) {
		router.RespondWithError(w, http.StatusBadRequest, "Client invalid")
		return
	}
	userID, profile, ok := h.getVerifiedOrganizerProfile(w, r)
	if !ok {
		return
	}

	stripeAccountID := profile.StripeAccountID.String
	w.Header().Set("Cache-Control", "private, no-store")
	if !h.modeKnown {
		router.RespondWithError(w, http.StatusServiceUnavailable, "Stripe indisponibil")
		return
	}
	if profile.StripeAccountID.Valid {
		a, err := retrieveConnectAccount(r.Context(), h.client, stripeAccountID, h.live)
		if err != nil {
			router.RespondWithError(w, 502, "Verificarea Stripe a eșuat. Reîncearcă.")
			return
		}
		if !expressConfiguration(a) || profile.StripeChargeType.String != directChargeType {
			router.RespondWithError(w, 409, "Cont incompatibil. Contactează Spottr pentru reconectare Express.")
			return
		}
	}
	if !profile.StripeAccountID.Valid {
		user, err := h.queries.GetUserByID(r.Context(), userID)
		if err != nil {
			router.RespondWithError(w, http.StatusInternalServerError, "Utilizatorul nu a putut fi incarcat")
			return
		}

		params := expressAccountParams(profile, user.Email)
		if _, err = h.queries.BeginConnectCreation(r.Context(), db.BeginConnectCreationParams{UserID: userID, Generation: profile.ConnectGeneration}); err != nil {
			router.RespondWithError(w, 409, "Verifică asocierea contului cu Spottr înainte de o nouă încercare.")
			return
		}
		account, err := h.client.V2CoreAccounts.Create(r.Context(), params)
		if err != nil || !validAccount(account, h.live) || !expressConfiguration(account) {
			var se *stripe.V2RawError
			if errors.As(err, &se) {
				log.Printf("Express creation rejected code=%s status=%d", se.Code, se.HTTPStatusCode)
			} else {
				log.Print("Express account creation was not confirmed")
			}
			router.RespondWithError(w, 502, "Stripe nu a confirmat configurația Express. Contactează Spottr.")
			return
		}

		stripeAccountID = account.ID
		status := accountStatus(account, directChargeType)
		_, err = h.queries.SetOrganizerStripeAccount(r.Context(), db.SetOrganizerStripeAccountParams{
			UserID: userID, ConnectGeneration: profile.ConnectGeneration,
			StripeAccountID:        pgtype.Text{String: account.ID, Valid: true},
			StripeChargesEnabled:   status.charges,
			StripePayoutsEnabled:   status.payouts,
			StripeDetailsSubmitted: status.submitted,
			StripeChargeType:       pgtype.Text{String: directChargeType, Valid: true},
		})
		if err != nil {
			router.RespondWithError(w, http.StatusInternalServerError, "Contul Stripe nu a putut fi asociat organizatorului")
			return
		}
	}

	link, err := h.client.V2CoreAccountLinks.Create(r.Context(), &stripe.V2CoreAccountLinkCreateParams{
		Account: stripe.String(stripeAccountID),
		UseCase: &stripe.V2CoreAccountLinkCreateUseCaseParams{
			Type: stripe.String("account_onboarding"),
			AccountOnboarding: &stripe.V2CoreAccountLinkCreateUseCaseAccountOnboardingParams{
				Configurations: stripe.StringSlice([]string{"merchant", "recipient"}),
				RefreshURL:     stripe.String(common.OrganizerReturnURL(h.appURL, client, "connect", "refresh", "")),
				ReturnURL:      stripe.String(common.OrganizerReturnURL(h.appURL, client, "connect", "complete", "")),
			},
		},
	})
	if err != nil || link == nil || link.Object != "v2.core.account_link" || link.Account != stripeAccountID || link.Livemode != h.live || !validStripeLink(link.URL, true) {
		router.RespondWithError(w, http.StatusBadGateway, "Linkul Stripe pentru configurarea platilor nu a putut fi creat")
		return
	}

	router.RespondWithJSON(w, http.StatusOK, ConnectAccountLinkResponse{URL: link.URL})
}

func (h *ConnectHandler) HandleGetAccountStatus(w http.ResponseWriter, r *http.Request) {
	_, profile, ok := h.getOrganizerProfile(w, r)
	if !ok {
		return
	}

	w.Header().Set("Cache-Control", "private, no-store")
	if !profile.StripeAccountID.Valid {
		router.RespondWithJSON(w, http.StatusOK, organizer.MapOrganizerProfile(profile))
		return
	}
	if !h.modeKnown {
		router.RespondWithError(w, http.StatusServiceUnavailable, "Stripe indisponibil")
		return
	}
	profile, reconnect, err := h.syncAccount(r.Context(), profile)
	if err != nil {
		router.RespondWithError(w, http.StatusBadGateway, "Starea contului Stripe nu a putut fi actualizata")
		return
	}
	result := organizer.MapOrganizerProfile(profile)
	result.StripeReconnectRequired = reconnect
	router.RespondWithJSON(w, http.StatusOK, result)
}

func (h *ConnectHandler) HandleCreateDashboardLoginLink(w http.ResponseWriter, r *http.Request) {
	_, profile, ok := h.getOrganizerProfile(w, r)
	if !ok {
		return
	}

	if !profile.StripeAccountID.Valid || profile.StripeAccountID.String == "" || !profile.StripeChargeType.Valid || profile.StripeChargeType.String != directChargeType {
		router.RespondWithError(w, http.StatusConflict, "Conecteaza mai intai contul Stripe")
		return
	}

	w.Header().Set("Cache-Control", "private, no-store")
	if !h.modeKnown {
		router.RespondWithError(w, http.StatusServiceUnavailable, "Stripe indisponibil")
		return
	}
	a, err := retrieveConnectAccount(r.Context(), h.client, profile.StripeAccountID.String, h.live)
	if err != nil {
		router.RespondWithError(w, http.StatusBadGateway, "Stripe indisponibil")
		return
	}
	// Full accounts can still open their history. The v2 sales check rejects them.
	if !a.Closed && a.Dashboard == "full" {
		base := "https://dashboard.stripe.com"
		if !h.live {
			base += "/test"
		}
		router.RespondWithJSON(w, http.StatusOK, ConnectAccountLinkResponse{URL: base + "/" + a.ID + "/dashboard"})
		return
	}
	if a.Closed || a.Dashboard != "express" {
		router.RespondWithError(w, http.StatusConflict, "Dashboard indisponibil")
		return
	}
	// Express Dashboard login links are a separate Stripe API from Account Links.
	link, err := h.client.V1LoginLinks.Create(r.Context(), &stripe.LoginLinkCreateParams{Account: stripe.String(a.ID)})
	if err != nil || link == nil || !validStripeLink(link.URL, false) {
		router.RespondWithError(w, http.StatusBadGateway, "Stripe indisponibil")
		return
	}
	router.RespondWithJSON(w, http.StatusOK, ConnectAccountLinkResponse{URL: link.URL})
}

// HandleDisconnectAccount stops using the Stripe account for new Spottr sales.
// It does not close the organizer's Stripe account. Existing orders keep their
// immutable Stripe account context for fulfillment and reconciliation.
func (h *ConnectHandler) HandleDisconnectAccount(w http.ResponseWriter, r *http.Request) {
	_, profile, ok := h.getOrganizerProfile(w, r)
	if !ok {
		return
	}

	if !profile.StripeAccountID.Valid || profile.StripeAccountID.String == "" {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	stripeAccountID := profile.StripeAccountID.String
	if _, err := h.clearStripeAccount(r.Context(), stripeAccountID); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		router.RespondWithError(w, http.StatusInternalServerError, "Legatura cu contul Stripe nu a putut fi eliminata")
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (h *ConnectHandler) clearStripeAccount(ctx context.Context, stripeAccountID string) (db.OrganizerProfiles, error) {
	return h.queries.ClearOrganizerStripeAccount(ctx, pgtype.Text{String: stripeAccountID, Valid: stripeAccountID != ""})
}

func (h *ConnectHandler) getVerifiedOrganizerProfile(w http.ResponseWriter, r *http.Request) (pgtype.UUID, db.OrganizerProfiles, bool) {
	userID, profile, ok := h.getOrganizerProfile(w, r)
	if !ok {
		return pgtype.UUID{}, db.OrganizerProfiles{}, false
	}
	if !organizer.IsVerified(profile) {
		router.RespondWithError(w, http.StatusForbidden, "Profilul organizatorului trebuie validat inainte de configurarea platilor")
		return pgtype.UUID{}, db.OrganizerProfiles{}, false
	}
	if !profile.OrganizerAgreementVersion.Valid || profile.OrganizerAgreementVersion.String != organizer.AgreementVersion || !profile.OrganizerAgreementAcceptedAt.Valid {
		router.RespondWithError(w, http.StatusForbidden, "Accepta acordul pentru organizatori inainte de configurarea Stripe")
		return pgtype.UUID{}, db.OrganizerProfiles{}, false
	}

	return userID, profile, true
}

func (h *ConnectHandler) getOrganizerProfile(w http.ResponseWriter, r *http.Request) (pgtype.UUID, db.OrganizerProfiles, bool) {
	userIDString, err := auth.GetUserIDFromContext(r.Context())
	if err != nil {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return pgtype.UUID{}, db.OrganizerProfiles{}, false
	}

	var userID pgtype.UUID
	if err := userID.Scan(userIDString); err != nil || !userID.Valid {
		router.RespondWithError(w, http.StatusBadRequest, "ID utilizator invalid")
		return pgtype.UUID{}, db.OrganizerProfiles{}, false
	}

	profile, err := h.queries.GetOrganizerProfile(r.Context(), userID)
	if err != nil {
		router.RespondWithError(w, http.StatusNotFound, "Profilul organizatorului nu a fost gasit")
		return pgtype.UUID{}, db.OrganizerProfiles{}, false
	}
	return userID, profile, true
}

func organizerIDString(id pgtype.UUID) string {
	return common.UUIDToString(id)
}

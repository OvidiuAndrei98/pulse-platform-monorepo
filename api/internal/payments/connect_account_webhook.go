package payments

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stripe/stripe-go/v85"
)

// Stripe sends these Thin notifications to the platform ("Your account").
// Direct charges still arrive as Snapshots on a different destination.
func (h *ConnectHandler) AccountWebhook(secret string, snapshotSecrets ...string) http.HandlerFunc {
	secret = strings.TrimSpace(secret)
	for _, snapshotSecret := range snapshotSecrets {
		if secret == strings.TrimSpace(snapshotSecret) {
			secret = ""
		}
	}
	if secret == "" || !h.modeKnown {
		log.Print("Stripe Accounts webhook disabled: missing or conflicting destination secret or unknown key mode")
		return func(w http.ResponseWriter, _ *http.Request) {
			http.Error(w, "Webhook is not configured", http.StatusServiceUnavailable)
		}
	}
	return func(w http.ResponseWriter, r *http.Request) {
		payload, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxWebhookBodyBytes))
		if err != nil {
			http.Error(w, "Invalid webhook payload", http.StatusBadRequest)
			return
		}
		notification, err := h.client.ParseEventNotification(payload, r.Header.Get("Stripe-Signature"), secret)
		if err != nil {
			http.Error(w, "Invalid webhook notification", http.StatusBadRequest)
			return
		}
		event := notification.GetEventNotification()
		// The typed union does not expose a common related_object field or
		// distinguish livemode=false from an omitted flag.
		var envelope struct {
			Livemode *bool                           `json:"livemode"`
			Related  stripe.V2CoreEventRelatedObject `json:"related_object"`
		}
		if event.Object != "v2.core.event" || event.ID == "" || event.Type == "" || event.Created.IsZero() ||
			json.Unmarshal(payload, &envelope) != nil || envelope.Livemode == nil {
			http.Error(w, "Invalid event", http.StatusBadRequest)
			return
		}
		if event.Livemode != h.live || !isAccountNotification(event.Type) {
			w.WriteHeader(http.StatusOK)
			return
		}
		// This integration authenticates as the platform. Never follow an
		// event-provided URL or act in a connected account's context.
		related := envelope.Related
		if event.Context != nil || related.Type != "v2.core.account" || !connectAccountID.MatchString(related.ID) ||
			related.URL != "/v2/core/accounts/"+related.ID {
			http.Error(w, "Invalid account reference", http.StatusBadRequest)
			return
		}
		profile, err := h.queries.GetOrganizerByStripeAccount(r.Context(), pgtype.Text{String: related.ID, Valid: true})
		if err == nil {
			_, _, err = h.syncAccount(r.Context(), profile)
		}
		// Ignore events for unrelated or disconnected accounts. A failed
		// refresh of a linked account must be retried by Stripe.
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			log.Printf("Stripe account refresh failed: event=%s", event.ID)
			http.Error(w, "Webhook processing failed", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusOK)
	}
}

func isAccountNotification(kind string) bool {
	switch kind {
	case "v2.core.account.created", "v2.core.account.updated", "v2.core.account.closed",
		"v2.core.account[configuration.merchant].updated",
		"v2.core.account[configuration.merchant].capability_status_updated",
		"v2.core.account[configuration.recipient].updated",
		"v2.core.account[configuration.recipient].capability_status_updated",
		"v2.core.account[defaults].updated", "v2.core.account[identity].updated",
		"v2.core.account[requirements].updated", "v2.core.account[future_requirements].updated":
		return true
	}
	return false
}

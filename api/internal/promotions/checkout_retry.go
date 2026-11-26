package promotions

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stripe/stripe-go/v85"

	"pulse-api/internal/common"
	"pulse-api/internal/router"
)

// Serialize the same owner's key through reservation. Release the lock before
// consulting Stripe so retries never block unrelated placement reservations.
func (h *Handler) replayPromotionCheckout(w http.ResponseWriter, r *http.Request, tx pgx.Tx, organizerID, key pgtype.UUID, hash []byte) bool {
	ctx := r.Context()
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('promotion-checkout:' || $1::uuid::text || ':' || $2::uuid::text, 0))`, organizerID, key); err != nil {
		router.RespondWithError(w, http.StatusServiceUnavailable, "Cererea de promovare nu a putut fi verificata")
		return true
	}
	var id pgtype.UUID
	var storedHash []byte
	var status string
	var sessionID pgtype.Text
	var liveMode pgtype.Bool
	var amount int64
	var eventPublic bool
	err := tx.QueryRow(ctx, `SELECT campaign.id, campaign.checkout_request_hash, campaign.status::text, campaign.stripe_checkout_session_id,
       campaign.stripe_livemode, campaign.amount_bani, event.status='published' AND event.end_time>clock_timestamp()
FROM promotion_campaigns campaign JOIN events event ON event.id=campaign.event_id
WHERE campaign.organizer_id=$1 AND campaign.checkout_request_key=$2`, organizerID, key).
		Scan(&id, &storedHash, &status, &sessionID, &liveMode, &amount, &eventPublic)
	if errors.Is(err, pgx.ErrNoRows) {
		return false
	}
	_ = tx.Rollback(ctx)
	if err != nil {
		router.RespondWithError(w, http.StatusServiceUnavailable, "Cererea de promovare nu a putut fi verificata")
		return true
	}
	if !bytes.Equal(hash, storedHash) {
		router.RespondWithError(w, http.StatusConflict, "Cheia cererii a fost deja folosita pentru alte date")
		return true
	}
	if status != "pending_payment" || !eventPublic {
		router.RespondWithError(w, http.StatusConflict, "Verifica starea acestei plati in lista de promovari")
		return true
	}
	if !sessionID.Valid || sessionID.String == "" {
		w.Header().Set("Retry-After", "3")
		router.RespondWithError(w, http.StatusTooEarly, "Sesiunea de plata este inca in pregatire sau verificare")
		return true
	}
	campaignID := common.UUIDToString(id)
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	session, err := h.client.V1CheckoutSessions.Retrieve(ctx, sessionID.String, nil)
	if err != nil || !validCampaignCheckout(session, campaignID, sessionID.String, amount, liveMode) {
		router.RespondWithError(w, http.StatusBadGateway, "Plata promovarii nu a putut fi verificata")
		return true
	}
	if session.Status != stripe.CheckoutSessionStatusOpen || session.URL == "" {
		router.RespondWithError(w, http.StatusConflict, "Verifica starea acestei plati in lista de promovari")
		return true
	}
	h.respondWithPromotionCheckout(w, r, id, session)
	return true
}

func (h *Handler) respondWithPromotionCheckout(w http.ResponseWriter, r *http.Request, campaignID pgtype.UUID, session *stripe.CheckoutSession) {
	// Stripe can answer after an event or its reservation has been cancelled.
	// Only publish a link that is still bound to a payable campaign.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 3*time.Second)
	defer cancel()
	var payable bool
	if err := h.pool.QueryRow(ctx, `SELECT EXISTS (
	SELECT 1 FROM promotion_campaigns campaign JOIN events event ON event.id=campaign.event_id
	WHERE campaign.id=$1 AND campaign.status='pending_payment' AND campaign.stripe_checkout_session_id=$2
	  AND event.status='published' AND event.end_time>clock_timestamp()
)`, campaignID, session.ID).Scan(&payable); err != nil {
		router.RespondWithError(w, http.StatusServiceUnavailable, "Disponibilitatea promovarii nu a putut fi verificata")
		return
	}
	if !payable {
		router.RespondWithError(w, http.StatusConflict, "Verifica starea acestei plati in lista de promovari")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	router.RespondWithJSON(w, http.StatusCreated, map[string]string{"checkoutUrl": session.URL, "campaignId": common.UUIDToString(campaignID)})
}

func (h *Handler) expireUnusablePromotionCheckout(ctx context.Context, campaignID pgtype.UUID, session *stripe.CheckoutSession, reason string) {
	expired, err := h.client.V1CheckoutSessions.Expire(ctx, session.ID, nil)
	if err == nil && expired != nil && expired.ID == session.ID && expired.Status == stripe.CheckoutSessionStatusExpired {
		_ = h.queries.CancelPendingPromotionCampaign(ctx, campaignID)
		return
	}
	_ = h.flagCheckoutReview(ctx, campaignID, reason, session.ID, "", pgtype.Bool{Bool: session.Livemode, Valid: true})
}

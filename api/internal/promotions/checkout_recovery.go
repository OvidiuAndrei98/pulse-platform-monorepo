package promotions

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stripe/stripe-go/v87"

	db "pulse-api/db/generated"
	"pulse-api/internal/common"
)

var (
	errPromotionSessionPreparation = errors.New("promotion checkout session could not be prepared")
	errPromotionSessionPersistence = errors.New("promotion checkout session could not be saved")
	errPromotionFiscalConfig       = errors.New("live promotion cannot be invoiced")
)

// Snapshot Stripe inputs in the reservation transaction. A recovery attempt
// must send the same parameters and key, even if catalog or event data changed.
type promotionStripeRequest struct {
	StripeAPIVersion string
	SuccessURL       string
	CancelURL        string
	CustomerEmail    string
	Name             string
	Description      string
	AmountBani       int64
	AllowLive        bool
}

func (h *Handler) publishPromotionCheckout(ctx context.Context, campaignID pgtype.UUID, request promotionStripeRequest, expiresAt time.Time) (*stripe.CheckoutSession, error) {
	id := common.UUIDToString(campaignID)
	metadata := map[string]string{"pulse_promotion_campaign_id": id}
	params := &stripe.CheckoutSessionCreateParams{
		Mode: stripe.String("payment"), SuccessURL: stripe.String(request.SuccessURL), CancelURL: stripe.String(request.CancelURL),
		CustomerEmail: stripe.String(request.CustomerEmail), ExpiresAt: stripe.Int64(expiresAt.Unix()),
		Metadata:          metadata,
		PaymentIntentData: &stripe.CheckoutSessionCreatePaymentIntentDataParams{Metadata: metadata, ReceiptEmail: stripe.String(request.CustomerEmail)},
		LineItems: []*stripe.CheckoutSessionCreateLineItemParams{{Quantity: stripe.Int64(1), PriceData: &stripe.CheckoutSessionCreateLineItemPriceDataParams{
			Currency: stripe.String("ron"), UnitAmount: stripe.Int64(request.AmountBani),
			ProductData: &stripe.CheckoutSessionCreateLineItemPriceDataProductDataParams{Name: stripe.String(request.Name), Description: stripe.String(request.Description)},
		}}},
	}
	switch request.StripeAPIVersion {
	case stripe.APIVersion:
		params.AllowedPaymentMethodTypes = stripe.StringSlice([]string{"card"})
	case "":
		// Pre-Endive reservations have no version. A retry must reproduce
		// the original request for the same Stripe idempotency key.
		params.Headers = http.Header{"Stripe-Version": {"2026-05-27.dahlia"}}
		params.AddExtra("payment_method_types[0]", "card")
	default:
		return nil, errPromotionSessionPreparation
	}
	params.SetIdempotencyKey("pulse-promotion-" + id)
	providerCtx, cancelProvider := context.WithTimeout(ctx, 20*time.Second)
	session, err := h.client.V1CheckoutSessions.Create(providerCtx, params)
	cancelProvider()
	if err != nil || session == nil || session.ID == "" {
		return nil, errPromotionSessionPreparation
	}
	persistCtx, cancelPersist := context.WithTimeout(ctx, 15*time.Second)
	defer cancelPersist()
	if session.Livemode && !request.AllowLive {
		h.expireUnusablePromotionCheckout(persistCtx, campaignID, session, "live_checkout_without_fiscal_config")
		return nil, errPromotionFiscalConfig
	}
	rows, err := h.queries.SavePromotionCheckoutSession(persistCtx, db.SavePromotionCheckoutSessionParams{
		ID: campaignID, StripeCheckoutSessionID: pgtype.Text{String: session.ID, Valid: true},
		StripeLivemode: pgtype.Bool{Bool: session.Livemode, Valid: true},
	})
	if err != nil || rows != 1 {
		return nil, errPromotionSessionPersistence
	}
	return session, nil
}

func (h *Handler) recoverUnpublishedPromotionCheckouts(ctx context.Context, reservationCutoff pgtype.Timestamptz) {
	rows, err := h.queries.ClaimRecoverablePromotionCheckouts(ctx, reservationCutoff)
	if err != nil {
		log.Printf("promotion checkout recovery query failed: %v", err)
		return
	}
	for _, row := range rows {
		if ctx.Err() != nil {
			return
		}
		if time.Since(row.CreatedAt.Time) >= promotionReservationDuration {
			continue
		}
		var request promotionStripeRequest
		if err := json.Unmarshal(row.StripeCheckoutRequest, &request); err != nil {
			log.Printf("invalid promotion checkout snapshot: campaign=%s", common.UUIDToString(row.ID))
			continue
		}
		attempt, cancel := context.WithTimeout(ctx, 12*time.Second)
		_, err := h.publishPromotionCheckout(attempt, row.ID, request, row.StripeCheckoutExpiresAt.Time)
		cancel()
		if err != nil {
			log.Printf("promotion checkout recovery pending: campaign=%s error=%v", common.UUIDToString(row.ID), err)
		}
	}
}

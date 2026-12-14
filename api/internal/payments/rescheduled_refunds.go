package payments

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"pulse-api/internal/router"
)

// Only the purchaser can notify Studio. The ordinary organizer approval
// re-reads Stripe and checks the tickets before creating the payment job.
func (h *CheckoutHandler) HandleRequestRescheduleRefund(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	actor, ok := authenticatedUUID(w, r)
	if !ok {
		return
	}
	id, ok := pathUUID(w, r, "id", "Invalid order")
	if !ok {
		return
	}
	var body struct {
		Confirmed bool      `json:"confirmed"`
		StartTime time.Time `json:"startTime"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 512))
	dec.DisallowUnknownFields()
	if dec.Decode(&body) != nil || !body.Confirmed || body.StartTime.IsZero() {
		router.RespondWithError(w, 400, "Invalid request")
		return
	}
	if !h.expectedLiveModeKnown {
		router.RespondWithError(w, 503, "Stripe mode unavailable")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	// ListUserOrders publishes RFC3339 timestamps at second precision.
	result, err := h.db.Exec(ctx, `UPDATE order_reschedules r SET requested_at=coalesce(r.requested_at,now())
		FROM available_reschedule_refunds a JOIN orders o ON o.id=a.order_id JOIN events e ON e.id=o.event_id
		WHERE r.order_id=a.order_id AND o.id=$1 AND o.user_id=$2 AND o.stripe_livemode=$3
		  AND date_trunc('second',e.start_time)=$4::timestamptz`, id, actor, h.expectedLiveMode, body.StartTime)
	if err != nil {
		router.RespondWithError(w, 503, "Unavailable")
		return
	}
	if result.RowsAffected() != 1 {
		router.RespondWithError(w, 409, "REFUND_CHANGED")
		return
	}
	router.RespondWithJSON(w, 200, map[string]bool{"requested": true})
}

type dateChange struct {
	original  time.Time
	requested bool
}

func orderDateChange(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, id pgtype.UUID) (dateChange, error) {
	var change dateChange
	err := q.QueryRow(ctx, `SELECT r.original_start_time,r.requested_at IS NOT NULL FROM order_reschedules r
		JOIN orders o ON o.id=r.order_id WHERE o.id=$1 AND o.completed_at<r.changed_at`, id).Scan(&change.original, &change.requested)
	if errors.Is(err, pgx.ErrNoRows) {
		return dateChange{}, nil
	}
	return change, err
}

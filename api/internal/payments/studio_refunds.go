package payments

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stripe/stripe-go/v85"
	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/router"
)

type refundQuote struct {
	PaymentReference string   `json:"paymentReference,omitempty"`
	Resume           bool     `json:"resume,omitempty"`
	OrderID          string   `json:"orderId"`
	EventTitle       string   `json:"eventTitle"`
	Tickets          int64    `json:"tickets"`
	Eligible         bool     `json:"eligible"`
	Gross            int64    `json:"grossBani"`
	Fee              int64    `json:"feeBani"`
	CustomerReturned int64    `json:"customerReturnedBani"`
	Cost             *int64   `json:"costBani,omitempty"`
	Target           *int64   `json:"targetBani,omitempty"`
	Returned         *int64   `json:"returnedBani,omitempty"`
	Shortfall        int64    `json:"shortfallBani"`
	Responsibility   string   `json:"responsibility"`
	Source           string   `json:"source"`
	Reason           string   `json:"reason"`
	CustomerStatus   string   `json:"customerStatus"`
	FeeStatus        string   `json:"feeStatus"`
	Revision         string   `json:"revision"`
	History          []string `json:"history"`
}
type refundDecision struct {
	Revision       string `json:"revision"`
	Confirmed      bool   `json:"confirmed"`
	Reason         string `json:"reason"`
	Responsibility string `json:"responsibility"`
	Cost           *int64 `json:"costBani"`
	Evidence       string `json:"evidence"`
}

func (h *CheckoutHandler) HandleStudioRefund(w http.ResponseWriter, r *http.Request) {
	h.refundAction(w, r, false)
}
func (h *CheckoutHandler) HandleAdminCost(w http.ResponseWriter, r *http.Request) {
	h.refundAction(w, r, true)
}

func (h *CheckoutHandler) refundAction(w http.ResponseWriter, r *http.Request, admin bool) {
	w.Header().Set("Cache-Control", "private, no-store")
	role, _ := auth.GetRoleFromContext(r.Context())
	if (admin && role != "admin") || (!admin && role != "organizer") {
		router.RespondWithError(w, 403, "Forbidden")
		return
	}
	actor, ok := authenticatedUUID(w, r)
	if !ok {
		return
	}
	id, ok := pathUUID(w, r, "id", "Invalid order")
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	var d refundDecision
	post := r.Method == http.MethodPost
	if post {
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048))
		dec.DisallowUnknownFields()
		if dec.Decode(&d) != nil || !d.Confirmed || len(strings.TrimSpace(d.Reason)) < 3 || len(d.Reason) > 320 ||
			(!admin && (d.Responsibility != "" || d.Cost != nil || d.Evidence != "")) ||
			(admin && ((d.Responsibility != "organizer" && d.Responsibility != "spottr") || len(strings.TrimSpace(d.Evidence)) < 5 || len(d.Evidence) > 160 || (d.Cost == nil && d.Responsibility == "organizer") || (d.Cost != nil && (*d.Cost < 0 || *d.Cost > 2147483647)))) {
			router.RespondWithError(w, 400, "Invalid refund decision")
			return
		}
	}
	conn, unlock, err := h.lockApplicationFee(ctx, id)
	if err != nil {
		router.RespondWithError(w, 409, "Busy")
		return
	}
	defer unlock()
	var own bool
	err = conn.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM orders o JOIN events e ON e.id=o.event_id WHERE o.id=$1 AND o.processing_model='express_v1' AND o.status IN ('completed','refunded') AND ($2 OR (e.organizer_id=$3 AND o.policy_organizer_id=$3)))`, id, admin, actor).Scan(&own)
	if err != nil || !own {
		router.RespondWithError(w, 404, "Unavailable")
		return
	}
	q := db.New(conn)
	o, err := q.GetOrderForUpdate(ctx, id)
	if err != nil {
		router.RespondWithError(w, 404, "Unavailable")
		return
	}
	s, err := h.refundSnapshot(ctx, o)
	if err != nil {
		router.RespondWithError(w, 502, "Stripe unavailable")
		return
	}
	f, feeErr := h.readApplicationFee(ctx, o, s.charge)
	if feeErr != nil {
		f = &stripe.ApplicationFee{Amount: int64(o.PlatformFeeBani)}
	}
	tx, err := conn.Begin(ctx)
	if err != nil {
		router.RespondWithError(w, 503, "Unavailable")
		return
	}
	defer tx.Rollback(ctx)
	var a refundQuote
	var eventState string
	err = tx.QueryRow(ctx, `SELECT title,status FROM events WHERE id=$1 AND ($2 OR organizer_id=$3) FOR UPDATE`, o.EventID, admin, actor).Scan(&a.EventTitle, &eventState)
	if err != nil {
		router.RespondWithError(w, 404, "Unavailable")
		return
	}
	qt := q.WithTx(tx)
	locked, err := qt.GetOrderForUpdate(ctx, id)
	if err != nil || locked.Status != o.Status || locked.StripePaymentIntentID != o.StripePaymentIntentID || locked.StripeConnectedAccountID != o.StripeConnectedAccountID {
		router.RespondWithError(w, 409, "Changed")
		return
	}
	var used bool
	err = tx.QueryRow(ctx, `SELECT count(*),coalesce(bool_or(is_validated),false) FROM (SELECT is_validated FROM tickets WHERE order_id=$1 FOR UPDATE) t`, id).Scan(&a.Tickets, &used)
	if err != nil {
		router.RespondWithError(w, 503, "Unavailable")
		return
	}
	op, err := qt.GetOrderRefundOperation(ctx, id)
	exists := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		router.RespondWithError(w, 503, "Unavailable")
		return
	}
	a.OrderID = id.String()
	a.History = []string{}
	a.Gross, a.Fee, a.CustomerReturned = s.charge.Amount, f.Amount, s.confirmed
	if feeErr == nil {
		a.Returned = &f.AmountRefunded
	}
	a.Source, a.Responsibility, a.CustomerStatus, a.FeeStatus = "studio", "organizer", locked.StripeRefundStatus, "pending_cost"
	if exists {
		a.Source, a.Reason, a.Responsibility, a.FeeStatus = op.Source, op.Reason, op.Responsibility, op.FeeState
		if op.ProcessingCostBani.Valid {
			a.Cost = &op.ProcessingCostBani.Int64
		}
		if op.FeeState == "customer_failed" {
			a.CustomerStatus = "failed"
		}
	}
	if s.pending > 0 {
		a.CustomerStatus = "pending"
	}
	retry := exists && op.FeeState == "customer_failed" && !op.CancellationRequestID.Valid && s.failed
	a.Resume = !admin && exists && op.Source == "studio" && op.Status == "needs_review" && op.FeeState == "waiting_customer" && !op.StripeRefundID.Valid && !op.CancellationRequestID.Valid && op.AttemptCount >= 10 && (!op.RequestedBani.Valid || op.RequestedBani.Int64 == a.Gross)
	a.Eligible = policyAccepted(o) && (!exists || retry || a.Resume) && !used && a.Tickets > 0 && !s.charge.Disputed && s.confirmed+s.pending == 0 && o.Status == "completed" && (a.Resume || (!locked.StripeRefundNeedsAttention && locked.StripeRefundStatus == "none")) && (eventState == "published" || eventState == "completed")
	if admin {
		a.PaymentReference = fmt.Sprintf("%s · %s · %s · %s · %s", map[bool]string{true: "live", false: "test"}[s.charge.Livemode], s.charge.Currency, o.StripeConnectedAccountID.String, s.charge.ID, f.ID)
		a.Eligible = feeErr == nil && exists && policyAccepted(o) && o.Status == "refunded" && s.confirmed == a.Gross && !s.charge.Disputed && op.Status != "processing"
	}
	adj := feeAdjustment(f.Amount, f.AmountRefunded, a.Cost, a.Responsibility, policyAccepted(o))
	if feeErr == nil && adj.state != "pending_cost" && adj.state != "review" {
		a.Target = &adj.target
		a.Shortfall = adj.shortfall
	}
	if !admin {
		a.Shortfall = 0
		if a.Responsibility != "organizer" {
			a.Cost = nil
		} else if a.Cost != nil {
			share := min(*a.Cost, a.Fee)
			a.Cost = &share
		}
	}
	rows, err := tx.Query(ctx, `SELECT detail||' · '||to_char(ts AT TIME ZONE 'Europe/Bucharest','DD.MM.YYYY HH24:MI') FROM (
 SELECT created_at AS ts, action||' · '||left(reason,120) AS detail FROM refund_decisions WHERE order_id=$1 AND ($2 OR action IN ('studio','resume'))
 UNION ALL SELECT created_at,kind||' · '||state||' · '||to_char(amount_bani/100.0,'FM9999999990.00')||' RON' FROM refund_ledger WHERE order_id=$1
 ) history ORDER BY ts DESC,detail LIMIT 24`, id, admin)
	if err != nil {
		router.RespondWithError(w, 503, "Unavailable")
		return
	}
	for rows.Next() {
		var line string
		if rows.Scan(&line) != nil {
			rows.Close()
			router.RespondWithError(w, 503, "Unavailable")
			return
		}
		a.History = append(a.History, line)
	}
	rows.Close()
	if rows.Err() != nil {
		router.RespondWithError(w, 503, "Unavailable")
		return
	}
	raw, _ := json.Marshal(a)
	a.Revision = fmt.Sprintf("%x", sha256.Sum256(append(raw, []byte(fmt.Sprint(op.DecisionRevision, actor.String(), eventState, s.charge.ID))...)))
	if !post {
		router.RespondWithJSON(w, 200, a)
		return
	}
	if !a.Eligible || a.Revision != d.Revision {
		router.RespondWithError(w, 409, "REFUND_CHANGED")
		return
	}

	action := "studio"
	if admin {
		action = d.Responsibility
		d.Evidence = strings.TrimSpace(d.Evidence)
		if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,1))`, d.Evidence); err != nil {
			router.RespondWithError(w, 409, "Busy")
			return
		}
		var reused bool
		if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM refund_decisions WHERE evidence=$1 AND order_id<>$2)`, d.Evidence, id).Scan(&reused); err != nil || reused {
			router.RespondWithError(w, 409, "Evidence unavailable")
			return
		}
		// The report reference is retained for audit only, never returned to buyers or Studio.
		_, err = tx.Exec(ctx, `UPDATE order_refund_operations SET responsibility=$2,processing_cost_bani=coalesce($3,processing_cost_bani),cost_evidence=$4,status='pending',fee_state='adjusting',attempt_count=0,decision_revision=decision_revision+1,next_attempt_at=now(),updated_at=now() WHERE order_id=$1`, id, d.Responsibility, d.Cost, d.Evidence)
		if err == nil {
			_, err = tx.Exec(ctx, `UPDATE orders SET platform_fee_status='refund_pending',stripe_refund_needs_attention=true WHERE id=$1`, id)
		}
		a.Responsibility = d.Responsibility
		if d.Cost != nil {
			a.Cost = d.Cost
		}
		a.FeeStatus = "adjusting"
		next := feeAdjustment(f.Amount, f.AmountRefunded, a.Cost, d.Responsibility, true)
		a.Target = &next.target
		a.Shortfall = next.shortfall
	} else if a.Resume {
		action = "resume"
		// Resume only the existing debit, preserving its frozen amount and Stripe key.
		var resumed pgtype.UUID
		err = tx.QueryRow(ctx, `UPDATE order_refund_operations SET status='pending',attempt_count=0,error_message=NULL,next_attempt_at=now(),updated_at=now() WHERE order_id=$1 AND status='needs_review' AND fee_state='waiting_customer' AND cancellation_request_id IS NULL RETURNING id`, id).Scan(&resumed)
	} else {
		_, err = tx.Exec(ctx, `INSERT INTO order_refund_operations(order_id,source,fee_policy,actor_id,reason,responsibility,refund_amount_bani) VALUES($1,'studio','actual',$2,$3,'organizer',$4)
 ON CONFLICT(order_id) DO UPDATE SET source='studio',actor_id=$2,reason=$3,responsibility='organizer',status='pending',fee_state='waiting_customer',attempt_count=0,requested_bani=NULL,stripe_refund_id=NULL,decision_revision=order_refund_operations.decision_revision+1,next_attempt_at=now(),updated_at=now()
 WHERE order_refund_operations.fee_state='customer_failed' AND order_refund_operations.cancellation_request_id IS NULL`, id, actor, d.Reason, a.Gross)
		if err == nil {
			_, err = tx.Exec(ctx, `UPDATE orders SET stripe_charge_id=$2,stripe_refund_status='pending',refund_origin='studio',platform_fee_status='refund_pending',stripe_refund_needs_attention=true WHERE id=$1`, id, s.charge.ID)
		}
		a.Source = "studio"
		a.Responsibility = "organizer"
		a.CustomerStatus = "pending"
		a.FeeStatus = "waiting_customer"
		a.Reason = d.Reason
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO refund_decisions(order_id,actor_id,action,reason,evidence,amount_bani) VALUES($1,$2,$3,$4,$5,$6)`, id, actor, action, d.Reason, d.Evidence, d.Cost)
	}
	if err != nil || tx.Commit(ctx) != nil {
		router.RespondWithError(w, 409, "REFUND_CHANGED")
		return
	}
	a.Eligible = false
	router.RespondWithJSON(w, 200, a)
}

func (h *CheckoutHandler) refreshFeeEvent(ctx context.Context, f stripe.ApplicationFee) error {
	var id pgtype.UUID
	err := h.db.QueryRow(ctx, `SELECT id FROM orders WHERE processing_model='express_v1' AND stripe_connected_account_id=$1 AND stripe_charge_id=$2 AND stripe_livemode=$3`, f.Account.ID, f.Charge.ID, f.Livemode).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return h.syncExpressRefund(ctx, id, false)
}

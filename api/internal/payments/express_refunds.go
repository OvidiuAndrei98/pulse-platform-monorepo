package payments

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stripe/stripe-go/v87"
	db "pulse-api/db/generated"
	"pulse-api/internal/organizer"
)

const expressModel = "express_v1"
const previousExpressPolicy = "2026-12-13"
const buyerPolicyVersion = "ticket-only-v1"

var errUnverifiedRefund = errors.New("unverified refund snapshot")

// A confirmed technical incident is the only authorization to make the
// organizer whole. Never derive an amount to credit from a processing cost.
type adjustment struct {
	target, delta int64
	state         string
}

func refundAdjustment(kind string, fee, returned int64, payer string, accepted bool) adjustment {
	if !accepted || fee < 0 || returned < 0 || returned > fee {
		return adjustment{state: "review"}
	}
	switch kind {
	case "technical":
		if payer == "spottr" {
			a := adjustment{target: fee, delta: fee - returned, state: "settled"}
			if a.delta > 0 {
				a.state = "adjusting"
			}
			return a
		}
	case "standard", "buyer", "rescheduled":
		if returned == 0 && payer == "organizer" {
			return adjustment{state: "settled"}
		}
	}
	return adjustment{state: "review"}
}

func policyAccepted(o db.Orders) bool {
	return o.ProcessingModel == expressModel && (o.RefundPolicyVersion.String == organizer.AgreementVersion || o.RefundPolicyVersion.String == previousExpressPolicy) && o.PolicyOrganizerID.Valid && o.PolicyAcceptedAt.Valid && !o.PolicyAcceptedAt.Time.After(o.CreatedAt.Time)
}

// Never deduct an absorbed fee or recalculate the price from today's commission.
func ticketOnlyEligible(o db.Orders) bool {
	return policyAccepted(o) && o.BuyerRefundPolicy.String == buyerPolicyVersion &&
		o.FeeAbsorbed.Valid && !o.FeeAbsorbed.Bool && o.TotalAmount > 0 &&
		o.CustomerTicketingFeeBani > 0 && o.CustomerTicketingFeeBani == o.PlatformFeeBani
}

// A coincidentally equal partial refund in the Stripe dashboard is not proof
// of fulfillment. Metadata covers a crash between Stripe acceptance and our ID write.
func buyerReturnConfirmed(op db.OrderRefundOperations, s refundSnapshot) bool {
	if op.RefundKind != "buyer" || !op.RequestedBani.Valid || op.RequestedBani.Int64 != op.RefundAmountBani ||
		s.pending != 0 || s.confirmed != op.RefundAmountBani {
		return false
	}
	for _, r := range s.refunds {
		if r.Status == "succeeded" && r.Amount == op.RefundAmountBani {
			if op.StripeRefundID.Valid {
				return r.ID == op.StripeRefundID.String
			}
			return r.Metadata["spottr_refund_operation_id"] == op.ID.String() &&
				r.Metadata["spottr_refund_revision"] == fmt.Sprint(op.DecisionRevision)
		}
	}
	return false
}

type refundSnapshot struct {
	charge             *stripe.Charge
	refunds            []*stripe.Refund
	confirmed, pending int64
	failed             bool
}

func (h *CheckoutHandler) refundSnapshot(ctx context.Context, o db.Orders) (refundSnapshot, error) {
	var s refundSnapshot
	if o.ProcessingModel != expressModel || o.StripeChargeType.String != "direct" || !o.StripeLivemode.Valid || !h.expectedLiveModeKnown || !h.acceptsStripeLiveMode(o.StripeLivemode.Bool) || o.StripeConnectedAccountID.String == "" || o.StripePaymentIntentID.String == "" {
		return s, errUnverifiedRefund
	}
	ch, account, err := h.retrieveOrderCharge(ctx, o)
	if err != nil {
		return s, err
	}
	if ch == nil || ch.ID == "" || !ch.Paid || !ch.Captured || stripePaymentIntentID(ch.PaymentIntent) != o.StripePaymentIntentID.String || validateRefundedCharge(o, *ch, account, o.StripeLivemode.Bool) != nil {
		return s, errUnverifiedRefund
	}
	s.charge = ch
	p := &stripe.RefundListParams{Charge: stripe.String(ch.ID)}
	p.SetStripeAccount(account)
	p.Limit = stripe.Int64(100)
	seen := map[string]bool{}
	for r, e := range h.client.V1Refunds.List(ctx, p).All(ctx) {
		if e != nil {
			return s, e
		}
		if r == nil || r.ID == "" || seen[r.ID] || len(seen) >= 500 || (r.PaymentIntent != nil && r.PaymentIntent.ID != o.StripePaymentIntentID.String) || r.Currency != ch.Currency || stripeChargeID(r.Charge) != ch.ID || r.Amount <= 0 || r.Amount > ch.Amount {
			return s, errUnverifiedRefund
		}
		seen[r.ID] = true
		s.refunds = append(s.refunds, r)
		switch r.Status {
		case "succeeded":
			s.confirmed += r.Amount
		case "pending", "requires_action":
			s.pending += r.Amount
		case "failed", "canceled":
			s.failed = true
		default:
			return s, errUnverifiedRefund
		}
	}
	if s.pending+s.confirmed > ch.Amount || ch.AmountRefunded < s.confirmed || ch.AmountRefunded > s.confirmed+s.pending {
		return s, errUnverifiedRefund
	}
	return s, nil
}

func (h *CheckoutHandler) readApplicationFee(ctx context.Context, o db.Orders, ch *stripe.Charge) (*stripe.ApplicationFee, error) {
	if o.PlatformFeeBani == 0 && ch.ApplicationFee == nil {
		return &stripe.ApplicationFee{}, nil
	}
	if ch.ApplicationFee == nil || ch.ApplicationFee.ID == "" {
		return nil, errUnverifiedRefund
	}
	f, err := h.client.V1ApplicationFees.Retrieve(ctx, ch.ApplicationFee.ID, nil)
	if err != nil {
		return nil, err
	}
	if f == nil || f.ID != ch.ApplicationFee.ID || f.Account == nil || f.Account.ID != o.StripeConnectedAccountID.String || stripeChargeID(f.Charge) != ch.ID || f.Currency != ch.Currency || f.Livemode != ch.Livemode || f.Amount != int64(o.PlatformFeeBani) || f.AmountRefunded < 0 || f.AmountRefunded > f.Amount {
		return nil, errUnverifiedRefund
	}
	return f, nil
}

// Entry for signed events, polling and the durable worker. All reads and writes
// for a payment are serialized with the same session lock as legacy adjustments.
// Only a claimed worker may issue external money movements.
func (h *CheckoutHandler) syncExpressRefund(ctx context.Context, id pgtype.UUID, execute bool) error {
	conn, unlock, err := h.lockApplicationFee(ctx, id)
	if err != nil {
		return err
	}
	defer unlock()
	q := db.New(conn)
	o, err := q.GetOrderForUpdate(ctx, id)
	if err != nil {
		return err
	}
	s, err := h.refundSnapshot(ctx, o)
	if err != nil {
		return err
	}
	op, err := q.GetOrderRefundOperation(ctx, id)
	exists := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if !exists && len(s.refunds) == 0 && o.StripeAmountRefundedBani == 0 {
		return nil
	}
	if !exists {
		_, err = conn.Exec(ctx, `INSERT INTO order_refund_operations(order_id,source,fee_policy,status,refund_amount_bani,reason) VALUES($1,'stripe_dashboard','actual','needs_review',$2,'external') ON CONFLICT DO NOTHING`, id, s.charge.Amount)
		if err != nil {
			return err
		}
		op, err = q.GetOrderRefundOperation(ctx, id)
		if err != nil {
			return err
		}
	}
	// An incomplete list cannot unlock a previously refunded order.
	if int64(o.StripeAmountRefundedBani) > s.confirmed && !s.failed {
		return errUnverifiedRefund
	}
	if op.RefundKind == "buyer" && (!ticketOnlyEligible(o) || op.Source != "studio" || !op.ActorID.Valid || op.RefundAmountBani != int64(o.TotalAmount)*100) {
		return errUnverifiedRefund
	}
	if op.RefundKind == "technical" && (!policyAccepted(o) || op.Source != "studio" || !op.ActorID.Valid || op.Responsibility != "spottr") {
		return errUnverifiedRefund
	}
	if op.RefundKind == "rescheduled" {
		change, e := orderDateChange(ctx, conn, id)
		if e != nil || !change.requested || !policyAccepted(o) || op.Source != "studio" ||
			op.ActorID != o.PolicyOrganizerID || op.Responsibility != "organizer" || op.RefundAmountBani != s.charge.Amount {
			return errUnverifiedRefund
		}
	}
	buyerDone := buyerReturnConfirmed(op, s)
	full := s.confirmed == s.charge.Amount
	if op.RefundKind == "buyer" && full && !op.CancellationRequestID.Valid {
		// A full external refund exceeded the approved ticket value. Only finance
		// may decide the fee. Preserve the original approval in refund_decisions.
		changed, e := conn.Exec(ctx, `UPDATE order_refund_operations SET refund_kind='standard',refund_amount_bani=$2,
			responsibility='review',source='stripe_dashboard',fee_state='review',status='needs_review',updated_at=now()
			WHERE order_id=$1 AND refund_kind='buyer' AND cancellation_request_id IS NULL`, id, s.charge.Amount)
		if e != nil {
			return e
		}
		if changed.RowsAffected() != 1 {
			return errUnverifiedRefund
		}
		op, err = q.GetOrderRefundOperation(ctx, id)
		if err != nil {
			return err
		}
	}
	// A later cancellation has its own debit for the balance. Never change
	// the parameters of an ambiguous in-flight request or reuse its Stripe key.
	if op.RefundKind == "buyer" && op.CancellationRequestID.Valid && (buyerDone || full || !op.RequestedBani.Valid) {
		err = conn.QueryRow(ctx, `UPDATE order_refund_operations SET refund_kind='standard',refund_amount_bani=$2,source='event_cancellation',
			requested_bani=NULL,stripe_refund_id=NULL,decision_revision=decision_revision+1,fee_state='waiting_customer',
			status=CASE WHEN status='processing' THEN status ELSE 'pending' END,attempt_count=CASE WHEN status='processing' THEN attempt_count ELSE 0 END,next_attempt_at=now(),updated_at=now()
			WHERE order_id=$1 AND refund_kind='buyer' AND cancellation_request_id=$3 RETURNING decision_revision`, id, s.charge.Amount, op.CancellationRequestID).Scan(&op.DecisionRevision)
		if err != nil {
			return err
		}
		op, err = q.GetOrderRefundOperation(ctx, id)
		if err != nil {
			return err
		}
		buyerDone = false
	}
	topUp := op.CancellationRequestID.Valid && op.RefundKind == "standard" && ticketOnlyEligible(o) &&
		o.StripeAmountRefundedBani == s.confirmed && s.confirmed == int64(o.TotalAmount)*100 && op.FeeState != "reversed"
	if op.FeeState == "reversed" || (o.Status == db.OrderStatusRefunded && !full && !buyerDone && !topUp) {
		// Do not reissue credentials, restore inventory twice or retry the customer.
		return markReversal(ctx, conn, id, s)
	}
	authorized := op.Source == "studio" || op.CancellationRequestID.Valid
	// Only an approved cancellation may top up an external partial refund.
	remaining := op.RefundAmountBani - s.confirmed
	canSubmit := authorized && remaining > 0 && s.pending == 0 && !op.StripeRefundID.Valid && !s.charge.Disputed && (o.Status == db.OrderStatusCompleted || topUp) && (s.confirmed == 0 || op.CancellationRequestID.Valid) && op.FeeState != "customer_failed"
	if canSubmit && s.failed {
		// An explicit retry acknowledges prior terminal attempts. A newly failed
		// attempt after a crash must be recorded before anyone can authorize a retry.
		for _, r := range s.refunds {
			if r.Status != "failed" && r.Status != "canceled" {
				continue
			}
			var known bool
			if err = conn.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM stripe_refund_observations WHERE order_id=$1 AND refund_id=$2 AND status IN ('failed','canceled'))`, id, r.ID).Scan(&known); err != nil {
				return err
			}
			if !known {
				canSubmit = false
				break
			}
		}
	}
	if canSubmit {
		if !execute {
			return nil
		}
		if op.Status != "processing" || (op.RefundKind != "buyer" && op.RefundAmountBani != s.charge.Amount) {
			return errUnverifiedRefund
		}
		if op.RequestedBani.Valid && op.RequestedBani.Int64 != remaining {
			return errUnverifiedRefund
		}
		if op.CancellationRequestID.Valid {
			var approved bool
			err = conn.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM event_cancellation_requests WHERE id=$1 AND event_id=$2 AND reviewed_by IS NOT NULL AND status IN ('refunding','failed'))`, op.CancellationRequestID, o.EventID).Scan(&approved)
			if err != nil || !approved {
				return errUnverifiedRefund
			}
		} else {
			var eligible bool
			err = conn.QueryRow(ctx, `SELECT e.status IN ('published','completed') AND NOT EXISTS(SELECT 1 FROM tickets t WHERE t.order_id=o.id AND t.is_validated) FROM orders o JOIN events e ON e.id=o.event_id WHERE o.id=$1`, id).Scan(&eligible)
			if err != nil || !eligible {
				return errUnverifiedRefund
			}
		}
		// Freeze the requested amount before submission. Never re-key on timeout.
		err = conn.QueryRow(ctx, `UPDATE order_refund_operations SET requested_bani=$2 WHERE order_id=$1
			AND decision_revision=$3 AND cancellation_request_id IS NOT DISTINCT FROM $4::uuid AND status='processing'
			RETURNING requested_bani`, id, remaining, op.DecisionRevision, op.CancellationRequestID).Scan(&op.RequestedBani)
		if err != nil {
			return err
		}
		p := &stripe.RefundCreateParams{Charge: stripe.String(s.charge.ID), Amount: stripe.Int64(remaining), RefundApplicationFee: stripe.Bool(false)}
		p.SetStripeAccount(o.StripeConnectedAccountID.String)
		p.SetIdempotencyKey(fmt.Sprintf("spottr-customer-%s-%d", op.ID.String(), op.DecisionRevision))
		p.AddMetadata("spottr_refund_operation_id", op.ID.String())
		if op.RefundKind == "buyer" {
			p.AddMetadata("spottr_refund_revision", fmt.Sprint(op.DecisionRevision))
		}
		r, e := h.client.V1Refunds.Create(ctx, p)
		if e != nil {
			return e
		}
		if r == nil || r.ID == "" || stripeChargeID(r.Charge) != s.charge.ID || r.Amount != remaining {
			return errUnverifiedRefund
		}
		op.StripeRefundID = pgtype.Text{String: r.ID, Valid: true}
		_, err = conn.Exec(ctx, `UPDATE order_refund_operations SET stripe_refund_id=$2,status='stripe_pending',updated_at=now() WHERE order_id=$1`, id, r.ID)
		if err != nil {
			return err
		}
		s, err = h.refundSnapshot(ctx, o)
		if err != nil {
			return err
		}
		found := false
		for _, seen := range s.refunds {
			if seen.ID == r.ID {
				found = true
			}
		}
		if !found {
			return errUnverifiedRefund
		}
		full = s.confirmed == s.charge.Amount
		buyerDone = buyerReturnConfirmed(op, s)
	}
	if len(s.refunds) == 0 {
		return errUnverifiedRefund
	}
	if err = recordCustomer(ctx, conn, o, op, s); err != nil {
		return err
	}
	if !full && !buyerDone {
		return nil
	}
	if buyerDone && op.CancellationRequestID.Valid {
		// The next reconciliation advances to the cancellation debit.
		return nil
	}
	if o.AutomaticInvoiceRefundEnabled && h.invoicing != nil {
		if err = h.invoicing.QueueOrderRefund(ctx, id); err != nil {
			return err
		}
	}
	return h.settleExpressFee(ctx, conn, o, op, s.charge, execute)
}

func recordObservations(ctx context.Context, tx pgx.Tx, id pgtype.UUID, s refundSnapshot) error {
	for _, r := range s.refunds {
		changed, e := tx.Exec(ctx, `INSERT INTO stripe_refund_observations(order_id,refund_id,amount_bani,status) VALUES($1,$2,$3,$4)
 ON CONFLICT(order_id,refund_id) DO UPDATE SET status=EXCLUDED.status,updated_at=now() WHERE stripe_refund_observations.status<>EXCLUDED.status`, id, r.ID, r.Amount, string(r.Status))
		if e != nil {
			return e
		}
		if changed.RowsAffected() > 0 {
			if _, err := tx.Exec(ctx, `INSERT INTO refund_ledger(order_id,kind,external_id,amount_bani,state) VALUES($1,'customer',$2,$3,$4)`, id, r.ID, r.Amount, string(r.Status)); err != nil {
				return err
			}
		}
	}
	return nil
}

func recordCustomer(ctx context.Context, c *pgxpool.Conn, o db.Orders, op db.OrderRefundOperations, s refundSnapshot) error {
	tx, err := c.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)
	locked, err := q.GetOrderForUpdate(ctx, o.ID)
	if err != nil {
		return err
	}
	full := s.confirmed == s.charge.Amount
	buyerDone := buyerReturnConfirmed(op, s)
	complete := full || buyerDone
	if complete && (locked.Status == db.OrderStatusCompleted || locked.Status == db.OrderStatusPending) {
		if err = releaseRefundInventory(ctx, q, locked); err != nil {
			return err
		}
	}
	status, attention, job, feeState := "partial", true, "needs_review", "review"
	switch {
	case full:
		status, attention, job, feeState = "succeeded", true, "pending", "waiting_cost"
	case buyerDone:
		job, feeState = "pending", "waiting_cost"
		if _, err = tx.Exec(ctx, `UPDATE billing_invoices SET status='needs_review',error_message='Rambursare parțială. Verifică manual factura pentru suma rămasă.',updated_at=now()
			WHERE order_id=$1 AND status IN ('pending','failed')
			  AND NOT EXISTS (SELECT FROM orders o WHERE o.id=$1 AND o.stripe_livemode IS TRUE AND o.automatic_invoice_refund_enabled)`, o.ID); err != nil {
			return err
		}
	case s.pending > 0:
		status, job, feeState = "pending", "stripe_pending", "waiting_customer"
	case s.confirmed == 0 && s.failed:
		// Access checks require "none"; keep the failed attempt in the ledger.
		status, attention, feeState = "none", false, "customer_failed"
	}
	if err = recordObservations(ctx, tx, o.ID, s); err != nil {
		return err
	}
	if complete && locked.Status == db.OrderStatusRefunded && int64(locked.StripeAmountRefundedBani) == s.confirmed && locked.StripeRefundStatus == status {
		return tx.Commit(ctx)
	}
	if full && op.Status == "processing" {
		job = "processing"
	}
	if !complete && s.pending == 0 && op.CancellationRequestID.Valid && s.confirmed > 0 && op.StripeRefundID.Valid {
		feeState = "customer_failed"
	}
	_, err = tx.Exec(ctx, `UPDATE orders SET status=CASE WHEN $2 THEN 'refunded'::order_status ELSE status END,
 stripe_charge_id=$3,stripe_amount_refunded_bani=$4,stripe_refund_status=$5::varchar,stripe_refund_needs_attention=$6,
 stripe_refund_updated_at=CASE WHEN stripe_refund_status<>$5::varchar OR stripe_amount_refunded_bani<>$4 THEN now() ELSE stripe_refund_updated_at END,refund_origin=$7,platform_fee_status=CASE WHEN $2 THEN 'refund_pending' WHEN $6 THEN 'needs_review' ELSE 'earned' END WHERE id=$1`, o.ID, complete, s.charge.ID, s.confirmed, status, attention, op.Source)
	if err != nil {
		return err
	}
	updated, err := tx.Exec(ctx, `UPDATE order_refund_operations SET status=CASE WHEN $2::varchar='pending' AND status='processing' THEN status ELSE $2::varchar END,fee_state=$3,updated_at=now(),
 attempt_count=CASE WHEN $2::varchar='stripe_pending' OR $3='customer_failed' THEN 0 ELSE attempt_count END
 WHERE order_id=$1 AND decision_revision=$4 AND cancellation_request_id IS NOT DISTINCT FROM $5::uuid`, o.ID, job, feeState, op.DecisionRevision, op.CancellationRequestID)
	if err != nil {
		return err
	}
	if updated.RowsAffected() != 1 {
		return errUnverifiedRefund
	}
	if job == "needs_review" && op.CancellationRequestID.Valid {
		if _, err = tx.Exec(ctx, `UPDATE event_cancellation_requests SET status='failed' WHERE id=$1 AND status='refunding'`, op.CancellationRequestID); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func markReversal(ctx context.Context, c *pgxpool.Conn, id pgtype.UUID, s refundSnapshot) error {
	tx, err := c.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err = recordObservations(ctx, tx, id, s); err != nil {
		return err
	}
	// A later successful observation updates the customer amount but cannot
	// clear a reversal or authorize any further payment on its own.
	status := "failed"
	if s.confirmed == s.charge.Amount {
		status = "succeeded"
	}
	_, err = tx.Exec(ctx, `WITH hold AS (UPDATE orders SET stripe_amount_refunded_bani=$2,stripe_refund_status=$3,stripe_refund_needs_attention=true,platform_fee_status='needs_review' WHERE id=$1)
 UPDATE order_refund_operations SET status='needs_review',fee_state='reversed', updated_at=now() WHERE order_id=$1`, id, s.confirmed, status)
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE event_cancellation_requests SET status='failed' WHERE status IN ('refunding','completed') AND id=(SELECT cancellation_request_id FROM order_refund_operations WHERE order_id=$1)`, id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func feeSnapshotConflicts(o db.Orders, op db.OrderRefundOperations, ch *stripe.Charge, fee *stripe.ApplicationFee) bool {
	return op.FeeState == "reversed" || (op.Source == "stripe_dashboard" && ch.Disputed) ||
		fee.AmountRefunded < max(int64(o.PlatformFeeRefundedBani), op.ApplicationFeeRefundedBani) ||
		(op.StripeFeeRefundID.Valid && fee.AmountRefunded == 0)
}

func verifiedDashboardReturn(op db.OrderRefundOperations, ch *stripe.Charge, fee *stripe.ApplicationFee) bool {
	return op.Source == "stripe_dashboard" && op.Reason == "external" && op.RefundKind == "standard" &&
		op.FeePolicy == "actual" && op.Responsibility == "review" && !op.ActorID.Valid && !op.CancellationRequestID.Valid &&
		!op.RequestedBani.Valid && ch.AmountRefunded == ch.Amount && op.RefundAmountBani == ch.Amount && fee.AmountRefunded == 0
}

func (h *CheckoutHandler) settleExpressFee(ctx context.Context, c *pgxpool.Conn, o db.Orders, op db.OrderRefundOperations, ch *stripe.Charge, execute bool) error {
	f, err := h.readApplicationFee(ctx, o, ch)
	if err != nil {
		return err
	}
	// A historical, already-settled adjustment must not be re-executed or
	// reclassified on a duplicate webhook. New external credits need review.
	conflict := feeSnapshotConflicts(o, op, ch, f)
	if !conflict && op.Status == "succeeded" && op.FeeState == "settled" && op.ApplicationFeeRefundedBani == f.AmountRefunded && f.AmountRefunded > 0 {
		return nil
	}
	// A standalone Dashboard refund has no Studio decision. Once the full
	// customer refund and the intact fee have both been verified, the
	// organizer bears the debit. Never reclassify a Studio over-refund,
	// an existing credit, or a disputed payment as a clean external return.
	responsibility := op.Responsibility
	if !conflict && policyAccepted(o) && verifiedDashboardReturn(op, ch, f) {
		responsibility = "organizer"
	}
	a := refundAdjustment(op.RefundKind, f.Amount, f.AmountRefunded, responsibility, policyAccepted(o))
	if conflict || (op.RefundKind == "buyer" && ch.AmountRefunded == ch.Amount) {
		a = adjustment{state: "review"}
	}
	var refundID string
	if execute && op.Status == "processing" && op.RefundKind == "technical" && a.delta > 0 {
		p := &stripe.FeeRefundCreateParams{ID: stripe.String(f.ID), Amount: stripe.Int64(a.delta)}
		p.SetIdempotencyKey(fmt.Sprintf("spottr-adjust-%s-%d-%d", op.ID.String(), f.AmountRefunded, a.target))
		p.AddMetadata("spottr_refund_operation_id", op.ID.String())
		r, e := h.client.V1FeeRefunds.Create(ctx, p)
		if e != nil {
			return e
		}
		if r == nil || r.Amount != a.delta || r.ID == "" {
			return errUnverifiedRefund
		}
		refundID = r.ID
		// Read the cumulative total even when Stripe returned a cached success.
		f, err = h.readApplicationFee(ctx, o, ch)
		if err != nil {
			return err
		}
		a = refundAdjustment(op.RefundKind, f.Amount, f.AmountRefunded, op.Responsibility, policyAccepted(o))
		if feeSnapshotConflicts(o, op, ch, f) {
			a = adjustment{state: "review"}
		}
	}
	// A refunded fee is cumulative. A stale read must never erase a credit.
	returned := max(f.AmountRefunded, op.ApplicationFeeRefundedBani, int64(o.PlatformFeeRefundedBani))
	state, feeStatus := "pending", "refund_pending"
	var target *int64
	if a.state != "review" {
		target = &a.target
	}
	switch a.state {
	case "settled":
		state, feeStatus = "succeeded", "earned"
		if f.AmountRefunded == f.Amount {
			feeStatus = "refunded"
		}
	case "review":
		state, feeStatus = "needs_review", "needs_review"
	default:
		if op.AttemptCount >= 10 {
			state, feeStatus = "needs_review", "needs_review"
		}
	}
	if !execute && op.Status == state && op.FeeState == a.state && op.ApplicationFeeRefundedBani == returned && int64(o.PlatformFeeRefundedBani) == returned {
		return nil
	}
	tx, err := c.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if op.FeeState != a.state || op.ApplicationFeeRefundedBani != returned {
		if _, err = tx.Exec(ctx, `INSERT INTO refund_ledger(order_id,kind,external_id,amount_bani,state) VALUES($1,'fee',$2,$3,$4)`, o.ID, refundID, returned, a.state); err != nil {
			return err
		}
	}
	updated, err := tx.Exec(ctx, `UPDATE order_refund_operations SET status=$2,fee_state=$3,fee_target_bani=$4,shortfall_bani=$5,responsibility=$11,
 application_fee_refunded_bani=$6,stripe_application_fee_id=NULLIF($7,''),stripe_fee_refund_id=COALESCE(NULLIF($8,''),stripe_fee_refund_id),
 next_attempt_at=now()+interval '30 seconds',updated_at=now()
 WHERE order_id=$1 AND cancellation_request_id IS NOT DISTINCT FROM $9::uuid AND decision_revision=$10`, o.ID, state, a.state, target, int64(0), returned, f.ID, refundID, op.CancellationRequestID, op.DecisionRevision, responsibility)
	if err != nil {
		return err
	}
	if updated.RowsAffected() != 1 {
		return errUnverifiedRefund
	}
	_, err = tx.Exec(ctx, `UPDATE orders SET platform_fee_status=$2,platform_fee_refunded_bani=$3,stripe_refund_needs_attention=$4 WHERE id=$1`, o.ID, feeStatus, returned, state != "succeeded")
	if err != nil {
		return err
	}
	if returned > int64(o.PlatformFeeRefundedBani) {
		_, err = tx.Exec(ctx, `UPDATE platform_commission_invoices i SET status='needs_review',error_message='Commission correction required',updated_at=now() FROM orders o JOIN events e ON e.id=o.event_id
 WHERE o.id=$1 AND i.organizer_id=e.organizer_id AND i.status='issued' AND (coalesce(o.completed_at,o.created_at) AT TIME ZONE 'Europe/Bucharest')::date>=i.period_start AND (coalesce(o.completed_at,o.created_at) AT TIME ZONE 'Europe/Bucharest')::date<i.period_end`, o.ID)
		if err != nil {
			return err
		}
	}
	if op.CancellationRequestID.Valid && state == "needs_review" {
		_, err = tx.Exec(ctx, `UPDATE event_cancellation_requests SET status='failed' WHERE id=$1 AND status='refunding'`, op.CancellationRequestID)
		if err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// Bounded repair for missed events, including refunds initiated in Express.
func (h *CheckoutHandler) pollExpress(ctx context.Context) {
	if !h.expectedLiveModeKnown || h.db == nil {
		return
	}
	rows, err := h.db.Query(ctx, `WITH due AS (SELECT id FROM orders WHERE processing_model='express_v1' AND stripe_livemode=$1 AND status IN ('completed','refunded')
 AND (refund_checked_at IS NULL OR refund_checked_at<now()-interval '12 hours')
 AND (status='completed' OR stripe_refund_updated_at>now()-interval '60 days')
 ORDER BY refund_checked_at NULLS FIRST LIMIT 4 FOR UPDATE SKIP LOCKED)
 UPDATE orders o SET refund_checked_at=now() FROM due WHERE o.id=due.id RETURNING o.id`, h.expectedLiveMode)
	if err != nil {
		return
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[pgtype.UUID])
	if err != nil {
		return
	}
	for _, id := range ids {
		run, cancel := context.WithTimeout(ctx, 10*time.Second)
		_ = h.syncExpressRefund(run, id, false)
		cancel()
	}
}

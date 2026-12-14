-- +goose Up
-- Only invoices issued with a retained buyer fee need a line-level source.
-- No provider credentials or customer details are copied into the snapshot.
CREATE TABLE billing_invoice_credit_sources (
    invoice_id uuid PRIMARY KEY REFERENCES billing_invoices(id) ON DELETE CASCADE,
    snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
    dispatch_started_at timestamptz,
    credited_bani bigint CHECK (credited_bani > 0),
    CHECK ((dispatch_started_at IS NULL) = (credited_bani IS NULL))
);

-- A matching amount alone is insufficient. recordCustomer marks an order
-- refunded only after matching the Stripe refund ID or the operation metadata.
CREATE VIEW confirmed_ticket_returns AS
SELECT o.id AS order_id, o.policy_organizer_id AS organizer_id, op.refund_amount_bani AS amount_bani
FROM orders o
JOIN order_refund_operations op ON op.order_id = o.id
WHERE o.status = 'refunded' AND o.stripe_livemode IS TRUE AND o.automatic_invoice_refund_enabled
  AND o.processing_model = 'express_v1' AND o.buyer_refund_policy = 'ticket-only-v1'
  AND o.refund_policy_version = '2026-12-13' AND o.policy_accepted_at <= o.created_at
  AND o.fee_absorbed IS FALSE AND o.customer_ticketing_fee_bani = o.platform_fee_bani
  AND o.total_amount > 0 AND o.customer_ticketing_fee_bani > 0
  AND o.stripe_refund_status = 'partial' AND o.refund_origin = 'studio'
  AND o.stripe_amount_refunded_bani = o.total_amount::bigint * 100
  AND op.source = 'studio' AND op.refund_kind = 'buyer' AND op.actor_id IS NOT NULL
  AND op.cancellation_request_id IS NULL AND op.requested_bani = op.refund_amount_bani
  AND op.refund_amount_bani = o.stripe_amount_refunded_bani
  AND EXISTS (SELECT FROM stripe_refund_observations obs
              WHERE obs.order_id = o.id AND obs.status = 'succeeded'
                AND obs.amount_bani = op.refund_amount_bani
                AND (op.stripe_refund_id IS NULL OR obs.refund_id = op.stripe_refund_id));

-- One decision for immediate queueing, periodic recovery and dispatch.
CREATE VIEW billing_invoice_refund_candidates AS
SELECT i.id AS invoice_id, i.order_id, i.organizer_id, i.provider,
       CASE
         WHEN src.dispatch_started_at IS NOT NULL THEN 'review'
         WHEN t.order_id IS NOT NULL AND src.invoice_id IS NOT NULL THEN 'tickets'
         WHEN o.buyer_refund_policy IS NULL OR
              (o.stripe_refund_status = 'succeeded' AND
               o.stripe_amount_refunded_bani = o.total_amount::bigint * 100 + o.customer_ticketing_fee_bani) THEN 'full'
         ELSE 'review'
       END::text AS kind
FROM billing_invoices i
JOIN orders o ON o.id = i.order_id
LEFT JOIN confirmed_ticket_returns t ON t.order_id = i.order_id AND t.organizer_id = i.organizer_id
LEFT JOIN billing_invoice_credit_sources src ON src.invoice_id = i.id
WHERE i.status = 'issued' AND o.status = 'refunded' AND o.automatic_invoice_refund_enabled;

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
    IF EXISTS (SELECT FROM billing_invoice_credit_sources) THEN
        RAISE EXCEPTION 'Preserve invoice history and partial dispatch records. Roll forward.';
    END IF;
END $$;
-- +goose StatementEnd
DROP VIEW billing_invoice_refund_candidates;
DROP VIEW confirmed_ticket_returns;
DROP TABLE billing_invoice_credit_sources;

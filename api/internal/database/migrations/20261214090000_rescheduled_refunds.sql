-- +goose Up
ALTER TABLE order_refund_operations
    DROP CONSTRAINT order_refund_operations_refund_kind_check,
    ADD CONSTRAINT order_refund_operations_refund_kind_check
        CHECK (refund_kind IN ('standard','buyer','technical','rescheduled'));

-- Snapshot the paid cohort at the first qualifying move for each order.
-- A checkout still pending when the event moves cannot acquire this right
-- just because its reservation or its payment transaction started earlier.
CREATE TABLE order_reschedules (
    order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
    original_start_time timestamptz NOT NULL,
    changed_at timestamptz NOT NULL,
    requested_at timestamptz
);

-- +goose StatementBegin
CREATE FUNCTION record_order_reschedules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    moved_at timestamptz := clock_timestamp();
BEGIN
    INSERT INTO order_reschedules (order_id, original_start_time, changed_at)
    SELECT id, OLD.start_time, moved_at FROM orders
    WHERE event_id = NEW.id AND status = 'completed' AND total_amount > 0
      AND processing_model = 'express_v1' AND completed_at < moved_at
    ON CONFLICT (order_id) DO NOTHING;
    RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER record_order_reschedules AFTER UPDATE OF start_time ON events
    FOR EACH ROW WHEN ((OLD.start_time AT TIME ZONE 'Europe/Bucharest')::date
                       IS DISTINCT FROM (NEW.start_time AT TIME ZONE 'Europe/Bucharest')::date)
    EXECUTE FUNCTION record_order_reschedules();

-- A request is only a notification. It never sets a Stripe status, blocks a
-- ticket, or creates a payment job. Approval locks and rechecks the order.
CREATE VIEW available_reschedule_refunds AS
SELECT r.order_id, r.requested_at
FROM order_reschedules r
JOIN orders o ON o.id = r.order_id
JOIN events e ON e.id = o.event_id
WHERE o.status = 'completed' AND o.completed_at < r.changed_at
  AND e.status IN ('published','completed') AND e.organizer_id = o.policy_organizer_id
  AND o.processing_model = 'express_v1' AND o.stripe_charge_type = 'direct'
  AND o.refund_policy_version IN ('2026-12-13','2026-12-14') AND o.policy_accepted_at <= o.created_at
  AND o.stripe_refund_status = 'none' AND NOT o.stripe_refund_needs_attention
  AND o.stripe_amount_refunded_bani = 0 AND o.stripe_payment_intent_id IS NOT NULL
  AND EXISTS (SELECT FROM tickets t WHERE t.order_id = o.id)
  AND NOT EXISTS (SELECT FROM tickets t WHERE t.order_id = o.id AND t.is_validated)
  AND NOT EXISTS (SELECT FROM order_refund_operations op WHERE op.order_id = o.id
                  AND op.fee_state <> 'customer_failed');

-- The new organizer agreement retains the same ticket-only invoice rules.
CREATE OR REPLACE VIEW confirmed_ticket_returns AS
SELECT o.id AS order_id, o.policy_organizer_id AS organizer_id, op.refund_amount_bani AS amount_bani
FROM orders o
JOIN order_refund_operations op ON op.order_id = o.id
WHERE o.status = 'refunded' AND o.stripe_livemode IS TRUE AND o.automatic_invoice_refund_enabled
  AND o.processing_model = 'express_v1' AND o.buyer_refund_policy = 'ticket-only-v1'
  AND o.refund_policy_version IN ('2026-12-13','2026-12-14') AND o.policy_accepted_at <= o.created_at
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

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Preserve date changes, requests and agreement history. Roll forward.'; END $$;
-- +goose StatementEnd

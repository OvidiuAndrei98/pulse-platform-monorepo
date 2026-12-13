-- +goose Up
CREATE OR REPLACE VIEW notification_social_tickets AS
SELECT t.id, t.user_id, t.order_id, t.created_at, o.event_id, o.completed_at
FROM tickets t
JOIN orders o ON o.id = t.order_id AND o.status = 'completed'
    AND o.stripe_refund_status = 'none' AND o.stripe_amount_refunded_bani = 0 AND NOT o.stripe_refund_needs_attention
JOIN ticket_types tt ON tt.id = t.ticket_type_id AND tt.event_id = o.event_id
WHERE t.user_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM order_refund_operations refund WHERE refund.order_id = o.id AND refund.fee_state<>'customer_failed')
  AND NOT EXISTS (SELECT 1 FROM outing_ticket_recipients gift WHERE gift.ticket_id = t.id AND gift.recipient_id IS DISTINCT FROM t.user_id);

CREATE TABLE refund_ledger (
    id bigserial PRIMARY KEY,
    order_id uuid NOT NULL REFERENCES orders(id),
    kind text NOT NULL,
    external_id text,
    amount_bani bigint NOT NULL,
    state text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refund_ledger_by_order ON refund_ledger(order_id,id);
-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Preserve refund history'; END $$;
-- +goose StatementEnd

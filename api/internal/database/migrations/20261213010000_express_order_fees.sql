-- +goose Up
-- NULL per_order_bani denotes the original per-ticket schedule, including zero.
ALTER TABLE platform_commission_settings ADD COLUMN per_order_bani integer
    CHECK (per_order_bani IS NULL OR (per_order_bani BETWEEN 0 AND 100000 AND per_ticket_bani = 0));
ALTER TABLE organizer_commission_overrides ADD COLUMN per_order_bani integer
    CHECK (per_order_bani IS NULL OR (rate_bps IS NOT NULL AND per_ticket_bani = 0 AND per_order_bani BETWEEN 0 AND 100000));
UPDATE platform_commission_settings SET rate_bps=550, per_ticket_bani=0, per_order_bani=150,
    revision=revision+1, updated_at=now(), updated_by=NULL WHERE singleton;
CREATE OR REPLACE VIEW effective_organizer_commissions AS
SELECT op.user_id AS organizer_id, COALESCE(o.rate_bps,s.rate_bps)::integer AS rate_bps,
       COALESCE(o.per_ticket_bani,s.per_ticket_bani)::integer AS per_ticket_bani,
       CASE WHEN o.rate_bps IS NULL THEN s.per_order_bani ELSE o.per_order_bani END AS per_order_bani
FROM organizer_profiles op CROSS JOIN platform_commission_settings s
LEFT JOIN organizer_commission_overrides o ON o.organizer_id=op.user_id;

ALTER TABLE organizer_profiles ADD COLUMN connect_generation uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE orders
    ADD COLUMN processing_model text NOT NULL DEFAULT 'legacy' CHECK (processing_model IN ('legacy','express_v1')),
    ADD COLUMN commission_basis text CHECK (commission_basis IN ('per_ticket','per_order')),
    ADD COLUMN commission_rate_bps integer, ADD COLUMN commission_fixed_bani integer,
    ADD COLUMN fee_absorbed boolean, ADD COLUMN refund_policy_version text,
    ADD COLUMN policy_accepted_at timestamptz, ADD COLUMN policy_organizer_id uuid,
    ADD COLUMN refund_checked_at timestamptz,
    DROP CONSTRAINT orders_refund_origin_check,
    ADD CONSTRAINT orders_refund_origin_check CHECK (refund_origin IN ('event_cancellation','stripe_dashboard','studio'));
CREATE INDEX orders_express_recheck ON orders(refund_checked_at NULLS FIRST) WHERE processing_model='express_v1' AND status='completed';
ALTER TABLE order_refund_operations
    DROP CONSTRAINT order_refund_operations_source_check,
    ADD CONSTRAINT order_refund_operations_source_check CHECK (source IN ('event_cancellation','stripe_dashboard','studio')),
    DROP CONSTRAINT order_refund_operations_fee_policy_check,
    ADD CONSTRAINT order_refund_operations_fee_policy_check CHECK (fee_policy IN ('retain','refund','review','actual')),
    ADD COLUMN actor_id uuid, ADD COLUMN reason text NOT NULL DEFAULT '',
    ADD COLUMN responsibility text NOT NULL DEFAULT 'review' CHECK (responsibility IN ('review','organizer','spottr')),
    ADD COLUMN processing_cost_bani bigint CHECK (processing_cost_bani BETWEEN 0 AND 2147483647),
    ADD COLUMN cost_evidence text,
    ADD COLUMN fee_target_bani bigint CHECK (fee_target_bani >= 0),
    ADD COLUMN shortfall_bani bigint NOT NULL DEFAULT 0,
    ADD COLUMN fee_state text NOT NULL DEFAULT 'waiting_customer',
    ADD COLUMN requested_bani bigint,
    ADD COLUMN decision_revision bigint NOT NULL DEFAULT 0;
CREATE TABLE refund_decisions (
    id bigserial PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id),
    actor_id uuid, action text NOT NULL, reason text NOT NULL, evidence text,
    amount_bani bigint, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refund_decisions_order ON refund_decisions(order_id,id);
CREATE TABLE stripe_refund_observations (
    order_id uuid NOT NULL REFERENCES orders(id), refund_id text NOT NULL,
    amount_bani bigint NOT NULL, status text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(order_id,refund_id)
);
-- +goose Down
-- Financial evidence cannot safely be discarded. Roll forward with a compatible worker.
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Preserve settlement history. Use the Express rollback runbook.'; END $$;
-- +goose StatementEnd

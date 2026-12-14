-- +goose NO TRANSACTION
-- +goose Up
CREATE INDEX CONCURRENTLY IF NOT EXISTS studio_payment_event_date_idx
    ON orders (event_id, (coalesce(completed_at, created_at)) DESC, id DESC)
    WHERE (status IN ('completed','refunded') AND (total_amount > 0 OR customer_ticketing_fee_bani > 0))
       OR stripe_refund_needs_attention IS TRUE;

-- +goose Down
DROP INDEX CONCURRENTLY IF EXISTS studio_payment_event_date_idx;

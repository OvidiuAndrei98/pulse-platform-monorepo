-- +goose Up
ALTER TABLE promotion_campaigns
    ADD COLUMN stripe_checkout_request JSONB,
    ADD COLUMN stripe_checkout_expires_at TIMESTAMPTZ,
    ADD COLUMN stripe_checkout_retry_at TIMESTAMPTZ,
    ADD CONSTRAINT promotion_checkout_recovery_pair CHECK (
        (stripe_checkout_request IS NULL) = (stripe_checkout_expires_at IS NULL)
    );

CREATE INDEX promotion_campaigns_unpublished_checkout_idx
    ON promotion_campaigns (created_at)
    WHERE status = 'pending_payment' AND stripe_checkout_session_id IS NULL
        AND stripe_checkout_request IS NOT NULL;

-- +goose Down
DROP INDEX promotion_campaigns_unpublished_checkout_idx;
ALTER TABLE promotion_campaigns
    DROP CONSTRAINT promotion_checkout_recovery_pair,
    DROP COLUMN stripe_checkout_request,
    DROP COLUMN stripe_checkout_expires_at,
    DROP COLUMN stripe_checkout_retry_at;

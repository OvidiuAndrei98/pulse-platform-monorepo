-- +goose Up
ALTER TABLE promotion_campaigns
    ADD COLUMN checkout_request_key UUID,
    ADD COLUMN checkout_request_hash BYTEA,
    ADD CONSTRAINT promotion_checkout_request_pair CHECK (
        (checkout_request_key IS NULL AND checkout_request_hash IS NULL)
        OR (checkout_request_key IS NOT NULL AND checkout_request_hash IS NOT NULL
            AND octet_length(checkout_request_hash) = 32)
    );

CREATE UNIQUE INDEX promotion_campaigns_organizer_request_key_idx
    ON promotion_campaigns (organizer_id, checkout_request_key)
    WHERE checkout_request_key IS NOT NULL;

-- +goose Down
DROP INDEX promotion_campaigns_organizer_request_key_idx;
ALTER TABLE promotion_campaigns
    DROP CONSTRAINT promotion_checkout_request_pair,
    DROP COLUMN checkout_request_key,
    DROP COLUMN checkout_request_hash;

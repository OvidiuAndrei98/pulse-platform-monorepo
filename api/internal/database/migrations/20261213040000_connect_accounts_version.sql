-- +goose Up
-- Stripe's idempotency keys are scoped to the endpoint. A previous attempt
-- without a recorded version must be reconciled before another account POST.
ALTER TABLE connect_creation_attempts
    ADD COLUMN accounts_api_version smallint CHECK (accounts_api_version = 2);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Preserve the Connect creation endpoint for retries'; END $$;
-- +goose StatementEnd

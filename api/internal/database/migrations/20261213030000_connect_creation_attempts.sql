-- +goose Up
-- Do not replay an ambiguous creation beyond the Stripe idempotency window.
CREATE TABLE connect_creation_attempts (
    generation uuid PRIMARY KEY,
    started_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Preserve pending Connect attempts'; END $$;
-- +goose StatementEnd

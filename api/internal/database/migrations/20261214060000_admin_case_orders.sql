-- +goose Up
-- Keep identifiers for investigation even after missing tickets have been issued.
CREATE TABLE admin_case_orders (
 case_id uuid NOT NULL REFERENCES admin_cases(id) ON DELETE CASCADE,
 order_id uuid NOT NULL, observed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(case_id, order_id)
);
CREATE INDEX admin_case_orders_timeline ON admin_case_orders(case_id,observed_at DESC);
CREATE INDEX admin_previews_expiry ON admin_previews(expires_at);
CREATE INDEX admin_session_expiry ON admin_sessions(verified_at);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Preserve admin records. Roll forward with a compatible API.'; END $$;
-- +goose StatementEnd

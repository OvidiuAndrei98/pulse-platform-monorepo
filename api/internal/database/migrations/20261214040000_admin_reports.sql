-- +goose Up
CREATE TABLE admin_daily_settings(
 recipient uuid PRIMARY KEY REFERENCES admin_recipients(user_id) ON DELETE CASCADE,
 send_hour integer NOT NULL DEFAULT 8 CHECK(send_hour BETWEEN 0 AND 23),
 channel text NOT NULL CHECK(channel IN ('email','inbox','disabled')),
 domain text NOT NULL CHECK(domain IN ('all','finance','operations'))
);
CREATE TABLE admin_editions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),recipient uuid NOT NULL,environment text NOT NULL REFERENCES admin_monitor,
 day date NOT NULL, domain text NOT NULL, channel text NOT NULL, content jsonb NOT NULL,
 state text NOT NULL, attempts integer NOT NULL DEFAULT 0, due_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(recipient,environment,day)
);
CREATE INDEX admin_editions_pending ON admin_editions(due_at) WHERE state='ready';
-- No UI writes. An approved reconciliation feed can provide the full direct cost breakdown later.
CREATE TABLE admin_direct_costs(
 order_id uuid PRIMARY KEY REFERENCES orders, currency text NOT NULL CHECK(currency='RON'),
 processing_bani bigint NOT NULL CHECK(processing_bani>=0), connect_bani bigint NOT NULL CHECK(connect_bani>=0),
 payout_bani bigint NOT NULL CHECK(payout_bani>=0), dispute_bani bigint NOT NULL CHECK(dispute_bani>=0),
 recovered_bani bigint NOT NULL CHECK(recovered_bani>=0), evidence_id uuid NOT NULL, confirmed_at timestamptz NOT NULL
);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Preserve admin records. Roll forward with a compatible API.'; END $$;
-- +goose StatementEnd

-- +goose Up
CREATE TABLE admin_members (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 role text NOT NULL CHECK (role IN ('owner','finance','technical','support','moderator','revoked')),
 revision integer NOT NULL DEFAULT 1,
 last_step bigint NOT NULL DEFAULT -1,
 changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_sessions (
 user_id uuid NOT NULL REFERENCES admin_members ON DELETE CASCADE,
 session_hash bytea NOT NULL, verified_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id, session_hash)
);
CREATE TABLE admin_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor uuid NOT NULL, operation text NOT NULL,
 object_id uuid, result text NOT NULL, reason text NOT NULL DEFAULT '', change_summary text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_time ON admin_audit(created_at DESC,id);
CREATE TABLE admin_cancel_votes (
 request_id uuid PRIMARY KEY REFERENCES event_cancellation_requests ON DELETE CASCADE,
 actor uuid NOT NULL REFERENCES admin_members, policy text NOT NULL, snapshot text NOT NULL,
 expires_at timestamptz NOT NULL
);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Preserve admin records. Roll forward with a compatible API.'; END $$;
-- +goose StatementEnd

-- +goose Up
ALTER TABLE invitation_tickets ADD COLUMN validated_by_scanner_access_id uuid REFERENCES event_scanner_access(id);

-- Only an opaque fingerprint and a minimal verdict are required for a retry.
CREATE TABLE admission_attempts (
    event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    actor_kind text NOT NULL CHECK (actor_kind IN ('user','gate')),
    actor_id uuid NOT NULL,
    attempt_id uuid NOT NULL,
    fingerprint bytea NOT NULL,
    response jsonb,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (event_id,actor_kind,actor_id,attempt_id)
);
CREATE INDEX admission_attempts_age ON admission_attempts(created_at);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT FROM invitation_tickets WHERE validated_by_scanner_access_id IS NOT NULL)
 OR EXISTS(SELECT FROM admission_attempts) THEN
   RAISE EXCEPTION 'Preserve gate attribution and admission retries before rollback';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE admission_attempts;
ALTER TABLE invitation_tickets DROP COLUMN validated_by_scanner_access_id;

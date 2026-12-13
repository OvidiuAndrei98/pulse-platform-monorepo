-- +goose Up
-- Single expiring signal per assigned person and station, not an activity log.
CREATE TABLE studio_staff_presence (
    event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    station text NOT NULL CHECK (station IN ('entry','desk')),
    last_seen_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (event_id,user_id,station)
);

-- Existing rejection counters have no gate or timestamp history. Keep them intact.
ALTER TABLE event_scan_rejections ADD COLUMN breakdown_since timestamptz;
UPDATE event_scan_rejections SET breakdown_since = statement_timestamp();
ALTER TABLE event_scan_rejections ALTER COLUMN breakdown_since SET DEFAULT clock_timestamp();

-- Counts only. Keep the access ID as an event-scoped label reference even when
-- its temporary link expires. No ticket, identifier of a person, or QR content.
CREATE TABLE studio_gate_rejections (
    event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    gate_id text NOT NULL,
    bucket timestamptz NOT NULL,
    duplicates bigint NOT NULL DEFAULT 0,
    refusals bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (event_id,gate_id,bucket)
);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
    LOCK TABLE studio_gate_rejections IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (SELECT 1 FROM studio_gate_rejections) THEN
        RAISE EXCEPTION 'Archive gate counts before rollback';
    END IF;
END $$;
-- +goose StatementEnd
DROP TABLE studio_gate_rejections;
ALTER TABLE event_scan_rejections DROP COLUMN breakdown_since;
DROP TABLE studio_staff_presence;


-- +goose Up
-- Online failures are only counted. No code, ticket, device or person is persisted.
-- Reconciled offline results already have an idempotent journal.
CREATE TABLE event_scan_rejections (
    event_id uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    recorded_since timestamptz NOT NULL DEFAULT clock_timestamp(),
    duplicates bigint NOT NULL DEFAULT 0,
    refusals bigint NOT NULL DEFAULT 0
);

-- Keep event saves separate from operational changes such as locking transfers
-- during offline preparation. Do not invent dates for drafts saved before rollout.
CREATE TABLE event_editor_saves (
    event_id uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    saved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- +goose StatementBegin
CREATE FUNCTION record_event_editor_save() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP='INSERT' THEN
        INSERT INTO event_scan_rejections(event_id) VALUES(NEW.id);
    END IF;
    INSERT INTO event_editor_saves(event_id) VALUES(NEW.id)
        ON CONFLICT(event_id) DO UPDATE SET saved_at=EXCLUDED.saved_at;
    RETURN NULL;
END;
$$;
-- +goose StatementEnd
-- EditEvent always writes title, including saves that only change the lineup or tiers.
CREATE TRIGGER event_editor_saved AFTER INSERT OR UPDATE OF title ON events
    FOR EACH ROW EXECUTE FUNCTION record_event_editor_save();
INSERT INTO event_scan_rejections(event_id)
    SELECT id FROM events WHERE end_time>now();

-- Offline invitation reconciliation may resolve to the existing "revoked" verdict.
ALTER TABLE offline_ticket_validations DROP CONSTRAINT offline_ticket_validations_result_check;
ALTER TABLE offline_ticket_validations ADD CONSTRAINT offline_ticket_validations_result_check
    CHECK (result IN ('processing','accepted','already_validated','invalid','wrong_event','revoked'));

-- The group/sequence indexes used for conversations do not serve event-scoped reads.
CREATE INDEX studio_event_shares_idx ON friend_group_messages(event_id, sender_id, created_at)
    INCLUDE (group_id) WHERE kind='event' AND event_id IS NOT NULL;
CREATE INDEX studio_event_proposals_idx ON outing_plan_options(event_id, plan_id);
CREATE INDEX studio_event_decisions_idx ON outing_plan_decisions(event_id, plan_id, round);

-- +goose Down
-- No silent loss of live observations or previously synchronized revoked invitations.
-- +goose StatementBegin
DO $$ BEGIN
    LOCK TABLE event_scan_rejections, event_editor_saves, offline_ticket_validations IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (SELECT 1 FROM event_scan_rejections WHERE duplicates>0 OR refusals>0)
       OR EXISTS (SELECT 1 FROM event_editor_saves)
       OR EXISTS (SELECT 1 FROM offline_ticket_validations WHERE result='revoked') THEN
        RAISE EXCEPTION 'Archive Studio saves and scan records before rollback';
    END IF;
END $$;
-- +goose StatementEnd
DROP INDEX studio_event_shares_idx, studio_event_proposals_idx, studio_event_decisions_idx;
ALTER TABLE offline_ticket_validations DROP CONSTRAINT offline_ticket_validations_result_check;
ALTER TABLE offline_ticket_validations ADD CONSTRAINT offline_ticket_validations_result_check
    CHECK (result IN ('processing','accepted','already_validated','invalid','wrong_event'));
DROP TRIGGER event_editor_saved ON events;
DROP FUNCTION record_event_editor_save();
DROP TABLE event_scan_rejections, event_editor_saves;

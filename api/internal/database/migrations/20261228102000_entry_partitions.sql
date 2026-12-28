-- +goose Up
ALTER TABLE offline_validation_snapshots ADD COLUMN device_id uuid,
 ADD COLUMN gate smallint, ADD COLUMN gates smallint,
 ADD CONSTRAINT entry_partition_bounds CHECK (
   (gate IS NULL AND gates IS NULL) OR
   (gate IS NOT NULL AND gates IS NOT NULL AND gates BETWEEN 2 AND 16 AND gate BETWEEN 1 AND gates AND device_id IS NOT NULL));
ALTER TABLE offline_validation_snapshot_entries ADD COLUMN fingerprint text;
CREATE UNIQUE INDEX entry_device_partition ON offline_validation_snapshots(event_id,device_id) WHERE gate IS NOT NULL;
CREATE UNIQUE INDEX entry_single_partition ON offline_validation_snapshots(event_id,gate) WHERE gate IS NOT NULL;
CREATE UNIQUE INDEX entry_fingerprint ON offline_validation_snapshot_entries(snapshot_id,fingerprint) WHERE fingerprint IS NOT NULL;

-- Keep the capture version = 2 for the existing immutable capture trigger.
-- Wire v3 requires a device, scoped windows and a server-issued fingerprint.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION prevent_unscoped_offline_pack() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.device_id IS NULL AND (EXISTS(SELECT FROM ticket_types WHERE event_id=NEW.event_id AND session_ids IS NOT NULL)
   OR EXISTS(SELECT FROM events WHERE id=NEW.event_id AND access_starts_at IS NOT NULL)) THEN
   RAISE EXCEPTION 'SESSION_REQUIRES_ONLINE_VALIDATION';
 END IF;
 IF EXISTS(SELECT FROM offline_validation_snapshots p WHERE p.event_id=NEW.event_id
    AND ((NEW.gate IS NULL AND p.gate IS NOT NULL)
     OR (NEW.gate IS NOT NULL AND (p.gates IS DISTINCT FROM NEW.gates OR p.gate=NEW.gate OR p.device_id=NEW.device_id)))) THEN
   RAISE EXCEPTION 'ENTRY_PARTITION_LOCKED';
 END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd

-- No timed failover. Preserve the authority even after expiry while an absent
-- device might have undelivered admissions. Old writers also fail closed.
-- +goose StatementBegin
CREATE FUNCTION enforce_entry_partition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE edition uuid;
BEGIN
 IF OLD.validated_at IS NOT NULL OR NEW.validated_at IS NULL THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='tickets' THEN SELECT event_id INTO edition FROM ticket_types WHERE id=NEW.ticket_type_id;
 ELSE edition:=NEW.event_id; END IF;
 -- Late sales which were never delegated remain online-only.
 IF EXISTS(SELECT FROM offline_validation_snapshots s JOIN offline_validation_snapshot_entries se ON se.snapshot_id=s.id
   WHERE s.event_id=edition AND s.gate IS NOT NULL AND s.id::text IS DISTINCT FROM current_setting('spottr.entry_snapshot',true)
     AND se.fingerprint=encode(sha256(convert_to(NEW.validation_hash,'UTF8')),'hex')
     AND 1+get_byte(decode(se.fingerprint,'hex'),0)%s.gates=s.gate)
 THEN RAISE EXCEPTION 'ENTRY_PARTITION_LOCKED'; END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER partition_ticket BEFORE UPDATE OF validated_at ON tickets FOR EACH ROW EXECUTE FUNCTION enforce_entry_partition();
CREATE TRIGGER partition_guest BEFORE UPDATE OF validated_at ON invitation_tickets FOR EACH ROW EXECUTE FUNCTION enforce_entry_partition();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT FROM offline_validation_snapshots WHERE device_id IS NOT NULL) THEN
   RAISE EXCEPTION 'Reconcile issued device packs before rollback';
 END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER partition_guest ON invitation_tickets;
DROP TRIGGER partition_ticket ON tickets;
DROP FUNCTION enforce_entry_partition();
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION prevent_unscoped_offline_pack() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM ticket_types WHERE event_id=NEW.event_id AND session_ids IS NOT NULL) THEN
   RAISE EXCEPTION 'SESSION_REQUIRES_ONLINE_VALIDATION';
 END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd
ALTER TABLE offline_validation_snapshot_entries DROP COLUMN fingerprint;
ALTER TABLE offline_validation_snapshots DROP COLUMN device_id, DROP COLUMN gate, DROP COLUMN gates;

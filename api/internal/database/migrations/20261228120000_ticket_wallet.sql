-- +goose Up
-- Passes for previous holders must remain addressable, but cannot resolve a
-- new credential. Store its fingerprint only. Device IDs never identify users.
CREATE SEQUENCE wallet_update_cursor;
CREATE TABLE ticket_wallet_passes(
 serial uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 provider text NOT NULL CHECK(provider IN ('apple','google')),
 ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
 credential bytea NOT NULL,
 revision bigint NOT NULL DEFAULT nextval('wallet_update_cursor'),
 attempts integer NOT NULL DEFAULT 0,
 next_attempt timestamptz,
 UNIQUE(ticket_id,credential,provider)
);
CREATE INDEX wallet_delivery_due ON ticket_wallet_passes(next_attempt) WHERE next_attempt IS NOT NULL;
CREATE TABLE wallet_devices(
 device text NOT NULL, serial uuid NOT NULL REFERENCES ticket_wallet_passes(serial) ON DELETE CASCADE,
 push_token text NOT NULL, PRIMARY KEY(device,serial)
);
CREATE INDEX wallet_devices_pass ON wallet_devices(serial);
-- +goose StatementBegin
CREATE FUNCTION queue_wallet_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='tickets' THEN
   UPDATE ticket_wallet_passes SET revision=nextval('wallet_update_cursor'),attempts=0,next_attempt=now()
    WHERE ticket_id=NEW.id;
 ELSIF TG_TABLE_NAME='orders' THEN
   UPDATE ticket_wallet_passes p SET revision=nextval('wallet_update_cursor'),attempts=0,next_attempt=now()
    FROM tickets t WHERE t.id=p.ticket_id AND t.order_id=NEW.id;
 ELSE
   UPDATE ticket_wallet_passes p SET revision=nextval('wallet_update_cursor'),attempts=0,next_attempt=now()
    FROM tickets t JOIN ticket_types tt ON tt.id=t.ticket_type_id WHERE t.id=p.ticket_id AND tt.event_id=NEW.id;
 END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER wallet_on_admission AFTER UPDATE OF validated_at,validation_hash,user_id ON tickets
 FOR EACH ROW EXECUTE FUNCTION queue_wallet_change();
CREATE TRIGGER wallet_on_refund AFTER UPDATE OF status,stripe_refund_status,stripe_amount_refunded_bani,stripe_refund_needs_attention ON orders
 FOR EACH ROW EXECUTE FUNCTION queue_wallet_change();
CREATE TRIGGER wallet_on_program AFTER UPDATE OF title,location_name,start_time,end_time,program,access_starts_at,access_ends_at,status ON events
 FOR EACH ROW EXECUTE FUNCTION queue_wallet_change();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT FROM ticket_wallet_passes) THEN RAISE EXCEPTION 'Revoke or migrate registered passes before removing Wallet'; END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER wallet_on_admission ON tickets;
DROP TRIGGER wallet_on_refund ON orders;
DROP TRIGGER wallet_on_program ON events;
DROP FUNCTION queue_wallet_change();
DROP TABLE wallet_devices,ticket_wallet_passes;
DROP SEQUENCE wallet_update_cursor;

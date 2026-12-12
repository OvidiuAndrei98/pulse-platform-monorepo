-- +goose Up
-- Keep the credential separate from tickets.* so generic ticket queries,
-- exports and scanner history never pick it up. Twelve symbols = 60 bits.
-- +goose StatementBegin
CREATE FUNCTION new_ticket_entry_code() RETURNS text LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    alphabet CONSTANT text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    entropy bytea := sha256(uuid_send(gen_random_uuid()));
    code text := '';
BEGIN
    FOR i IN 0..11 LOOP
        code := code || substr(alphabet, 1 + get_byte(entropy, i) % 32, 1);
    END LOOP;
    RETURN code;
END;
$$;
-- +goose StatementEnd

CREATE TABLE ticket_entry_codes (
    ticket_id uuid PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
    code text NOT NULL UNIQUE DEFAULT new_ticket_entry_code()
);

-- A rolling deploy may still have old issuers and transfers. Rotate the
-- fallback together with the QR or a change of holder, in the same commit.
-- +goose StatementBegin
CREATE FUNCTION rotate_ticket_entry_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.validation_hash IS NOT DISTINCT FROM OLD.validation_hash
       AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
        RETURN NEW;
    END IF;
    LOOP
        BEGIN
            INSERT INTO ticket_entry_codes(ticket_id) VALUES (NEW.id)
            ON CONFLICT(ticket_id) DO UPDATE SET code = EXCLUDED.code;
            RETURN NEW;
        EXCEPTION WHEN unique_violation THEN
            -- Rare random collision on code. Generate a fresh one.
        END;
    END LOOP;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER tickets_rotate_entry_code AFTER INSERT OR UPDATE OF validation_hash, user_id
ON tickets FOR EACH ROW EXECUTE FUNCTION rotate_ticket_entry_code();

INSERT INTO ticket_entry_codes(ticket_id) SELECT id FROM tickets;

-- +goose Down
DROP TRIGGER tickets_rotate_entry_code ON tickets;
DROP FUNCTION rotate_ticket_entry_code();
DROP TABLE ticket_entry_codes;
DROP FUNCTION new_ticket_entry_code();

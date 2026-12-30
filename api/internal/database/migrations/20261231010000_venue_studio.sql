-- +goose Up
-- Studio access follows confirmed ownership. Commercial onboarding, agreements,
-- payments and ownership of existing events remain separate.
-- +goose StatementBegin
CREATE FUNCTION enable_venue_owner_studio() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    club_id uuid;
BEGIN
    IF TG_TABLE_NAME = 'venues' THEN
        club_id := NEW.id;
    ELSE
        club_id := NEW.venue_id;
    END IF;
    UPDATE users u SET role = 'organizer'
    FROM venue_memberships m JOIN venues v ON v.id = m.venue_id
    WHERE m.venue_id = club_id AND m.role = 'owner' AND v.status = 'active'
      AND u.id = m.user_id AND u.is_active AND u.role = 'user';
    RETURN NEW;
END;
$$;
-- +goose StatementEnd

CREATE TRIGGER venue_owner_studio AFTER INSERT OR UPDATE OF role, user_id ON venue_memberships
    FOR EACH ROW WHEN (NEW.role = 'owner') EXECUTE FUNCTION enable_venue_owner_studio();
CREATE TRIGGER venue_restore_studio AFTER UPDATE OF status ON venues
    FOR EACH ROW WHEN (NEW.status = 'active' AND OLD.status <> NEW.status)
    EXECUTE FUNCTION enable_venue_owner_studio();

UPDATE users u SET role = 'organizer'
WHERE u.is_active AND u.role = 'user' AND EXISTS (
    SELECT 1 FROM venue_memberships m JOIN venues v ON v.id = m.venue_id
    WHERE m.user_id = u.id AND m.role = 'owner' AND v.status = 'active'
);

-- +goose Down
-- An organizer can now have events and orders. Never demote accounts on rollback.
DROP TRIGGER venue_restore_studio ON venues;
DROP TRIGGER venue_owner_studio ON venue_memberships;
DROP FUNCTION enable_venue_owner_studio();

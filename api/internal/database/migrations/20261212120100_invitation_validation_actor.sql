-- +goose Up
-- Preserve the scanner attribution for invitation QR admissions as well.
-- Historical admissions have no recoverable actor and stay unassigned.
ALTER TABLE invitation_tickets
    ADD COLUMN validated_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL;

-- +goose Down
ALTER TABLE invitation_tickets DROP COLUMN validated_by_user_id;

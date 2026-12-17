-- +goose Up
-- Older checkout rows remain redeemable. Never infer an old session or a
-- person's membership from the group's current destination or membership.
ALTER TABLE outing_ticket_recipients
 ADD COLUMN session_id uuid,
 ADD COLUMN plan_revision bigint,
 ADD COLUMN buyer_membership_id uuid,
 ADD COLUMN recipient_membership_id uuid,
 ADD COLUMN selection_mode text CHECK (selection_mode IN ('confirmed','explicit')),
 ADD COLUMN declined_confirmed boolean,
 ADD CONSTRAINT outing_recipient_review CHECK (
   selection_mode IS NULL OR (plan_id IS NOT NULL AND decision_round>0
     AND plan_revision IS NOT NULL AND plan_revision>0
     AND buyer_membership_id IS NOT NULL AND recipient_membership_id IS NOT NULL
     AND declined_confirmed IS NOT NULL AND (NOT declined_confirmed OR selection_mode='explicit'))
 );

-- +goose Down
-- +goose StatementBegin
DO $$
BEGIN
 IF EXISTS (SELECT FROM outing_ticket_recipients WHERE selection_mode IS NOT NULL OR session_id IS NOT NULL) THEN
   RAISE EXCEPTION 'Cannot discard saved ticket recipient reviews';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE outing_ticket_recipients DROP CONSTRAINT outing_recipient_review,
 DROP COLUMN declined_confirmed, DROP COLUMN selection_mode, DROP COLUMN recipient_membership_id,
 DROP COLUMN buyer_membership_id, DROP COLUMN plan_revision, DROP COLUMN session_id;

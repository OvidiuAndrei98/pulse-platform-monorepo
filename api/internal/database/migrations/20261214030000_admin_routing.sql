-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION release_admin_cases() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.role=OLD.role THEN RETURN NEW; END IF;
 WITH released AS (
   UPDATE admin_cases SET assignee=NULL,state='open',revision=revision+1,generation=generation+1,raised_at=now(),wake_at=NULL
   WHERE assignee=OLD.user_id AND state IN ('claimed','snoozed','open') RETURNING id
 )
 INSERT INTO admin_case_history(case_id,actor,operation,note) SELECT id,OLD.user_id,'reassigned','' FROM released;
 DELETE FROM admin_recipients WHERE user_id=OLD.user_id;
 DELETE FROM admin_cancel_votes WHERE actor=OLD.user_id;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER release_admin_assignments BEFORE DELETE OR UPDATE OF role ON admin_members FOR EACH ROW EXECUTE FUNCTION release_admin_cases();
CREATE INDEX admin_recent_completed ON orders(completed_at DESC);
CREATE INDEX admin_recent_refunds ON orders(stripe_refund_updated_at DESC);
CREATE INDEX admin_audit_object ON admin_audit(object_id,operation,created_at DESC);
CREATE TABLE admin_resends (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor uuid NOT NULL, order_id uuid NOT NULL, state text NOT NULL DEFAULT 'queued',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX admin_resend_once ON admin_resends(order_id) WHERE state IN ('queued','sending','uncertain');
CREATE INDEX admin_resend_order ON admin_resends(order_id,created_at DESC);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Preserve admin records. Roll forward with a compatible API.'; END $$;
-- +goose StatementEnd

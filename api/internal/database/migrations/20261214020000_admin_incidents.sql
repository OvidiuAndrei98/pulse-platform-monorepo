-- +goose Up
CREATE TABLE admin_monitor (
 environment text PRIMARY KEY CHECK(environment IN ('test','live','unknown')),
 checked_at timestamptz, cursor_id uuid, cycle_at timestamptz,
 revision integer NOT NULL DEFAULT 1,
 invitation_base integer NOT NULL DEFAULT 100 CHECK(invitation_base BETWEEN 1 AND 100000),
 invitation_percent integer NOT NULL DEFAULT 20 CHECK(invitation_percent BETWEEN 1 AND 1000),
 grace_seconds integer NOT NULL DEFAULT 120 CHECK(grace_seconds BETWEEN 30 AND 3600),
 refusal_limit integer NOT NULL DEFAULT 15 CHECK(refusal_limit BETWEEN 3 AND 10000),
 wardrobe_percent integer NOT NULL DEFAULT 90 CHECK(wardrobe_percent BETWEEN 50 AND 100)
);
INSERT INTO admin_monitor(environment) VALUES ('live'),('test'),('unknown');
CREATE TABLE admin_cases(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), environment text NOT NULL REFERENCES admin_monitor,
 rule text NOT NULL, event_id uuid NOT NULL, object_id uuid NOT NULL,
 severity text NOT NULL CHECK(severity IN ('warning','urgent','critical')),
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','claimed','snoozed','justified','resolved')),
 assignee uuid, revision integer NOT NULL DEFAULT 1, generation integer NOT NULL DEFAULT 1,
 first_at timestamptz NOT NULL DEFAULT now(), seen_at timestamptz NOT NULL DEFAULT now(),
 raised_at timestamptz NOT NULL DEFAULT now(), wake_at timestamptz, cleared_at timestamptz,
 impact integer NOT NULL, evidence text NOT NULL, signal_key text NOT NULL,
 UNIQUE(environment,rule,object_id)
);
CREATE INDEX admin_cases_open ON admin_cases(environment,state,severity,first_at);
CREATE INDEX admin_cases_event ON admin_cases(event_id);
CREATE TABLE admin_case_history(
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 case_id uuid NOT NULL REFERENCES admin_cases, actor uuid, operation text NOT NULL, note text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_history_case ON admin_case_history(case_id,seq DESC);
CREATE TABLE admin_recipients(
 user_id uuid PRIMARY KEY REFERENCES admin_members ON DELETE CASCADE,
 inbox boolean NOT NULL DEFAULT true, email boolean NOT NULL DEFAULT false, backup boolean NOT NULL DEFAULT false,
 quiet_from integer NOT NULL DEFAULT 22 CHECK(quiet_from BETWEEN 0 AND 23),
 quiet_to integer NOT NULL DEFAULT 7 CHECK(quiet_to BETWEEN 0 AND 23), revision integer NOT NULL DEFAULT 1
);
CREATE TABLE admin_deliveries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL REFERENCES admin_cases, generation integer NOT NULL,
 severity text NOT NULL, recipient uuid NOT NULL, channel text NOT NULL CHECK(channel IN ('email','inbox')),
 state text NOT NULL CHECK(state IN ('ready','sending','sent','failed','skipped','uncertain')),
 attempts integer NOT NULL DEFAULT 0, due_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(case_id,generation,severity,recipient,channel)
);
CREATE INDEX admin_ready ON admin_deliveries(due_at) WHERE state='ready';
CREATE INDEX admin_inbox ON admin_deliveries(recipient,created_at DESC);
CREATE INDEX admin_payments_by_event ON orders(event_id,stripe_livemode,completed_at) WHERE status='completed';
CREATE INDEX admin_attention ON orders(event_id) WHERE stripe_refund_needs_attention;
CREATE INDEX admin_invites ON invitation_tickets(event_id,created_at);
CREATE INDEX admin_charges ON orders(stripe_charge_id) WHERE stripe_charge_id IS NOT NULL;
CREATE INDEX admin_ledger_ref ON refund_ledger(external_id);
CREATE INDEX admin_diagnostics_version ON client_error_reports(platform,app_version,received_at DESC);
-- +goose StatementBegin
CREATE FUNCTION protect_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.role='admin' AND (TG_OP='DELETE' OR NEW.role<>'admin' OR NOT NEW.is_active) THEN
   PERFORM pg_advisory_xact_lock(71623069);
   IF EXISTS (SELECT 1 FROM admin_members WHERE user_id=OLD.id AND role='owner')
      AND NOT EXISTS (SELECT 1 FROM admin_members m JOIN users u ON u.id=m.user_id WHERE m.user_id<>OLD.id AND m.role='owner' AND u.role='admin' AND u.is_active)
   THEN RAISE EXCEPTION 'Last active admin owner'; END IF;
   UPDATE admin_members SET role='revoked',revision=revision+1 WHERE user_id=OLD.id;
   DELETE FROM admin_sessions WHERE user_id=OLD.id;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER admin_keep_owner BEFORE DELETE OR UPDATE OF role,is_active ON users FOR EACH ROW EXECUTE FUNCTION protect_owner();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Preserve admin records. Roll forward with a compatible API.'; END $$;
-- +goose StatementEnd

-- +goose Up
CREATE TABLE admin_controls (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 environment text NOT NULL REFERENCES admin_monitor,
 revision integer NOT NULL CHECK(revision>0), UNIQUE(environment, revision),
 mode text NOT NULL CHECK(mode IN ('maintenance','emergency','feature')),
 module text NOT NULL CHECK(module IN ('sales','invites','promotion','all','groupBooking')),
 audience text NOT NULL CHECK(audience IN ('platform','events','organizers','campaign')),
 subject uuid NOT NULL, enabled boolean NOT NULL,
 percentage integer NOT NULL CHECK (percentage BETWEEN 0 AND 100),
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 message_ro text NOT NULL,message_en text NOT NULL, actor uuid NOT NULL, reason text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), superseded_at timestamptz
);
CREATE UNIQUE INDEX admin_active_control ON admin_controls(environment,module,mode,audience,subject) WHERE superseded_at IS NULL;
CREATE TABLE admin_previews(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor uuid NOT NULL, environment text NOT NULL,
 digest bytea NOT NULL, expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes'
);
CREATE TABLE admin_control_notices (
 recipient uuid REFERENCES admin_recipients(user_id) ON DELETE CASCADE,
 control_id uuid REFERENCES admin_controls, PRIMARY KEY(recipient,control_id)
);
-- One environment per API deployment. Only new operations consult this function.
-- Emergency expiry is a review deadline. Resuming requires an explicit decision.
-- +goose StatementBegin
CREATE FUNCTION spottr_pause(env text, operation text, eid uuid, org uuid, campaign_id uuid)
RETURNS text LANGUAGE sql STABLE AS $$
 SELECT c.message_ro||' / '||c.message_en
 FROM admin_controls c WHERE c.environment=env AND c.superseded_at IS NULL AND c.enabled
 AND c.starts_at<=statement_timestamp() AND (c.mode='emergency' OR c.ends_at>statement_timestamp())
 AND (c.module IN ('all',operation) OR operation='groupBooking' AND c.module='sales')
 AND (c.audience='platform' OR c.audience='events' AND c.subject=eid
      OR c.audience='organizers' AND c.subject=org OR c.audience='campaign' AND c.subject=campaign_id)
 AND (c.mode<>'feature' OR (('x'||substr(md5(eid::text||c.module),1,7))::bit(28)::int % 100)>=c.percentage)
 ORDER BY CASE c.mode WHEN 'emergency' THEN 0 WHEN 'maintenance' THEN 1 ELSE 2 END,c.revision DESC LIMIT 1
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Preserve admin records. Roll forward with a compatible API.'; END $$;
-- +goose StatementEnd

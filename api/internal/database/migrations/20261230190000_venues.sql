-- +goose Up
CREATE TABLE venues (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text UNIQUE NOT NULL DEFAULT gen_random_uuid()::text,
 status text NOT NULL CHECK(status IN ('unclaimed','active','suspended','archived')),
 profile jsonb NOT NULL, candidate text NOT NULL, revision integer NOT NULL DEFAULT 1,
 location_revision int NOT NULL DEFAULT 1, design_revision int NOT NULL DEFAULT 0, published_version int,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((profile->>'latitude')::float8 BETWEEN -90 AND 90 AND (profile->>'longitude')::float8 BETWEEN -180 AND 180)
);
CREATE INDEX venue_city ON venues(lower(profile->>'city'),lower(profile->>'name'));
CREATE INDEX venue_candidate ON venues(candidate);
CREATE INDEX venue_bounds ON venues(((profile->>'longitude')::float8),((profile->>'latitude')::float8));
CREATE TABLE venue_memberships (
 venue_id uuid REFERENCES venues NOT NULL,user_id uuid REFERENCES users ON DELETE CASCADE NOT NULL,
 role text NOT NULL CHECK(role IN ('owner','manager','designer')),revision integer NOT NULL DEFAULT 1,
 accepted_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(venue_id,user_id)
);
CREATE UNIQUE INDEX venue_owner ON venue_memberships(venue_id) WHERE role='owner';
CREATE INDEX venue_context ON venue_memberships(user_id);
CREATE TABLE venue_claims (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), venue_id uuid REFERENCES venues,
 applicant uuid REFERENCES users ON DELETE CASCADE NOT NULL, candidate text NOT NULL, proposal jsonb NOT NULL,
 kind text NOT NULL CHECK(kind IN ('claim','new','ownership','location')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','needs_info','withdrawn','approved','rejected','conflict')),
 contact text NOT NULL, relation text NOT NULL, channel text NOT NULL, reason text NOT NULL DEFAULT '',
 internal_reason text NOT NULL DEFAULT '', reviewer uuid REFERENCES users ON DELETE SET NULL,
 revision int NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX venue_claim_once ON venue_claims(applicant,COALESCE(venue_id::text,candidate)) WHERE status IN ('pending','needs_info');
CREATE INDEX venue_claim_queue ON venue_claims(status,id);
CREATE TABLE venue_invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), venue_id uuid NOT NULL REFERENCES venues,
 sender uuid NOT NULL REFERENCES users ON DELETE CASCADE, recipient uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('manager','designer','owner')), kind text NOT NULL CHECK(kind IN ('invite','access','transfer')),
 expires timestamptz NOT NULL DEFAULT now()+interval '72 hours', closed_at timestamptz, CHECK(sender<>recipient)
);
CREATE INDEX venue_invite_user ON venue_invitations(recipient,expires) WHERE closed_at IS NULL;
CREATE UNIQUE INDEX venue_invite_active ON venue_invitations(venue_id,recipient,sender,kind) WHERE closed_at IS NULL;
CREATE TABLE venue_organizer_partners (
 venue_id uuid NOT NULL REFERENCES venues, organizer_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 revision int NOT NULL DEFAULT 1, active boolean NOT NULL DEFAULT true, PRIMARY KEY(venue_id,organizer_id)
);
CREATE TABLE venue_designs (
 venue_id uuid NOT NULL REFERENCES venues, version int NOT NULL, location_revision int NOT NULL,
 spec jsonb NOT NULL, published boolean NOT NULL, author uuid REFERENCES users ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(venue_id,version)
);
ALTER TABLE venues ADD FOREIGN KEY (id,published_version) REFERENCES venue_designs(venue_id,version);
CREATE TABLE event_locations (
 event_id uuid PRIMARY KEY REFERENCES events ON DELETE CASCADE, source text NOT NULL CHECK(source IN ('venue','manual','google')),
 venue_id uuid REFERENCES venues, location_revision int, revision int NOT NULL DEFAULT 1,
 CHECK((source='venue')=(venue_id IS NOT NULL) AND (source='venue')=(location_revision IS NOT NULL))
);
CREATE INDEX venue_editions ON event_locations(venue_id,event_id);
CREATE TABLE event_venue_links (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
 venue_id uuid NOT NULL REFERENCES venues, revision int NOT NULL, fingerprint jsonb NOT NULL,
 status text NOT NULL CHECK(status IN ('unclaimed','pending','confirmed','disputed','unavailable')),
 origin text NOT NULL, decided_by uuid REFERENCES users ON DELETE SET NULL, decided_at timestamptz, reason text NOT NULL DEFAULT '',
 superseded_at timestamptz, UNIQUE(event_id,revision)
);
CREATE UNIQUE INDEX venue_current ON event_venue_links(event_id) WHERE superseded_at IS NULL;
CREATE INDEX venue_inbox ON event_venue_links(venue_id,status,event_id) WHERE superseded_at IS NULL;
CREATE TABLE venue_audit (
 actor uuid REFERENCES users ON DELETE SET NULL, action text NOT NULL, object_id uuid NOT NULL,
 revision int NOT NULL, reason text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX venue_history ON venue_audit(object_id,at);
CREATE TABLE venue_commands (
 actor uuid REFERENCES users ON DELETE CASCADE, key text NOT NULL, request_hash text NOT NULL,
 result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(actor,key)
);
CREATE TABLE venue_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), link_id uuid UNIQUE NOT NULL REFERENCES event_venue_links ON DELETE CASCADE,
 opened_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL, resolved_at timestamptz
);
-- Existing transactional inbox is also the durable delivery boundary. Do not copy private data into alerts.
-- +goose StatementBegin
CREATE FUNCTION venue_notify(recipient uuid) RETURNS void LANGUAGE sql AS $$
 INSERT INTO notifications(user_id,type,title,body,expires_at)
 SELECT id,'venue_update','Spottr · Clubs',CASE WHEN preferred_language='ro' THEN 'Verifică activitatea cluburilor.' ELSE 'Check your club activity.' END,now()+interval '30 days'
 FROM users WHERE id=recipient AND is_active;
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION validate_venue_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid;
BEGIN
 IF TG_TABLE_NAME='venues' THEN target := NEW.id; ELSE target := OLD.venue_id; END IF;
 IF EXISTS(SELECT 1 FROM venues WHERE id=target AND status='active') AND NOT EXISTS(
  SELECT 1 FROM venue_memberships m JOIN users u ON u.id=m.user_id WHERE m.venue_id=target AND m.role='owner' AND u.is_active)
 THEN RAISE EXCEPTION 'LAST_OWNER_TRANSFER_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER venue_owner_check AFTER INSERT OR UPDATE ON venues DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_venue_owner();
CREATE CONSTRAINT TRIGGER venue_member_check AFTER UPDATE OR DELETE ON venue_memberships DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_venue_owner();
-- +goose StatementBegin
CREATE FUNCTION venue_suspend_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE venues SET status='suspended',revision=revision+1 WHERE status='active' AND id IN (
  SELECT venue_id FROM venue_memberships WHERE user_id=NEW.id AND role='owner');
 RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER venue_deactivation AFTER UPDATE OF is_active ON users FOR EACH ROW WHEN(OLD.is_active AND NOT NEW.is_active) EXECUTE FUNCTION venue_suspend_owner();

-- Always take the edition lock before the venue. Deferral observes final schedule AND selection,
-- including the scheduled publisher, without a second transaction or polling every event.
-- +goose StatementBegin
CREATE FUNCTION reconcile_venue(eid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE e events; l event_locations; v venues; prior event_venue_links; fp jsonb; state text; via text := 'selection'; rev int;
BEGIN
 SELECT * INTO l FROM event_locations WHERE event_id=eid;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO e FROM events WHERE id=eid FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO v FROM venues WHERE id=l.venue_id FOR UPDATE;
 SELECT * INTO prior FROM event_venue_links WHERE event_id=eid AND superseded_at IS NULL;
 IF l.venue_id IS NULL OR e.status IN ('draft','scheduled') THEN
   UPDATE event_venue_links SET superseded_at=now() WHERE id=prior.id;
   RETURN;
 END IF;
 IF e.status<>'published' OR e.end_time<=now() THEN RETURN; END IF;
 fp:=jsonb_build_array(l.venue_id,e.organizer_id,l.location_revision,extract(epoch from e.start_time),extract(epoch from e.end_time),
  (SELECT jsonb_agg(jsonb_build_array(extract(epoch from s.start_time),extract(epoch from s.end_time)) ORDER BY s.start_time,s.end_time) FROM event_night_sessions(e) s));
 IF fp=prior.fingerprint AND NOT(prior.status='unclaimed' AND v.status='active') THEN RETURN; END IF;
 UPDATE event_venue_links SET superseded_at=now() WHERE id=prior.id;
 SELECT coalesce(max(revision),0)+1 INTO rev FROM event_venue_links WHERE event_id=eid;
 IF EXISTS(SELECT FROM event_venue_links WHERE event_id=eid AND venue_id=v.id AND status='disputed') THEN state:='disputed';
 ELSIF v.location_revision<>l.location_revision OR v.status NOT IN ('active','unclaimed') THEN state:='unavailable';
 ELSIF v.status='unclaimed' THEN state:='unclaimed';
 ELSIF EXISTS(SELECT FROM venue_memberships WHERE venue_id=v.id AND user_id=e.organizer_id AND role='owner') THEN state:='confirmed'; via:='owner';
 ELSIF EXISTS(SELECT FROM venue_organizer_partners WHERE venue_id=v.id AND organizer_id=e.organizer_id AND active) THEN state:='confirmed'; via:='partner';
 ELSE state:='pending';
 END IF;
 INSERT INTO event_venue_links(event_id,venue_id,revision,fingerprint,status,origin) VALUES(eid,v.id,rev,fp,state,via);
 IF state='pending' THEN
   PERFORM venue_notify(user_id) FROM venue_memberships WHERE venue_id=v.id AND role IN ('owner','manager') AND user_id<>e.organizer_id;
 END IF;
 IF state IN ('unavailable','disputed') THEN PERFORM venue_notify(e.organizer_id); END IF;
END $$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE FUNCTION update_venue_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='events' THEN PERFORM reconcile_venue(NEW.id); ELSE PERFORM reconcile_venue(NEW.event_id); END IF;
 RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER venue_edition_change AFTER UPDATE OF status,start_time,end_time,program ON events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION update_venue_link();
CREATE CONSTRAINT TRIGGER venue_selection_change AFTER INSERT OR UPDATE ON event_locations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION update_venue_link();

-- +goose Down
-- Refuse destructive rollback after onboarding. Disable rollout flags instead.
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT FROM venues) OR EXISTS(SELECT FROM venue_claims) OR EXISTS(SELECT FROM event_locations)
 THEN RAISE EXCEPTION 'Venue data present. Disable features instead.'; END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER venue_edition_change ON events;
DROP TRIGGER venue_deactivation ON users;
DROP TABLE venue_cases,venue_commands,venue_audit,event_venue_links,event_locations,venue_designs,venue_invitations,venue_claims,venue_organizer_partners,venue_memberships,venues;
DROP FUNCTION update_venue_link(),reconcile_venue(uuid),venue_suspend_owner(),validate_venue_owner(),venue_notify(uuid);

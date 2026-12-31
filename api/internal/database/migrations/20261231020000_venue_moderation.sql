-- +goose Up
-- A case belongs to the edition and venue. Keep the original link for audit,
-- even when a schedule change replaces the current association.
ALTER TABLE venue_cases
 ADD COLUMN appeal_reason text NOT NULL DEFAULT '',
 ADD COLUMN refused boolean NOT NULL DEFAULT false,
 ADD COLUMN pin_lat float8,
 ADD COLUMN pin_lng float8,
 ADD COLUMN address_key text;
CREATE INDEX venue_case_history ON event_venue_links(event_id,venue_id,revision DESC);
CREATE INDEX venue_open_cases ON venue_cases(link_id) WHERE resolved_at IS NULL OR refused;

UPDATE venue_cases c SET
 appeal_reason=CASE WHEN b.origin='appeal' AND c.resolved_at IS NULL THEN b.reason ELSE '' END,
 pin_lat=(v.profile->>'latitude')::float8, pin_lng=(v.profile->>'longitude')::float8,
 address_key=outing_location_key(v.profile->>'city')||'|'||outing_location_key(v.profile->>'address')
FROM event_venue_links b JOIN venues v ON v.id=b.venue_id WHERE b.id=c.link_id;

-- +goose StatementBegin
CREATE FUNCTION venue_case_pin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 SELECT e.latitude,e.longitude,outing_location_key(e.city)||'|'||outing_location_key(e.location_address)
 INTO NEW.pin_lat,NEW.pin_lng,NEW.address_key
 FROM event_venue_links b JOIN events e ON e.id=b.event_id WHERE b.id=NEW.link_id;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER venue_case_pin BEFORE INSERT ON venue_cases FOR EACH ROW EXECUTE FUNCTION venue_case_pin();

CREATE VIEW venue_blocked_locations AS
SELECT DISTINCT ON (b.event_id,b.venue_id) b.event_id,b.venue_id,c.*
FROM event_venue_links b JOIN venue_cases c ON c.link_id=b.id
WHERE c.resolved_at IS NULL OR c.refused
ORDER BY b.event_id,b.venue_id,c.opened_at DESC,b.revision DESC;

-- Manual or provider pins cannot substitute the disputed address. A distinct
-- explicitly selected club in the same building is an independent location.
-- +goose StatementBegin
CREATE FUNCTION venue_pin_blocked(eid uuid, lat float8, lng float8, town text, street text)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
   SELECT FROM event_venue_links b JOIN venue_cases c ON c.link_id=b.id
   WHERE b.event_id=eid AND (c.resolved_at IS NULL OR c.refused) AND (
     111320 * sqrt(power(lat-c.pin_lat,2)+power((lng-c.pin_lng)*cos(radians(c.pin_lat)),2)) <= 15 OR
     (coalesce(btrim(street),'')<>'' AND c.address_key=outing_location_key(town)||'|'||outing_location_key(street))
   )
 )
$$;

CREATE FUNCTION venue_location_hidden(eid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
  SELECT FROM event_venue_links b
  LEFT JOIN event_locations l ON l.event_id=b.event_id
  LEFT JOIN venue_cases c ON c.link_id=b.id
  WHERE b.event_id=eid AND (
   (b.status='disputed' AND b.superseded_at IS NULL)
   OR (c.id IS NOT NULL AND (c.resolved_at IS NULL OR c.refused) AND
       (l.venue_id=b.venue_id OR (l.venue_id IS NULL AND EXISTS (
           SELECT FROM events e WHERE e.id=eid AND venue_pin_blocked(e.id,e.latitude,e.longitude,e.city,e.location_address)
       ))))
  )
 )
$$;

CREATE FUNCTION public_venue_name(eid uuid, label text) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN venue_location_hidden(eid) THEN 'Locație în curs de confirmare' ELSE label END
$$;

-- Snapshots may include both old and new addresses. Never repeat an old
-- contested address in a notification or a group message after relocation.
CREATE FUNCTION public_location_snapshot(eid uuid, details jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN details IS NULL THEN NULL
 -- Cancellation notices can have no target event. In that case the
 -- snapshot can no longer be checked against the edition's moderation.
 WHEN eid IS NULL OR EXISTS (SELECT FROM event_venue_links b JOIN venue_cases c ON c.link_id=b.id WHERE b.event_id=eid AND (c.resolved_at IS NULL OR c.refused))
 THEN details - ARRAY['address','venue','location','previousAddress','previousLocation','previousCity','eventCity']::text[]
 ELSE details END
$$;
-- +goose StatementEnd

UPDATE event_venue_links b SET status='disputed',revision=b.revision+1,reason=c.reason,
 origin=CASE WHEN c.appeal_reason<>'' THEN 'appeal' ELSE 'dispute' END
FROM venue_blocked_locations c WHERE c.event_id=b.event_id AND c.venue_id=b.venue_id
AND b.superseded_at IS NULL AND b.status<>'disputed';

ALTER TABLE notifications
 ADD COLUMN venue_action text CHECK(venue_action IN ('invitation','claim','edition','request','club')),
 ADD COLUMN venue_id uuid, ADD COLUMN venue_object_id uuid;

-- +goose StatementBegin
CREATE FUNCTION venue_alert(recipient uuid, action_name text, club uuid, target uuid, edition uuid DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
 INSERT INTO notifications(user_id,type,title,body,expires_at,venue_action,venue_id,venue_object_id,event_id)
 SELECT id,'venue_update','Spottr · Clubs',
 CASE WHEN preferred_language='ro' THEN CASE action_name
  WHEN 'invitation' THEN 'Ai o invitație sau o cerere de acces.'
  WHEN 'claim' THEN 'Verifică răspunsul la cererea de club.'
  WHEN 'edition' THEN 'Verifică starea locației în Studio.'
  WHEN 'request' THEN 'O ediție așteaptă confirmarea locației.'
  ELSE 'Verifică activitatea clubului.' END
 ELSE CASE action_name
  WHEN 'invitation' THEN 'You have an invitation or an access request.'
  WHEN 'claim' THEN 'Review the response to your club application.'
  WHEN 'edition' THEN 'Review the location status in Studio.'
  WHEN 'request' THEN 'An edition needs location confirmation.'
  ELSE 'Check your club activity.' END END,
 now()+interval '30 days',action_name,club,target,edition
 FROM users WHERE id=recipient AND is_active
$$;

-- Use the same holder/purchaser split and transactional push outbox as
-- ticket_change_notice_v2. No coordinates or location names in these alerts.
CREATE FUNCTION venue_attendee_alert(eid uuid, location_state text) RETURNS void LANGUAGE sql AS $$
 WITH parties AS (
  SELECT party.person,party.holder FROM orders o JOIN tickets t ON t.order_id=o.id
  CROSS JOIN LATERAL (VALUES(o.user_id,false),(t.user_id,true)) party(person,holder)
  WHERE o.event_id=eid AND o.status='completed' AND o.stripe_refund_status<>'succeeded'
  UNION ALL
  SELECT o.user_id,false FROM orders o WHERE o.event_id=eid AND o.status IN ('pending','failed')
   AND NOT EXISTS(SELECT FROM checkout_closed_payments c WHERE c.order_id=o.id)
   AND (o.stripe_payment_intent_id IS NOT NULL OR o.stripe_checkout_session_id IS NOT NULL
       OR EXISTS(SELECT FROM checkout_payment_attempts ca WHERE ca.order_id=o.id))
 )
 INSERT INTO notifications(user_id,type,title,body,event_id,program_change)
 SELECT u.id,CASE WHEN bool_or(p.holder) THEN 'ticket_program_changed' ELSE 'order_program_changed' END,
 left(e.title,255),'Locația evenimentului a fost actualizată.',e.id,jsonb_build_object('locationStatus',location_state)
 FROM parties p JOIN users u ON u.id=p.person AND u.is_active JOIN events e ON e.id=eid AND e.status='published'
 GROUP BY u.id,e.id
$$;
-- +goose StatementEnd

-- Keep the existing deferred triggers and lock order. A retry of a scheduled
-- publication observes the same fingerprint and cannot issue a second alert.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION reconcile_venue(eid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE e events; l event_locations; v venues; prior event_venue_links; fp jsonb; state text;
 via text := 'selection'; rev int; blocked venue_blocked_locations; link uuid;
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
 SELECT * INTO blocked FROM venue_blocked_locations WHERE event_id=eid AND venue_id=v.id;
 IF fp=prior.fingerprint AND NOT(prior.status='unclaimed' AND v.status='active')
   AND (blocked.id IS NULL OR prior.status='disputed') THEN RETURN; END IF;
 UPDATE event_venue_links SET superseded_at=now() WHERE id=prior.id;
 SELECT coalesce(max(revision),0)+1 INTO rev FROM event_venue_links WHERE event_id=eid;
 IF blocked.id IS NOT NULL THEN
   state:='disputed'; via:=CASE WHEN blocked.appeal_reason<>'' THEN 'appeal' ELSE 'dispute' END;
 ELSIF v.location_revision<>l.location_revision OR v.status NOT IN ('active','unclaimed') THEN state:='unavailable';
 ELSIF v.status='unclaimed' THEN state:='unclaimed';
 ELSIF EXISTS(SELECT FROM venue_memberships WHERE venue_id=v.id AND user_id=e.organizer_id AND role='owner') THEN state:='confirmed'; via:='owner';
 ELSIF EXISTS(SELECT FROM venue_organizer_partners WHERE venue_id=v.id AND organizer_id=e.organizer_id AND active) THEN state:='confirmed'; via:='partner';
 ELSE state:='pending';
 END IF;
 INSERT INTO event_venue_links(event_id,venue_id,revision,fingerprint,status,origin,reason)
 VALUES(eid,v.id,rev,fp,state,via,coalesce(blocked.reason,'')) RETURNING id INTO link;
 IF state='pending' OR via='appeal' THEN
   PERFORM venue_alert(user_id,'request',v.id,link,eid) FROM venue_memberships WHERE venue_id=v.id AND role IN ('owner','manager') AND user_id<>e.organizer_id;
 END IF;
 IF state='unavailable' THEN PERFORM venue_alert(e.organizer_id,'edition',v.id,link,eid); END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
-- An older API can re-expose an appealed address. Roll back via feature flags
-- while retaining the read protections and moderation history.
-- +goose StatementBegin
DO $$ BEGIN
 RAISE EXCEPTION 'Keep venue moderation installed. Disable writes and rendering instead.';
END $$;
-- +goose StatementEnd

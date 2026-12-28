-- +goose Up
-- No backfill. NULL keeps legacy unassigned tickets usable as before. The new
-- API writes both absolute bounds on creation, including for old clients.
ALTER TABLE events ADD COLUMN access_starts_at timestamptz,
 ADD COLUMN access_ends_at timestamptz,
 ADD CONSTRAINT event_access_window CHECK (
   (access_starts_at IS NULL AND access_ends_at IS NULL)
   OR (access_starts_at IS NOT NULL AND access_ends_at IS NOT NULL
       AND access_starts_at < access_ends_at AND access_ends_at <= end_time));
ALTER TABLE offline_validation_snapshots ADD COLUMN schedule_changed_at timestamptz;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION ticket_session_open(edition uuid, tier uuid, admission_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT (e.access_starts_at IS NULL OR admission_at >= e.access_starts_at)
   AND admission_at < COALESCE(e.access_ends_at,e.end_time)
   AND (tt.session_ids IS NULL OR EXISTS(
     SELECT 1 FROM event_night_sessions(e) s WHERE s.session_id=ANY(tt.session_ids)
       AND admission_at>=s.start_time AND admission_at<LEAST(s.end_time,s.last_entry_at)))
 FROM events e LEFT JOIN ticket_types tt ON tt.event_id=e.id AND tt.id=tier WHERE e.id=edition
$$;
-- +goose StatementEnd

-- Preserve the first invalidation time, including on repeated saves. A package
-- may still contain pending scans from before the change. Never delete its log.
-- +goose StatementBegin
CREATE FUNCTION event_access_schedule_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (OLD.access_starts_at, OLD.access_ends_at, OLD.start_time, OLD.end_time, OLD.program)
    IS NOT DISTINCT FROM
    (NEW.access_starts_at, NEW.access_ends_at, NEW.start_time, NEW.end_time, NEW.program)
 THEN RETURN NEW; END IF;
 UPDATE offline_validation_snapshots SET schedule_changed_at=clock_timestamp()
 WHERE event_id=NEW.id AND schedule_changed_at IS NULL AND expires_at>clock_timestamp();
 -- Keep existing links inside their original staff authorizations. When
 -- converting a legacy edition, its effective authorization started at showtime.
 IF NEW.access_starts_at IS NOT NULL THEN
 UPDATE event_scanner_access
 SET revoked_at=clock_timestamp()
 WHERE event_id=NEW.id AND revoked_at IS NULL AND
   GREATEST(starts_at,CASE WHEN OLD.access_starts_at IS NULL THEN OLD.start_time END)
     >= LEAST(ends_at, OLD.end_time, NEW.end_time);
 UPDATE event_scanner_access
 SET starts_at=GREATEST(starts_at,CASE WHEN OLD.access_starts_at IS NULL THEN OLD.start_time END),
     ends_at=LEAST(ends_at,OLD.end_time,NEW.end_time)
 WHERE event_id=NEW.id AND revoked_at IS NULL
   AND (ends_at>LEAST(OLD.end_time,NEW.end_time) OR (OLD.access_starts_at IS NULL AND starts_at<OLD.start_time));
 END IF;
 INSERT INTO notifications(user_id,type,title,body,event_id)
 SELECT v.user_id,'staff_access_changed','Program de acces actualizat','Verifică programul și descarcă din nou lista de acces.',NEW.id
 FROM event_validation_staff v JOIN users u ON u.id=v.user_id AND u.is_active WHERE v.event_id=NEW.id;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER event_access_changed AFTER UPDATE OF access_starts_at,access_ends_at,start_time,end_time,program ON events
 FOR EACH ROW EXECUTE FUNCTION event_access_schedule_changed();

-- One buyer notification per affected account even for a combined edit of
-- showtime, venue and access. Keep the prior function for a lossless rollback.
DROP TRIGGER ticket_program_changed ON events;
-- +goose StatementBegin
CREATE FUNCTION ticket_access_change_notice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 all_sessions boolean;
 changed_sessions uuid[];
BEGIN
 IF OLD.status NOT IN ('published','cancelled') AND NEW.status NOT IN ('published','cancelled') THEN RETURN NEW; END IF;
 all_sessions:=OLD.status IS DISTINCT FROM NEW.status
   OR (OLD.access_starts_at,OLD.access_ends_at) IS DISTINCT FROM (NEW.access_starts_at,NEW.access_ends_at)
   OR (OLD.google_place_id,outing_location_key(OLD.location_name),outing_location_key(OLD.location_address),outing_location_key(OLD.city))
      IS DISTINCT FROM (NEW.google_place_id,outing_location_key(NEW.location_name),outing_location_key(NEW.location_address),outing_location_key(NEW.city))
   OR ((OLD.latitude,OLD.longitude) IS DISTINCT FROM (NEW.latitude,NEW.longitude)
       AND NOT COALESCE(OLD.google_place_id=NEW.google_place_id AND btrim(NEW.google_place_id)<>''
       AND 111320 * sqrt(power(NEW.latitude-OLD.latitude,2)
             + power((NEW.longitude-OLD.longitude)*cos(radians(OLD.latitude)),2))<=10,false));

 IF NOT all_sessions THEN
   IF (OLD.start_time,OLD.end_time,OLD.program) IS NOT DISTINCT FROM (NEW.start_time,NEW.end_time,NEW.program) THEN RETURN NEW; END IF;
   WITH prior AS (SELECT * FROM event_night_sessions(OLD)),
        revised AS (SELECT * FROM event_night_sessions(NEW)),
        changed AS ((TABLE prior EXCEPT TABLE revised) UNION (TABLE revised EXCEPT TABLE prior))
   SELECT COALESCE(bool_or(session_id IS NULL),false),array_agg(DISTINCT session_id)
     INTO all_sessions,changed_sessions FROM changed;
   IF changed_sessions IS NULL THEN RETURN NEW; END IF;
 END IF;

 WITH affected AS MATERIALIZED (
   SELECT id FROM ticket_types WHERE event_id=NEW.id
   AND (all_sessions OR session_ids IS NULL OR session_ids && changed_sessions)
 ), parties AS (
   SELECT party.person,party.holder FROM tickets t
   JOIN affected a ON a.id=t.ticket_type_id JOIN orders o ON o.id=t.order_id
   CROSS JOIN LATERAL (VALUES(o.user_id,false),(t.user_id,true)) party(person,holder)
   WHERE o.event_id=NEW.id AND o.status='completed' AND o.stripe_refund_status<>'succeeded'
   UNION ALL
   SELECT o.user_id,false FROM orders o
   WHERE o.event_id=NEW.id AND o.status IN ('pending','failed')
     AND NOT EXISTS(SELECT FROM checkout_closed_payments c WHERE c.order_id=o.id)
     AND (o.stripe_payment_intent_id IS NOT NULL OR o.stripe_checkout_session_id IS NOT NULL
       OR EXISTS(SELECT FROM checkout_payment_attempts ca WHERE ca.order_id=o.id))
     AND EXISTS(SELECT FROM order_items i JOIN affected a ON a.id=i.ticket_type_id WHERE i.order_id=o.id)
 )
 INSERT INTO notifications(user_id,type,title,body,event_id)
 SELECT u.id,CASE WHEN bool_or(p.holder) THEN 'ticket_program_changed' ELSE 'order_program_changed' END,
   'Schimbare la eveniment','Verifică detaliile în contul tău SPOTTR.',
   CASE WHEN NEW.status='published' THEN NEW.id END
 FROM parties p JOIN users u ON u.id=p.person AND u.is_active GROUP BY u.id;
 RETURN NEW;
END $$;
-- +goose StatementEnd

CREATE TRIGGER ticket_program_changed AFTER UPDATE OF access_starts_at,access_ends_at,start_time,end_time,program,status,
 location_address,location_name,city,google_place_id,latitude,longitude ON events
 FOR EACH ROW EXECUTE FUNCTION ticket_access_change_notice();

-- +goose Down
-- +goose StatementBegin
DO $$
BEGIN
 IF EXISTS (SELECT FROM events WHERE access_starts_at IS NOT NULL)
   OR EXISTS (SELECT FROM offline_validation_snapshots WHERE schedule_changed_at IS NOT NULL) THEN
   RAISE EXCEPTION 'Cannot remove saved access windows or offline invalidations';
 END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER ticket_program_changed ON events;
DROP FUNCTION ticket_access_change_notice();
CREATE TRIGGER ticket_program_changed AFTER UPDATE OF start_time,end_time,program,status,
 location_address,location_name,city,google_place_id,latitude,longitude ON events
 FOR EACH ROW EXECUTE FUNCTION ticket_program_change_notice();

DROP TRIGGER event_access_changed ON events;
DROP FUNCTION event_access_schedule_changed();
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION ticket_session_open(edition uuid, tier uuid, admission_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT tt.session_ids IS NULL OR EXISTS(
   SELECT 1 FROM event_night_sessions(e) s WHERE s.session_id=ANY(tt.session_ids)
     AND admission_at>=s.start_time AND admission_at<LEAST(s.end_time,s.last_entry_at))
 FROM events e LEFT JOIN ticket_types tt ON tt.event_id=e.id AND tt.id=tier WHERE e.id=edition
$$;
-- +goose StatementEnd
ALTER TABLE offline_validation_snapshots DROP COLUMN schedule_changed_at;
ALTER TABLE events DROP COLUMN access_starts_at, DROP COLUMN access_ends_at;

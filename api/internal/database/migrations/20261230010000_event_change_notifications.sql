-- +goose Up
ALTER TABLE notifications ADD COLUMN program_change jsonb;

-- Keep the existing inbox visibility rules. The snapshot survives cancellation
-- and deletion, but a notification must not link to an unavailable public page.
CREATE VIEW notification_details AS
SELECT i.*, src.program_change,
  (CASE WHEN i.type IN ('ticket_program_changed','order_program_changed')
    THEN e.id ELSE i.event_id END)::uuid AS target_event_id
FROM notification_inbox i
LEFT JOIN notifications src ON src.id=i.id AND i.type IN ('ticket_program_changed','order_program_changed')
LEFT JOIN events e ON e.id=i.event_id AND i.type IN ('ticket_program_changed','order_program_changed') AND e.status='published';

DROP TRIGGER ticket_program_changed ON events;
-- +goose StatementBegin
CREATE FUNCTION ticket_change_notice_v2() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 all_sessions boolean;
 changed_sessions uuid[];
 venue_changed boolean;
 details jsonb;
 session_details jsonb;
BEGIN
 -- Approval is the last point when paid orders are still active. The later
 -- refunding -> cancelled transition only finalizes the refund jobs.
 IF OLD.status='refunding' AND NEW.status='cancelled' THEN RETURN NEW; END IF;
 IF OLD.status NOT IN ('published','cancelled') AND NEW.status NOT IN ('published','cancelled')
    AND NOT (OLD.status='cancel_pending' AND NEW.status='refunding') THEN RETURN NEW; END IF;
 -- The lifecycle worker closes every finished event. This is not a reschedule.
 IF NEW.status='completed' THEN RETURN NEW; END IF;
 venue_changed:=(OLD.google_place_id,outing_location_key(OLD.location_name),outing_location_key(OLD.location_address),outing_location_key(OLD.city))
      IS DISTINCT FROM (NEW.google_place_id,outing_location_key(NEW.location_name),outing_location_key(NEW.location_address),outing_location_key(NEW.city))
   OR ((OLD.latitude,OLD.longitude) IS DISTINCT FROM (NEW.latitude,NEW.longitude)
       AND NOT COALESCE(OLD.google_place_id=NEW.google_place_id AND btrim(NEW.google_place_id)<>''
       AND 111320 * sqrt(power(NEW.latitude-OLD.latitude,2)
             + power((NEW.longitude-OLD.longitude)*cos(radians(OLD.latitude)),2))<=10,false));

 all_sessions:=venue_changed OR OLD.status IS DISTINCT FROM NEW.status
   OR (OLD.access_starts_at,OLD.access_ends_at) IS DISTINCT FROM (NEW.access_starts_at,NEW.access_ends_at);
 IF (OLD.start_time,OLD.end_time,OLD.program) IS DISTINCT FROM (NEW.start_time,NEW.end_time,NEW.program) THEN
   WITH prior AS (SELECT * FROM event_night_sessions(OLD)),
        revised AS (SELECT * FROM event_night_sessions(NEW)),
        changed AS ((TABLE prior EXCEPT TABLE revised) UNION (TABLE revised EXCEPT TABLE prior))
   SELECT all_sessions OR COALESCE(bool_or(session_id IS NULL),false),array_agg(DISTINCT session_id)
     INTO all_sessions,changed_sessions FROM changed;
 END IF;
 IF NOT all_sessions AND changed_sessions IS NULL THEN RETURN NEW; END IF;

 -- Capture the transition once, before a later edit can overwrite these values.
 -- Only the public event fields needed for this notification leave the trigger.
 details:=jsonb_strip_nulls(jsonb_build_object(
   'status', CASE WHEN OLD.status IS DISTINCT FROM NEW.status THEN NEW.status END,
   'start', CASE WHEN OLD.start_time IS DISTINCT FROM NEW.start_time THEN jsonb_build_array(OLD.start_time,NEW.start_time) END,
   'end', CASE WHEN OLD.end_time IS DISTINCT FROM NEW.end_time THEN jsonb_build_array(OLD.end_time,NEW.end_time) END,
   'doors', CASE WHEN OLD.access_starts_at IS DISTINCT FROM NEW.access_starts_at THEN jsonb_build_array(OLD.access_starts_at,NEW.access_starts_at) END,
   'lastEntry', CASE WHEN OLD.access_ends_at IS DISTINCT FROM NEW.access_ends_at THEN jsonb_build_array(OLD.access_ends_at,NEW.access_ends_at) END,
   'venue', CASE WHEN venue_changed THEN jsonb_build_array(
       concat_ws(', ',nullif(trim(OLD.location_name),''),nullif(trim(OLD.city),'')),
       concat_ws(', ',nullif(trim(NEW.location_name),''),nullif(trim(NEW.city),''))) END,
   'address', CASE WHEN venue_changed AND outing_location_key(OLD.location_address) IS DISTINCT FROM outing_location_key(NEW.location_address)
       THEN jsonb_build_array(OLD.location_address,NEW.location_address) END
 ));
 IF changed_sessions IS NOT NULL AND OLD.program IS DISTINCT FROM NEW.program AND
    (OLD.program->>'mode' IN ('daily','continuous') OR NEW.program->>'mode' IN ('daily','continuous')) THEN
   -- Bound the snapshot even for festivals with many sessions. The event page
   -- carries the complete programme. Never include a session ID in the copy.
   WITH changes AS (
     SELECT coalesce(p.start_time,r.start_time) AS starts, session_id,
            jsonb_strip_nulls(jsonb_build_object(
              'start', CASE WHEN p.start_time IS DISTINCT FROM r.start_time
                       THEN jsonb_build_array(p.start_time,r.start_time) END,
              'end', CASE WHEN p.end_time IS DISTINCT FROM r.end_time AND p.session_id IS NOT NULL AND r.session_id IS NOT NULL
                     THEN jsonb_build_array(p.end_time,r.end_time) END,
              'entry', CASE WHEN p.last_entry_at IS DISTINCT FROM r.last_entry_at AND p.session_id IS NOT NULL AND r.session_id IS NOT NULL
                       THEN jsonb_build_array(p.last_entry_at,r.last_entry_at) END
            )) AS summary
     FROM event_night_sessions(OLD) p FULL JOIN event_night_sessions(NEW) r USING(session_id)
     WHERE session_id=ANY(changed_sessions)
   )
   SELECT jsonb_build_object('sessionCount',count(*),
       'sessions',jsonb_agg(summary ORDER BY position) FILTER (WHERE position<=3))
     INTO session_details FROM (
       SELECT summary,row_number() OVER (ORDER BY starts,session_id) AS position FROM changes
     ) ranked;
   details:=details || session_details;
 END IF;
 IF details='{}'::jsonb THEN details:='{"program":true}'::jsonb; END IF;

 WITH affected AS MATERIALIZED (
   SELECT id FROM ticket_types WHERE event_id=NEW.id
   AND (all_sessions OR session_ids IS NULL OR session_ids && changed_sessions)
 ), parties AS (
   SELECT party.person,party.holder FROM tickets t
   JOIN affected a ON a.id=t.ticket_type_id JOIN orders o ON o.id=t.order_id
   CROSS JOIN LATERAL (VALUES(o.user_id,false),(t.user_id,true)) party(person,holder)
   WHERE o.event_id=NEW.id AND (
     (o.status='completed' AND o.stripe_refund_status<>'succeeded')
     -- Free bookings are closed in the same statement as approval.
     OR (NEW.status='refunding' AND o.status='refunded' AND o.refund_origin='event_cancellation'
         AND o.total_amount=0 AND o.customer_ticketing_fee_bani=0)
   )
   UNION ALL
   SELECT o.user_id,false FROM orders o
   WHERE o.event_id=NEW.id AND o.status IN ('pending','failed')
     AND NOT EXISTS(SELECT FROM checkout_closed_payments c WHERE c.order_id=o.id)
     AND (o.stripe_payment_intent_id IS NOT NULL OR o.stripe_checkout_session_id IS NOT NULL
       OR EXISTS(SELECT FROM checkout_payment_attempts ca WHERE ca.order_id=o.id))
     AND EXISTS(SELECT FROM order_items i JOIN affected a ON a.id=i.ticket_type_id WHERE i.order_id=o.id)
 )
 INSERT INTO notifications(user_id,type,title,body,event_id,program_change)
 SELECT u.id,CASE WHEN bool_or(p.holder) THEN 'ticket_program_changed' ELSE 'order_program_changed' END,
   left(NEW.title,255),'Programul evenimentului a fost actualizat.',
   CASE WHEN NEW.status='published' THEN NEW.id END,details
 FROM parties p JOIN users u ON u.id=p.person AND u.is_active GROUP BY u.id;
 RETURN NEW;
END $$;
-- +goose StatementEnd

CREATE TRIGGER ticket_program_changed AFTER UPDATE OF access_starts_at,access_ends_at,start_time,end_time,program,status,
 location_address,location_name,city,google_place_id,latitude,longitude ON events
 FOR EACH ROW EXECUTE FUNCTION ticket_change_notice_v2();

-- +goose Down
DROP TRIGGER ticket_program_changed ON events;
DROP FUNCTION ticket_change_notice_v2();
CREATE TRIGGER ticket_program_changed AFTER UPDATE OF access_starts_at,access_ends_at,start_time,end_time,program,status,
 location_address,location_name,city,google_place_id,latitude,longitude ON events
 FOR EACH ROW EXECUTE FUNCTION ticket_access_change_notice();

DROP VIEW notification_details;
ALTER TABLE notifications DROP COLUMN program_change;

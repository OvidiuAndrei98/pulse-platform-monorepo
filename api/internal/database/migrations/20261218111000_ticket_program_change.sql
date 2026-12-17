-- +goose Up
-- Ticket obligations live independently of group membership, RSVP and mute.
-- The event writer holds the same row lock as issuance and transfers, so it
-- sees either the original paid attempt or the issued tickets and holders.
-- +goose StatementBegin
CREATE FUNCTION ticket_program_change_notice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 all_sessions boolean;
 changed_sessions uuid[];
BEGIN
 IF OLD.status NOT IN ('published','cancelled') AND NEW.status NOT IN ('published','cancelled') THEN RETURN NEW; END IF;
 all_sessions:=OLD.status IS DISTINCT FROM NEW.status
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

CREATE TRIGGER ticket_program_changed AFTER UPDATE OF start_time,end_time,program,status,
 location_address,location_name,city,google_place_id,latitude,longitude ON events
 FOR EACH ROW EXECUTE FUNCTION ticket_program_change_notice();

-- +goose Down
DROP TRIGGER ticket_program_changed ON events;
DROP FUNCTION ticket_program_change_notice();

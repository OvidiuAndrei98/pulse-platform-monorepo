-- +goose Up
-- Keep the same membership identity from invitation through acceptance. All
-- existing writers pass through the trigger, including older API replicas.
ALTER TABLE friend_group_members ADD COLUMN membership_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE outing_plan_options ADD COLUMN session_id uuid;
ALTER TABLE outing_plans ADD COLUMN destination_session_id uuid, ADD COLUMN destination_invalid boolean NOT NULL DEFAULT false;
CREATE INDEX friend_group_chosen_event_idx ON outing_plans(chosen_event_id,group_id) WHERE group_id IS NOT NULL AND chosen_event_id IS NOT NULL;
CREATE INDEX friend_group_outing_messages_idx ON friend_group_messages(group_id,outing_id,seq DESC) WHERE outing_id IS NOT NULL;

CREATE TABLE outing_attendance_requests (
    plan_id uuid NOT NULL REFERENCES outing_plans ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    request_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    decision_round integer NOT NULL,
    answer text NOT NULL,
    PRIMARY KEY (plan_id,user_id,request_id)
);

-- Expiry is enforced by notification_inbox, deep links and the push worker.
-- Retain historical records, closing duplicate or superseded invites.
WITH ranked AS (
    SELECT n.id, m.status, row_number() OVER (PARTITION BY n.friend_group_id,n.user_id ORDER BY n.created_at DESC,n.id DESC) AS position
    FROM notifications n LEFT JOIN friend_group_members m ON m.group_id=n.friend_group_id AND m.user_id=n.user_id
    WHERE n.type='friend_group_invite'
)
UPDATE notifications n SET expires_at=now(), read_at=COALESCE(n.read_at,now())
FROM ranked r WHERE n.id=r.id AND (r.position>1 OR r.status IS DISTINCT FROM 'pending') AND (n.expires_at IS NULL OR n.expires_at>now());

-- +goose StatementBegin
CREATE FUNCTION friend_group_membership_cycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status='pending' THEN
        NEW.membership_id:=gen_random_uuid();
        NEW.joined_at:=NULL;
    END IF;
    IF NEW.status='pending' OR OLD.status='pending' THEN
        UPDATE notifications SET read_at=COALESCE(read_at,now()), expires_at=now()
        WHERE user_id=OLD.user_id AND friend_group_id=OLD.group_id AND type='friend_group_invite'
        AND (expires_at IS NULL OR expires_at>now());
    END IF;
    -- Only current ballots are withdrawn. Prior decisions, context snapshots,
    -- purchased admissions and attendance history are independent.
    IF OLD.status='accepted' OR NEW.status='pending' THEN
        DELETE FROM outing_plan_votes v USING outing_plans p
         WHERE v.plan_id=p.id AND p.group_id=OLD.group_id AND v.user_id=OLD.user_id;
        DELETE FROM outing_plan_reactions a USING outing_plans p
         WHERE a.plan_id=p.id AND p.group_id=OLD.group_id AND a.user_id=OLD.user_id;
        DELETE FROM outing_plan_availability a USING outing_plans p
         WHERE a.plan_id=p.id AND p.group_id=OLD.group_id AND a.user_id=OLD.user_id;
    END IF;
 END IF;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER friend_group_membership_cycle BEFORE UPDATE OF status ON friend_group_members
 FOR EACH ROW EXECUTE FUNCTION friend_group_membership_cycle();

-- +goose StatementBegin
CREATE FUNCTION outing_location_key(label text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT regexp_replace(translate(lower(normalize(label,NFC)),'ăâîșşțţ','aaisstt'),'[[:space:][:punct:]]+','','g')
$$;
-- +goose StatementEnd

-- Explicitly distinguish unavailable destinations from new decisions. Clients
-- can still retrieve their own orders and the original decision snapshot.
UPDATE outing_plans p SET destination_invalid=true
FROM events e WHERE e.id=p.chosen_event_id AND p.group_id IS NOT NULL AND p.expires_at>now()
 AND (e.status<>'published' OR outing_location_key(p.city)<>outing_location_key(e.city)
      OR NOT EXISTS (SELECT FROM event_night_sessions(e,p.outing_date) s WHERE s.session_id IS NULL));

-- All chat snapshots are stored without any person's RSVP or purchase data.
-- +goose StatementBegin
CREATE FUNCTION outing_message_context(p outing_plans) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_strip_nulls(jsonb_build_object(
   'decisionRound',p.decision_round,'revision',p.revision,'title',p.title,'city',p.city,
   'outingDate',p.outing_date,'chosenEventId',p.chosen_event_id,'sessionId',p.destination_session_id,
   'eventTitle',(SELECT title FROM events WHERE id=p.chosen_event_id AND status IN ('published','cancelled')),
   'startTime',p.destination_start_time,'location',p.destination_location,
   'endTime',CASE WHEN p.chosen_event_id IS NOT NULL THEN p.expires_at END,
   'candidateDates',COALESCE((SELECT jsonb_agg(d.outing_date ORDER BY d.outing_date) FROM outing_plan_dates d WHERE d.plan_id=p.id),'[]'::jsonb)))
$$;
-- +goose StatementEnd

-- The old function remains available for rollback. Lock groups before plans,
-- matching the API's membership and decision transactions.
DROP TRIGGER friend_group_event_changed ON events;
-- +goose StatementBegin
CREATE FUNCTION friend_group_program_changed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 target outing_plans%ROWTYPE;
 prior record;
 current_session record;
 changed boolean;
 cancelled boolean;
 incompatible boolean;
 reason text;
 next_seq bigint;
 change_id uuid;
 snapshot jsonb;
BEGIN
 IF OLD.status NOT IN ('published','cancelled') AND NEW.status NOT IN ('published','cancelled') THEN
    RETURN NEW;
 END IF;
 IF (OLD.start_time,OLD.end_time,OLD.program,OLD.status,OLD.google_place_id,OLD.latitude,OLD.longitude,
     outing_location_key(OLD.location_name),outing_location_key(OLD.city))
    IS NOT DISTINCT FROM
    (NEW.start_time,NEW.end_time,NEW.program,NEW.status,NEW.google_place_id,NEW.latitude,NEW.longitude,
     outing_location_key(NEW.location_name),outing_location_key(NEW.city)) THEN
    RETURN NEW;
 END IF;

 PERFORM g.id FROM friend_groups g WHERE EXISTS (
   SELECT 1 FROM outing_plans p WHERE p.group_id=g.id AND p.chosen_event_id=NEW.id AND p.expires_at>now()
 ) ORDER BY g.id FOR UPDATE;
 FOR target IN SELECT * FROM outing_plans WHERE group_id IS NOT NULL AND chosen_event_id=NEW.id
   AND expires_at>now() ORDER BY group_id,id FOR UPDATE LOOP
    SELECT * INTO prior FROM event_night_sessions(OLD) s WHERE s.session_id IS NOT DISTINCT FROM target.destination_session_id;
    SELECT * INTO current_session FROM event_night_sessions(NEW) s WHERE s.session_id IS NOT DISTINCT FROM target.destination_session_id;
    cancelled:=NEW.status='cancelled' OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW.program->'sessions') AS s
      WHERE s->>'id'=target.destination_session_id::text AND (s->>'cancelled')::boolean);
    incompatible:=cancelled OR NEW.status<>'published' OR current_session.night_date IS DISTINCT FROM target.outing_date
       OR outing_location_key(NEW.city) IS DISTINCT FROM outing_location_key(target.city);
    changed:=(OLD.google_place_id,OLD.latitude,OLD.longitude,outing_location_key(OLD.location_name),outing_location_key(OLD.city))
       IS DISTINCT FROM (NEW.google_place_id,NEW.latitude,NEW.longitude,outing_location_key(NEW.location_name),outing_location_key(NEW.city));
    IF cancelled THEN
       IF target.destination_invalid AND (OLD.status='cancelled' OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(OLD.program->'sessions') AS s
         WHERE s->>'id'=target.destination_session_id::text AND (s->>'cancelled')::boolean)) THEN CONTINUE; END IF;
       reason:='cancelled';
    ELSIF NOT changed AND OLD.status=NEW.status AND prior IS NOT DISTINCT FROM current_session THEN
       CONTINUE;
    ELSIF incompatible THEN reason:='moved';
    ELSIF changed THEN reason:='location';
    ELSIF current_session.start_time IS DISTINCT FROM prior.start_time THEN reason:='time';
    ELSE reason:='schedule';
    END IF;

    -- Extending a closing time alone does not withdraw any responses.
    IF reason='schedule' AND prior.last_entry_at IS NOT DISTINCT FROM current_session.last_entry_at
       AND current_session.end_time>prior.end_time AND NOT target.destination_invalid THEN
       UPDATE outing_plans SET expires_at=current_session.end_time WHERE id=target.id;
       CONTINUE;
    END IF;
    UPDATE outing_plan_decisions SET reopened_at=clock_timestamp(),reopen_reason=CASE WHEN cancelled THEN 'cancelled' ELSE 'other' END
      WHERE plan_id=target.id AND round=target.decision_round AND reopened_at IS NULL;
    UPDATE outing_plans SET
      decision_round=decision_round+1, destination_invalid=incompatible,
      destination_start_time=CASE WHEN incompatible THEN destination_start_time ELSE current_session.start_time END,
      destination_location=CASE WHEN incompatible THEN destination_location ELSE NEW.location_name END,
      expires_at=CASE WHEN NOT incompatible THEN current_session.end_time
                      WHEN NOT cancelled AND NEW.end_time<=now() THEN NEW.end_time
                      ELSE ((target.outing_date+1)+time '06:00') AT TIME ZONE 'Europe/Bucharest' END,
      meeting_point=NULL,meeting_at=NULL
      WHERE id=target.id;
    UPDATE outing_plan_members SET arrival_status='not_set',arrival_updated_at=NULL,needs_ticket=false
     WHERE plan_id=target.id AND (arrival_status<>'not_set' OR arrival_updated_at IS NOT NULL OR needs_ticket);
    INSERT INTO outing_plan_decisions(plan_id,round,event_id) VALUES(target.id,target.decision_round+1,NEW.id);

    change_id:=gen_random_uuid();
    SELECT jsonb_strip_nulls(outing_message_context(p)||jsonb_build_object(
      'changeId',change_id,'source','organizer','change',reason,
      'previousStartTime',prior.start_time,'previousLocation',OLD.location_name,
      'previousDate',prior.night_date,'previousCity',OLD.city,
      'eventDate',current_session.night_date,'eventCity',NEW.city,
      'location',NEW.location_name,'startTime',current_session.start_time,'endTime',current_session.end_time))
     INTO snapshot FROM outing_plans p WHERE p.id=target.id;
    -- Do not let a later publication expose values from a private draft.
    IF NEW.status NOT IN ('published','cancelled') THEN
      snapshot:=snapshot-ARRAY['eventTitle','location','startTime','endTime','eventDate','eventCity','sessionId']::text[];
    END IF;
    IF OLD.status NOT IN ('published','cancelled') THEN
      snapshot:=snapshot-ARRAY['previousStartTime','previousLocation','previousDate','previousCity']::text[];
    END IF;
    UPDATE friend_groups SET last_message_seq=last_message_seq+1,revision=revision+1,activity_at=clock_timestamp()
     WHERE id=target.group_id RETURNING last_message_seq INTO next_seq;
    INSERT INTO friend_group_messages(group_id,request_id,seq,kind,event_id,outing_id,outing_context,created_at)
     VALUES(target.group_id,change_id,next_seq,'outing',NEW.id,target.id,snapshot,clock_timestamp());
    INSERT INTO notifications(user_id,type,title,body,event_id,friend_group_id,outing_plan_id)
     SELECT m.user_id,CASE WHEN cancelled THEN 'friend_group_cancelled' ELSE 'friend_group_changed' END,
       'Your outing changed','Open your group for the latest event details.',NEW.id,target.group_id,target.id
     FROM friend_group_members m JOIN users u ON u.id=m.user_id AND u.is_active
     WHERE m.group_id=target.group_id AND m.status='accepted' AND NOT m.muted;
 END LOOP;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER friend_group_event_changed AFTER UPDATE OF start_time,end_time,program,city,location_name,google_place_id,latitude,longitude,status
 ON events FOR EACH ROW EXECUTE FUNCTION friend_group_program_changed();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM outing_plan_options WHERE session_id IS NOT NULL)
    OR EXISTS (SELECT FROM outing_plans WHERE destination_invalid OR destination_session_id IS NOT NULL)
    OR EXISTS (SELECT FROM outing_attendance_requests) THEN
   RAISE EXCEPTION 'Cannot remove group session context or attendance request history';
 END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER friend_group_event_changed ON events;
DROP FUNCTION friend_group_program_changed();
CREATE TRIGGER friend_group_event_changed AFTER UPDATE OF start_time,end_time,location_name,status ON events
 FOR EACH ROW EXECUTE FUNCTION friend_group_event_changed();
DROP FUNCTION outing_message_context(outing_plans);
DROP FUNCTION outing_location_key(text);
DROP TRIGGER friend_group_membership_cycle ON friend_group_members;
DROP FUNCTION friend_group_membership_cycle();
DROP TABLE outing_attendance_requests;
DROP INDEX friend_group_chosen_event_idx;
DROP INDEX friend_group_outing_messages_idx;
ALTER TABLE outing_plans DROP COLUMN destination_session_id, DROP COLUMN destination_invalid;
ALTER TABLE outing_plan_options DROP COLUMN session_id;
ALTER TABLE friend_group_members DROP COLUMN membership_id;

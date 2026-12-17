-- +goose Up
-- Never substitute the first day of a festival for a withdrawn session.

-- +goose StatementBegin
CREATE FUNCTION capture_outing_start() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 SELECT s.start_time,s.end_time,s.last_entry_at, CASE WHEN e.status='published' AND s.end_time IS NOT NULL
       AND outing_location_key(p.city)=outing_location_key(e.city) THEN 'valid' ELSE 'unavailable' END
 INTO NEW.start_snapshot, NEW.end_snapshot, NEW.last_entry_snapshot, NEW.archived_status
 FROM events e JOIN outing_plans p ON p.id=NEW.plan_id
 LEFT JOIN LATERAL event_night_sessions(e,p.outing_date) s
   ON e.status='published' AND s.session_id IS NOT DISTINCT FROM NEW.session_id
 WHERE e.id=NEW.event_id;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER outing_option_start BEFORE INSERT OR UPDATE OF event_id,session_id ON outing_plan_options
 FOR EACH ROW EXECUTE FUNCTION capture_outing_start();

-- Backfill only active public windows whose current exact occurrence is known.
UPDATE outing_plan_options o SET session_id=o.session_id FROM outing_plans p
 WHERE p.id=o.plan_id AND p.group_id IS NOT NULL AND p.closed_at IS NULL AND p.expires_at>clock_timestamp();

-- Safe consolidation on the same event while editing. Keep the existing
-- push delivery on the first insert. Never acknowledge another user's row.
CREATE INDEX outing_notice_update_idx ON notifications(event_id,user_id,created_at DESC)
 WHERE type IN ('friend_group_changed','friend_group_cancelled');
DROP TRIGGER friend_group_event_changed ON events;
-- +goose StatementBegin
CREATE FUNCTION friend_group_program_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 target outing_plans%ROWTYPE;
 proposal record;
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
 IF (OLD.start_time,OLD.end_time,OLD.program,OLD.status,OLD.location_address,OLD.google_place_id,OLD.latitude,OLD.longitude,
     outing_location_key(OLD.location_name),outing_location_key(OLD.city))
    IS NOT DISTINCT FROM
    (NEW.start_time,NEW.end_time,NEW.program,NEW.status,NEW.location_address,NEW.google_place_id,NEW.latitude,NEW.longitude,
     outing_location_key(NEW.location_name),outing_location_key(NEW.city)) THEN
    RETURN NEW;
 END IF;

 -- Only a verifiably cosmetic correction to the same place is ignored.
 changed:=(OLD.google_place_id,outing_location_key(OLD.location_name),outing_location_key(OLD.location_address),outing_location_key(OLD.city))
       IS DISTINCT FROM (NEW.google_place_id,outing_location_key(NEW.location_name),outing_location_key(NEW.location_address),outing_location_key(NEW.city))
   OR ((OLD.latitude,OLD.longitude) IS DISTINCT FROM (NEW.latitude,NEW.longitude)
       AND NOT COALESCE(OLD.google_place_id=NEW.google_place_id AND btrim(NEW.google_place_id)<>''
       AND 111320 * sqrt(power(NEW.latitude-OLD.latitude,2)
             + power((NEW.longitude-OLD.longitude)*cos(radians(OLD.latitude)),2))<=10,false));

 PERFORM g.id FROM friend_groups g WHERE EXISTS (
   SELECT 1 FROM outing_plans p WHERE p.group_id=g.id AND p.closed_at IS NULL AND p.expires_at>clock_timestamp()
     AND (p.chosen_event_id=NEW.id OR EXISTS (
        SELECT FROM outing_plan_options o WHERE o.plan_id=p.id AND o.event_id=NEW.id))
 ) ORDER BY g.id FOR UPDATE;
 -- A changed suggestion loses its own support only. Keep the author, slot,
 -- source message, and the other options intact even if it is now unavailable.
 FOR proposal IN
   SELECT o.plan_id,o.session_id,p.city,p.outing_date FROM outing_plan_options o JOIN outing_plans p ON p.id=o.plan_id
   WHERE o.event_id=NEW.id AND p.group_id IS NOT NULL AND p.chosen_event_id IS DISTINCT FROM NEW.id
     AND p.closed_at IS NULL AND p.expires_at>clock_timestamp() ORDER BY p.group_id,p.id FOR UPDATE OF p LOOP
    SELECT * INTO prior FROM event_night_sessions(OLD) s WHERE s.session_id IS NOT DISTINCT FROM proposal.session_id;
    SELECT * INTO current_session FROM event_night_sessions(NEW) s WHERE s.session_id IS NOT DISTINCT FROM proposal.session_id;
    IF NOT changed AND OLD.status=NEW.status AND (prior IS NOT DISTINCT FROM current_session OR (
       prior.start_time=current_session.start_time AND prior.night_date=current_session.night_date
       AND prior.end_time<current_session.end_time AND prior.last_entry_at IS NOT DISTINCT FROM current_session.last_entry_at))
    THEN CONTINUE; END IF;
    DELETE FROM outing_plan_votes WHERE plan_id=proposal.plan_id AND event_id=NEW.id;
    DELETE FROM outing_plan_reactions WHERE plan_id=proposal.plan_id AND event_id=NEW.id;
    UPDATE outing_plan_options SET
       start_snapshot=CASE WHEN NEW.status='published' THEN COALESCE(current_session.start_time,start_snapshot) END,
       end_snapshot=CASE WHEN NEW.status='published' THEN COALESCE(current_session.end_time,end_snapshot) END,
       last_entry_snapshot=CASE WHEN NEW.status='published' THEN current_session.last_entry_at END,
       archived_status=CASE WHEN NEW.status='cancelled' THEN 'cancelled'
         WHEN NEW.status<>'published' OR current_session.night_date IS NULL THEN 'unavailable'
         WHEN current_session.night_date<>proposal.outing_date OR outing_location_key(NEW.city)<>outing_location_key(proposal.city)
         THEN 'moved' ELSE 'valid' END
      WHERE plan_id=proposal.plan_id AND event_id=NEW.id;
 END LOOP;

 FOR target IN SELECT * FROM outing_plans WHERE group_id IS NOT NULL AND chosen_event_id=NEW.id
   AND closed_at IS NULL AND expires_at>clock_timestamp() ORDER BY group_id,id FOR UPDATE LOOP
    SELECT * INTO prior FROM event_night_sessions(OLD) s WHERE s.session_id IS NOT DISTINCT FROM target.destination_session_id;
    SELECT * INTO current_session FROM event_night_sessions(NEW) s WHERE s.session_id IS NOT DISTINCT FROM target.destination_session_id;
    cancelled:=NEW.status='cancelled' OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW.program->'sessions') AS s
      WHERE s->>'id'=target.destination_session_id::text AND (s->>'cancelled')::boolean);
    incompatible:=cancelled OR NEW.status<>'published' OR current_session.night_date IS DISTINCT FROM target.outing_date
       OR outing_location_key(NEW.city) IS DISTINCT FROM outing_location_key(target.city);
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

    -- Store the last exact public window independently of later edits to the event.
    UPDATE outing_plan_options SET
      start_snapshot=CASE WHEN NOT incompatible THEN current_session.start_time ELSE start_snapshot END,
      end_snapshot=CASE WHEN NOT incompatible THEN current_session.end_time ELSE end_snapshot END,
      last_entry_snapshot=CASE WHEN NOT incompatible THEN current_session.last_entry_at ELSE last_entry_snapshot END,
      archived_status=CASE WHEN cancelled THEN 'cancelled'
        WHEN NEW.status<>'published' OR current_session.night_date IS NULL THEN 'unavailable'
        WHEN incompatible THEN 'moved' ELSE 'valid' END
     WHERE plan_id=target.id AND event_id=NEW.id;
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
                      ELSE LEAST(target.expires_at,((target.outing_date+1)+time '06:00') AT TIME ZONE 'Europe/Bucharest') END,
      meeting_point=NULL,meeting_at=NULL
      WHERE id=target.id;
    UPDATE outing_plan_members SET arrival_status='not_set',arrival_updated_at=NULL,needs_ticket=false
     WHERE plan_id=target.id AND NOT (reason='schedule' AND arrival_status='arrived') AND (arrival_status<>'not_set' OR arrival_updated_at IS NOT NULL OR needs_ticket);
    INSERT INTO outing_plan_decisions(plan_id,round,event_id) VALUES(target.id,target.decision_round+1,NEW.id);

    change_id:=gen_random_uuid();
    SELECT jsonb_strip_nulls(outing_message_context(p)||jsonb_build_object(
      'changeId',change_id,'source','organizer','change',reason,
      'previousStartTime',prior.start_time,'previousLocation',OLD.location_name,
      'previousAddress',OLD.location_address,'address',NEW.location_address,
      'previousEndTime',prior.end_time,'previousLastEntryAt',prior.last_entry_at,'lastEntryAt',current_session.last_entry_at,
      'previousDate',prior.night_date,'previousCity',OLD.city,
      'eventDate',current_session.night_date,'eventCity',NEW.city,
      'location',NEW.location_name,'startTime',current_session.start_time,'endTime',current_session.end_time))
     INTO snapshot FROM outing_plans p WHERE p.id=target.id;
    -- Do not let a later publication expose values from a private draft.
    IF NEW.status NOT IN ('published','cancelled') THEN
      snapshot:=snapshot-ARRAY['eventTitle','location','startTime','endTime','eventDate','eventCity','sessionId','address','lastEntryAt']::text[];
    END IF;
    IF OLD.status NOT IN ('published','cancelled') THEN
      snapshot:=snapshot-ARRAY['previousStartTime','previousLocation','previousDate','previousCity','previousAddress','previousEndTime','previousLastEntryAt']::text[];
    END IF;
    UPDATE friend_groups SET last_message_seq=last_message_seq+1,revision=revision+1,activity_at=clock_timestamp()
     WHERE id=target.group_id RETURNING last_message_seq INTO next_seq;
    INSERT INTO friend_group_messages(group_id,request_id,seq,kind,event_id,outing_id,outing_context,created_at)
     VALUES(target.group_id,change_id,next_seq,'outing',NEW.id,target.id,snapshot,clock_timestamp());
    WITH audience AS (
      SELECT m.user_id FROM friend_group_members m JOIN users u ON u.id=m.user_id AND u.is_active
      WHERE m.group_id=target.group_id AND m.status='accepted' AND NOT m.muted
    ), refreshed AS (
      UPDATE notifications n SET created_at=clock_timestamp(),read_at=NULL,activity_at=clock_timestamp(),
        activity_version=activity_version+1,friend_group_id=target.group_id,outing_plan_id=target.id,
        type=CASE WHEN cancelled THEN 'friend_group_cancelled' ELSE 'friend_group_changed' END
      FROM audience a WHERE n.id=(
        SELECT existing.id FROM notifications existing
        WHERE existing.event_id=NEW.id AND existing.user_id=a.user_id
         AND existing.type IN ('friend_group_changed','friend_group_cancelled')
         AND existing.created_at>clock_timestamp()-interval '5 minutes'
         AND (existing.expires_at IS NULL OR existing.expires_at>clock_timestamp())
        ORDER BY existing.created_at DESC LIMIT 1)
      RETURNING n.user_id
    )
    INSERT INTO notifications(user_id,type,title,body,event_id,friend_group_id,outing_plan_id)
     SELECT m.user_id,CASE WHEN cancelled THEN 'friend_group_cancelled' ELSE 'friend_group_changed' END,
       'Your outing changed','Open your group for the latest event details.',NEW.id,target.group_id,target.id
     FROM audience m WHERE NOT EXISTS (SELECT FROM refreshed r WHERE r.user_id=m.user_id);
 END LOOP;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER friend_group_event_changed AFTER UPDATE OF start_time,end_time,program,city,location_name,location_address,google_place_id,latitude,longitude,status
 ON events FOR EACH ROW EXECUTE FUNCTION friend_group_program_revision();


-- +goose Down
DROP TRIGGER friend_group_event_changed ON events;
CREATE TRIGGER friend_group_event_changed AFTER UPDATE OF start_time,end_time,program,city,location_name,google_place_id,latitude,longitude,status
 ON events FOR EACH ROW EXECUTE FUNCTION friend_group_program_changed();

DROP FUNCTION friend_group_program_revision();
DROP INDEX outing_notice_update_idx;
DROP TRIGGER outing_option_start ON outing_plan_options;
DROP FUNCTION capture_outing_start();

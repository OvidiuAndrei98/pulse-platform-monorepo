-- +goose Up
ALTER TABLE outing_plans
    ADD COLUMN closed_at timestamptz,
    ADD COLUMN predecessor_id uuid REFERENCES outing_plans(id) ON DELETE SET NULL,
    ADD COLUMN archive_eligible boolean NOT NULL DEFAULT false;
ALTER TABLE outing_plans ALTER COLUMN archive_eligible SET DEFAULT true;
ALTER TABLE outing_plan_decisions ADD COLUMN outing_date date;
ALTER TABLE outing_plan_options ADD COLUMN start_snapshot timestamptz, ADD COLUMN end_snapshot timestamptz,
 ADD COLUMN last_entry_snapshot timestamptz, ADD COLUMN archived_status text;
ALTER TABLE outing_plan_members ADD COLUMN declared_ticket boolean NOT NULL DEFAULT false;
ALTER TABLE friend_group_members ADD COLUMN recycled boolean NOT NULL DEFAULT false;
UPDATE friend_group_members SET recycled=true WHERE status IN ('left','removed','declined');
CREATE UNIQUE INDEX outing_successor_idx ON outing_plans(predecessor_id,outing_date) WHERE predecessor_id IS NOT NULL;
DROP INDEX friend_group_night_idx;
CREATE UNIQUE INDEX friend_group_night_idx ON outing_plans(group_id,outing_date)
    WHERE group_id IS NOT NULL AND outing_date IS NOT NULL AND closed_at IS NULL;
CREATE INDEX outing_active_expiry_idx ON outing_plans(expires_at) WHERE group_id IS NOT NULL AND closed_at IS NULL;
CREATE INDEX outing_named_commitment_idx ON outing_ticket_recipients(plan_id,event_id,decision_round);

-- The first issued right is durable even after transfer, departure or refund.
-- No purchaser identity or finance data is recorded in this latch. No foreign
-- key on the parent: a webhook holding an order must never wait for the plan.
CREATE TABLE outing_protected_decisions (
  plan_id uuid PRIMARY KEY,
  first_round int NOT NULL,
  protected_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE outing_final_snapshots (
  plan_id uuid PRIMARY KEY REFERENCES outing_plans ON DELETE CASCADE,
  snapshot jsonb NOT NULL
);
CREATE TABLE outing_replaced_options (
  plan_id uuid NOT NULL REFERENCES outing_plans ON DELETE CASCADE,
  revision bigint NOT NULL, event_id uuid NOT NULL, session_id uuid,
  votes int NOT NULL, replaced_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(plan_id,revision,event_id)
);

-- +goose StatementBegin
CREATE FUNCTION outing_membership_fresh(g uuid,person uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT NOT recycled FROM friend_group_members WHERE group_id=g AND user_id=person
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION outing_reconfirm(target uuid,viewer uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
   SELECT 1 FROM outing_plans p
   JOIN friend_group_members m ON m.group_id=p.group_id AND m.status='accepted' AND m.user_id=viewer
   JOIN LATERAL (
     SELECT a.answer,a.decision_round FROM outing_attendance a
     WHERE a.plan_id=p.id AND a.user_id=viewer AND a.responded_at>=m.joined_at
     ORDER BY a.decision_round DESC LIMIT 1
   ) prior ON prior.answer='yes' AND prior.decision_round<p.decision_round
   WHERE p.id=target AND p.chosen_event_id IS NOT NULL AND NOT p.destination_invalid
     AND p.closed_at IS NULL AND p.expires_at>statement_timestamp()
     AND (SELECT count(*) FROM friend_group_messages msg
       WHERE msg.group_id=p.group_id AND msg.outing_id=p.id AND msg.seq>m.visible_after_seq
         AND msg.outing_context->>'source'='organizer'
         AND msg.outing_context->>'change' IN ('time','location','schedule')
         AND (msg.outing_context->>'decisionRound')::int>prior.decision_round
     )=p.decision_round-prior.decision_round
 )
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION outing_decision_date() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 SELECT p.outing_date INTO NEW.outing_date FROM outing_plans p WHERE p.id=NEW.plan_id;
 NEW.chosen_at:=clock_timestamp();
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER capture_outing_decision_date BEFORE INSERT ON outing_plan_decisions
 FOR EACH ROW EXECUTE FUNCTION outing_decision_date();
UPDATE outing_plan_decisions d SET outing_date=p.outing_date FROM outing_plans p
 WHERE d.plan_id=p.id AND d.round=p.decision_round AND p.chosen_event_id=d.event_id;

-- Invitation tickets only record an organizer, a label and validation actor.
-- None of those identifies the person receiving admission. Never guess.
-- +goose StatementBegin
CREATE FUNCTION outing_has_issued_right(p outing_plans) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
   SELECT 1 FROM tickets t JOIN orders o ON o.id=t.order_id AND o.event_id=p.chosen_event_id
   JOIN ticket_types tt ON tt.id=t.ticket_type_id AND tt.event_id=o.event_id
   WHERE o.status IN ('completed','refunded')
     AND ((p.destination_session_id IS NULL AND tt.session_ids IS NULL) OR p.destination_session_id=ANY(tt.session_ids))
     AND (EXISTS (SELECT 1 FROM outing_plan_members m WHERE m.plan_id=p.id AND m.status='accepted' AND m.user_id=t.user_id)
       OR EXISTS (SELECT 1 FROM outing_ticket_recipients r WHERE r.order_id=o.id AND r.plan_id=p.id AND r.event_id=o.event_id
         AND r.decision_round<=p.decision_round))
 )
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION outing_identity_lock(p outing_plans) RETURNS text LANGUAGE sql STABLE AS $$
 SELECT CASE
  WHEN p.chosen_event_id IS NULL THEN ''
  WHEN EXISTS (SELECT FROM outing_protected_decisions WHERE plan_id=p.id)
    OR EXISTS (SELECT FROM outing_plan_members m WHERE m.plan_id=p.id AND m.status='accepted' AND m.declared_ticket)
    OR outing_has_issued_right(p) THEN 'protected'
  WHEN EXISTS (
    SELECT 1 FROM outing_ticket_recipients r JOIN orders o ON o.id=r.order_id
     WHERE r.plan_id=p.id AND r.event_id=p.chosen_event_id AND r.decision_round<=p.decision_round
       AND o.status IN ('pending','failed') AND NOT EXISTS (SELECT FROM checkout_closed_payments c WHERE c.order_id=o.id)
   ) OR EXISTS (
     SELECT 1 FROM outing_plan_members m CROSS JOIN LATERAL outing_pending_admission(p.chosen_event_id,m.user_id,p.destination_session_id) a
     WHERE m.plan_id=p.id AND m.status='accepted'
   ) THEN 'payment'
  WHEN EXISTS (SELECT 1 FROM outing_plan_members m CROSS JOIN LATERAL outing_admission(p.chosen_event_id,m.user_id,p.destination_session_id) a
     WHERE m.plan_id=p.id AND m.status='accepted' AND a.uncertain)
    OR (NOT p.destination_invalid AND NOT EXISTS (
     SELECT FROM events e CROSS JOIN LATERAL event_night_sessions(e,p.outing_date) s
     JOIN outing_plan_options o ON o.plan_id=p.id AND o.event_id=p.chosen_event_id
        AND o.session_id IS NOT DISTINCT FROM s.session_id
     WHERE e.id=p.chosen_event_id AND s.session_id IS NOT DISTINCT FROM p.destination_session_id
    )) THEN 'checking'
  ELSE '' END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION outing_latch_right() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE edition uuid; target uuid;
BEGIN
 IF TG_TABLE_NAME='tickets' THEN
   SELECT event_id INTO edition FROM orders WHERE id=NEW.order_id;
 ELSIF TG_TABLE_NAME='orders' THEN
   edition:=NEW.event_id;
 ELSIF TG_TABLE_NAME='outing_plans' THEN
   IF TG_OP='DELETE' THEN
     DELETE FROM outing_protected_decisions WHERE plan_id=OLD.id;
     RETURN NULL;
   END IF;
   target:=NEW.id;
 ELSE
   target:=NEW.plan_id;
 END IF;
 INSERT INTO outing_protected_decisions(plan_id,first_round)
 SELECT p.id,p.decision_round FROM outing_plans p
 WHERE p.group_id IS NOT NULL AND p.chosen_event_id IS NOT NULL
   AND (p.chosen_event_id=edition OR p.id=target)
   AND p.closed_at IS NULL AND p.expires_at>clock_timestamp()
   AND NOT EXISTS (SELECT FROM outing_protected_decisions held WHERE held.plan_id=p.id)
   AND outing_has_issued_right(p) ORDER BY p.id ON CONFLICT DO NOTHING;
 RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER outing_right_granted AFTER INSERT OR UPDATE OF user_id ON tickets
 FOR EACH ROW EXECUTE FUNCTION outing_latch_right();
CREATE TRIGGER outing_payment_completed AFTER UPDATE OF status ON orders
 FOR EACH ROW WHEN (NEW.status='completed') EXECUTE FUNCTION outing_latch_right();
CREATE TRIGGER outing_member_right AFTER INSERT OR UPDATE OF status ON outing_plan_members
 FOR EACH ROW WHEN (NEW.status='accepted') EXECUTE FUNCTION outing_latch_right();
CREATE TRIGGER outing_selected_right AFTER UPDATE OF chosen_event_id ON outing_plans
 FOR EACH ROW WHEN (NEW.chosen_event_id IS NOT NULL) EXECUTE FUNCTION outing_latch_right();
CREATE TRIGGER outing_latch_cleanup AFTER DELETE ON outing_plans FOR EACH ROW EXECUTE FUNCTION outing_latch_right();
INSERT INTO outing_protected_decisions(plan_id,first_round)
 SELECT p.id,p.decision_round FROM outing_plans p WHERE p.group_id IS NOT NULL AND p.chosen_event_id IS NOT NULL
 AND p.expires_at>clock_timestamp() AND outing_has_issued_right(p);

-- Capture final aggregate counts once, before a departure can delete ballots.
-- Older closed plans lack a provable historical electorate.
-- +goose StatementBegin
CREATE FUNCTION outing_final_state(p outing_plans) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_strip_nulls(jsonb_build_object(
   'decisionRound',p.decision_round,'outingDate',p.outing_date,'eventId',p.chosen_event_id,'sessionId',p.destination_session_id,
   'startTime',CASE WHEN p.archive_eligible THEN chosen.start_snapshot END,
   'endTime',CASE WHEN p.archive_eligible THEN chosen.end_snapshot END,
   'lastEntryAt',CASE WHEN p.archive_eligible THEN chosen.last_entry_snapshot END,
   'destinationStatus',CASE WHEN p.archive_eligible THEN chosen.archived_status END,
   'reason',CASE WHEN p.closed_at IS NOT NULL AND p.closed_at<p.expires_at THEN 'replaced'
                 WHEN NOT p.archive_eligible THEN 'unknown'
                 WHEN p.outing_date IS NULL THEN 'no_date'
                 WHEN p.destination_invalid THEN 'changed'
                 WHEN p.chosen_event_id IS NOT NULL THEN 'chosen'
                 WHEN p.reopened_from_revision IS NOT NULL THEN 'reopened'
                 WHEN EXISTS(SELECT FROM outing_plan_options o WHERE o.plan_id=p.id)
                   AND NOT EXISTS(SELECT FROM outing_plan_options o WHERE o.plan_id=p.id
                     AND (o.archived_status IS NULL OR o.archived_status='valid')) THEN 'withdrawn'
                 WHEN p.decision_at<=p.expires_at THEN 'voting_closed'
                 WHEN EXISTS(SELECT FROM outing_plan_options o WHERE o.plan_id=p.id) THEN 'not_chosen'
                 WHEN EXISTS(SELECT FROM outing_replaced_options o WHERE o.plan_id=p.id) THEN 'withdrawn'
                 ELSE 'no_proposals' END,
   'proposalCount',CASE WHEN p.archive_eligible THEN (SELECT count(*) FROM outing_plan_options o WHERE o.plan_id=p.id) END,
   'confirmedCount',CASE WHEN p.archive_eligible AND p.chosen_event_id IS NOT NULL THEN (
       SELECT count(*) FROM outing_attendance a JOIN friend_group_members m ON m.group_id=p.group_id AND m.user_id=a.user_id
         AND m.status='accepted' AND a.responded_at>=m.joined_at
       WHERE a.plan_id=p.id AND a.decision_round=p.decision_round AND a.answer='yes') END,
   'options',CASE WHEN p.archive_eligible THEN (
       SELECT jsonb_agg(jsonb_build_object('eventId',o.event_id,'sessionId',o.session_id,
          'startTime',o.start_snapshot,'endTime',o.end_snapshot,'unavailable',o.archived_status<>'valid',
          'votes',(SELECT count(*) FROM outing_plan_reactions r WHERE r.plan_id=p.id AND r.event_id=o.event_id AND r.answer='yes'))
          ORDER BY o.position) FROM outing_plan_options o WHERE o.plan_id=p.id) END
 ))
 FROM (SELECT p.id) plan
 LEFT JOIN outing_plan_options chosen ON chosen.plan_id=plan.id AND chosen.event_id=p.chosen_event_id
$$;
-- +goose StatementEnd
UPDATE outing_plans SET archive_eligible=true WHERE group_id IS NOT NULL AND expires_at>clock_timestamp();
-- +goose StatementBegin
CREATE FUNCTION outing_archive_on_close() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.group_id IS NOT NULL AND NEW.closed_at IS NOT NULL THEN
   INSERT INTO outing_final_snapshots(plan_id,snapshot) SELECT NEW.id,outing_final_state(NEW) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER outing_snapshot AFTER UPDATE OF closed_at ON outing_plans FOR EACH ROW EXECUTE FUNCTION outing_archive_on_close();

-- +goose StatementBegin
CREATE FUNCTION outing_before_membership_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status IS DISTINCT FROM NEW.status THEN
   IF NEW.status='pending' THEN NEW.recycled:=true; END IF;
   IF OLD.status='accepted' THEN
     UPDATE outing_plans SET closed_at=expires_at WHERE group_id=OLD.group_id AND closed_at IS NULL AND expires_at<=clock_timestamp();
     UPDATE outing_plan_members m SET declared_ticket=false,arrival_status='not_set',arrival_updated_at=NULL,needs_ticket=false
       FROM outing_plans p WHERE p.id=m.plan_id AND p.group_id=OLD.group_id AND m.user_id=OLD.user_id
       AND (m.declared_ticket OR m.arrival_status<>'not_set' OR m.needs_ticket);
   END IF;
 END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER before_group_membership_change BEFORE UPDATE OF status ON friend_group_members
 FOR EACH ROW EXECUTE FUNCTION outing_before_membership_change();

-- +goose StatementBegin
CREATE FUNCTION outing_archive_option() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO outing_replaced_options(plan_id,revision,event_id,session_id,votes)
 SELECT p.id,p.revision,OLD.event_id,OLD.session_id,
  (SELECT count(*) FROM outing_plan_reactions r WHERE r.plan_id=p.id AND r.event_id=OLD.event_id AND r.answer='yes')
 FROM outing_plans p WHERE p.id=OLD.plan_id AND p.group_id IS NOT NULL ON CONFLICT DO NOTHING;
 RETURN OLD;
END $$;
-- +goose StatementEnd
CREATE TRIGGER outing_option_archive BEFORE DELETE ON outing_plan_options FOR EACH ROW EXECUTE FUNCTION outing_archive_option();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM outing_protected_decisions) OR EXISTS (SELECT FROM outing_plans WHERE predecessor_id IS NOT NULL)
   OR EXISTS (SELECT FROM outing_final_snapshots) OR EXISTS (SELECT FROM outing_replaced_options)
   OR EXISTS (SELECT FROM outing_plan_members WHERE declared_ticket) THEN
   RAISE EXCEPTION 'OUTING_DECISION_ROLLBACK_REQUIRES_ARCHIVE';
 END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER outing_option_archive ON outing_plan_options;
DROP FUNCTION outing_archive_option();
DROP TRIGGER before_group_membership_change ON friend_group_members;
DROP FUNCTION outing_before_membership_change();
DROP TRIGGER outing_snapshot ON outing_plans;
DROP FUNCTION outing_archive_on_close();
DROP TRIGGER outing_right_granted ON tickets;
DROP TRIGGER outing_payment_completed ON orders;
DROP TRIGGER outing_member_right ON outing_plan_members;
DROP TRIGGER outing_selected_right ON outing_plans;
DROP TRIGGER outing_latch_cleanup ON outing_plans;
DROP FUNCTION outing_latch_right();
DROP FUNCTION outing_identity_lock(outing_plans);
DROP FUNCTION outing_has_issued_right(outing_plans);
DROP TRIGGER capture_outing_decision_date ON outing_plan_decisions;
DROP FUNCTION outing_decision_date();
DROP FUNCTION outing_reconfirm(uuid,uuid);
DROP FUNCTION outing_membership_fresh(uuid,uuid);
DROP TABLE outing_replaced_options;
DROP TABLE outing_final_snapshots;
DROP TABLE outing_protected_decisions;
DROP INDEX outing_named_commitment_idx;
DROP INDEX outing_active_expiry_idx;
DROP INDEX friend_group_night_idx;
CREATE UNIQUE INDEX friend_group_night_idx ON outing_plans(group_id,outing_date) WHERE group_id IS NOT NULL AND outing_date IS NOT NULL;
DROP INDEX outing_successor_idx;
ALTER TABLE friend_group_members DROP COLUMN recycled;
ALTER TABLE outing_plan_members DROP COLUMN declared_ticket;
ALTER TABLE outing_plan_options DROP COLUMN start_snapshot, DROP COLUMN end_snapshot,
 DROP COLUMN last_entry_snapshot, DROP COLUMN archived_status;
ALTER TABLE outing_plan_decisions DROP COLUMN outing_date;
ALTER TABLE outing_plans DROP COLUMN predecessor_id,DROP COLUMN closed_at,DROP COLUMN archive_eligible;

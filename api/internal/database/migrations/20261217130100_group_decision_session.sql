-- +goose Up
-- A selected option can later be removed or moved to another session. Capture
-- the session when the decision is made, including organizer-triggered rounds.
ALTER TABLE outing_plan_decisions ADD COLUMN session_id uuid;
UPDATE outing_plan_decisions d SET session_id=p.destination_session_id
FROM outing_plans p WHERE p.id=d.plan_id AND d.round=p.decision_round
 AND d.event_id=p.chosen_event_id AND p.destination_session_id IS NOT NULL;

-- +goose StatementBegin
CREATE FUNCTION capture_outing_decision_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 SELECT p.destination_session_id INTO NEW.session_id FROM outing_plans p
  WHERE p.id=NEW.plan_id AND p.decision_round=NEW.round AND p.chosen_event_id=NEW.event_id;
 RETURN NEW;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER capture_outing_decision_session BEFORE INSERT ON outing_plan_decisions
 FOR EACH ROW EXECUTE FUNCTION capture_outing_decision_session();

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM outing_plan_decisions WHERE session_id IS NOT NULL) THEN
   RAISE EXCEPTION 'Cannot remove outing decision session history';
 END IF;
END $$;
-- +goose StatementEnd
DROP TRIGGER capture_outing_decision_session ON outing_plan_decisions;
DROP FUNCTION capture_outing_decision_session();
ALTER TABLE outing_plan_decisions DROP COLUMN session_id;

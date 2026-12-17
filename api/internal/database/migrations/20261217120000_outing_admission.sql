-- +goose Up
-- Existing unassigned tickets retain the original one-scan rule and transfer cutoff.
-- An explicitly covered pass grants one admission within any covered session.
-- +goose StatementBegin
CREATE FUNCTION ticket_transfer_deadline(edition uuid, tier uuid)
RETURNS timestamptz LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN tt.session_ids IS NULL THEN e.start_time ELSE COALESCE((
     SELECT MIN(s.start_time) FROM event_night_sessions(e) s WHERE s.session_id=ANY(tt.session_ids)
     HAVING count(DISTINCT s.session_id)=cardinality(tt.session_ids)
   ), '-infinity'::timestamptz) END
 FROM events e JOIN ticket_types tt ON tt.event_id=e.id WHERE e.id=edition AND tt.id=tier
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION ticket_session_open(edition uuid, tier uuid, admission_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT tt.session_ids IS NULL OR EXISTS(
   SELECT 1 FROM event_night_sessions(e) s WHERE s.session_id=ANY(tt.session_ids)
     AND admission_at>=s.start_time AND admission_at<LEAST(s.end_time,s.last_entry_at))
 FROM events e LEFT JOIN ticket_types tt ON tt.event_id=e.id AND tt.id=tier WHERE e.id=edition
$$;
-- +goose StatementEnd

-- Old offline formats have no per-ticket entry window. Reject preparation before
-- any credential can be exported, including requests from older API binaries.
-- +goose StatementBegin
CREATE FUNCTION prevent_unscoped_offline_pack() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM ticket_types WHERE event_id=NEW.event_id AND session_ids IS NOT NULL) THEN
   RAISE EXCEPTION 'SESSION_REQUIRES_ONLINE_VALIDATION';
 END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER prevent_unscoped_offline_pack BEFORE INSERT ON offline_validation_snapshots
 FOR EACH ROW EXECUTE FUNCTION prevent_unscoped_offline_pack();

-- Anonymous multi-ticket orders can only be attributed to their purchaser.
-- Once recipients are named an order belongs to its recipients for admission,
-- but to its buyer for private recovery. Never infer payment from a reservation.
-- +goose StatementBegin
CREATE FUNCTION outing_pending_admission(edition uuid, person uuid, target uuid)
RETURNS TABLE(order_id uuid, purchaser uuid, attempted boolean, named boolean)
LANGUAGE sql STABLE AS $$
 SELECT o.id, o.user_id, attempt.order_id IS NOT NULL, selected.order_id IS NOT NULL
 FROM orders o
 LEFT JOIN outing_ticket_recipients selected ON selected.order_id=o.id AND selected.recipient_id=person
 LEFT JOIN checkout_payment_attempts attempt ON attempt.order_id=o.id
 WHERE o.event_id=edition AND o.status IN ('pending','failed')
   AND NOT EXISTS(SELECT 1 FROM checkout_closed_payments c WHERE c.order_id=o.id)
   AND (selected.order_id IS NOT NULL OR
     (o.user_id=person AND NOT EXISTS(SELECT 1 FROM outing_ticket_recipients a WHERE a.order_id=o.id)
       AND (o.status='pending' OR attempt.order_id IS NOT NULL OR o.stripe_payment_intent_id IS NOT NULL OR o.stripe_checkout_session_id IS NOT NULL)))
   AND (target IS NULL OR NOT EXISTS(SELECT 1 FROM order_items i WHERE i.order_id=o.id)
     OR EXISTS(SELECT 1 FROM order_items i JOIN ticket_types tt ON tt.id=i.ticket_type_id
       WHERE i.order_id=o.id AND (tt.session_ids IS NULL OR target=ANY(tt.session_ids))))
 ORDER BY o.created_at DESC
$$;
-- +goose StatementEnd

-- This projection is also read inside checkout after taking the event/account
-- locks. No claim is made about legacy rights on a newly added session.
-- +goose StatementBegin
CREATE FUNCTION outing_admission(edition uuid, person uuid, target uuid)
RETURNS TABLE(usable boolean, entered boolean, offered boolean, uncertain boolean,
              reserved boolean, processing boolean, private_status text, access_version text)
LANGUAGE sql STABLE AS $$
 WITH held AS (
   SELECT t.id,t.validation_generation,t.is_validated,
     target IS NULL OR target=ANY(tt.session_ids) AS covered,
     o.status='refunded' OR o.stripe_refund_status='succeeded' AS refunded,
     o.status='completed' AND o.stripe_refund_status='none' AND o.stripe_amount_refunded_bani=0
       AND NOT o.stripe_refund_needs_attention
       AND NOT EXISTS(SELECT 1 FROM order_refund_operations rf WHERE rf.order_id=o.id AND rf.fee_state<>'customer_failed') AS valid,
     t.user_id=person AS own,
     x.id IS NOT NULL AS sending,
     x.recipient_id=person OR (x.id IS NOT NULL AND x.recipient_id IS NULL AND EXISTS(
       SELECT 1 FROM users u WHERE u.id=person AND u.is_active AND lower(u.email)=x.recipient_email
       AND NOT EXISTS(SELECT 1 FROM users other WHERE other.id<>u.id AND other.is_active AND lower(other.email)=x.recipient_email))) AS receiving
   FROM tickets t JOIN orders o ON o.id=t.order_id JOIN ticket_types tt ON tt.id=t.ticket_type_id
   JOIN events e ON e.id=o.event_id
   LEFT JOIN ticket_transfers x ON x.ticket_id=t.id AND x.sender_id=t.user_id
     AND NOT t.is_validated AND NOT t.offline_credential_exposed AND e.status IN ('published','scheduled')
     AND x.status='pending' AND x.expires_at>CURRENT_TIMESTAMP AND ticket_transfer_deadline(e.id,tt.id)>CURRENT_TIMESTAMP
     AND EXISTS(SELECT 1 FROM users sender WHERE sender.id=x.sender_id AND sender.is_active)
   WHERE o.event_id=edition AND o.status IN ('completed','refunded') AND (t.user_id=person OR x.id IS NOT NULL)
 ), pending AS (SELECT * FROM outing_pending_admission(edition,person,target)),
 owned AS (SELECT * FROM held WHERE own AND NOT sending AND valid AND covered)
 SELECT EXISTS(SELECT 1 FROM owned WHERE NOT is_validated),
   EXISTS(SELECT 1 FROM owned WHERE is_validated),
   EXISTS(SELECT 1 FROM held WHERE receiving AND valid AND covered),
   EXISTS(SELECT 1 FROM held WHERE (own OR receiving) AND covered IS NOT FALSE
      AND NOT refunded AND (NOT valid OR covered IS NULL)),
   EXISTS(SELECT 1 FROM pending), EXISTS(SELECT 1 FROM pending WHERE attempted),
   CASE WHEN EXISTS(SELECT 1 FROM owned) THEN ''
        WHEN EXISTS(SELECT 1 FROM held WHERE own AND valid AND NOT covered) THEN 'other_session'
        WHEN EXISTS(SELECT 1 FROM held WHERE own AND covered AND refunded) THEN 'refunded'
        WHEN EXISTS(SELECT 1 FROM ticket_transfers x JOIN tickets t ON t.id=x.ticket_id
          JOIN ticket_types tt ON tt.id=t.ticket_type_id WHERE tt.event_id=edition
          AND (target IS NULL OR target=ANY(tt.session_ids)) AND x.status='accepted' AND x.sender_id=person) THEN 'transferred'
        WHEN EXISTS(SELECT 1 FROM ticket_transfers x JOIN tickets t ON t.id=x.ticket_id
          JOIN ticket_types tt ON tt.id=t.ticket_type_id WHERE tt.event_id=edition
          AND (target IS NULL OR target=ANY(tt.session_ids)) AND x.status='cancelled' AND x.recipient_id=person) THEN 'revoked'
        ELSE '' END,
   COALESCE((SELECT encode(sha256(convert_to(concat_ws(':',edition,person,target,
      string_agg(concat_ws(':',id,validation_generation,is_validated),',' ORDER BY id)), 'UTF8')),'hex')
      FROM owned HAVING count(*)>0),'')
$$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION outing_admission(uuid,uuid,uuid);
DROP FUNCTION outing_pending_admission(uuid,uuid,uuid);
DROP TRIGGER prevent_unscoped_offline_pack ON offline_validation_snapshots;
DROP FUNCTION prevent_unscoped_offline_pack();
DROP FUNCTION ticket_session_open(uuid,uuid,timestamptz);
DROP FUNCTION ticket_transfer_deadline(uuid,uuid);

-- +goose Up
ALTER TABLE friendships ADD COLUMN request_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE notifications ADD COLUMN friendship_request_id uuid,
    ADD COLUMN activity_at timestamptz,
    ADD COLUMN activity_version bigint NOT NULL DEFAULT 1,
    ADD COLUMN activity_xid xid8;
ALTER TABLE notifications ALTER COLUMN activity_xid SET DEFAULT pg_current_xact_id();

-- Attach only the most recent matching legacy notice to the active relationship.
-- Older notices remain available to audits, but cannot represent a live request.
WITH current_notices AS (
    SELECT DISTINCT ON (f.request_id) n.id, f.request_id
    FROM friendships f
    JOIN notifications n ON
        (f.status = 'pending' AND n.type = 'friend_request' AND n.user_id = f.friend_id AND n.actor_id = f.user_id)
        OR (f.status = 'accepted' AND n.type = 'friend_accepted' AND n.user_id = f.user_id AND n.actor_id = f.friend_id)
    ORDER BY f.request_id, n.created_at DESC, n.id DESC
)
UPDATE notifications n SET friendship_request_id = c.request_id FROM current_notices c WHERE c.id = n.id;

CREATE UNIQUE INDEX notifications_friend_ticket_event_idx ON notifications(user_id, event_id)
    WHERE type = 'friend_event_tickets';
CREATE UNIQUE INDEX notifications_friendship_request_idx ON notifications(friendship_request_id, type)
    WHERE friendship_request_id IS NOT NULL;
CREATE INDEX notifications_inbox_activity_idx ON notifications(user_id, (COALESCE(activity_at, created_at)) DESC, id DESC);

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION enqueue_notification_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.type = 'friend_event_tickets' THEN RETURN NEW; END IF;
    INSERT INTO notification_push_deliveries(notification_id, device_id, user_id, registration_hash)
    SELECT NEW.id, device.id, NEW.user_id, device.revoke_hash FROM notification_push_devices device
    WHERE device.user_id=NEW.user_id AND device.enabled
      AND device.updated_at > CURRENT_TIMESTAMP - INTERVAL '30 days'
      AND (NEW.expires_at IS NULL OR NEW.expires_at > CURRENT_TIMESTAMP);
    RETURN NEW;
END;
$$;

CREATE FUNCTION renew_friendship_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status <> 'pending' THEN RETURN NEW; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('friend-request:' || LEAST(NEW.user_id, NEW.friend_id) || ':' || GREATEST(NEW.user_id, NEW.friend_id), 0));
    IF EXISTS (SELECT 1 FROM friendships WHERE user_id = NEW.friend_id AND friend_id = NEW.user_id AND status IN ('pending', 'accepted')) THEN
        RETURN NULL;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
        NEW.request_id := gen_random_uuid();
    END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION notify_friendship_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NULL; END IF;
    IF TG_OP = 'UPDATE' AND NEW.status = 'accepted' AND OLD.status = 'pending' THEN
        INSERT INTO notifications(user_id, actor_id, friendship_request_id, type, title, body)
        VALUES (NEW.user_id, NEW.friend_id, NEW.request_id, 'friend_accepted', 'Cerere acceptata', '')
        ON CONFLICT DO NOTHING;
    END IF;
    IF NEW.status = 'pending' THEN
        INSERT INTO notifications(user_id, actor_id, friendship_request_id, type, title, body)
        VALUES (NEW.friend_id, NEW.user_id, NEW.request_id, 'friend_request', 'Cerere noua de prietenie', '')
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END;
$$;
-- +goose StatementEnd
CREATE TRIGGER renew_friendship_request BEFORE INSERT OR UPDATE OF status ON friendships
    FOR EACH ROW EXECUTE FUNCTION renew_friendship_request();
CREATE TRIGGER notify_friendship_change AFTER INSERT OR UPDATE OF status ON friendships
    FOR EACH ROW EXECUTE FUNCTION notify_friendship_change();

CREATE VIEW notification_social_tickets AS
SELECT t.id, t.user_id, t.order_id, t.created_at, o.event_id, o.completed_at
FROM tickets t
JOIN orders o ON o.id = t.order_id AND o.status = 'completed'
    AND o.stripe_refund_status = 'none' AND o.stripe_amount_refunded_bani = 0 AND NOT o.stripe_refund_needs_attention
JOIN ticket_types tt ON tt.id = t.ticket_type_id AND tt.event_id = o.event_id
WHERE t.user_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM order_refund_operations refund WHERE refund.order_id = o.id)
  AND NOT EXISTS (SELECT 1 FROM outing_ticket_recipients gift WHERE gift.ticket_id = t.id AND gift.recipient_id IS DISTINCT FROM t.user_id);

-- +goose StatementBegin
CREATE FUNCTION notify_ticket_ownership() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    owned notification_social_tickets%ROWTYPE;
    acquisition_time timestamptz;
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id THEN RETURN NULL; END IF;
    SELECT * INTO owned FROM notification_social_tickets WHERE id = NEW.id AND user_id = NEW.user_id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    -- Serialize two purchases by the same holder for the same edition. They
    -- must not both decide that this person has just joined the aggregate.
    PERFORM pg_advisory_xact_lock(hashtextextended('friend-ticket:' || owned.user_id || ':' || owned.event_id, 0));
    IF EXISTS (
        SELECT 1 FROM notification_social_tickets previous
        WHERE previous.user_id = owned.user_id AND previous.event_id = owned.event_id AND previous.id <> owned.id
          AND NOT (TG_OP = 'INSERT' AND previous.order_id = owned.order_id AND previous.created_at = owned.created_at)
    ) THEN RETURN NULL; END IF;

    acquisition_time := GREATEST(owned.completed_at, owned.created_at);
    IF TG_OP = 'UPDATE' THEN
        SELECT MAX(responded_at) INTO acquisition_time FROM ticket_transfers
        WHERE ticket_id = owned.id AND status = 'accepted' AND recipient_id = owned.user_id;
        IF acquisition_time IS NULL THEN RETURN NULL; END IF;
    END IF;

    INSERT INTO notifications(user_id, type, title, body, event_id, created_at, activity_at)
    SELECT recipients.id, 'friend_event_tickets', 'Friends with tickets', '', owned.event_id, acquisition_time, acquisition_time
    FROM (
        SELECT friend_id AS id FROM friendships WHERE user_id = owned.user_id AND status = 'accepted'
        UNION
        SELECT user_id FROM friendships WHERE friend_id = owned.user_id AND status = 'accepted'
    ) recipients
    JOIN users recipient ON recipient.id = recipients.id AND recipient.is_active
    JOIN users holder ON holder.id = owned.user_id AND holder.is_active AND holder.show_attendance_publicly
    JOIN events event ON event.id = owned.event_id AND event.status = 'published' AND event.end_time > clock_timestamp()
    JOIN users organizer ON organizer.id = event.organizer_id AND organizer.is_active
    ORDER BY recipients.id
    ON CONFLICT (user_id, event_id) WHERE type = 'friend_event_tickets' DO UPDATE SET
        activity_at = GREATEST(notifications.activity_at, EXCLUDED.activity_at),
        activity_version = notifications.activity_version + 1,
        activity_xid = EXCLUDED.activity_xid,
        read_at = NULL
    WHERE notifications.activity_xid IS DISTINCT FROM EXCLUDED.activity_xid;
    RETURN NULL;
END;
$$;
-- +goose StatementEnd
-- Payment completion and recipient allocation are written after ticket
-- creation, in the same transaction. Check both at its commit.
CREATE CONSTRAINT TRIGGER notify_ticket_ownership AFTER INSERT OR UPDATE OF user_id ON tickets
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION notify_ticket_ownership();

CREATE VIEW notification_inbox AS
SELECT n.*, COALESCE(n.activity_at, n.created_at) AS last_activity_at,
       COALESCE(e.title, '') AS event_title, COALESCE(e.banner_url, '') AS event_image_url,
       COALESCE(social.total, 0)::bigint AS friend_count, COALESCE(social.people, '[]'::jsonb) AS friends
FROM notifications n
LEFT JOIN events e ON e.id = n.event_id
LEFT JOIN LATERAL (
    SELECT count(*)::bigint AS total,
        jsonb_agg(jsonb_build_object('id', people.id, 'username', people.username, 'avatarUrl', people.avatar_url)
            ORDER BY people.position) FILTER (WHERE people.position <= 2) AS people
    FROM (
        SELECT u.id, u.username, u.avatar_url, row_number() OVER (ORDER BY u.id) AS position
        FROM (
            SELECT friend_id AS id FROM friendships WHERE user_id = n.user_id AND status = 'accepted'
            UNION SELECT user_id FROM friendships WHERE friend_id = n.user_id AND status = 'accepted'
        ) accepted
        JOIN users u ON u.id = accepted.id AND u.is_active AND u.show_attendance_publicly
        WHERE n.type = 'friend_event_tickets'
          AND EXISTS (SELECT 1 FROM notification_social_tickets t WHERE t.event_id = n.event_id AND t.user_id = u.id)
    ) people
) social ON n.type = 'friend_event_tickets'
WHERE (n.expires_at IS NULL OR n.expires_at > CURRENT_TIMESTAMP)
  AND n.type NOT LIKE 'safety_%'
  AND (n.friend_group_id IS NULL OR EXISTS (
    SELECT 1 FROM friend_group_members gm WHERE gm.group_id = n.friend_group_id AND gm.user_id = n.user_id
      AND (gm.status = 'accepted' OR (gm.status = 'pending' AND n.type = 'friend_group_invite'))
  ))
  AND (n.type NOT IN ('friend_request', 'friend_accepted') OR EXISTS (
    SELECT 1 FROM friendships f JOIN users actor ON actor.id = n.actor_id AND actor.is_active
    WHERE f.request_id = n.friendship_request_id AND (
        (n.type = 'friend_request' AND f.status = 'pending' AND f.user_id = n.actor_id AND f.friend_id = n.user_id)
        OR (n.type = 'friend_accepted' AND f.status = 'accepted' AND f.user_id = n.user_id AND f.friend_id = n.actor_id)
    )
  ))
  AND (n.type <> 'friend_event_tickets' OR (
    e.status = 'published' AND e.end_time > CURRENT_TIMESTAMP AND social.total > 0
    AND EXISTS (SELECT 1 FROM users organizer WHERE organizer.id = e.organizer_id AND organizer.is_active)
  ));

-- +goose Down
DROP VIEW notification_inbox;
DROP TRIGGER notify_ticket_ownership ON tickets;
DROP FUNCTION notify_ticket_ownership();
DROP VIEW notification_social_tickets;
DROP TRIGGER notify_friendship_change ON friendships;
DROP FUNCTION notify_friendship_change();
DROP TRIGGER renew_friendship_request ON friendships;
DROP FUNCTION renew_friendship_request();
DELETE FROM notifications WHERE type = 'friend_event_tickets';
DROP INDEX notifications_inbox_activity_idx;
DROP INDEX notifications_friendship_request_idx;
DROP INDEX notifications_friend_ticket_event_idx;
ALTER TABLE notifications DROP COLUMN activity_xid, DROP COLUMN activity_version,
    DROP COLUMN activity_at, DROP COLUMN friendship_request_id;
ALTER TABLE friendships DROP COLUMN request_id;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION enqueue_notification_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO notification_push_deliveries(notification_id, device_id, user_id, registration_hash)
    SELECT NEW.id, device.id, NEW.user_id, device.revoke_hash FROM notification_push_devices device
    WHERE device.user_id=NEW.user_id AND device.enabled
      AND device.updated_at > CURRENT_TIMESTAMP - INTERVAL '30 days'
      AND (NEW.expires_at IS NULL OR NEW.expires_at > CURRENT_TIMESTAMP);
    RETURN NEW;
END;
$$;
-- +goose StatementEnd

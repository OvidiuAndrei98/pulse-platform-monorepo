-- name: CreateNotification :exec
INSERT INTO notifications (user_id, type, title, body, event_id, actor_id)
VALUES ($1, $2, $3, $4, $5, $6);

-- name: CreateOrganizerEventNotifications :exec
INSERT INTO notifications (user_id, type, title, body, event_id, actor_id)
SELECT
    follows.follower_id,
    'organizer_event',
    'Eveniment nou',
    COALESCE(NULLIF(profile.company_name, ''), organizer.username) || ' a publicat ' || event.title,
    event.id,
    organizer.id
FROM events event
JOIN users organizer ON organizer.id = event.organizer_id
LEFT JOIN organizer_profiles profile ON profile.user_id = organizer.id
JOIN organizer_follows follows ON follows.organizer_id = event.organizer_id
WHERE event.id = $1
  AND event.status = 'published'
  AND event.end_time > clock_timestamp()
FOR SHARE OF event;

-- name: CreateTicketPurchaseNotification :exec
INSERT INTO notifications (user_id, type, title, body, event_id, actor_id)
SELECT
    order_row.user_id,
    'ticket_purchased',
    'Biletele tale sunt confirmate',
    'Ai primit biletele pentru ' || event.title,
    event.id,
    event.organizer_id
FROM orders order_row
JOIN events event ON event.id = order_row.event_id
WHERE order_row.id = $1 AND order_row.user_id IS NOT NULL;

-- name: ListNotifications :many
SELECT n.id, n.type, n.title, n.body, n.target_event_id AS event_id, public_location_snapshot(n.event_id,n.program_change)::jsonb AS program_change,
       src.venue_action, src.venue_id, src.venue_object_id, n.actor_id, n.friend_group_id,
       n.outing_plan_id, n.read_at, n.created_at, n.last_activity_at, n.activity_version, n.friendship_request_id,
       n.event_title, n.event_image_url, n.friend_count, n.friends,
       COALESCE(actor.username, '') AS actor_username, actor.avatar_url AS actor_avatar_url
FROM notification_details n JOIN notifications src ON src.id=n.id
LEFT JOIN users actor ON actor.id = n.actor_id
WHERE n.user_id = $1
ORDER BY n.last_activity_at DESC, n.id DESC
LIMIT $2;

-- name: CountUnreadNotifications :one
SELECT COUNT(*)::bigint FROM notification_inbox WHERE user_id = $1 AND read_at IS NULL;

-- name: NotificationReadSnapshot :one
SELECT pg_current_snapshot()::text;

-- name: MarkObservedNotificationsRead :exec
UPDATE notifications n
SET read_at = CURRENT_TIMESTAMP
WHERE n.user_id = sqlc.arg(user_id) AND n.read_at IS NULL
  AND (n.activity_xid IS NULL OR pg_visible_in_snapshot(n.activity_xid, sqlc.arg(snapshot)::text::pg_snapshot))
  AND EXISTS (SELECT 1 FROM notification_inbox visible WHERE visible.id = n.id);

-- name: MarkNotificationRead :exec
UPDATE notifications n
SET read_at = CURRENT_TIMESTAMP
WHERE n.id = sqlc.arg(id) AND n.user_id = sqlc.arg(user_id) AND n.read_at IS NULL
  AND n.activity_version = CASE WHEN sqlc.arg(observed_version)::bigint = 0
      AND n.type <> 'friend_event_tickets' THEN 1 ELSE sqlc.arg(observed_version)::bigint END
  AND EXISTS (SELECT 1 FROM notification_inbox visible WHERE visible.id = n.id);

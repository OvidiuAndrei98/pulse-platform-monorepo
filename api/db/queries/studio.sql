-- name: GetStudioOperations :one
-- One statement snapshot. All aggregates depend on the authorized edition.
-- There are no joins from a customer, a message or a group into the output.
WITH edition AS MATERIALIZED (
    SELECT e.id, e.organizer_id, e.external_ticket_url IS NULL AS internal_sales,
           statement_timestamp() AS as_of
    FROM events e JOIN users u ON u.id = e.organizer_id
    WHERE e.id = sqlc.arg(event_id) AND e.organizer_id = sqlc.arg(actor_id)
      AND u.is_active AND u.role IN ('organizer', 'admin')
), eligible AS MATERIALIZED (
    SELECT o.id, o.user_id, o.created_at, o.total_amount
    FROM edition e JOIN orders o ON o.event_id = e.id
    WHERE o.status = 'completed' AND o.stripe_refund_status = 'none'
      AND o.stripe_amount_refunded_bani = 0 AND NOT o.stripe_refund_needs_attention
), issued AS MATERIALIZED (
    SELECT t.id, t.ticket_type_id, o.id AS order_id, CASE WHEN t.is_validated THEN t.validated_at END AS admitted,
           o.total_amount > 0 AND COALESCE(oi.unit_price_ron, tt.price_ron) > 0 AS paid
    FROM eligible o JOIN tickets t ON t.order_id = o.id
    JOIN ticket_types tt ON tt.id = t.ticket_type_id
    JOIN edition e ON tt.event_id = e.id
    LEFT JOIN order_items oi ON oi.order_id = o.id AND oi.ticket_type_id = tt.id
), admissions AS MATERIALIZED (
    SELECT id, ticket_type_id, admitted FROM issued
    UNION ALL
    SELECT i.id, i.ticket_type_id, i.validated_at FROM edition e JOIN invitation_tickets i ON i.event_id = e.id
    WHERE i.revoked_at IS NULL
), minute_counts AS (
    SELECT floor(extract(epoch FROM (a.admitted - (e.as_of - interval '15 minutes'))) / 60)::int AS bucket,
           count(*) AS entries
    FROM edition e CROSS JOIN admissions a
    WHERE a.admitted >= e.as_of - interval '15 minutes' AND a.admitted < e.as_of
    GROUP BY 1
), shares AS MATERIALIZED (
    SELECT m.group_id, m.sender_id, m.created_at
    FROM edition e JOIN friend_group_messages m ON m.event_id = e.id
    WHERE m.kind = 'event'
), attendance AS MATERIALIZED (
    SELECT a.user_id, a.responded_at, d.reopened_at
    FROM edition e JOIN outing_plan_decisions d ON d.event_id = e.id
    JOIN outing_plans p ON p.id = d.plan_id AND p.group_id IS NOT NULL
    JOIN outing_attendance a ON a.plan_id = d.plan_id AND a.decision_round = d.round
    WHERE a.answer = 'yes'
), interactions AS (
    SELECT sender_id AS user_id, created_at AS at_time, NULL::timestamptz AS ended_at FROM shares
    UNION ALL
    SELECT user_id, responded_at, reopened_at FROM attendance
), attributed AS MATERIALIZED (
    -- The buyer, never a later ticket recipient. An order can match many
    -- interactions but only its most recent tracked one earns attribution.
    SELECT o.id, max(i.at_time) AS last_interaction
    FROM eligible o JOIN interactions i ON i.user_id = o.user_id
    WHERE o.total_amount > 0 AND i.at_time >= o.created_at - interval '168 hours'
      AND i.at_time < o.created_at AND (i.ended_at IS NULL OR i.ended_at > o.created_at)
    GROUP BY o.id
), revenue AS (
    SELECT coalesce(sum(o.total_amount::bigint * 100), 0) AS total,
           coalesce(sum(o.total_amount::bigint * 100) FILTER (WHERE a.id IS NOT NULL), 0) AS attributed
    FROM eligible o LEFT JOIN attributed a ON a.id = o.id
), counters AS (
    SELECT r.recorded_since,
           r.duplicates + count(*) FILTER (WHERE f.result = 'already_validated') AS duplicates,
           r.refusals + count(*) FILTER (WHERE f.result IN ('invalid','revoked','wrong_event')) AS refusals
    FROM edition e JOIN event_scan_rejections r ON r.event_id = e.id
    LEFT JOIN offline_ticket_validations f ON f.event_id = e.id AND f.scanned_at >= r.recorded_since
    GROUP BY r.event_id
), stock AS (
    SELECT count(*) FILTER (WHERE d.status = 'stored') AS occupied,
           count(*) FILTER (WHERE d.status = 'reserved') AS reserved,
           count(*) FILTER (WHERE NOT z.enabled) AS held_in_closed_zones,
           coalesce(sum(coalesce((d.remaining->>'coat')::int,0)
                      + coalesce((d.remaining->>'bag')::int,0)
                      + coalesce((d.remaining->>'backpack')::int,0))
                      FILTER (WHERE d.status = 'stored'), 0) AS items
    FROM edition e JOIN wardrobe_deposits d ON d.event_id = e.id
    JOIN wardrobe_zones z ON z.id = d.zone_id AND z.event_id = e.id
    WHERE d.status = 'stored' OR (d.status = 'reserved' AND d.reserved_until > e.as_of)
)
SELECT jsonb_build_object(
    'eventId', e.id, 'asOf', e.as_of,
    'totalTicketsSold', (SELECT count(*) FROM issued),
    'totalRevenueBani', CASE WHEN e.internal_sales THEN revenue.total END,
    'scans', jsonb_build_object(
        'totalTickets', (SELECT count(*) FROM admissions),
        'totalScanned', (SELECT count(admitted) FROM admissions),
        'latest', (SELECT jsonb_build_object('at',a.admitted,'ticketType',coalesce(tt.name,'Invitație'))
                   FROM (SELECT admitted, ticket_type_id FROM admissions WHERE admitted IS NOT NULL
                         ORDER BY admitted DESC, id DESC LIMIT 1) a
                   LEFT JOIN ticket_types tt ON tt.id=a.ticket_type_id AND tt.event_id=e.id),
        'minutes', (SELECT jsonb_agg(coalesce(m.entries,0) ORDER BY offsets.n)
                    FROM generate_series(0,14) AS offsets(n) LEFT JOIN minute_counts m ON m.bucket = offsets.n),
        'duplicates', c.duplicates, 'refusals', c.refusals,
        'staff', (SELECT count(*) FROM event_validation_staff s JOIN users u ON u.id=s.user_id AND u.is_active
                  WHERE s.event_id=e.id AND s.user_id<>e.organizer_id)
    ) || jsonb_strip_nulls(jsonb_build_object('recordedSince', c.recorded_since)),
    'cloakroom', jsonb_build_object(
        'zones', (SELECT count(*) FROM wardrobe_zones z WHERE z.event_id=e.id),
        'capacity', stock.held_in_closed_zones + (
            SELECT coalesce(sum(z.capacity),0) FROM wardrobe_zones z WHERE z.event_id=e.id AND z.enabled
        ),
        'occupied', stock.occupied, 'reserved', stock.reserved, 'storedItems', stock.items,
        'staff', (SELECT count(*) FROM wardrobe_staff w JOIN users u ON u.id=w.user_id AND u.is_active
                  WHERE w.event_id=e.id AND w.user_id<>e.organizer_id)
    ),
    'social', jsonb_build_object(
        'shares', (SELECT count(*) FROM shares),
        'groups', (SELECT count(*) FROM (
            SELECT s.group_id FROM shares s
            UNION
            SELECT p.group_id FROM outing_plan_options opt JOIN outing_plans p ON p.id=opt.plan_id
            WHERE opt.event_id=e.id AND p.group_id IS NOT NULL
        ) proposed),
        'confirmations', (SELECT count(*) FROM (
            SELECT r.user_id FROM event_rsvps r WHERE r.event_id=e.id AND r.status='going'
            UNION
            SELECT a.user_id FROM attendance a WHERE a.reopened_at IS NULL
        ) confirmed),
        'attributedTickets', CASE WHEN e.internal_sales THEN (
            SELECT count(*) FROM issued t JOIN attributed a ON a.id=t.order_id WHERE t.paid
        ) END,
        'attributedRevenueBani', CASE WHEN e.internal_sales THEN revenue.attributed END
    )
)::jsonb AS operations
FROM edition e CROSS JOIN stock CROSS JOIN revenue LEFT JOIN counters c ON TRUE;

-- name: CountOnlineRejection :exec
UPDATE event_scan_rejections
SET duplicates = duplicates + CASE WHEN sqlc.arg(duplicate)::boolean THEN 1 ELSE 0 END,
    refusals = refusals + CASE WHEN sqlc.arg(duplicate)::boolean THEN 0 ELSE 1 END
WHERE event_id = sqlc.arg(event_id);

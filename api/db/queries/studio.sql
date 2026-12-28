-- name: GetStudioOperations :one
-- One statement snapshot. All aggregates depend on the authorized edition.
-- There are no joins from a customer, a message or a group into the output.
WITH edition AS MATERIALIZED (
    SELECT e.id, e.organizer_id, e.external_ticket_url IS NULL AS internal_sales,
           statement_timestamp() AS as_of, sqlc.arg(entry_minutes)::int AS span_minutes,
           sqlc.arg(gate_id)::text AS gate_filter, sqlc.arg(entry_result)::text AS result_filter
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
           t.validated_by_scanner_access_id,
           o.total_amount > 0 AND COALESCE(oi.unit_price_ron, tt.price_ron) > 0 AS paid
    FROM eligible o JOIN tickets t ON t.order_id = o.id
    JOIN ticket_types tt ON tt.id = t.ticket_type_id
    JOIN edition e ON tt.event_id = e.id
    LEFT JOIN order_items oi ON oi.order_id = o.id AND oi.ticket_type_id = tt.id
), admissions AS MATERIALIZED (
    SELECT id, ticket_type_id, admitted, validated_by_scanner_access_id AS access_id, NULL::text AS invitation_hash FROM issued
    UNION ALL
    SELECT i.id, i.ticket_type_id, i.validated_at, i.validated_by_scanner_access_id, i.validation_hash FROM edition e JOIN invitation_tickets i ON i.event_id = e.id
    WHERE i.revoked_at IS NULL
), offline_admissions AS (
    -- Both writes use CURRENT_TIMESTAMP in the same transaction. Invitations
    -- have no ticket_id. Only the matching successful sync can supply scan time.
    SELECT f.ticket_id IS NULL AS invitation, coalesce(f.ticket_id::text, f.validation_hash) AS credential,
           f.synced_at, min(f.scanned_at) AS scanned_at
    FROM edition e JOIN offline_ticket_validations f ON f.event_id=e.id
    WHERE f.result='accepted' AND f.created_at >= e.as_of - interval '62 minutes'
    GROUP BY 1, 2, 3
), clock_counts AS (
    -- One minute grid supports both phone ranges. Keep rolling series below
    -- for older clients and the separate operations reports.
    SELECT (extract(epoch FROM (date_trunc('minute',e.as_of) -
            date_trunc('minute',coalesce(f.scanned_at,a.admitted)))) / 60)::int AS age_minutes,
           count(*) AS entries
    FROM edition e CROSS JOIN admissions a
    LEFT JOIN offline_admissions f ON f.synced_at=a.admitted
        AND f.invitation=(a.invitation_hash IS NOT NULL)
        AND f.credential=coalesce(a.invitation_hash,a.id::text)
    WHERE a.admitted >= e.as_of - interval '62 minutes'
      AND coalesce(f.scanned_at,a.admitted) >= date_trunc('minute',e.as_of) - interval '59 minutes'
      AND coalesce(f.scanned_at,a.admitted) <= e.as_of
    GROUP BY 1
), minute_counts AS (
    SELECT floor(extract(epoch FROM (a.admitted - (e.as_of - interval '15 minutes'))) / 60)::int AS bucket,
           count(*) AS entries
    FROM edition e CROSS JOIN admissions a
    WHERE a.admitted >= e.as_of - interval '15 minutes' AND a.admitted < e.as_of
    GROUP BY 1
), hour_counts AS (
    SELECT floor(extract(epoch FROM (a.admitted - (e.as_of - interval '1 hour'))) / 150)::int AS bucket,
           count(*) AS entries
    FROM edition e CROSS JOIN admissions a
    WHERE a.admitted >= e.as_of - interval '1 hour' AND a.admitted < e.as_of
    GROUP BY 1
), report_window AS MATERIALIZED (
    SELECT e.*, e.as_of - e.span_minutes * interval '1 minute' AS window_start,
           e.span_minutes * 4 AS bucket_seconds, r.breakdown_since AS coverage
    FROM edition e LEFT JOIN event_scan_rejections r ON r.event_id=e.id
    WHERE e.span_minutes > 0
), gate_entries AS MATERIALIZED (
    SELECT coalesce(g.id::text,'unassigned') AS gate_key, a.admitted AS at_time
    FROM report_window w CROSS JOIN admissions a
    LEFT JOIN event_scanner_access g ON g.id=a.access_id AND g.event_id=w.id
    WHERE a.admitted IS NOT NULL
), gate_counts AS (
    SELECT a.gate_key, count(*) AS total,
           count(*) FILTER (WHERE a.at_time >= w.window_start AND a.at_time < w.as_of) AS recent
    FROM gate_entries a CROSS JOIN report_window w GROUP BY a.gate_key
), gates AS (
    SELECT g.id::text AS gate_key, g.label AS gate_name
    FROM report_window w JOIN event_scanner_access g ON g.event_id=w.id
    UNION ALL SELECT 'unassigned', '' FROM report_window w
    WHERE NOT EXISTS (SELECT 1 FROM event_scanner_access g WHERE g.event_id=w.id)
       OR EXISTS (SELECT 1 FROM gate_counts c WHERE c.gate_key='unassigned')
       OR EXISTS (SELECT 1 FROM studio_gate_rejections r WHERE r.event_id=w.id AND r.gate_id='unassigned')
       OR EXISTS (SELECT 1 FROM offline_ticket_validations f WHERE f.event_id=w.id AND f.scanned_at >= w.coverage
                  AND f.result IN ('already_validated','revoked','invalid','wrong_event'))
), gate_failures AS MATERIALIZED (
    SELECT f.bucket AS at_time, f.duplicates, f.refusals
    FROM report_window w JOIN studio_gate_rejections f ON f.event_id=w.id
    WHERE w.gate_filter='' OR f.gate_id=w.gate_filter
    UNION ALL
    SELECT f.scanned_at, (f.result='already_validated')::int, (f.result<>'already_validated')::int
    FROM report_window w JOIN offline_ticket_validations f ON f.event_id=w.id
    WHERE w.gate_filter IN ('','unassigned') AND f.scanned_at >= w.coverage
      AND f.result IN ('already_validated','revoked','invalid','wrong_event')
), report_values AS (
    SELECT a.at_time, 1::bigint AS value
    FROM gate_entries a CROSS JOIN report_window w
    WHERE w.result_filter='' AND (w.gate_filter='' OR w.gate_filter=a.gate_key)
    UNION ALL
    SELECT f.at_time, CASE WHEN w.result_filter='duplicates' THEN f.duplicates ELSE f.refusals END
    FROM gate_failures f CROSS JOIN report_window w WHERE w.result_filter<>''
), report_buckets AS (
    SELECT floor(extract(epoch FROM (v.at_time - w.window_start)) / w.bucket_seconds)::int AS bucket,
           sum(v.value) AS entries
    FROM report_values v CROSS JOIN report_window w
    WHERE v.at_time >= w.window_start AND v.at_time < w.as_of GROUP BY 1
), scan_report AS (
    SELECT jsonb_build_object(
        'gates', (SELECT jsonb_agg(jsonb_build_object('id',g.gate_key,'name',g.gate_name,
                    'total',coalesce(k.total,0),'recent',coalesce(k.recent,0))
                    ORDER BY g.gate_key='unassigned',g.gate_name,g.gate_key) FROM gates g LEFT JOIN gate_counts k ON k.gate_key=g.gate_key),
        'minutes', (SELECT jsonb_agg(coalesce(m.entries,0) ORDER BY offsets.n)
                    FROM generate_series(0,14) AS offsets(n) LEFT JOIN report_buckets m ON m.bucket=offsets.n),
        'total', (SELECT coalesce(sum(k.total),0) FROM gate_counts k WHERE w.gate_filter='' OR k.gate_key=w.gate_filter),
        'duplicates', CASE WHEN w.coverage IS NOT NULL THEN (SELECT coalesce(sum(f.duplicates),0) FROM gate_failures f) END,
        'refusals', CASE WHEN w.coverage IS NOT NULL THEN (SELECT coalesce(sum(f.refusals),0) FROM gate_failures f) END
    ) || jsonb_strip_nulls(jsonb_build_object('recordedSince',w.coverage)) AS data
    FROM report_window w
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
    'members', (SELECT count(*) FROM (
        SELECT v.user_id FROM event_validation_staff v WHERE v.event_id=e.id
        UNION SELECT w.user_id FROM wardrobe_staff w WHERE w.event_id=e.id
    ) assigned JOIN users u ON u.id=assigned.user_id AND u.is_active AND u.id<>e.organizer_id),
    'totalTicketsSold', (SELECT count(*) FROM issued),
    'totalRevenueBani', CASE WHEN e.internal_sales THEN revenue.total END,
    'scans', jsonb_build_object(
        'byType', (SELECT coalesce(jsonb_agg(jsonb_build_object('ticketTypeId', per_type.ticket_type_id,
                        'sold', per_type.sold, 'validated', per_type.validated)), '[]'::jsonb)
                   FROM (SELECT ticket_type_id, count(*) AS sold, count(admitted) AS validated
                         FROM issued GROUP BY ticket_type_id) per_type),
        'hour', (SELECT jsonb_agg(coalesce(h.entries,0) ORDER BY offsets.n)
                 FROM generate_series(0,23) AS offsets(n) LEFT JOIN hour_counts h ON h.bucket=offsets.n),
        'clockMinutes', (SELECT jsonb_agg(coalesce(m.entries,0) ORDER BY offsets.n DESC)
                         FROM generate_series(0,59) AS offsets(n) LEFT JOIN clock_counts m ON m.age_minutes=offsets.n),
        'invitations', (SELECT jsonb_build_object('issued',count(*),'used',count(i.validated_at))
                        FROM invitation_tickets i WHERE i.event_id=e.id AND i.revoked_at IS NULL),
        'links', (SELECT count(*) FROM event_scanner_access g
                  WHERE g.event_id=e.id AND g.revoked_at IS NULL AND g.ends_at>e.as_of),
        'totalTickets', (SELECT count(*) FROM admissions),
        'totalScanned', (SELECT count(admitted) FROM admissions),
        'latest', (SELECT jsonb_build_object('at',a.admitted,'ticketType',coalesce(tt.name,'Invitație'))
                   FROM (SELECT admitted, ticket_type_id FROM admissions WHERE admitted IS NOT NULL
                         ORDER BY admitted DESC, id DESC LIMIT 1) a
                   LEFT JOIN ticket_types tt ON tt.id=a.ticket_type_id AND tt.event_id=e.id),
        'minutes', (SELECT jsonb_agg(coalesce(m.entries,0) ORDER BY offsets.n)
                    FROM generate_series(0,14) AS offsets(n) LEFT JOIN minute_counts m ON m.bucket = offsets.n),
        'duplicates', c.duplicates, 'refusals', c.refusals,
        'online', (SELECT count(*) FROM event_validation_staff s JOIN users u ON u.id=s.user_id AND u.is_active
                   JOIN studio_staff_presence p ON p.event_id=s.event_id AND p.user_id=s.user_id AND p.station='entry'
                   WHERE s.event_id=e.id AND s.user_id<>e.organizer_id AND p.last_seen_at>e.as_of-interval '75 seconds'),
        'staff', (SELECT count(*) FROM event_validation_staff s JOIN users u ON u.id=s.user_id AND u.is_active
                  WHERE s.event_id=e.id AND s.user_id<>e.organizer_id)
    ) || jsonb_strip_nulls(jsonb_build_object('recordedSince', c.recorded_since))
      || coalesce((SELECT jsonb_build_object('report',sr.data) FROM scan_report sr), '{}'::jsonb),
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
WITH counted AS (
UPDATE event_scan_rejections
SET duplicates = event_scan_rejections.duplicates + CASE WHEN sqlc.arg(duplicate)::boolean THEN 1 ELSE 0 END,
    refusals = event_scan_rejections.refusals + CASE WHEN sqlc.arg(duplicate)::boolean THEN 0 ELSE 1 END
WHERE event_scan_rejections.event_id = sqlc.arg(event_id)
RETURNING event_scan_rejections.event_id
)
INSERT INTO studio_gate_rejections(event_id,gate_id,bucket,duplicates,refusals)
SELECT counted.event_id,coalesce(sqlc.narg(scanner_access_id)::uuid::text,'unassigned'),date_trunc('second',statement_timestamp()),
       CASE WHEN sqlc.arg(duplicate)::boolean THEN 1 ELSE 0 END,
       CASE WHEN sqlc.arg(duplicate)::boolean THEN 0 ELSE 1 END FROM counted
ON CONFLICT (event_id,gate_id,bucket) DO UPDATE SET
    duplicates = studio_gate_rejections.duplicates + excluded.duplicates,
    refusals = studio_gate_rejections.refusals + excluded.refusals;

-- name: TouchStudioStation :execrows
INSERT INTO studio_staff_presence(event_id,user_id,station,last_seen_at)
SELECT e.id,u.id,sqlc.arg(station)::text,statement_timestamp()
FROM events e JOIN users u ON u.id=sqlc.arg(user_id) AND u.is_active
WHERE e.id=sqlc.arg(event_id) AND u.id<>e.organizer_id AND (
   (sqlc.arg(station)::text='entry' AND EXISTS (
      SELECT 1 FROM event_validation_staff s WHERE s.event_id=e.id AND s.user_id=u.id))
   OR (sqlc.arg(station)::text='desk' AND EXISTS (
      SELECT 1 FROM wardrobe_staff w WHERE w.event_id=e.id AND w.user_id=u.id))
)
ON CONFLICT(event_id,user_id,station) DO UPDATE
SET last_seen_at=greatest(studio_staff_presence.last_seen_at,excluded.last_seen_at);

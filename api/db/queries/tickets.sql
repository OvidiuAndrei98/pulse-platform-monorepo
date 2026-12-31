-- name: GetTicketTypesForEvent :many
SELECT * FROM ticket_types
WHERE event_id = $1 AND access_policy IS NULL
ORDER BY created_at ASC;

-- name: LockPublishedEventForCheckout :one
SELECT id
FROM events
WHERE id = $1 AND status = 'published'
FOR SHARE;

-- name: GetTicketTypeForUpdate :one
SELECT * FROM ticket_types
WHERE id = $1 
FOR UPDATE;

-- name: GetAvailablePromoCode :one
SELECT id, code, discount_percent
FROM promo_codes
WHERE event_id = $1
  AND code = $2
  AND active = TRUE
  AND (starts_at IS NULL OR starts_at <= CURRENT_TIMESTAMP)
  AND (ends_at IS NULL OR ends_at > CURRENT_TIMESTAMP)
  AND (max_redemptions IS NULL OR redemptions_count < max_redemptions);

-- name: GetAvailablePromoCodeForUpdate :one
SELECT id, code, discount_percent
FROM promo_codes
WHERE event_id = $1
  AND code = $2
  AND active = TRUE
  AND (starts_at IS NULL OR starts_at <= CURRENT_TIMESTAMP)
  AND (ends_at IS NULL OR ends_at > CURRENT_TIMESTAMP)
  AND (max_redemptions IS NULL OR redemptions_count < max_redemptions)
FOR UPDATE;

-- name: CreateTicketType :one
INSERT INTO ticket_types (event_id, name, description, price_ron, capacity, start_sales, end_sales, session_ids)
VALUES ($1, $2, $3, $4, $5, $6, $7, sqlc.narg(session_ids)::uuid[]) RETURNING id;

-- name: IncrementTicketsSold :exec
UPDATE ticket_types
SET tickets_sold = tickets_sold + $2
WHERE id = $1;

-- name: RestoreReleasedTicketReservation :execrows
UPDATE ticket_types
SET tickets_sold = tickets_sold + sqlc.arg(tickets_sold)::INTEGER
WHERE id = sqlc.arg(id)
  AND tickets_sold + sqlc.arg(tickets_sold)::INTEGER <= capacity;

-- name: DecrementTicketsSold :exec
UPDATE ticket_types
SET tickets_sold = GREATEST(0, tickets_sold - $2)
WHERE id = $1;

-- name: IncrementPromoCodeRedemption :exec
UPDATE promo_codes
SET redemptions_count = redemptions_count + 1
WHERE id = $1;

-- name: RestoreReleasedPromoCodeRedemption :execrows
UPDATE promo_codes
SET redemptions_count = redemptions_count + 1
WHERE id = $1
  AND (max_redemptions IS NULL OR redemptions_count + 1 <= max_redemptions);

-- name: DecrementPromoCodeRedemption :exec
UPDATE promo_codes
SET redemptions_count = GREATEST(0, redemptions_count - 1)
WHERE id = $1;

-- name: CreateOrder :one
INSERT INTO orders (user_id, event_id, email, total_amount, stripe_payment_intent_id, status)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: CreateCheckoutOrder :one
INSERT INTO orders (
    user_id, event_id, email, total_amount, platform_fee_bani, customer_ticketing_fee_bani, status,
    promo_code_id, discount_amount_ron, invoice_requested, billing_type,
    billing_name, billing_tax_id, billing_registration_number, billing_address,
    billing_city, billing_county, billing_sector, billing_country,
    stripe_connected_account_id, stripe_charge_type, reservation_ip_hash,
    ticket_vat_percentage, ticket_vat_name
)
VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
    $11, $12, $13, $14, $15, $16, $17, $18, $19,
    $20, $21, $22,
    (SELECT e.vat_percentage FROM events e WHERE e.id = $2),
    (SELECT s.vat_name FROM organizer_invoicing_settings s JOIN events e ON e.organizer_id = s.organizer_id WHERE e.id = $2 AND s.enabled AND s.vat_percentage = e.vat_percentage)
)
RETURNING *;

-- name: CreateFreeBookingOrder :one
INSERT INTO orders (
    user_id, event_id, email, total_amount, platform_fee_bani,
    customer_ticketing_fee_bani, status, invoice_requested,
    automatic_invoice_refund_enabled, completed_at,
    ticket_vat_percentage
)
SELECT
    sqlc.arg(user_id), events.id, sqlc.arg(email), 0, 0,
    0, 'completed'::order_status, FALSE,
    FALSE, CURRENT_TIMESTAMP,
    events.vat_percentage
FROM events
WHERE events.id = sqlc.arg(event_id)
RETURNING orders.*;

-- name: GetStripeEventVATRate :one
SELECT stripe_tax_rate_id FROM stripe_event_vat_rates
WHERE connected_account_id = $1 AND livemode = $2 AND percentage = $3;

-- name: SaveStripeEventVATRate :exec
INSERT INTO stripe_event_vat_rates(connected_account_id, livemode, percentage, stripe_tax_rate_id)
VALUES ($1, $2, $3, $4)
ON CONFLICT (connected_account_id, livemode, percentage) DO NOTHING;

-- name: ListOrganizerFinanceEvents :many
SELECT
    e.id AS event_id,
    e.title AS event_title,
    e.start_time,
    coalesce(sum(o.total_amount::bigint * 100) FILTER (WHERE o.status IN ('completed','refunded')),0)::bigint AS ticket_value_bani,
    coalesce(sum(o.platform_fee_refunded_bani) FILTER (WHERE o.status IN ('completed','refunded')),0)::bigint AS returned_fee_bani,
    coalesce(sum(o.total_amount::bigint * 100 + o.customer_ticketing_fee_bani)
        FILTER (WHERE o.status IN ('completed','refunded')), 0)::bigint AS gross_collected_bani,
    coalesce(sum(o.stripe_amount_refunded_bani) FILTER (WHERE o.status IN ('completed','refunded')), 0)::bigint AS refunded_bani,
    (NOT coalesce(bool_or(o.status='refunded' AND
        o.stripe_amount_refunded_bani <> o.total_amount::bigint * 100 + o.customer_ticketing_fee_bani
        AND NOT (o.buyer_refund_policy IS NOT DISTINCT FROM 'ticket-only-v1'
                 AND o.stripe_refund_status='partial' AND NOT o.stripe_refund_needs_attention
                 AND o.stripe_amount_refunded_bani=o.total_amount::bigint*100)), false))::boolean AS refunds_known,
    coalesce(sum(o.total_amount) FILTER (WHERE o.status='completed'), 0)::bigint AS gross_revenue_ron,
    coalesce(sum(o.customer_ticketing_fee_bani) FILTER (WHERE o.status='completed'), 0)::bigint AS customer_ticketing_fee_bani,
    coalesce(sum(o.platform_fee_bani - o.platform_fee_refunded_bani)
        FILTER (WHERE o.status IN ('completed','refunded') AND o.platform_fee_status='earned'), 0)::bigint AS platform_fee_bani,
    coalesce(sum(o.invoice_service_fee_bani)
        FILTER (WHERE o.status IN ('completed','refunded') AND o.platform_fee_status='earned'
            AND o.invoice_service_fee_state IN ('held','earned','refund_pending')), 0)::bigint AS invoice_service_fee_bani,
    COALESCE((
        SELECT COUNT(*)::bigint
        FROM tickets t
        JOIN orders o ON o.id = t.order_id
        WHERE o.event_id = e.id AND o.status = 'completed'
    ), 0)::bigint AS tickets_sold,
    count(*) FILTER (WHERE o.stripe_refund_needs_attention OR o.platform_fee_status IN ('needs_review','refund_pending'))::bigint AS refunds_needing_attention
FROM events e
LEFT JOIN orders o ON o.event_id=e.id
WHERE e.organizer_id = $1
GROUP BY e.id
ORDER BY e.start_time DESC;

-- name: UpdateOrderCheckoutSession :exec
UPDATE orders
SET stripe_checkout_session_id = $2,
    stripe_livemode = sqlc.arg(stripe_livemode)::BOOLEAN,
    stripe_payment_intent_id = COALESCE(sqlc.narg(stripe_payment_intent_id)::TEXT, stripe_payment_intent_id)
WHERE id = $1;

-- name: SetOrderStripeLivemode :exec
UPDATE orders
SET stripe_livemode = sqlc.arg(stripe_livemode)::BOOLEAN
WHERE id = $1;

-- name: GetOrderForUpdate :one
SELECT * FROM orders
WHERE id = $1
FOR UPDATE;

-- name: GetEventStatusForCheckoutUpdate :one
SELECT status FROM events
WHERE id = $1
FOR SHARE;

-- name: GetOrderByCheckoutSession :one
SELECT * FROM orders
WHERE stripe_checkout_session_id = $1;

-- name: GetOrderByCheckoutSessionForUpdate :one
SELECT * FROM orders
WHERE stripe_checkout_session_id = $1
FOR UPDATE;

-- name: ListPendingDirectChargeCheckoutsForReconciliation :many
SELECT * FROM orders
WHERE status = 'pending'
  AND stripe_refund_needs_attention IS FALSE
  AND stripe_checkout_session_id IS NOT NULL
  AND stripe_connected_account_id IS NOT NULL
  AND stripe_charge_type = 'direct'
  AND created_at <= CURRENT_TIMESTAMP - INTERVAL '15 seconds'
ORDER BY created_at ASC
LIMIT 50;

-- name: MarkCheckoutReservationForReview :exec
INSERT INTO checkout_reservation_reviews (order_id, reason)
VALUES ($1, $2)
ON CONFLICT (order_id) DO NOTHING;

-- name: MarkStaleSessionlessCheckoutReservationsForReview :execrows
-- A process may stop after the local reservation commits but before the Stripe
-- session ID is persisted. Even after the external session lifetime, age does
-- not prove that payment did not complete before expiry and its webhook was
-- delayed. Quarantine the unknown outcome; never release inventory blindly.
INSERT INTO checkout_reservation_reviews (order_id, reason)
SELECT id, 'external_outcome_unknown'
FROM orders
WHERE status = 'pending'
  AND stripe_checkout_session_id IS NULL
  AND stripe_payment_intent_id IS NULL
  AND stripe_connected_account_id IS NOT NULL
  AND stripe_charge_type = 'direct'
  AND created_at <= CURRENT_TIMESTAMP - INTERVAL '35 minutes'
  AND NOT EXISTS (
      SELECT 1 FROM checkout_reservation_reviews review
      WHERE review.order_id = orders.id
  )
ORDER BY created_at ASC
LIMIT 50
ON CONFLICT (order_id) DO NOTHING;

-- name: ListRecentCompletedOrdersWithPendingTicketEmail :many
SELECT * FROM orders
WHERE status = 'completed'
  AND ticket_email_sent_at IS NULL
  AND ticket_email_next_attempt_at <= CURRENT_TIMESTAMP
  AND (ticket_email_claim_until IS NULL OR ticket_email_claim_until <= CURRENT_TIMESTAMP)
  AND EXISTS (SELECT 1 FROM tickets WHERE tickets.order_id = orders.id)
ORDER BY ticket_email_next_attempt_at ASC, id ASC
LIMIT 50;

-- name: GetOrderByStripePaymentIntent :one
SELECT * FROM orders
WHERE stripe_payment_intent_id = $1;

-- name: GetOrderByStripeChargeID :one
SELECT * FROM orders
WHERE stripe_charge_id = $1;

-- name: BindPendingOrderStripePayment :one
UPDATE orders
SET stripe_payment_intent_id = sqlc.arg(stripe_payment_intent_id)::TEXT,
    stripe_charge_id = sqlc.arg(stripe_charge_id)::TEXT,
    stripe_refund_needs_attention = TRUE,
    stripe_refund_updated_at = CURRENT_TIMESTAMP
WHERE id = sqlc.arg(id)
  AND status = 'pending'
  AND stripe_checkout_session_id = sqlc.arg(stripe_checkout_session_id)::TEXT
  AND (orders.stripe_payment_intent_id IS NULL OR orders.stripe_payment_intent_id = sqlc.arg(stripe_payment_intent_id)::TEXT)
  AND (orders.stripe_charge_id IS NULL OR orders.stripe_charge_id = sqlc.arg(stripe_charge_id)::TEXT)
RETURNING *;

-- name: UpdateOrderRefundState :exec
UPDATE orders
SET stripe_charge_id = COALESCE(NULLIF(sqlc.arg(stripe_charge_id)::TEXT, ''), stripe_charge_id),
    stripe_amount_refunded_bani = GREATEST(stripe_amount_refunded_bani, sqlc.arg(amount_refunded_bani)::BIGINT),
    stripe_refund_status = sqlc.arg(refund_status),
    stripe_refund_needs_attention = sqlc.arg(needs_attention)::BOOLEAN,
    stripe_refund_updated_at = CURRENT_TIMESTAMP,
    status = CASE WHEN sqlc.arg(mark_refunded)::BOOLEAN THEN 'refunded'::order_status ELSE status END
WHERE id = sqlc.arg(id);

-- name: MarkOrderRefundNeedsAttention :exec
UPDATE orders
SET stripe_refund_needs_attention = TRUE,
    stripe_refund_updated_at = CURRENT_TIMESTAMP
WHERE id = $1;

-- name: UpdateOrderStatus :exec
UPDATE orders
SET status = sqlc.arg(status)::order_status,
    stripe_payment_intent_id = COALESCE(sqlc.narg(stripe_payment_intent_id)::TEXT, stripe_payment_intent_id),
    completed_at = CASE
        WHEN sqlc.arg(status)::order_status = 'completed'::order_status AND completed_at IS NULL THEN CURRENT_TIMESTAMP
        ELSE completed_at
    END
WHERE id = sqlc.arg(id);

-- name: ListOrderTicketEmailDetails :many
SELECT o.email, o.user_id, o.ticket_email_sent_at, e.title AS event_title,
       public_venue_name(e.id,e.location_name)::text AS location_name, tt.name AS ticket_type_name, t.validation_hash,
       COALESCE((SELECT c.code FROM ticket_entry_codes c WHERE c.ticket_id=t.id),'')::text AS manual_code,
       t.id AS ticket_id, e.start_time, o.total_amount
FROM orders o
JOIN events e ON e.id = o.event_id
JOIN tickets t ON t.order_id = o.id
JOIN ticket_types tt ON tt.id = t.ticket_type_id
WHERE o.id = $1
  AND ((o.user_id IS NOT NULL AND t.user_id=o.user_id) OR (o.user_id IS NULL AND t.user_id IS NULL))
ORDER BY t.created_at ASC;

-- name: MarkTicketEmailSent :exec
UPDATE orders
SET ticket_email_sent_at = CURRENT_TIMESTAMP
WHERE id = $1 AND ticket_email_sent_at IS NULL;

-- name: AssignGuestOrdersToUser :exec
UPDATE orders o
SET user_id = $1
FROM users u
WHERE u.id = $1
  AND o.user_id IS NULL
  AND o.account_owner_deleted_at IS NULL
  AND o.status = 'completed'
  AND LOWER(o.email) = LOWER(u.email);

-- name: AssignGuestTicketsToUser :exec
UPDATE tickets t
SET user_id = $1
FROM orders o
WHERE t.order_id = o.id
  AND t.user_id IS NULL
  AND o.user_id = $1;

-- name: CreateOrderItem :exec
INSERT INTO order_items (order_id, ticket_type_id, quantity, unit_price_ron)
VALUES ($1, $2, $3, $4);

-- name: GetOrderItems :many
SELECT * FROM order_items
WHERE order_id = $1
ORDER BY created_at ASC;

-- name: ListValidationEvents :many
SELECT e.id, e.title, e.start_time, e.end_time, e.access_starts_at, e.access_ends_at, e.status, public_venue_name(e.id,e.location_name)::text AS location_name,
       COALESCE(e.banner_url, '') AS banner_url,
       (e.organizer_id = $1) AS can_manage
FROM events e
LEFT JOIN event_validation_staff staff
       ON staff.event_id = e.id AND staff.user_id = $1
WHERE (e.organizer_id = $1 OR staff.user_id IS NOT NULL)
  AND e.status = 'published'
  AND e.external_ticket_url IS NULL
  AND e.end_time > NOW()
ORDER BY e.start_time DESC;

-- name: IsValidationStaffForEvent :one
SELECT EXISTS(
    SELECT 1
    FROM event_validation_staff
    WHERE event_id = $1 AND user_id = $2
) AS is_validation_staff;

-- name: ListValidationStaff :many
SELECT u.id, u.username, u.email, staff.created_at,
       coalesce(p.last_seen_at > statement_timestamp() - interval '75 seconds' AND u.is_active, false)::boolean AS online
FROM event_validation_staff staff
JOIN users u ON u.id = staff.user_id
LEFT JOIN studio_staff_presence p ON p.event_id=staff.event_id AND p.user_id=u.id AND p.station='entry'
WHERE staff.event_id = $1
ORDER BY u.username ASC;

-- name: AddValidationStaff :exec
INSERT INTO event_validation_staff (event_id, user_id, added_by)
VALUES ($1, $2, $3)
ON CONFLICT (event_id, user_id) DO NOTHING;

-- name: RemoveValidationStaff :exec
DELETE FROM event_validation_staff
WHERE event_id = $1 AND user_id = $2;

-- name: CreateScannerAccess :one
INSERT INTO event_scanner_access (event_id, created_by, label, token_hash, starts_at, ends_at)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING id, event_id, label, starts_at, ends_at, revoked_at, created_at;

-- name: ListScannerAccess :many
SELECT id, event_id, label, starts_at, ends_at, revoked_at, created_at
FROM event_scanner_access
WHERE event_id = $1
ORDER BY created_at DESC;

-- name: GetScannerAccessByTokenHash :one
SELECT a.id, a.event_id, a.label, e.access_starts_at, e.access_ends_at, GREATEST(a.starts_at,COALESCE(e.access_starts_at - interval '24 hours',e.start_time))::timestamptz AS starts_at,
       LEAST(a.ends_at,e.end_time)::timestamptz AS ends_at, a.revoked_at, e.title AS event_title, public_venue_name(e.id,e.location_name)::text AS location_name,
       (e.status='published' AND e.external_ticket_url IS NULL)::boolean AS eligible
FROM event_scanner_access a
JOIN events e ON e.id = a.event_id
WHERE a.token_hash = $1;

-- name: GetScannerAccessByID :one
SELECT a.id, a.event_id, a.label, e.access_starts_at, e.access_ends_at, GREATEST(a.starts_at,COALESCE(e.access_starts_at - interval '24 hours',e.start_time))::timestamptz AS starts_at,
       LEAST(a.ends_at,e.end_time)::timestamptz AS ends_at, a.revoked_at,
       (e.status='published' AND e.external_ticket_url IS NULL)::boolean AS eligible
FROM event_scanner_access a
JOIN events e ON e.id = a.event_id
WHERE a.id = $1;

-- name: RevokeScannerAccess :exec
UPDATE event_scanner_access
SET revoked_at = CURRENT_TIMESTAMP
WHERE id = $1 AND event_id = $2 AND revoked_at IS NULL;

-- name: CreateTicket :one
INSERT INTO tickets (order_id, ticket_type_id, user_id, validation_hash)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: UpdateTicketTypeForEvent :execrows
UPDATE ticket_types
SET 
    name = $2,
    price_ron = $3,
    capacity = $4,
    start_sales = $5,
    end_sales = $6,
    description = $7,
    session_ids = sqlc.narg(session_ids)::uuid[]
WHERE id = $1
  AND event_id = $8;

-- name: GetTicketByHash :one
SELECT t.*, tt.name as ticket_type_name, e.title as event_title, e.id as event_id, COALESCE(u.username,'') AS holder
FROM tickets t
LEFT JOIN users u ON u.id=t.user_id
JOIN ticket_types tt ON t.ticket_type_id = tt.id
JOIN events e ON tt.event_id = e.id
JOIN orders o ON o.id = t.order_id
WHERE t.validation_hash = $1 AND o.status = 'completed'
  AND e.status IN ('published','scheduled','completed') AND o.stripe_refund_status='none'
  AND o.stripe_amount_refunded_bani=0 AND NOT o.stripe_refund_needs_attention FOR SHARE OF o;

-- name: ValidateTicketOnce :one
WITH validation_context AS MATERIALIZED (
    SELECT set_config('spottr.validation_hash',sqlc.arg(validation_hash)::TEXT,TRUE) AS expected_hash
)
UPDATE tickets
SET is_validated = TRUE,
    validated_at = sqlc.arg(admission_at)::timestamptz,
    validated_by_user_id = $2,
    validated_by_scanner_access_id = $3
FROM validation_context
WHERE tickets.id = $1 AND tickets.is_validated = FALSE
  AND tickets.validation_hash = sqlc.arg(validation_hash)::TEXT
  AND validation_context.expected_hash = tickets.validation_hash
  AND EXISTS (
      SELECT 1 FROM orders o JOIN events e ON e.id=o.event_id
      WHERE o.id = tickets.order_id AND o.status = 'completed'
        AND e.status IN ('published','scheduled','completed') AND e.end_time>sqlc.arg(admission_at)
        AND ticket_session_open(e.id, tickets.ticket_type_id, sqlc.arg(admission_at))
        AND o.stripe_refund_status='none' AND o.stripe_amount_refunded_bani=0
        AND NOT o.stripe_refund_needs_attention
  )
RETURNING validated_at;

-- name: ListOfflineValidationTickets :many
SELECT t.id, t.validation_hash, tt.name AS ticket_type_name
FROM tickets t
JOIN ticket_types tt ON tt.id = t.ticket_type_id
JOIN orders o ON o.id = t.order_id
WHERE tt.event_id = $1
  AND o.status = 'completed' AND o.stripe_refund_status='none' AND o.stripe_amount_refunded_bani=0 AND NOT o.stripe_refund_needs_attention
  AND t.is_validated = FALSE
ORDER BY t.created_at ASC;

-- name: ListOfflineInvitationTickets :many
SELECT i.id, i.validation_hash, COALESCE(tt.name, 'Invitatie') AS ticket_type_name
FROM invitation_tickets i
LEFT JOIN ticket_types tt ON tt.id = i.ticket_type_id
WHERE i.event_id = $1
  AND i.revoked_at IS NULL
  AND i.validated_at IS NULL
ORDER BY i.created_at ASC;

-- name: CreateOfflineValidationSnapshot :one
INSERT INTO offline_validation_snapshots (event_id, created_by_user_id, ticket_count, expires_at, format_version)
VALUES ($1, $2, $3, $4, 2)
RETURNING id, event_id, created_by_user_id, ticket_count, expires_at, created_at;

-- name: GetOfflineValidationSnapshotForSync :one
SELECT id, event_id, created_by_user_id, ticket_count, expires_at, created_at
FROM offline_validation_snapshots
WHERE id = $1 AND event_id = $2 AND created_by_user_id = $3;

-- name: CreateOfflineTicketValidation :one
INSERT INTO offline_ticket_validations (
    client_scan_id, snapshot_id, event_id, validated_by_user_id,
    device_id, validation_hash, scanned_at
)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (client_scan_id) DO NOTHING
RETURNING id;

-- name: GetOfflineTicketValidationByClientScanID :one
SELECT o.client_scan_id, o.result, o.server_validated_at, o.snapshot_id, o.device_id, o.validation_hash, o.scanned_at,
       COALESCE(t.id, i.id, '00000000-0000-0000-0000-000000000000'::uuid) AS ticket_id,
       COALESCE(tt.name, '') AS ticket_type,
       COALESCE(e.title, '') AS event_title
FROM offline_ticket_validations o
LEFT JOIN tickets t ON t.id = o.ticket_id
LEFT JOIN invitation_tickets i ON o.ticket_id IS NULL AND i.event_id=o.event_id AND i.validation_hash=o.validation_hash
LEFT JOIN ticket_types tt ON tt.id = COALESCE(t.ticket_type_id,i.ticket_type_id)
LEFT JOIN events e ON e.id = o.event_id
WHERE o.client_scan_id = $1
  AND o.event_id = $2
  AND o.validated_by_user_id = $3;

-- name: CompleteOfflineTicketValidation :exec
UPDATE offline_ticket_validations
SET ticket_id = $2,
    result = $3,
    synced_at = CURRENT_TIMESTAMP,
    server_validated_at = $4
WHERE id = $1;

-- name: GetUserTickets :many
WITH unit_weights AS (
    SELECT t.id,
           t.order_id,
           COALESCE(oi.unit_amounts_bani[(row_number() OVER (PARTITION BY t.order_id,t.ticket_type_id ORDER BY t.id))::int],
                    COALESCE(oi.unit_price_ron, tt.price_ron)::bigint * 100) AS weight
    FROM tickets t
    JOIN ticket_types tt ON tt.id = t.ticket_type_id
    LEFT JOIN order_items oi ON oi.order_id = t.order_id AND oi.ticket_type_id = t.ticket_type_id
    WHERE t.order_id IN (SELECT own.order_id FROM tickets own WHERE own.user_id = $1)
), amounts AS (
    SELECT id,weight,
           SUM(weight) OVER (PARTITION BY order_id) AS weight_total,
           SUM(weight) OVER (PARTITION BY order_id ORDER BY id) AS weight_end
    FROM unit_weights
)
SELECT t.*, tt.name AS ticket_type_name, tt.session_ids, e.access_starts_at, e.access_ends_at, COALESCE(e.banner_url,'') AS banner_url,
       (e.status NOT IN ('published','scheduled') OR o.stripe_refund_status<>'none'
        OR (tt.session_ids IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM event_night_sessions(e) s WHERE s.session_id=ANY(tt.session_ids)
          AND LEAST(s.end_time,s.last_entry_at)>CURRENT_TIMESTAMP))
        OR o.stripe_amount_refunded_bani>0 OR o.stripe_refund_needs_attention OR EXISTS(
          SELECT 1 FROM order_refund_operations rf WHERE rf.order_id=o.id AND rf.fee_state<>'customer_failed'
        ))::boolean AS admission_blocked,
       ticket_transfer_deadline(e.id, tt.id)::timestamptz AS transfer_deadline, e.id AS event_id, e.title AS event_title,
       CASE WHEN NOT t.is_validated AND e.status IN ('published','scheduled') AND e.end_time > now()
         AND o.stripe_refund_status='none' AND o.stripe_amount_refunded_bani=0 AND NOT o.stripe_refund_needs_attention
         THEN COALESCE(c.code, '') ELSE '' END::text AS manual_code,
       public_venue_name(e.id,e.location_name)::text AS location_name, COALESCE((SELECT min(s.start_time) FROM event_night_sessions(e) s WHERE s.session_id=ANY(tt.session_ids)),e.start_time)::timestamptz AS start_time,
       COALESCE((SELECT max(s.end_time) FROM event_night_sessions(e) s WHERE s.session_id=ANY(tt.session_ids)),e.end_time)::timestamptz AS end_time,
       COALESCE(oi.unit_price_ron, tt.price_ron) AS unit_price_ron,
       COALESCE(op.company_name, '') AS organizer_company_name,
       COALESCE(op.cui, '') AS organizer_cui,
       COALESCE(op.fiscal_address, '') AS organizer_fiscal_address,
       o.ticket_vat_percentage,
       COALESCE(FLOOR(o.total_amount::NUMERIC * 100 * a.weight_end / NULLIF(a.weight_total, 0))
        - FLOOR(o.total_amount::NUMERIC * 100 * (a.weight_end - a.weight) / NULLIF(a.weight_total, 0)), 0)::BIGINT AS ticket_price_bani,
       COALESCE(FLOOR(o.customer_ticketing_fee_bani::NUMERIC * a.weight_end / NULLIF(a.weight_total, 0))
        - FLOOR(o.customer_ticketing_fee_bani::NUMERIC * (a.weight_end - a.weight) / NULLIF(a.weight_total, 0)), 0)::BIGINT AS ticket_fee_bani
FROM tickets t
JOIN ticket_types tt ON t.ticket_type_id = tt.id
JOIN events e ON tt.event_id = e.id
JOIN orders o ON o.id = t.order_id
JOIN amounts a ON a.id = t.id
LEFT JOIN ticket_entry_codes c ON c.ticket_id = t.id
LEFT JOIN order_items oi ON oi.order_id = t.order_id AND oi.ticket_type_id = t.ticket_type_id
LEFT JOIN organizer_profiles op ON op.user_id = e.organizer_id
WHERE t.user_id = $1 AND o.status = 'completed'
ORDER BY t.created_at DESC;

-- name: ListUserOrders :many
SELECT o.id, o.status, o.total_amount,
       CASE WHEN reschedule.requested_at IS NOT NULL THEN 'requested'
            WHEN reschedule.order_id IS NOT NULL THEN 'available' ELSE '' END::text AS reschedule_refund,
       attempt.attempted_at AS payment_attempted_at,
       ((o.total_amount::BIGINT * 100) + o.customer_ticketing_fee_bani)::BIGINT AS paid_total_bani,
       o.stripe_amount_refunded_bani AS refunded_amount_bani,
       o.stripe_refund_status,
       o.created_at, o.stripe_payment_intent_id, o.invoice_requested,
       e.id AS event_id, e.title AS event_title, public_venue_name(e.id,e.location_name)::text AS location_name, e.start_time,
       invoice.status AS invoice_status,
       invoice.external_series AS invoice_series,
       invoice.external_number AS invoice_number,
       invoice.document_url AS invoice_document_url,
       invoice.issued_at AS invoice_issued_at,
       invoice_refund.status AS refund_invoice_status,
       invoice_refund.external_series AS refund_invoice_series,
       invoice_refund.external_number AS refund_invoice_number,
       invoice_refund.document_url AS refund_invoice_document_url,
       invoice_refund.issued_at AS refund_invoice_issued_at
FROM orders o
JOIN events e ON e.id = o.event_id
LEFT JOIN billing_invoices invoice ON invoice.order_id = o.id
LEFT JOIN billing_invoice_refunds invoice_refund ON invoice_refund.order_id = o.id
LEFT JOIN checkout_payment_attempts attempt ON attempt.order_id = o.id
LEFT JOIN available_reschedule_refunds reschedule ON reschedule.order_id = o.id
WHERE o.user_id = $1
  AND (attempt.order_id IS NOT NULL OR o.status IN ('completed', 'refunded'))
ORDER BY o.created_at DESC;

-- name: GetInvitationForValidation :one
SELECT i.id, i.label, COALESCE(tt.name, '') AS ticket_type,
       i.validated_at, i.revoked_at, i.ticket_type_id, i.validated_by_scanner_access_id, e.status AS event_status,e.end_time, e.title AS event_title
FROM invitation_tickets i
JOIN events e ON e.id=i.event_id
LEFT JOIN ticket_types tt ON tt.id = i.ticket_type_id AND tt.event_id = i.event_id
WHERE i.event_id = $1 AND i.validation_hash = $2;

-- name: MarkInvitationValidated :one
UPDATE invitation_tickets
SET validated_at = sqlc.arg(admission_at)::timestamptz, validated_by_user_id = sqlc.narg(validated_by_user_id),
    validated_by_scanner_access_id = sqlc.narg(validated_by_scanner_access_id)
WHERE invitation_tickets.id = $1 AND validated_at IS NULL AND revoked_at IS NULL
  AND EXISTS(SELECT 1 FROM events e WHERE e.id=invitation_tickets.event_id AND e.status IN ('published','scheduled','completed') AND e.end_time>sqlc.arg(admission_at)
    AND ticket_session_open(e.id, invitation_tickets.ticket_type_id, sqlc.arg(admission_at)))
RETURNING invitation_tickets.validated_at;

-- name: GetInvitationTicketType :one
SELECT name
FROM ticket_types
WHERE id = $1 AND event_id = $2;

-- name: CreateInvitationTicket :one
INSERT INTO invitation_tickets (
    event_id, ticket_type_id, created_by, label, validation_hash, batch_id, batch_index
)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING id, created_at;

-- name: ListInvitationsForEvent :many
SELECT i.id, i.label, i.validation_hash, COALESCE(tt.name, '') AS ticket_type,
       i.validated_at, i.revoked_at, i.created_at, i.batch_id, i.batch_index
FROM invitation_tickets i
LEFT JOIN ticket_types tt ON tt.id = i.ticket_type_id
WHERE i.event_id = $1
ORDER BY i.created_at DESC, i.batch_index ASC;

-- name: RevokeInvitationTicket :execrows
UPDATE invitation_tickets
SET revoked_at = CURRENT_TIMESTAMP
WHERE id = $1 AND event_id = $2 AND revoked_at IS NULL AND validated_at IS NULL;

-- name: DeleteRevokedInvitationTicket :execrows
DELETE FROM invitation_tickets
WHERE id = $1 AND event_id = $2 AND revoked_at IS NOT NULL;

-- name: ListUserAssignedTicketRecipients :many
SELECT a.ticket_id::text AS ticket_id, a.recipient_id::text AS recipient_id
FROM outing_ticket_recipients a
JOIN tickets t ON t.id=a.ticket_id
JOIN ticket_transfers x ON x.ticket_id=a.ticket_id AND x.recipient_id=a.recipient_id
WHERE t.user_id=$1 AND a.recipient_id<>$1 AND NOT t.offline_credential_exposed
  AND NOT t.is_validated AND ticket_transfer_deadline(a.event_id,t.ticket_type_id)>CURRENT_TIMESTAMP
  AND x.status='pending' AND x.expires_at>CURRENT_TIMESTAMP;

-- name: ListUserOrderTicketRecipients :many
SELECT a.order_id::text AS order_id, COALESCE(a.ticket_id::text,'')::text AS ticket_id, a.recipient_name,
  CASE WHEN a.recipient_id=$1 THEN 'self'
    WHEN x.status='pending' AND (x.expires_at<=CURRENT_TIMESTAMP OR t.offline_credential_exposed OR t.is_validated
      OR ticket_transfer_deadline(a.event_id,t.ticket_type_id)<=CURRENT_TIMESTAMP) THEN 'expired'
    ELSE COALESCE(x.status,'processing') END::text AS status
FROM outing_ticket_recipients a JOIN orders o ON o.id=a.order_id
LEFT JOIN tickets t ON t.id=a.ticket_id
LEFT JOIN LATERAL (SELECT status,expires_at FROM ticket_transfers
  WHERE ticket_id=a.ticket_id AND recipient_id=a.recipient_id ORDER BY created_at DESC LIMIT 1) x ON TRUE
WHERE o.user_id=$1 ORDER BY a.order_id,a.ordinal;

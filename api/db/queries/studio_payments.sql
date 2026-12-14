-- name: SearchStudioPayments :one
-- A page has a deterministic boundary even when multiple orders have the same timestamp.
-- Expand line items only for returned rows. The exact count is needed only on the first read.
WITH actor AS MATERIALIZED (
    SELECT id FROM users
    WHERE id=sqlc.arg(actor_id)::uuid AND is_active AND role IN ('organizer','admin')
), owned AS MATERIALIZED (
    SELECT e.id, e.title, sqlc.arg(term)::text='' OR strpos(
        regexp_replace(translate(lower(e.title),'ăâîșşțţ','aaisstt'),'[[:space:]]+','','g'),sqlc.arg(term)::text)>0 AS matched
    FROM events e JOIN actor a ON e.organizer_id=a.id
    WHERE sqlc.narg(event_id)::uuid IS NULL OR e.id=sqlc.narg(event_id)
), payments AS NOT MATERIALIZED (
    SELECT o.id, o.event_id, coalesce(o.completed_at,o.created_at) AS paid_at,
           coalesce(rs.requested_at,o.stripe_refund_updated_at,r.updated_at,o.completed_at,o.created_at) AS changed_at,
           CASE WHEN sqlc.arg(review_dates)::boolean THEN coalesce(rs.requested_at,o.stripe_refund_updated_at,r.updated_at,o.created_at)
                ELSE coalesce(o.completed_at,o.created_at) END AS sort_time,
           CASE WHEN rs.requested_at IS NOT NULL THEN 'review'
             WHEN o.stripe_refund_needs_attention THEN
               CASE WHEN r.status IN ('pending','processing','stripe_pending') THEN 'processing' ELSE 'review' END
             WHEN o.status='refunded' THEN 'refunded'
             WHEN o.stripe_amount_refunded_bani>0 THEN 'partial' ELSE 'paid' END AS payment_state,
           o.total_amount::bigint*100+o.customer_ticketing_fee_bani AS amount_bani,
           o.platform_fee_bani, o.stripe_amount_refunded_bani, o.stripe_refund_status, o.stripe_livemode,
           CASE WHEN rs.requested_at IS NOT NULL THEN 'requested'
                WHEN o.stripe_refund_needs_attention THEN coalesce(r.status,'needs_review') END AS operation_status,
           CASE WHEN o.stripe_refund_needs_attention OR rs.requested_at IS NOT NULL THEN o.email END AS buyer_email,
           CASE WHEN o.stripe_refund_needs_attention THEN r.error_message END AS issue
    FROM orders o
    LEFT JOIN order_refund_operations r ON r.order_id=o.id
    LEFT JOIN available_reschedule_refunds rs ON rs.order_id=o.id AND rs.requested_at IS NOT NULL
    WHERE ((o.status IN ('completed','refunded') AND (o.total_amount>0 OR o.customer_ticketing_fee_bani>0))
            OR o.stripe_refund_needs_attention IS TRUE)
      AND (NOT sqlc.arg(review_dates)::boolean OR o.stripe_refund_needs_attention IS TRUE OR rs.requested_at IS NOT NULL)
), matching AS NOT MATERIALIZED (
    SELECT p.* FROM payments p
    WHERE (sqlc.arg(state)::text IN ('','attention') OR p.payment_state=sqlc.arg(state))
      AND (sqlc.narg(from_time)::timestamptz IS NULL OR p.sort_time>=sqlc.narg(from_time))
      AND (sqlc.narg(until_time)::timestamptz IS NULL OR p.sort_time<sqlc.narg(until_time))
), page AS (
    -- Bound each index scan before merging events. Even a deep page does not
    -- require sorting the organizer's full history.
    SELECT e.title, slice.* FROM owned e CROSS JOIN LATERAL (
        SELECT m.* FROM matching m
        WHERE m.event_id=e.id AND (e.matched OR starts_with(m.id::text,sqlc.arg(term)::text))
          AND (sqlc.narg(before_time)::timestamptz IS NULL OR
              (m.sort_time,m.id)<(sqlc.narg(before_time),sqlc.narg(before_id)::uuid))
        ORDER BY m.sort_time DESC,m.id DESC LIMIT sqlc.arg(page_size)::int
    ) slice
    ORDER BY slice.sort_time DESC,slice.id DESC
    LIMIT sqlc.arg(page_size)::int
)
SELECT CASE WHEN sqlc.narg(before_time)::timestamptz IS NULL THEN
       (SELECT count(*) FROM owned e JOIN matching m ON m.event_id=e.id
        WHERE e.matched OR starts_with(m.id::text,sqlc.arg(term)::text)) ELSE 0 END::bigint AS total,
       (SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'orderId', p.id, 'eventId', p.event_id, 'eventTitle', p.title, 'purchasedAt', p.paid_at,
            'updatedAt', CASE WHEN sqlc.arg(review_dates)::boolean THEN p.sort_time ELSE p.changed_at END,
            'ticketCount', coalesce((SELECT sum(i.quantity) FROM order_items i WHERE i.order_id=p.id),0),
            'customerTotalBani', p.amount_bani, 'refundedAmountBani',p.stripe_amount_refunded_bani,
            'platformFeeBani',p.platform_fee_bani, 'status',p.payment_state,
            'stripeRefundStatus',p.stripe_refund_status,'stripeLivemode',p.stripe_livemode,
            'operationStatus',p.operation_status,
            'buyerEmail',p.buyer_email, 'errorMessage',p.issue
        )) ORDER BY p.sort_time DESC,p.id DESC),'[]'::jsonb) FROM page p)::jsonb AS items
FROM actor;

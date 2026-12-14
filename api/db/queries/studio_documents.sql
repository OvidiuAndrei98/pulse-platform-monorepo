-- name: SearchStudioDocuments :one
-- Exact counts, provider options and cursor page share one snapshot.
-- Limit access at each source, before searching, counting or paginating.
WITH actor AS MATERIALIZED (
    SELECT id FROM users
    WHERE id=sqlc.arg(actor_id)::uuid AND is_active AND role IN ('organizer','admin')
), buyer AS (
    SELECT i.id, i.order_id, i.organizer_id, i.provider, i.status,
           i.external_series, i.external_number, i.document_url, i.created_at, i.issued_at,
           e.id AS event_id, e.title AS event_title,
           o.total_amount::bigint * 100 + o.customer_ticketing_fee_bani AS amount_bani,
           CASE WHEN o.buyer_refund_policy IS NOT NULL AND o.stripe_amount_refunded_bani > 0
                THEN o.stripe_amount_refunded_bani END AS refunded_bani
    FROM actor a JOIN billing_invoices i ON i.organizer_id=a.id
    JOIN orders o ON o.id=i.order_id JOIN events e ON e.id=o.event_id AND e.organizer_id=a.id
    WHERE sqlc.arg(collection)::text IN ('','buyer')
), documents AS (
    SELECT i.id, 'buyer'::text AS collection, 'invoice'::text AS kind, i.provider, i.status,
           i.created_at, i.issued_at, i.external_series AS series, i.external_number AS number, i.document_url,
           i.amount_bani, i.order_id, i.event_id, i.event_title, i.id AS invoice_id,
           NULL::text AS original_series, NULL::text AS original_number, NULL::text AS original_url,
           NULL::uuid AS campaign_id, NULL::text AS campaign_plan, NULL::date AS period_start,
           NULL::date AS period_end, NULL::integer AS transaction_count
    FROM buyer i
    UNION ALL
    SELECT r.id, 'buyer', 'credit_note', r.provider, r.status, r.created_at, r.issued_at,
           r.external_series, r.external_number, r.document_url,
           -coalesce(src.credited_bani, i.refunded_bani, i.amount_bani), i.order_id, i.event_id, i.event_title,
           i.id, i.external_series, i.external_number, i.document_url, NULL, NULL, NULL, NULL, NULL
    FROM buyer i JOIN billing_invoice_refunds r
        ON r.billing_invoice_id=i.id AND r.order_id=i.order_id AND r.organizer_id=i.organizer_id
    LEFT JOIN billing_invoice_credit_sources src ON src.invoice_id=i.id
    UNION ALL
    SELECT c.id, 'commission', 'invoice', c.provider, c.status, c.created_at, c.issued_at,
           c.external_series, c.external_number, c.document_url, c.total_fee_bani, NULL, NULL, NULL,
           NULL, NULL, NULL, NULL, NULL, NULL, c.period_start, c.period_end, c.transaction_count
    FROM actor a JOIN platform_commission_invoices c ON c.organizer_id=a.id
    WHERE sqlc.arg(collection)::text IN ('','commission')
    UNION ALL
    -- Fiscal snapshots remain available when a promotion has ended.
    SELECT p.id, 'promotion', 'invoice', p.provider, p.status, p.created_at, p.issued_at,
           p.external_series, p.external_number, p.document_url, p.amount_bani, NULL, p.event_id, p.event_title,
           NULL, NULL, NULL, NULL, p.campaign_id, p.plan::text, NULL, NULL, NULL
    FROM actor a JOIN promotion_invoices p ON p.organizer_id=a.id
    WHERE sqlc.arg(collection)::text IN ('','promotion')
), matching AS MATERIALIZED (
    SELECT d.*, coalesce(d.issued_at,d.created_at) AS sort_time
    FROM documents d
    WHERE (sqlc.arg(kind)::text='' OR d.kind=sqlc.arg(kind)::text)
      AND (sqlc.arg(provider)::text='' OR d.provider=sqlc.arg(provider)::text)
      AND (sqlc.narg(event_id)::uuid IS NULL OR d.event_id=sqlc.narg(event_id)::uuid)
      AND (sqlc.arg(state)::text='' OR sqlc.arg(state)::text=CASE
        WHEN d.status='issued' THEN 'issued'
        WHEN d.status IN ('failed','needs_review') THEN 'needs_review'
        ELSE 'pending' END)
      AND (sqlc.narg(from_time)::timestamptz IS NULL OR
           CASE WHEN d.status='issued' THEN d.issued_at ELSE d.created_at END >= sqlc.narg(from_time))
      AND (sqlc.narg(until_time)::timestamptz IS NULL OR
           CASE WHEN d.status='issued' THEN d.issued_at ELSE d.created_at END < sqlc.narg(until_time))
      AND (sqlc.arg(term)::text='' OR strpos(
          regexp_replace(translate(lower(concat_ws('|',
              concat(d.series,d.number), d.order_id, d.event_title, d.campaign_id, d.campaign_plan,
              to_char(d.period_start,'YYYY-MM'), to_char(d.period_start,'MM/YYYY'),
              to_char(d.period_start,'FMMonth YYYY'),
              (ARRAY['ianuarie','februarie','martie','aprilie','mai','iunie','iulie','august','septembrie',
                     'octombrie','noiembrie','decembrie'])[extract(month FROM d.period_start)::int]
                     || to_char(d.period_start,'YYYY')
          )), 'ăâîșşțţ','aaisstt'),'[[:space:]]+','','g'), sqlc.arg(term)::text)>0)
), page AS (
    SELECT m.* FROM matching m
    WHERE sqlc.narg(before_time)::timestamptz IS NULL OR
          (m.sort_time,m.id,m.collection,m.kind) <
          (sqlc.narg(before_time),sqlc.narg(before_id)::uuid,sqlc.arg(before_collection)::text,sqlc.arg(before_kind)::text)
    ORDER BY m.sort_time DESC,m.id DESC,m.collection DESC,m.kind DESC
    LIMIT sqlc.arg(page_size)::int
)
SELECT (SELECT count(*) FROM documents)::bigint AS unfiltered_total,
       (SELECT count(*) FROM matching)::bigint AS total,
       ARRAY(SELECT DISTINCT provider::text FROM documents ORDER BY 1)::text[] AS providers,
       (SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'id', p.id, 'collection', p.collection, 'kind', p.kind, 'provider', p.provider, 'status', p.status,
            'createdAt', p.created_at, 'issuedAt', p.issued_at, 'series', p.series, 'number', p.number,
            'documentUrl', p.document_url, 'amountBani', p.amount_bani, 'orderId', p.order_id,
            'eventId', p.event_id, 'eventTitle', p.event_title, 'invoiceId', p.invoice_id,
            'originalSeries', p.original_series, 'originalNumber', p.original_number, 'originalDocumentUrl', p.original_url,
            'campaignId', p.campaign_id, 'campaignPlan', p.campaign_plan, 'periodStart', p.period_start,
            'periodEnd', p.period_end, 'transactionCount', p.transaction_count,
            'canRetry', p.collection='buyer' AND p.status IN ('failed','needs_review') AND
                CASE WHEN p.kind='credit_note' THEN EXISTS (
                    SELECT FROM billing_invoice_refund_candidates c
                    WHERE c.invoice_id=p.invoice_id AND c.kind IN ('tickets','full')
                ) ELSE NOT EXISTS (
                    SELECT 1 FROM invoice_service_usage u
                    WHERE u.invoice_id=p.invoice_id AND u.state IN ('dispatching','needs_review','issued')
                ) END
        )) ORDER BY p.sort_time DESC,p.id DESC,p.collection DESC,p.kind DESC),'[]'::jsonb) FROM page p)::jsonb AS items
FROM actor;

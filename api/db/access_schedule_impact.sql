-- Read-only preflight, valid before or after 20261228100000. No links or
-- personal information. Review these editions before opting in to show-time
-- defaults. Legacy tickets without a session currently have no opening bound.
WITH legacy AS (
  SELECT e.id, e.start_time, e.end_time, e.status
  FROM events e
  WHERE e.end_time>now() AND e.status IN ('draft','scheduled','published')
    AND to_jsonb(e)->>'access_starts_at' IS NULL
)
SELECT e.id AS event_id, e.status, e.start_time, e.end_time,
  e.start_time <= now() AS already_underway,
  (SELECT count(*) FROM tickets t JOIN ticket_types tt ON tt.id=t.ticket_type_id
     JOIN orders o ON o.id=t.order_id
     WHERE tt.event_id=e.id AND tt.session_ids IS NULL AND NOT t.is_validated
       AND o.status='completed' AND o.stripe_refund_status<>'succeeded') AS unassigned_tickets,
  (SELECT count(*) FROM invitation_tickets i LEFT JOIN ticket_types tt ON tt.id=i.ticket_type_id
     WHERE i.event_id=e.id AND tt.session_ids IS NULL AND i.revoked_at IS NULL
       AND i.validated_at IS NULL) AS unassigned_invitations,
  (SELECT count(*) FROM event_scanner_access a WHERE a.event_id=e.id AND a.revoked_at IS NULL
       AND a.starts_at<e.start_time AND a.ends_at>now()) AS grants_before_show,
  (SELECT count(*) FROM offline_validation_snapshots s WHERE s.event_id=e.id AND s.expires_at>now()) AS prepared_lists
FROM legacy e ORDER BY e.start_time,e.id;

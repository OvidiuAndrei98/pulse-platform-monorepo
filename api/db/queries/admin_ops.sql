-- name: ListAdminMembers :many
SELECT u.id, u.username, COALESCE(a.role,'unassigned')::text AS membership,
       COALESCE(a.revision,0)::int AS revision
FROM users u LEFT JOIN admin_members a ON a.user_id=u.id
WHERE u.role='admin' AND u.is_active ORDER BY u.id LIMIT 51 OFFSET sqlc.arg(skip_rows);

-- name: RevokeAdminAccess :exec
DELETE FROM admin_sessions WHERE user_id = $1;

-- name: ListAdminAudit :many
SELECT id, actor, operation, object_id, result, change_summary, reason, created_at
FROM admin_audit ORDER BY created_at DESC,id LIMIT 51 OFFSET sqlc.arg(skip_rows);

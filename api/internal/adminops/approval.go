package adminops

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	db "pulse-api/db/generated"
)

var PendingApproval = errors.New("second approval required")

// Run the existing cancellation query only after locking the request and its paid orders.
// A first vote is committed independently, without changing payment or event state.
func Approve(ctx context.Context, pool interface {
	Begin(context.Context) (pgx.Tx, error)
}, p db.ApproveEventCancellationParams) error {
	pending := false
	err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		var event string
		if err := tx.QueryRow(ctx, "select event_id::text from event_cancellation_requests where id=$1 and status='pending' for update", p.ID).Scan(&event); err != nil {
			return err
		}
		var count int
		var snapshot string
		if err := tx.QueryRow(ctx, `select count(*),coalesce(md5(string_agg(concat_ws('/',id,total_amount,customer_ticketing_fee_bani,stripe_amount_refunded_bani,stripe_livemode),',' order by id)),'') from (select * from orders where event_id=$1 and (status='completed' or (status='refunded' and processing_model='express_v1')) and (total_amount>0 or customer_ticketing_fee_bani>0) and stripe_livemode=$2 and (stripe_livemode or processing_model='express_v1') order by id for update) o`, event, p.IsLive).Scan(&count, &snapshot); err != nil {
			return err
		}
		var valid bool
		if err := tx.QueryRow(ctx, `select true from admin_members m join users u on u.id=m.user_id where m.user_id=$1 and u.role='admin' and u.is_active and m.role in ('owner','finance') for share of m,u`, p.ReviewedBy).Scan(&valid); err != nil || !valid {
			return forbidden
		}
		if count > 1 {
			var second bool
			err := tx.QueryRow(ctx, `select exists(select 1 from admin_cancel_votes v join users u on u.id=v.actor join admin_members m on m.user_id=v.actor where request_id=$1 and actor<>$2 and policy=$3 and snapshot=$4 and expires_at>now() and u.is_active and u.role='admin' and m.role in ('owner','finance') for share of m,u,v)`, p.ID, p.ReviewedBy, p.FeePolicy, snapshot).Scan(&second)
			if err != nil {
				return err
			}
			if !second {
				pending = true
				_, err = tx.Exec(ctx, `insert into admin_cancel_votes(request_id,actor,policy,snapshot,expires_at)values($1,$2,$3,$4,now()+interval '20 minutes')
 on conflict(request_id) do update set actor=excluded.actor,policy=excluded.policy,snapshot=excluded.snapshot,expires_at=excluded.expires_at`, p.ID, p.ReviewedBy, p.FeePolicy, snapshot)
				return err
			}
		}
		_, err := db.New(tx).ApproveEventCancellation(ctx, p)
		return err
	})
	if err == nil && pending {
		return PendingApproval
	}
	return err
}

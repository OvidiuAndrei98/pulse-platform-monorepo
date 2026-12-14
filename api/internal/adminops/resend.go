package adminops

import (
	"context"
	"github.com/jackc/pgx/v5"
	"time"
)

const canResend = `o.status='completed' and u.is_active and lower(o.email)=lower(u.email) and o.ticket_email_sent_at is not null
 and o.stripe_refund_status='none' and o.stripe_amount_refunded_bani=0 and not o.stripe_refund_needs_attention
 and e.end_time>now() and e.status='published' and (o.stripe_livemode=$2 or o.total_amount=0)
 and exists(select 1 from tickets t where t.order_id=o.id and t.user_id=u.id)
 and not exists(select 1 from tickets t where t.order_id=o.id and (t.user_id is distinct from u.id or t.is_validated))`

func (h *Handler) resend(ctx context.Context, tx pgx.Tx, a Actor, t Transition) (string, error) {
	if !a.can("resend") || h.SendTickets == nil || h.Env == "unknown" {
		return "", forbidden
	}
	var id string
	if err := tx.QueryRow(ctx, `select o.id::text from orders o join users u on u.id=o.user_id join events e on e.id=o.event_id where o.id=$1 and `+canResend+` for update of o`, t.ID, h.Env == "live").Scan(&id); err != nil {
		return "", err
	}
	tag, err := tx.Exec(ctx, `insert into admin_resends(actor,order_id) select $1,$2 where not exists(select 1 from admin_resends where order_id=$2 and created_at>=now()-interval '30 minutes') and (select count(*) from admin_resends where actor=$1 and created_at>=now()-interval '1 hour')<10 on conflict do nothing`, a.ID, id)
	if err != nil {
		return "", err
	}
	if tag.RowsAffected() != 1 {
		return "", conflict
	}
	return "queued", nil
}
func (h *Handler) sendOne(ctx context.Context) {
	if h.SendTickets == nil {
		return
	}
	_, err := h.Pool.Exec(ctx, `update admin_resends set state='uncertain' where state='sending' and updated_at<now()-interval '5 minutes'`)
	if err != nil {
		return
	}
	var id, actor, order string
	err = h.Pool.QueryRow(ctx, `update admin_resends set state='sending',updated_at=now() where id=(select id from admin_resends where state='queued' order by created_at limit 1 for update skip locked) returning id::text,actor::text,order_id::text`).Scan(&id, &actor, &order)
	if err != nil {
		return
	}
	state := "skipped"
	err = pgx.BeginFunc(ctx, h.Pool, func(tx pgx.Tx) error {
		var allowed bool
		err := tx.QueryRow(ctx, `select true from orders o join users u on u.id=o.user_id join events e on e.id=o.event_id join admin_members m on m.user_id=$3 join users admin on admin.id=m.user_id where o.id=$1 and admin.is_active and admin.role='admin' and m.role in ('owner','support') and `+canResend+` for share of o,u,m,admin`, order, h.Env == "live", actor).Scan(&allowed)
		if err != nil || !allowed || len(h.secret(actor)) == 0 {
			return err
		}
		if _, err = tx.Exec(ctx, `select 1 from tickets where order_id=$1 for share`, order); err != nil {
			return err
		}
		state = "uncertain"
		if err = h.SendTickets(ctx, tx, order); err == nil {
			state = "accepted"
		}
		return err
	})
	if err != nil && state == "accepted" {
		state = "uncertain"
	}
	finish, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	h.Pool.Exec(finish, "update admin_resends set state=$2,updated_at=now() where id=$1", id, state)
}

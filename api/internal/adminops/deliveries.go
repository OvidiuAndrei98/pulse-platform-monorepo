package adminops

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"pulse-api/internal/email"
	"time"
)

type Mail func(context.Context, string, string) error

const eligibleRole = `(m.role in ('owner','finance') or (m.role in ('technical','support','moderator') and c.rule not in ('payment','refund')))`

func (h *Handler) route(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, `insert into admin_deliveries(case_id,generation,severity,recipient,channel,state)
 select c.id,c.generation,c.severity,r.user_id,s.channel,case when s.channel='inbox' then 'sent' else 'ready' end
 from admin_cases c cross join admin_recipients r join admin_members m on m.user_id=r.user_id join users u on u.id=m.user_id
 cross join (values('inbox'),('email')) s(channel)
 where c.environment=$1 and c.state='open' and c.cleared_at is null and u.role='admin' and u.is_active and `+eligibleRole+`
 and ((s.channel='inbox' and r.inbox) or (s.channel='email' and r.email and $2 and c.severity<>'warning' and (
  c.severity='critical' or not (case when r.quiet_from<=r.quiet_to then extract(hour from now() at time zone 'Europe/Bucharest')>=r.quiet_from and extract(hour from now() at time zone 'Europe/Bucharest')<r.quiet_to else extract(hour from now() at time zone 'Europe/Bucharest')>=r.quiet_from or extract(hour from now() at time zone 'Europe/Bucharest')<r.quiet_to end))
 and (not r.backup or (c.severity='critical' and (c.raised_at<=now()-interval '5 minutes' or exists(select 1 from admin_deliveries b where b.case_id=c.id and b.generation=c.generation and b.state in ('failed','uncertain')))))))
 on conflict do nothing`, h.Env, h.Mail != nil)
	return err
}
func (h *Handler) dispatch(ctx context.Context) {
	if h.Mail == nil {
		return
	}
	// Missing provider confirmation after a crash is ambiguous. Never automatically repeat it.
	_, err := h.Pool.Exec(ctx, `update admin_deliveries d set state='uncertain',updated_at=now() from admin_cases c where c.id=d.case_id and c.environment=$1 and d.state='sending' and d.updated_at<now()-interval '10 minutes'`, h.Env)
	if err != nil {
		return
	}
	for n := 0; n < 10; n++ {
		var id, recipient, ref string
		var attempts int
		err = h.Pool.QueryRow(ctx, `with candidate as (select d.id from admin_deliveries d join admin_cases c on c.id=d.case_id where d.channel='email' and d.state='ready' and d.due_at<=now() and c.environment=$1 order by d.due_at limit 1 for update of d skip locked)
 update admin_deliveries d set state='sending',attempts=attempts+1,updated_at=now() from candidate where d.id=candidate.id returning d.id::text,d.recipient::text,d.case_id::text,d.attempts`, h.Env).Scan(&id, &recipient, &ref, &attempts)
		if err != nil {
			return
		}
		var address string
		state := "skipped"
		err = h.Pool.QueryRow(ctx, `select u.email from admin_deliveries d join admin_cases c on c.id=d.case_id and c.generation=d.generation join admin_members m on m.user_id=d.recipient join users u on u.id=m.user_id join admin_recipients r on r.user_id=m.user_id where d.id=$1 and c.state='open' and c.cleared_at is null and c.environment=$2 and r.email and u.role='admin' and u.is_active and `+eligibleRole, id, h.Env).Scan(&address)
		if err == nil && len(h.secret(recipient)) > 0 {
			state = "sent"
			if err = h.Mail(ctx, address, "/admin/alerts?id="+ref); err != nil {
				state = "ready"
				if attempts >= 3 {
					state = "failed"
				}
				if ctx.Err() != nil || errors.Is(err, email.ErrDeliveryUncertain) {
					state = "uncertain"
				}
			}
		} else if err != nil && err != pgx.ErrNoRows {
			state = "failed"
		}
		finish, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		_, err = h.Pool.Exec(finish, `update admin_deliveries set state=$2,due_at=now()+attempts*interval '1 minute',updated_at=now() where id=$1 and state='sending'`, id, state)
		cancel()
		if err != nil {
			return
		}
	}
}

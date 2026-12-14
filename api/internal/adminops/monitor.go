package adminops

import (
	"context"
	"fmt"
	"github.com/jackc/pgx/v5"
	"log"
	"os"
	"time"
)

type signal struct {
	Rule, ID, Level, Key, Evidence string
	Impact                         int
}
type thresholds struct{ Grace, Base, Percent, Gate, Storage int }

func (h *Handler) Start(ctx context.Context) {
	if h.Env == "unknown" || os.Getenv("SPOTTR_ADMIN_OBSERVE") != "true" {
		return
	}
	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for ctx.Err() == nil {
			loop, cancel := context.WithTimeout(ctx, 22*time.Second)
			if h.tick(loop) == nil {
				h.sendOne(loop)
				h.dispatch(loop)
				if h.daily(loop, time.Now()) == nil {
					h.sendEdition(loop)
				} else {
					log.Print("admin daily report cycle failed")
				}
			} else {
				log.Print("admin monitoring cycle failed")
			}
			cancel()
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
}
func (h *Handler) tick(ctx context.Context) error {
	return pgx.BeginFunc(ctx, h.Pool, func(tx pgx.Tx) error {
		var got bool
		if err := tx.QueryRow(ctx, "select pg_try_advisory_xact_lock(71623070)").Scan(&got); err != nil || !got {
			return err
		}
		var lim thresholds
		var cursor string
		if err := tx.QueryRow(ctx, `select grace_seconds,invitation_base,invitation_percent,refusal_limit,wardrobe_percent,coalesce(cursor_id::text,'') from admin_monitor where environment=$1 for update`, h.Env).Scan(&lim.Grace, &lim.Base, &lim.Percent, &lim.Gate, &lim.Storage, &cursor); err != nil {
			return err
		}
		// A small forward sweep guarantees recovery. Give recent completions priority separately.
		rows, err := tx.Query(ctx, `with sweep as (select id from events where id>coalesce(nullif($1,'')::uuid,'00000000-0000-0000-0000-000000000000') order by id limit 32),
 recent as (select event_id id from orders where completed_at>=now()-interval '10 minutes' or stripe_refund_updated_at>=now()-interval '10 minutes' order by greatest(completed_at,stripe_refund_updated_at) desc limit 64),
 overdue as (select event_id id from admin_cases where cleared_at is null and environment=$2 order by seen_at limit 12)
 select id::text,bool_or(background) from (select id,true background from sweep union all select id,false from recent union all select id,false from overdue) work group by id order by id`, cursor, h.Env)
		if err != nil {
			return err
		}
		var ids []string
		next := ""
		n := 0
		for rows.Next() {
			var id string
			var bg bool
			if err = rows.Scan(&id, &bg); err != nil {
				rows.Close()
				return err
			}
			if bg {
				next = id
				n++
			}
			ids = append(ids, id)
		}
		rows.Close()
		if err = rows.Err(); err != nil {
			return err
		}
		for _, event := range ids {
			if err = h.evaluate(ctx, tx, event, lim); err != nil {
				return err
			}
		}
		if n < 32 {
			next = ""
		}
		if err = h.route(ctx, tx); err != nil {
			return err
		}
		for _, cleanup := range []string{
			"delete from admin_sessions where verified_at<now()-interval '15 minutes'",
			"delete from admin_previews where expires_at<now()",
			"delete from admin_cancel_votes where expires_at<now()",
			"delete from admin_editions where created_at<now()-interval '90 days' and state in ('sent','skipped')",
		} {
			if _, err = tx.Exec(ctx, cleanup); err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, `update admin_monitor set checked_at=now(),cursor_id=nullif($2,'')::uuid,cycle_at=case when $2='' then now() else cycle_at end where environment=$1`, h.Env, next)
		return err
	})
}

const lateMail = `o.event_id=$1 and o.stripe_livemode=$2 and o.status='completed' and o.ticket_email_sent_at is null and o.ticket_email_attempts>=3 and o.completed_at<now()-interval '10 minutes' and o.stripe_refund_status='none' and not o.stripe_refund_needs_attention and o.stripe_amount_refunded_bani=0`

const paidCohort = `with eligible as (
 select o.id,o.completed_at,coalesce((select sum(i.quantity) from order_items i where i.order_id=o.id and i.unit_price_ron>0),0) as paid,
 (select sum(i.quantity) from order_items i where i.order_id=o.id) as expected,
 (select count(*) from tickets t where t.order_id=o.id) as issued
 from orders o where o.event_id=$1 and o.stripe_livemode=$2 and o.status='completed' and o.total_amount>0
 and coalesce(o.stripe_refund_status,'none')<>'succeeded' and coalesce(o.stripe_amount_refunded_bani,0)<o.total_amount::bigint*100+o.customer_ticketing_fee_bani
), deficits as (
 select *, count(*) over(order by completed_at range between interval '5 minutes' preceding and current row) as burst
 from eligible where expected>issued and completed_at<=now()-make_interval(secs=>$3)
)
`
const paidSQL = paidCohort + `select coalesce((select sum(paid) from eligible),0)::bigint, count(*), coalesce(sum(expected-issued),0)::bigint,coalesce(max(burst),0),
 coalesce(md5(string_agg(id::text||':'||issued::text,',' order by id)),'') from deficits`

func (h *Handler) evaluate(ctx context.Context, tx pgx.Tx, event string, lim thresholds) error {
	var signals []signal
	live := h.Env == "live"
	var sold, orders, missing, burst int
	var key string
	if err := tx.QueryRow(ctx, paidSQL, event, live, lim.Grace).Scan(&sold, &orders, &missing, &burst, &key); err != nil {
		return err
	}
	if orders > 0 {
		level := "urgent"
		if burst >= 3 {
			level = "critical"
		}
		signals = append(signals, signal{"payment", event, level, key, fmt.Sprintf("%d", orders), missing})
	}
	if sold > 0 {
		var valid, used, revoked int
		var eligible bool
		if err := tx.QueryRow(ctx, `select count(*) filter(where revoked_at is null),count(*) filter(where revoked_at is null and validated_at is not null),count(*) filter(where revoked_at is not null),
 exists(select 1 from events e where e.id=$1 and e.external_ticket_url is null) and not exists(select 1 from orders where event_id=$1 and total_amount>0 and status in ('completed','refunded') and stripe_livemode is distinct from $2)
 from invitation_tickets where event_id=$1`, event, live).Scan(&valid, &used, &revoked, &eligible); err != nil {
			return err
		}
		threshold := lim.Base + sold*lim.Percent/100
		if eligible && valid > threshold {
			signals = append(signals, signal{"invites", event, "warning", num(valid), fmt.Sprintf("%d / %d · %d ✓ · %d ×", valid, threshold, used, revoked), valid})
		}
	}
	rows, err := tx.Query(ctx, `select id::text,stripe_refund_status from orders where event_id=$1 and stripe_livemode=$2 and stripe_refund_needs_attention`, event, live)
	if err != nil {
		return err
	}
	for rows.Next() {
		var id, state string
		if err = rows.Scan(&id, &state); err != nil {
			rows.Close()
			return err
		}
		signals = append(signals, signal{"refund", id, "urgent", state, state, 1})
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return err
	}
	if h.Env == "test" || h.Env == "live" {
		var failures, occupied, capacity, late, delayed int
		var recent bool
		if err := tx.QueryRow(ctx, `select
 (select count(*) from orders o where `+lateMail+`),
 (select coalesce(sum(refusals),0) from studio_gate_rejections where event_id=$1 and bucket>=now()-interval '10 minutes'),
 (select count(*) from wardrobe_deposits where event_id=$1 and (status='stored' or (status='reserved' and reserved_until>now()))),
 (select coalesce(sum(capacity),0) from wardrobe_zones where event_id=$1 and enabled),
 (select count(*) from promotion_campaigns where event_id=$1 and stripe_livemode=$2 and paid_at is not null and starts_at<now()-interval '5 minutes' and ends_at>now() and status='scheduled'),
 exists(select 1 from events where id=$1 and end_time>now()-interval '1 day' and start_time<now()+interval '12 hours') and not exists(select 1 from orders where event_id=$1 and stripe_livemode is distinct from $2 and status='completed' and total_amount>0)`, event, live).Scan(&delayed, &failures, &occupied, &capacity, &late, &recent); err != nil {
			return err
		}
		if recent && delayed > 0 {
			signals = append(signals, signal{"delivery", event, "urgent", num(delayed), "10 min", delayed})
		}
		if recent && failures >= lim.Gate {
			signals = append(signals, signal{"access", event, "urgent", num(failures), "10 min", failures})
		}
		if recent && capacity > 0 && occupied*100 >= capacity*lim.Storage {
			signals = append(signals, signal{"storage", event, "warning", num(occupied), num(occupied) + " / " + num(capacity), occupied})
		}
		if late > 0 {
			signals = append(signals, signal{"promotion", event, "urgent", num(late), "5 min", late})
		}
	}
	var active []string
	for _, s := range signals {
		active = append(active, s.Rule+":"+s.ID)
		if err = h.record(ctx, tx, event, s); err != nil {
			return err
		}
		if s.Rule == "payment" {
			_, err = tx.Exec(ctx, paidCohort+` insert into admin_case_orders(case_id,order_id) select c.id,d.id from deficits d join admin_cases c on c.object_id=$1 and c.environment=$4 and c.rule='payment' on conflict do nothing`, event, live, lim.Grace, h.Env)
			if err != nil {
				return err
			}
		}
	}
	_, err = tx.Exec(ctx, `with closed as (
 update admin_cases set cleared_at=now(),revision=revision+1,state=case when rule in ('payment','refund') and state<>'justified' then 'open' else 'resolved' end,wake_at=null
 where environment=$1 and event_id=$2 and cleared_at is null and not (rule||':'||object_id::text=any(coalesce($3::text[],'{}'))) returning id)
 insert into admin_case_history(case_id,operation,note) select id,'cleared','' from closed`, h.Env, event, active)
	return err
}
func (h *Handler) record(ctx context.Context, tx pgx.Tx, event string, s signal) error {
	var id, level, state, old string
	var cleared, wake, orphan bool
	err := tx.QueryRow(ctx, `select id::text,severity,state,signal_key,cleared_at is not null,coalesce(wake_at<=now(),false),assignee is not null and not exists(select 1 from admin_members where user_id=assignee and role<>'revoked') from admin_cases where environment=$1 and rule=$2 and object_id=$3 for update`, h.Env, s.Rule, s.ID).Scan(&id, &level, &state, &old, &cleared, &wake, &orphan)
	op := "observed"
	if err == pgx.ErrNoRows {
		err = tx.QueryRow(ctx, `insert into admin_cases(environment,rule,object_id,event_id,severity,impact,evidence,signal_key)values($1,$2,$3,$4,$5,$6,$7,$8) returning id::text`, h.Env, s.Rule, s.ID, event, s.Level, s.Impact, s.Evidence, s.Key).Scan(&id)
	} else if err == nil {
		escalation := s.Level == "critical" && level != "critical"
		reopen := cleared || state == "resolved" || wake || orphan || escalation || state == "justified" && old != s.Key
		switch {
		case cleared:
			op = "recurrence"
		case escalation:
			op = "escalated"
		case reopen:
			op = "reopened"
		case old != s.Key:
			op = "changed"
		default:
			op = ""
		}
		_, err = tx.Exec(ctx, `update admin_cases set seen_at=now(),cleared_at=null,severity=$2,impact=$3,evidence=$4,signal_key=$5,
 revision=revision+case when $6 then 1 else 0 end, generation=generation+case when $7 then 1 else 0 end,
 raised_at=case when $7 then now() else raised_at end, state=case when $7 then 'open' else state end,assignee=case when $7 then null else assignee end,wake_at=case when $7 then null else wake_at end where id=$1`, id, s.Level, s.Impact, s.Evidence, s.Key, op != "", reopen)
	}
	if err == nil && op != "" {
		_, err = tx.Exec(ctx, `insert into admin_case_history(case_id,operation,note)values($1,$2,$3)`, id, op, s.Level+" · "+s.Evidence)
	}
	return err
}
func (h *Handler) caseAction(ctx context.Context, tx pgx.Tx, a Actor, t Transition) (string, error) {
	if !a.can("claim") {
		return "", forbidden
	}
	var rule, state, owner, event string
	var cleared bool
	if err := tx.QueryRow(ctx, `select rule,state,coalesce(assignee::text,''),event_id::text,cleared_at is not null from admin_cases where id=$1 and environment=$2 and revision=$3 and state in ('open','claimed','snoozed') for update`, t.ID, h.Env, t.Revision).Scan(&rule, &state, &owner, &event, &cleared); err != nil {
		return "", err
	}
	financial := rule == "refund" || rule == "payment"
	if financial && !a.can("financial") || owner != "" && owner != a.ID {
		return "", forbidden
	}
	next := ""
	var wake *time.Time
	switch t.Action {
	case "claim":
		if owner != "" && state != "snoozed" {
			return "", conflict
		}
		next = "claimed"
	case "justify":
		if financial {
			return "", forbidden
		}
		next = "justified"
	case "resolve":
		if financial {
			if !a.can("financial") {
				return "", forbidden
			}
			if !cleared {
				return "", conflict
			}
			var ok bool
			if rule == "refund" {
				if err := tx.QueryRow(ctx, `select not stripe_refund_needs_attention and stripe_refund_status='succeeded' from orders where id=(select object_id from admin_cases where id=$1) and stripe_livemode=$2`, t.ID, h.Env == "live").Scan(&ok); err != nil {
					return "", err
				}
			} else {
				var n, orders, m, b int
				var key string
				if err := tx.QueryRow(ctx, paidSQL, event, h.Env == "live", 0).Scan(&n, &orders, &m, &b, &key); err != nil {
					return "", err
				}
				ok = orders == 0
			}
			if !ok {
				return "", conflict
			}
		} else if !cleared {
			return "", conflict
		}
		next = "resolved"
	case "snooze":
		if cleared {
			return "", conflict
		}
		v, err := time.Parse(time.RFC3339, t.Until)
		if err != nil || time.Until(v) < time.Minute || time.Until(v) > 24*time.Hour {
			return "", invalid
		}
		wake = &v
		next = "snoozed"
	default:
		return "", invalid
	}
	if t.Action != "claim" && owner != a.ID {
		return "", forbidden
	}
	if _, err := tx.Exec(ctx, "update admin_cases set state=$2,assignee=$3,wake_at=$4,revision=revision+1 where id=$1", t.ID, next, a.ID, wake); err != nil {
		return "", err
	}
	_, err := tx.Exec(ctx, "insert into admin_case_history(case_id,actor,operation,note)values($1,$2,$3,$4)", t.ID, a.ID, next, t.Reason)
	return state + " → " + next, err
}

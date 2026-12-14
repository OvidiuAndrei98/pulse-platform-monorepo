package adminops

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"time"
)

// SQL and column names come exclusively from static projections below.
// No user-provided field names are used to construct queries.
func (h *Handler) project(ctx context.Context, d *Dataset, sql string, args ...any) error {
	rows, err := h.Pool.Query(ctx, sql, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	cols := rows.FieldDescriptions()
	for rows.Next() {
		values, err := rows.Values()
		if err != nil {
			return err
		}
		var r Entry
		for i, col := range cols {
			key := col.Name
			v := ""
			switch x := values[i].(type) {
			case nil:
			case time.Time:
				v = stamp(x)
			default:
				v = fmt.Sprint(x)
			}
			switch key {
			case "id":
				r.ID = v
			case "kind":
				r.Kind = v
			case "title":
				r.Title = v
			case "state":
				r.State = v
			case "time":
				r.Time = v
			case "severity":
				r.Severity = v
			case "environment":
				r.Environment = v
			case "owner":
				r.Owner = v
			case "revision":
				if x, ok := values[i].(int32); ok {
					r.Revision = int(x)
				}
			case "event":
				r.Event = v
			case "organizer":
				r.Organizer = v
			case "destination":
				r.Destination = v
			case "target":
				r.Target = v
			default:
				r.Facts = append(r.Facts, Fact{key, v})
			}
		}
		d.add(r)
	}
	return rows.Err()
}
func (h *Handler) alerts(ctx context.Context, a Actor, f Filter, d *Dataset) error {
	if err := h.Pool.QueryRow(ctx, `select checked_at from admin_monitor where environment=$1`, h.Env).Scan(&d.Heartbeat); err != nil {
		return err
	}
	if d.Heartbeat == nil || time.Since(*d.Heartbeat) > 2*time.Minute {
		d.Unavailable = append(d.Unavailable, "monitor")
	}
	if f.Assignee != "" && !uuid.MatchString(f.Assignee) {
		return invalid
	}
	if f.Environment != "" && f.Environment != h.Env {
		return nil
	}
	if err := h.project(ctx, d, `select c.id::text id,'incident' kind,c.rule title,c.state,c.environment,c.severity,c.revision,c.assignee::text as owner,c.first_at as time,c.event_id::text as event,e.organizer_id::text as organizer,
 c.impact,e.title as venue,c.evidence,c.seen_at as last_seen,c.wake_at as deadline,c.cleared_at as cleared,case when $1='' then 'alerts' when rule='refund' then 'refunds' else 'events' end destination,case when $1<>'' then c.event_id::text end target
 from admin_cases c join events e on e.id=c.event_id where ($1='' or c.id=nullif($1,'')::uuid) and c.environment=$2 and ($3 or c.rule not in ('payment','refund'))
 and ($4='' or c.severity=$4) and ($5='' or c.rule=$5) and ($6='' or c.event_id=nullif($6,'')::uuid) and ($7='' or e.organizer_id=nullif($7,'')::uuid)
 and ($8='' or c.assignee=nullif($8,'')::uuid) and ($1<>'' or case $9 when 'inbox' then exists(select 1 from admin_deliveries l join admin_recipients r on r.user_id=l.recipient where l.case_id=c.id and l.recipient=$10 and r.inbox and l.channel='inbox' and l.generation=c.generation)
 when 'snoozed' then c.state='snoozed' when 'mine' then c.assignee=$10 and c.state not in ('resolved','justified')
 when 'unassigned' then c.assignee is null and c.state='open' when 'resolved' then c.state in ('resolved','justified')
 else c.state in ('open','claimed') end) order by case c.severity when 'critical' then 0 when 'urgent' then 1 else 2 end,c.assignee is not null,c.first_at,c.id limit 51 offset $11`,
		f.ID, h.Env, a.can("financial"), f.Severity, f.Domain, f.Event, f.Organizer, f.Assignee, f.Scope, a.ID, f.Page*50); err != nil {
		return err
	}
	if f.ID == "" {
		d.page()
		if f.Scope == "inbox" && a.can("flag") && f.Page == 0 {
			if err := h.project(ctx, d, `select c.id::text id,'notice' kind,c.module title,c.mode state,c.created_at as time,'controls' destination from admin_control_notices n join admin_controls c on c.id=n.control_id join admin_recipients r on r.user_id=n.recipient where n.recipient=$1 and c.environment=$2 and r.inbox order by c.created_at desc limit 10`, a.ID, h.Env); err != nil {
				return err
			}
		}
		return nil
	}
	if len(d.Rows) == 0 {
		return forbidden
	}
	if err := h.project(ctx, d, `select seq::text id,'history' kind,operation title,actor::text as owner,note as reason,created_at as time from admin_case_history where case_id=$1 order by seq desc limit 50`, f.ID); err != nil {
		return err
	}
	if err := h.project(ctx, d, `select id::text id,'delivery' kind,channel title,state,attempts,updated_at as time from admin_deliveries where case_id=$1 order by updated_at desc limit 50`, f.ID); err != nil {
		return err
	}
	r := d.Rows[0]
	if r.Title == "delivery" && a.can("orders") {
		return h.project(ctx, d, orderList+` where `+lateMail+` order by o.completed_at limit 50`, r.Event, h.Env == "live")
	}
	if r.Title == "payment" || r.Title == "refund" {
		return h.project(ctx, d, orderList+` where o.event_id=$1 and o.stripe_livemode=$2 and (($3='payment' and exists(select 1 from admin_case_orders x where x.case_id=$4 and x.order_id=o.id)) or ($3='refund' and o.id=(select object_id from admin_cases where id=$4))) order by o.created_at desc limit 50`, r.Event, h.Env == "live", r.Title, r.ID)
	}
	return nil
}

const envSQL = `case when o.stripe_livemode then 'live' when o.stripe_livemode=false then 'test' else 'unknown' end`
const orderList = `select o.id::text id,'order' kind,e.title,o.status state,o.completed_at as time,` + envSQL + ` environment,o.event_id::text as event,e.organizer_id::text as organizer,'orders' destination,(o.total_amount::bigint*100+o.customer_ticketing_fee_bani) "paidBani",(select count(*) from tickets t where t.order_id=o.id) issued from orders o join events e on e.id=o.event_id`

var ref = regexp.MustCompile("^(pi|ch|re)_[a-zA-Z0-9]{6,80}$")
var addressPattern = regexp.MustCompile("^[^@[:space:]]{1,64}@[^@[:space:]]{1,80}[.][a-zA-Z]{2,16}$")
var cui = regexp.MustCompile("^(RO)?[0-9]{2,10}$")

func (h *Handler) lookup(ctx context.Context, a Actor, f Filter, d *Dataset) error {
	s := strings.TrimSpace(f.Term)
	if s == "" || strings.Contains(strings.ToLower(s), "_secret_") {
		return invalid
	}
	id := ""
	if uuid.MatchString(strings.ToLower(s)) {
		id = strings.ToLower(s)
	}
	if id == "" && !ref.MatchString(s) && !addressPattern.MatchString(s) && !cui.MatchString(s) {
		return invalid
	}
	if addressPattern.MatchString(s) && !(a.Fresh && (a.can("reveal") || a.can("resend"))) {
		return forbidden
	}
	if a.can("orders") {
		if err := h.project(ctx, d, orderList+` where o.id=nullif($1,'')::uuid or o.id=(select t.order_id from tickets t where t.id=nullif($1,'')::uuid) or o.stripe_payment_intent_id=$2 or o.stripe_charge_id=$2 or o.id in(select order_id from refund_ledger where external_id=$2) or o.id in(select order_id from order_refund_operations where stripe_refund_id=$2) limit 30`, id, s); err != nil {
			return err
		}
	}
	if a.can("users") {
		if err := h.project(ctx, d, `select id::text id,'user' kind,'••• '||left(id::text,8) title,case when is_active then 'active' else 'inactive' end state,created_at as time,'users' destination from users where id=nullif($1,'')::uuid or lower(email)=lower($2) limit 5`, id, s); err != nil {
			return err
		}
	}
	if a.can("organizers") {
		if err := h.project(ctx, d, `select id::text id,'organizer' kind,company_name title,verification_status state,'organizers' destination,user_id::text target from organizer_profiles where id=nullif($1,'')::uuid or user_id=nullif($1,'')::uuid or cui=$2 limit 5`, id, s); err != nil {
			return err
		}
	}
	if id != "" {
		return h.project(ctx, d, `select id::text id,'event' kind,title,status state,start_time as time,organizer_id::text organizer,'events' destination from events where id=$1`, id)
	}
	return nil
}
func (h *Handler) orders(ctx context.Context, a Actor, f Filter, d *Dataset) error {
	if f.ID == "" {
		if f.Currency != "" && f.Currency != "RON" {
			return nil
		}
		from, to, err := period(f)
		if err != nil {
			return err
		}
		err = h.project(ctx, d, orderList+` where ($1='' or o.event_id=nullif($1,'')::uuid) and ($2='' or e.organizer_id=nullif($2,'')::uuid) and ($3='' or `+envSQL+`=$3)
 and ($4::timestamptz is null or o.completed_at>=$4) and ($5::timestamptz is null or o.completed_at<$5) order by o.created_at desc,o.id limit 51 offset $6`, f.Event, f.Organizer, f.Environment, from, to, 50*f.Page)
		d.page()
		return err
	}
	if err := h.project(ctx, d, orderList+` where o.id=$1`, f.ID); err != nil {
		return err
	}
	if len(d.Rows) == 0 {
		return nil
	}
	d.Rows[0].Destination = ""
	if a.can("resend") && h.SendTickets != nil && h.Env != "unknown" {
		if err := h.project(ctx, d, `select o.id::text id,'mail' kind,'email' title,'retryable' state from orders o join users u on u.id=o.user_id join events e on e.id=o.event_id where o.id=$1 and `+canResend+` and not exists(select 1 from admin_resends where order_id=o.id and (state in ('queued','sending','uncertain') or created_at>=now()-interval '30 minutes'))`, f.ID, h.Env == "live"); err != nil {
			return err
		}
	}
	if err := h.project(ctx, d, `select id::text id,'mail' kind,'resend' title,state,updated_at as time from admin_resends where order_id=$1 order by updated_at desc limit 10`, f.ID); err != nil {
		return err
	}
	if a.can("financial") {
		if err := h.project(ctx, d, `select o.id::text id,'ledger' kind,'costs' title,'RON' state,coalesce(c.processing_bani,r.processing_cost_bani) "processingBani",c.connect_bani "connectBani",c.payout_bani "payoutBani",c.dispute_bani "disputeBani",c.recovered_bani "recoveredBani",c.confirmed_at as time from orders o left join order_refund_operations r on r.order_id=o.id left join admin_direct_costs c on c.order_id=o.id where o.id=$1`, f.ID); err != nil {
			return err
		}
		if err := h.project(ctx, d, `select id::text id,'ledger' kind,'payment' title,status state,completed_at as time,commission_basis,commission_rate_bps,commission_fixed_bani "fixedBani",platform_fee_bani "feeBani",platform_fee_refunded_bani "feeReturnedBani",stripe_amount_refunded_bani "returnedBani",stripe_refund_status from orders where id=$1`, f.ID); err != nil {
			return err
		}
		if err := h.project(ctx, d, `select id::text id,'ledger' kind,kind title,state,amount_bani "amountBani",created_at as time from refund_ledger where order_id=$1 order by created_at limit 50`, f.ID); err != nil {
			return err
		}
	}
	return h.project(ctx, d, `select * from (
 select id::text id,'timeline' kind,'payment' title,status::text state,completed_at as time,(select sum(quantity) from order_items where order_id=$1)::text evidence from orders where id=$1
 union all select t.id::text,'timeline','ticket','issued',t.created_at,null from tickets t where t.order_id=$1
 union all select t.id::text,'timeline','access','validated',t.validated_at,null from tickets t where t.order_id=$1 and t.is_validated
 union all select x.id::text,'timeline','transfer',x.status,coalesce(x.responded_at,x.created_at),t.id::text from ticket_transfers x join tickets t on t.id=x.ticket_id where t.order_id=$1
 union all select id::text,'mail','email',case when ticket_email_sent_at is not null then 'accepted' when ticket_email_attempts>0 then 'attempted' else 'unknown' end,ticket_email_sent_at,ticket_email_attempts::text from orders where id=$1
 union all select id::text,'timeline','refund',status,updated_at,null from order_refund_operations where order_id=$1
 ) history order by time nulls last,id limit 300`, f.ID)
}
func period(f Filter) (*time.Time, *time.Time, error) {
	if f.Start == "" && f.End == "" && f.View == "orders" {
		return nil, nil, nil
	}
	zone, err := time.LoadLocation("Europe/Bucharest")
	if err != nil {
		return nil, nil, err
	}
	now := time.Now().In(zone)
	start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, zone)
	if f.Start != "" {
		start, err = time.ParseInLocation(time.DateOnly, f.Start, zone)
		if err != nil {
			return nil, nil, invalid
		}
	}
	end := start.AddDate(0, 0, 1)
	switch f.Scope {
	case "week":
		end = start.AddDate(0, 0, 7)
	case "month":
		start = start.AddDate(0, 0, 1-start.Day())
		end = start.AddDate(0, 1, 0)
	default:
		if f.End != "" {
			end, err = time.ParseInLocation(time.DateOnly, f.End, zone)
			if err != nil {
				return nil, nil, invalid
			}
			end = end.AddDate(0, 0, 1)
		}
	}
	if !start.Before(end) || end.Sub(start) > 367*24*time.Hour {
		return nil, nil, invalid
	}
	return &start, &end, nil
}

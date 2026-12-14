package adminops

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"pulse-api/internal/email"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata"
)

// Orders are denominated in RON. Processor observations are snapshots, not additive movements.
// Corrections restate the cohort selected by its confirmation timestamp.
const financialBase = `from orders o join events e on e.id=o.event_id
 left join order_refund_operations r on r.order_id=o.id left join admin_direct_costs c on c.order_id=o.id
 where o.status in ('completed','refunded') and o.completed_at>=$1 and o.completed_at<$2 and ($3='' or ` + envSQL + `=$3)
 and ($4='' or e.organizer_id=nullif($4,'')::uuid) and ($5='' or o.event_id=nullif($5,'')::uuid)`
const financialSQL = `select ` + envSQL + ` as environment,count(*)::bigint orders,
 sum(o.total_amount::bigint*100)::bigint tickets,sum(o.total_amount::bigint*100+o.customer_ticketing_fee_bani)::bigint paid,
 sum(o.platform_fee_bani)::bigint fee,sum(o.platform_fee_refunded_bani)::bigint returned_fee,
 sum(o.stripe_amount_refunded_bani)::bigint refunds,count(*)filter(where o.stripe_refund_needs_attention) attention,
 count(c.order_id) covered,sum(coalesce(c.processing_bani,r.processing_cost_bani))::bigint processing,
 sum(c.connect_bani)::bigint connect,sum(c.payout_bani)::bigint payout,sum(c.dispute_bani)::bigint dispute,
 sum(c.recovered_bani)::bigint recovered,
 case when count(c.order_id)=count(*) and count(o.platform_fee_bani)=count(*) and count(o.platform_fee_refunded_bani)=count(*)
 then sum(o.platform_fee_bani::bigint-o.platform_fee_refunded_bani+c.recovered_bani-c.processing_bani-c.connect_bani-c.payout_bani-c.dispute_bani)::bigint end contribution,
 count(*)filter(where o.stripe_refund_status='pending') pending,count(coalesce(c.processing_bani,r.processing_cost_bani)) processing_coverage,
 sum(o.platform_fee_bani::bigint-o.platform_fee_refunded_bani)::bigint retained_fee,
 sum(r.shortfall_bani)::bigint shortfall ` + financialBase + ` group by 1 order by 1`

type reader interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}

func totals(ctx context.Context, q reader, d *Dataset, from, to *time.Time, f Filter) error {
	rows, err := q.Query(ctx, financialSQL, from, to, f.Environment, f.Organizer, f.Event)
	if err != nil {
		return err
	}
	defer rows.Close()
	keys := []string{"orders", "ticketsBani", "paidBani", "feeBani", "feeReturnedBani", "returnedBani", "attention", "covered", "processingBani", "connectBani", "payoutBani", "disputeBani", "recoveredBani", "contributionBani", "pending", "processingCoverage", "retainedBani", "shortfallBani"}
	for rows.Next() {
		vals, err := rows.Values()
		if err != nil {
			return err
		}
		env := vals[0].(string)
		r := Entry{ID: env, Kind: "reports", Title: "RON", Environment: env, State: "cohort"}
		for i, key := range keys {
			v := ""
			if x, ok := vals[i+1].(int64); ok {
				v = strconv.FormatInt(x, 10)
			}
			r.Facts = append(r.Facts, Fact{key, v})
		}
		d.add(r)
	}
	return rows.Err()
}
func safeCell(s string) string {
	t := strings.TrimSpace(s)
	if strings.HasPrefix(s, "\t") || strings.HasPrefix(s, "\r") || strings.HasPrefix(s, "\n") || t != "" && strings.ContainsAny(t[:1], "=+-@") {
		return "'" + s
	}
	return s
}
func (h *Handler) reports(ctx context.Context, a Actor, f Filter, d *Dataset) error {
	if !a.can("financial") {
		return forbidden
	}
	if f.Currency != "" && f.Currency != "RON" {
		d.Unavailable = []string{"currencyMissing"}
		return nil
	}
	from, to, err := period(f)
	if err != nil {
		return err
	}
	if f.Domain == "export" {
		if !a.can("export") || !a.Fresh {
			return forbidden
		}
		rows, err := h.Pool.Query(ctx, `select o.id::text,e.title,o.completed_at,`+envSQL+`,o.total_amount::bigint*100,o.customer_ticketing_fee_bani,o.platform_fee_bani,o.platform_fee_refunded_bani,o.stripe_amount_refunded_bani,coalesce(c.processing_bani,r.processing_cost_bani),c.connect_bani,c.payout_bani,c.dispute_bani,c.recovered_bani `+financialBase+` order by o.completed_at desc,o.id limit 10001`, from, to, f.Environment, f.Organizer, f.Event)
		if err != nil {
			return err
		}
		defer rows.Close()
		var buf bytes.Buffer
		w := csv.NewWriter(&buf)
		w.Write(strings.Split("order,event,confirmed_UTC,environment,currency,tickets_bani,buyer_fee_bani,commission_bani,returned_fee_bani,refunds_bani,processing_bani,connect_bani,payout_bani,disputes_bani,recovered_bani", ","))
		count := 0
		for rows.Next() {
			count++
			if count > 10000 {
				return invalid
			}
			vals, e := rows.Values()
			if e != nil {
				return e
			}
			out := []string{}
			for i, v := range vals {
				if i == 4 {
					out = append(out, "RON")
				}
				cell := ""
				switch x := v.(type) {
				case string:
					cell = safeCell(x)
				case time.Time:
					cell = stamp(x)
				case int64:
					cell = strconv.FormatInt(x, 10)
				case int32:
					cell = num(int(x))
				}
				out = append(out, cell)
			}
			if err = w.Write(out); err != nil {
				return err
			}
		}
		w.Flush()
		if err = rows.Err(); err != nil {
			return err
		}
		d.CSV = buf.String()
		return w.Error()
	}
	if err = totals(ctx, h.Pool, d, from, to, f); err != nil {
		return err
	}
	d.Unavailable = append(d.Unavailable, "cohortNote")
	start := len(d.Rows)
	err = h.project(ctx, d, `select o.id::text id,'order' kind,e.title,o.status state,o.completed_at as time,`+envSQL+` environment,'orders' destination,(o.total_amount::bigint*100+o.customer_ticketing_fee_bani) "paidBani",o.platform_fee_bani "feeBani",o.stripe_amount_refunded_bani "returnedBani",o.platform_fee_refunded_bani "feeReturnedBani" `+financialBase+` order by o.completed_at desc,o.id limit 51 offset $6`, from, to, f.Environment, f.Organizer, f.Event, 50*f.Page)
	if len(d.Rows) > start+50 {
		d.More = true
		d.Rows = d.Rows[:start+50]
	}
	return err
}
func (h *Handler) edition(ctx context.Context, tx pgx.Tx, day time.Time, domain string) ([]Entry, error) {
	from := day.AddDate(0, 0, -1)
	d := newData()
	if domain != "operations" {
		if err := totals(ctx, tx, d, &from, &day, Filter{Environment: h.Env}); err != nil {
			return nil, err
		}
	}
	if domain != "finance" {
		var orders, tickets, refunds, cancels, partners, events, incidents, invites int
		err := tx.QueryRow(ctx, `with paid as(select id from orders o where status in ('completed','refunded') and completed_at>=$1 and completed_at<$2 and `+envSQL+`=$3)
 select (select count(*) from paid),(select count(*) from tickets t join paid on paid.id=t.order_id),
 (select count(*) from orders o where stripe_refund_updated_at>=$1 and stripe_refund_updated_at<$2 and stripe_amount_refunded_bani>0 and `+envSQL+`=$3),
 (select count(*) from event_cancellation_requests where created_at>=$1 and created_at<$2),
 (select count(*) from organizer_profiles where created_at>=$1 and created_at<$2),
 (select count(*) from events where start_time>=$2 and start_time<$4 and status='published'),
 (select count(*) from admin_cases where environment=$3 and state in ('claimed','open','snoozed')),
 (select count(*) from admin_cases where environment=$3 and rule='invites' and seen_at>=$1 and first_at<$2)`, from, day, h.Env, day.AddDate(0, 0, 1)).Scan(&orders, &tickets, &refunds, &cancels, &partners, &events, &incidents, &invites)
		if err != nil {
			return nil, err
		}
		d.add(Entry{ID: "daily", Title: "summary", Kind: "summary", Environment: h.Env, State: from.Format(time.DateOnly), Facts: []Fact{{"orders", num(orders)}, {"issued", num(tickets)}, {"refunds", num(refunds)}, {"cancellations", num(cancels)}, {"organizers", num(partners)}, {"events", num(events)}, {"alerts", num(incidents)}, {"invites", num(invites)}}})
		rows, err := tx.Query(ctx, "select platform,app_version,count(*) from client_error_reports where received_at>=$1 and received_at<$2 group by 1,2 order by count(*) desc limit 10", from, day)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		for rows.Next() {
			var platform, version string
			var n int
			if err = rows.Scan(&platform, &version, &n); err != nil {
				return nil, err
			}
			d.add(Entry{ID: platform + version, Kind: "errors", Title: platform, State: version, Facts: []Fact{{"occurrences", num(n)}}})
		}
		if err = rows.Err(); err != nil {
			return nil, err
		}
	}
	return d.Rows, nil
}
func localMidnight(now time.Time) time.Time {
	z, _ := time.LoadLocation("Europe/Bucharest")
	n := now.In(z)
	return time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, z)
}
func (h *Handler) daily(ctx context.Context, now time.Time) error {
	today := localMidnight(now)
	return pgx.BeginFunc(ctx, h.Pool, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `select s.recipient::text,s.channel,s.domain from admin_daily_settings s join admin_members m on m.user_id=s.recipient join users u on u.id=m.user_id join admin_recipients r on r.user_id=m.user_id
 where s.channel<>'disabled' and (s.channel='inbox' and r.inbox or s.channel='email' and r.email) and m.role in ('owner','finance') and u.role='admin' and u.is_active and s.send_hour<=$1 and not exists(select 1 from admin_editions e where e.recipient=s.recipient and e.environment=$2 and e.day=$3::date) order by s.recipient limit 20 for share of s,m,u`, now.In(today.Location()).Hour(), h.Env, today.AddDate(0, 0, -1).Format(time.DateOnly))
		if err != nil {
			return err
		}
		type sub struct{ id, channel, domain string }
		var list []sub
		for rows.Next() {
			var s sub
			if err = rows.Scan(&s.id, &s.channel, &s.domain); err != nil {
				rows.Close()
				return err
			}
			list = append(list, s)
		}
		rows.Close()
		if err = rows.Err(); err != nil {
			return err
		}
		cache := map[string][]Entry{}
		for _, s := range list {
			if len(h.secret(s.id)) == 0 {
				continue
			}
			if _, ok := cache[s.domain]; !ok {
				cache[s.domain], err = h.edition(ctx, tx, today, s.domain)
				if err != nil {
					return err
				}
			}
			raw, err := json.Marshal(cache[s.domain])
			if err != nil {
				return err
			}
			state := "sent"
			if s.channel == "email" {
				state = "ready"
			}
			if _, err = tx.Exec(ctx, `insert into admin_editions(recipient,environment,day,domain,channel,content,state)values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing`, s.id, h.Env, today.AddDate(0, 0, -1).Format(time.DateOnly), s.domain, s.channel, raw, state); err != nil {
				return err
			}
		}
		return nil
	})
}
func (h *Handler) summary(ctx context.Context, a Actor, f Filter, d *Dataset) error {
	if f.ID != "" {
		var content []byte
		if err := h.Pool.QueryRow(ctx, "select content from admin_editions where id=$1 and recipient=$2 and environment=$3", f.ID, a.ID, h.Env).Scan(&content); err != nil {
			return err
		}
		return json.Unmarshal(content, &d.Rows)
	}
	if h.Env == "unknown" {
		return forbidden
	}
	if f.Scope == "preview" {
		return pgx.BeginFunc(ctx, h.Pool, func(tx pgx.Tx) error {
			var err error
			d.Rows, err = h.edition(ctx, tx, localMidnight(time.Now()), "all")
			return err
		})
	}
	err := h.project(ctx, d, `select id::text id,'summary' kind,day::text title,state,environment,channel,attempts,created_at as time,'summary' destination from admin_editions where recipient=$1 and environment=$2 order by day desc limit 51 offset $3`, a.ID, h.Env, f.Page*50)
	d.page()
	return err
}
func (h *Handler) sendEdition(ctx context.Context) {
	if h.Mail == nil {
		return
	}
	_, err := h.Pool.Exec(ctx, "update admin_editions set state='uncertain' where state='sending' and updated_at<now()-interval '10 minutes' and environment=$1", h.Env)
	if err != nil {
		return
	}
	var id, user string
	var tries int
	err = h.Pool.QueryRow(ctx, `update admin_editions set state='sending',updated_at=now(),attempts=attempts+1 where id=(select id from admin_editions where environment=$1 and channel='email' and state='ready' and due_at<=now() order by due_at limit 1 for update skip locked) returning id::text,recipient::text,attempts`, h.Env).Scan(&id, &user, &tries)
	if err != nil {
		return
	}
	var address string
	state := "skipped"
	err = h.Pool.QueryRow(ctx, `select u.email from users u join admin_members m on m.user_id=u.id join admin_recipients r on r.user_id=u.id join admin_daily_settings s on s.recipient=u.id where u.id=$1 and m.role in ('owner','finance') and u.role='admin' and u.is_active and r.email and s.channel='email'`, user).Scan(&address)
	if err == nil && len(h.secret(user)) > 0 {
		state = "sent"
		if err = h.Mail(ctx, address, "/admin/summary?id="+id); err != nil {
			state = "ready"
			if tries >= 3 {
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
	defer cancel()
	h.Pool.Exec(finish, "update admin_editions set state=$2,due_at=now()+attempts*interval '5 minutes',updated_at=now() where id=$1", id, state)
}

package adminops

import (
	"context"
	"github.com/jackc/pgx/v5"
	"time"
)

func (h *Handler) events(ctx context.Context, a Actor, f Filter, d *Dataset) error {
	id := f.ID
	if id == "" {
		id = f.Event
	}
	if err := h.project(ctx, d, `select id::text id,'event' kind,title,status state,start_time as time,organizer_id::text organizer,'events' destination,city,end_time from events where ($1='' or id=nullif($1,'')::uuid) and ($2='' or organizer_id=nullif($2,'')::uuid) order by start_time desc,id limit 51 offset $3`, id, f.Organizer, f.Page*50); err != nil {
		return err
	}
	if f.ID == "" {
		d.page()
		return nil
	}
	if len(d.Rows) == 0 {
		return nil
	}
	d.Rows[0].Destination = ""
	for _, sql := range []string{
		`select $1::text id,'invites' kind,'invites' title,count(*)filter(where revoked_at is null) valid,count(*)filter(where revoked_at is null and validated_at is not null) validated,count(*)filter(where revoked_at is not null) revoked from invitation_tickets where event_id=$1::uuid`,
		`select created_by::text id,'invites' kind,'author' title,created_by::text as owner,min(created_at) as time,max(created_at) last_seen,count(*) issued,count(revoked_at) revoked,count(validated_at) validated from invitation_tickets where event_id=$1 group by created_by order by max(created_at) desc limit 25`,
		`select user_id::text id,'staff' kind,'entryStaff' title,created_at as time,'users' destination from event_validation_staff where event_id=$1 limit 50`,
		`select gate_id::text id,'access' kind,'gate' title,bucket as time,refusals,duplicates from studio_gate_rejections where event_id=$1 order by bucket desc limit 20`,
		`select id::text id,'access' kind,'offlineScan' title,result state,synced_at as time,scanned_at,server_validated_at from offline_ticket_validations where event_id=$1 order by synced_at desc limit 20`,
		`select z.id::text id,'storage' kind,z.name title,z.capacity,count(d.id) filter(where d.status='stored') stored,count(d.id)filter(where d.status='reserved' and d.reserved_until>now()) reserved from wardrobe_zones z left join wardrobe_deposits d on d.zone_id=z.id where z.event_id=$1 group by z.id limit 30`,
		`select id::text id,'storage' kind,action title,created_at as time from wardrobe_audit where event_id=$1 order by created_at desc limit 20`,
		`select $1::text id,'social' kind,'activity' title,(select count(*) from event_safety_groups where event_id=$1::uuid and expires_at>now()) as groups_count,(select count(*) from outing_plan_options where event_id=$1::uuid) as outings,(select count(*) from event_likes where event_id=$1::uuid) as likes`,
	} {
		if err := h.project(ctx, d, sql, f.ID); err != nil {
			return err
		}
	}
	if a.can("promotions") {
		if err := h.promotions(ctx, Filter{Event: f.ID}, d); err != nil {
			return err
		}
	}
	if err := h.project(ctx, d, `select c.id::text id,'incident' kind,rule title,state,severity,environment,c.revision,c.assignee::text as owner,c.cleared_at as cleared,first_at as time,impact,'alerts' destination from admin_cases c where event_id=$1 and environment=$2 and ($3 or rule not in ('payment','refund')) order by first_at desc limit 20`, f.ID, h.Env, a.can("financial")); err != nil {
		return err
	}
	if a.can("orders") {
		if err := h.project(ctx, d, `select $1::text id,'orders' kind,'orders' title,`+envSQL+` environment,count(distinct o.id) orders,count(t.id) issued,count(t.validated_at) scanned from orders o left join tickets t on t.order_id=o.id where o.event_id=$1::uuid and o.status='completed' group by 4`, f.ID); err != nil {
			return err
		}
		return h.project(ctx, d, orderList+` where o.event_id=$1 order by o.created_at desc limit 20`, f.ID)
	}
	return nil
}
func (h *Handler) users(ctx context.Context, a Actor, f Filter, d *Dataset) error {
	d.Unavailable = append(d.Unavailable, "noModeration")
	if f.ID == "" && !a.can("manage") {
		d.Unavailable = append(d.Unavailable, "lookup")
		return nil
	}
	if err := h.project(ctx, d, `select id::text id,'user' kind,'••• '||left(id::text,8) title,case when is_active then 'active' else 'inactive' end state,created_at as time,role as account_role,'users' destination from users where $1='' or id=nullif($1,'')::uuid order by created_at desc,id limit 51 offset $2`, f.ID, f.Page*50); err != nil {
		return err
	}
	if f.ID == "" {
		d.page()
		return nil
	}
	if len(d.Rows) == 0 {
		return nil
	}
	d.Rows[0].Destination = ""
	if a.can("orders") {
		if err := h.project(ctx, d, orderList+` where o.user_id=$1 order by o.created_at desc limit 25`, f.ID); err != nil {
			return err
		}
		return h.project(ctx, d, `select id::text id,'transfer' kind,'transfer' title,status state,created_at as time,responded_at from ticket_transfers where sender_id=$1 or recipient_id=$1 order by created_at desc limit 25`, f.ID)
	}
	return nil
}
func (h *Handler) promotions(ctx context.Context, f Filter, d *Dataset) error {
	if err := h.project(ctx, d, `select p.id::text id,'campaign' kind,e.title,p.status state,p.starts_at as time,p.ends_at,p.event_id::text event,p.organizer_id::text organizer,p.impressions_count,p.clicks_count,p.paid_at,
 case when p.stripe_livemode then 'live' when p.stripe_livemode=false then 'test' else 'unknown' end environment,i.status as invoice,i.attempt_count,i.issued_at,'invoices' destination
 from promotion_campaigns p join events e on e.id=p.event_id left join promotion_invoices i on i.campaign_id=p.id
 where ($1='' or p.event_id=nullif($1,'')::uuid) and ($2='' or p.id=nullif($2,'')::uuid) order by p.created_at desc,p.id limit 51 offset $3`, f.Event, f.ID, 50*f.Page); err != nil {
		return err
	}
	if f.Event == "" {
		d.page()
	}
	return nil
}
func (h *Handler) health(ctx context.Context, d *Dataset) error {
	if err := h.Pool.QueryRow(ctx, "select checked_at from admin_monitor where environment=$1", h.Env).Scan(&d.Heartbeat); err != nil {
		return err
	}
	if d.Heartbeat == nil || time.Since(*d.Heartbeat) > 2*time.Minute {
		d.Unavailable = append(d.Unavailable, "monitor")
	}
	d.Unavailable = append(d.Unavailable, "noIndependent", "pushOff", "walletUnknown")
	if h.Mail == nil {
		d.Unavailable = append(d.Unavailable, "mailOff")
	}
	if err := h.project(ctx, d, `select state id,'summary' kind,'summary' title,state,max(updated_at) as time,count(*) as deliveries from admin_editions where environment=$1 and state in ('failed','uncertain','ready') and due_at<now()-interval '15 minutes' group by state`, h.Env); err != nil {
		return err
	}
	d.add(Entry{ID: "api", Kind: "health", Title: "API · PostgreSQL", State: "online", Time: stamp(d.CheckedAt)})
	if err := h.project(ctx, d, `select state id,'push' kind,'push' title,state,max(created_at) as time,count(*) as deliveries,sum(attempts) attempts from notification_push_deliveries where created_at>now()-interval '24 hours' group by state`); err != nil {
		return err
	}
	if err := h.project(ctx, d, `select fingerprint id,'errors' kind,platform title,app_version as state,count(*) occurrences,max(received_at) as time,'errors' destination from client_error_reports where received_at>now()-interval '24 hours' group by fingerprint,platform,app_version order by count(*) desc limit 30`); err != nil {
		return err
	}
	return h.project(ctx, d, `select `+envSQL+` id,'health' kind,'email' title,`+envSQL+` environment,count(*)filter(where ticket_email_sent_at is null) as pending,max(ticket_email_sent_at) last_seen,max(completed_at) as time from orders o where status='completed' and completed_at>now()-interval '24 hours' group by 1,4`)
}

const zero = "00000000-0000-0000-0000-000000000000"

func (h *Handler) rules(ctx context.Context, d *Dataset) error {
	if h.Mail == nil {
		d.Unavailable = append(d.Unavailable, "mailOff")
	}
	d.Unavailable = append(d.Unavailable, "pushOff")
	if err := h.project(ctx, d, `select '00000000-0000-0000-0000-000000000000' id,'limits' kind,'rules' title,environment,revision,grace_seconds,invitation_base,invitation_percent,refusal_limit,wardrobe_percent,checked_at as time,cycle_at from admin_monitor where environment=$1`, h.Env); err != nil {
		return err
	}
	if err := h.project(ctx, d, `select u.id::text id,'recipient' kind,u.username title,m.role state,coalesce(r.revision,0) revision,coalesce(r.inbox,false) inbox,coalesce(r.email,false) email,coalesce(r.backup,false) backup,coalesce(r.quiet_from,22) quiet_from,coalesce(r.quiet_to,7) quiet_to,coalesce(s.channel,'disabled') channel,coalesce(s.send_hour,8) send_hour,coalesce(s.domain,'all') domain from admin_members m join users u on u.id=m.user_id left join admin_recipients r on r.user_id=m.user_id left join admin_daily_settings s on s.recipient=m.user_id where m.role<>'revoked' and u.role='admin' and u.is_active order by u.id limit 100`); err != nil {
		return err
	}
	return h.project(ctx, d, `select d.id::text id,'delivery' kind,d.channel title,d.state,d.updated_at as time,d.attempts,d.case_id::text target,'alerts' destination from admin_deliveries d join admin_cases c on c.id=d.case_id where c.environment=$1 order by d.updated_at desc limit 50`, h.Env)
}
func (h *Handler) config(ctx context.Context, tx pgx.Tx, a Actor, t Transition) (string, error) {
	if !a.can("manage") {
		return "", forbidden
	}
	p := t.Options
	if t.Action == "limits" && t.ID == zero {
		tag, err := tx.Exec(ctx, `update admin_monitor set revision=revision+1,grace_seconds=$3::text::integer,invitation_base=$4::text::integer,invitation_percent=$5::text::integer,refusal_limit=$6::text::integer,wardrobe_percent=$7::text::integer where environment=$1 and revision=$2`, h.Env, t.Revision, p["grace_seconds"], p["invitation_base"], p["invitation_percent"], p["refusal_limit"], p["wardrobe_percent"])
		if err != nil {
			return "", invalid
		}
		if tag.RowsAffected() != 1 {
			return "", conflict
		}
		return h.Env + " limits v" + num(t.Revision+1), nil
	}
	if t.Action != "recipient" || len(h.secret(t.ID)) == 0 || p["email"] == "true" && h.Mail == nil {
		return "", invalid
	}
	var role string
	if err := tx.QueryRow(ctx, `select role from admin_members where user_id=$1 and role<>'revoked' for update`, t.ID).Scan(&role); err != nil {
		return "", err
	}
	var old int
	if err := tx.QueryRow(ctx, "select coalesce((select revision from admin_recipients where user_id=$1),0)", t.ID).Scan(&old); err != nil || old != t.Revision {
		return "", conflict
	}
	_, err := tx.Exec(ctx, `insert into admin_recipients(user_id,inbox,email,backup,quiet_from,quiet_to)values($1,$2,$3,$4,$5::text::int,$6::text::int)
 on conflict(user_id)do update set inbox=excluded.inbox,email=excluded.email,backup=excluded.backup,quiet_from=excluded.quiet_from,quiet_to=excluded.quiet_to,revision=admin_recipients.revision+1`, t.ID, p["inbox"] == "true", p["email"] == "true", p["backup"] == "true", p["quiet_from"], p["quiet_to"])
	if err != nil {
		return "", invalid
	}
	if p["channel"] != "" {
		if p["channel"] != "disabled" && (role != "owner" && role != "finance" || p[p["channel"]] != "true") {
			return "", invalid
		}
		if _, err = tx.Exec(ctx, `insert into admin_daily_settings(recipient,send_hour,channel,domain)values($1,$2::text::int,$3,$4) on conflict(recipient)do update set send_hour=excluded.send_hour,channel=excluded.channel,domain=excluded.domain`, t.ID, p["send_hour"], p["channel"], p["domain"]); err != nil {
			return "", invalid
		}
	}
	return "recipient v" + num(old+1), nil
}

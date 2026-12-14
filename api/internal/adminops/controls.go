package adminops

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

func (h *Handler) controls(ctx context.Context, a Actor, f Filter, d *Dataset) error {
	if !a.can("flag") || h.Env == "unknown" {
		return forbidden
	}
	var rev int
	if err := h.Pool.QueryRow(ctx, "select coalesce(max(revision),0) from admin_controls where environment=$1", h.Env).Scan(&rev); err != nil {
		return err
	}
	d.add(Entry{ID: zero, Kind: "registry", Title: "controls", State: "controlGuide", Environment: h.Env, Revision: rev, Facts: []Fact{{"groupBooking", "bookingGuide"}, {"priority", "policyOrder"}, {"preserved", "protectedOps"}}})
	if err := h.project(ctx, d, `select id::text id,case when superseded_at is null then 'policy' else 'history' end kind,module title,
 case when superseded_at is not null then 'superseded' when not enabled then 'resumed' when starts_at>now() then 'scheduled'
 when ends_at>now() then 'active' when mode='emergency' then 'reviewDue' else 'expiredPolicy' end state,environment,revision,mode,audience,subject::text,percentage,starts_at,ends_at,actor::text,reason,message_ro,message_en,created_at as time from admin_controls where environment=$1 and ($2='history' or superseded_at is null)
 order by revision desc limit 51 offset $3`, h.Env, f.Scope, f.Page*50); err != nil {
		return err
	}
	if len(d.Rows) > 51 {
		d.Rows = d.Rows[:51]
		d.More = true
	}
	for i := 1; i < len(d.Rows); i++ {
		r := &d.Rows[i]
		r.Facts = append(r.Facts, Fact{"version", num(r.Revision)})
		r.Revision = rev
	}
	return nil
}

type policy struct {
	Mode, Module, Audience, Subject, RO, EN string
	Starts, Ends                            time.Time
	Percentage                              int
	Enabled                                 bool
}

func (p *policy) scan(row pgx.Row) error {
	return row.Scan(&p.Mode, &p.Module, &p.Audience, &p.Subject, &p.RO, &p.EN, &p.Starts, &p.Ends, &p.Percentage, &p.Enabled)
}

const policyQuery = `select mode,module,audience,subject::text,message_ro,message_en,starts_at,ends_at,percentage,enabled from admin_controls where environment=$1 `

// Restoring a policy uses its original schedule. A rollback cannot extend an expired rollout.
func (h *Handler) plan(ctx context.Context, tx pgx.Tx, t Transition) (policy, error) {
	var p policy
	opt := t.Options
	if t.ID != zero {
		if err := p.scan(tx.QueryRow(ctx, policyQuery+" and id=$2 and superseded_at is null", h.Env, t.ID)); err != nil {
			return p, err
		}
		switch opt["decision"] {
		case "resume":
			p.Enabled = false
		case "rollback":
			if err := p.scan(tx.QueryRow(ctx, policyQuery+" and module=$2 and mode=$3 and audience=$4 and subject=$5 and superseded_at is not null order by revision desc limit 1", h.Env, p.Module, p.Mode, p.Audience, p.Subject)); err == pgx.ErrNoRows {
				p.Enabled = false
			} else if err != nil {
				return p, err
			}
		default:
			return p, invalid
		}
		return p, nil
	}
	if opt["decision"] != "configure" {
		return p, invalid
	}
	p = policy{Mode: opt["mode"], Module: opt["module"], Audience: opt["audience"], Subject: opt["subject"], RO: strings.TrimSpace(opt["message_ro"]), EN: strings.TrimSpace(opt["message_en"]), Enabled: true}
	switch p.Mode {
	case "feature":
		if p.Module != "groupBooking" {
			return p, invalid
		}
		n, err := strconv.Atoi(opt["percentage"])
		if err != nil || n < 0 || n > 100 {
			return p, invalid
		}
		p.Percentage = n
	case "emergency", "maintenance":
		if p.Module != "sales" && p.Module != "promotion" && p.Module != "invites" && p.Module != "all" {
			return p, invalid
		}
	default:
		return p, invalid
	}
	switch p.Audience {
	case "platform":
		if p.Subject != "" {
			return p, invalid
		}
		p.Subject = zero
	case "campaign":
		if p.Module != "promotion" || !uuid.MatchString(p.Subject) {
			return p, invalid
		}
	case "events", "organizers":
		if !uuid.MatchString(p.Subject) || p.Subject == zero {
			return p, invalid
		}
	default:
		return p, invalid
	}
	if !reasonOK(p.RO) || !reasonOK(p.EN) || strings.ContainsAny(p.RO+p.EN, "<>") {
		return p, invalid
	}
	var err error
	p.Starts, err = time.Parse(time.RFC3339, opt["starts_at"])
	if err != nil {
		return p, invalid
	}
	p.Ends, err = time.Parse(time.RFC3339, t.Until)
	if err != nil || !p.Ends.After(time.Now()) || !p.Ends.After(p.Starts) || p.Ends.Sub(p.Starts) > 90*24*time.Hour || p.Starts.Before(time.Now().Add(-1*time.Hour)) {
		return p, invalid
	}
	return p, nil
}

func (h *Handler) control(ctx context.Context, tx pgx.Tx, a Actor, t Transition, d *Dataset) (string, error) {
	if !a.can("flag") || h.Env == "unknown" || !a.Fresh {
		return "", forbidden
	}
	if _, err := tx.Exec(ctx, "select pg_advisory_xact_lock(71623077)"); err != nil {
		return "", err
	}
	var revision int
	if err := tx.QueryRow(ctx, "select coalesce(max(revision),0) from admin_controls where environment=$1", h.Env).Scan(&revision); err != nil {
		return "", err
	}
	if revision != t.Revision {
		return "", conflict
	}
	p, err := h.plan(ctx, tx, t)
	if err != nil {
		return "", err
	}
	if p.Mode != "feature" && !a.can("manage") {
		return "", forbidden
	}
	// A scheduled successor must never release the current hold early.
	if p.Enabled && p.Starts.After(time.Now()) {
		var overlap bool
		err = tx.QueryRow(ctx, `select exists(select 1 from admin_controls where environment=$1 and module=$2 and mode=$3 and audience=$4 and subject=$5 and superseded_at is null and enabled and starts_at<$6 and (mode='emergency' or ends_at>now()))`, h.Env, p.Module, p.Mode, p.Audience, p.Subject, p.Starts).Scan(&overlap)
		if err != nil {
			return "", err
		}
		if overlap {
			return "", conflict
		}
	}
	var count int
	var title string
	if err = tx.QueryRow(ctx, `select count(*),case when count(*)=1 then min(e.title) else '' end from events e where
 ($1='platform' or $1='events' and e.id=$2 or $1='organizers' and e.organizer_id=$2 or $1='campaign' and exists(select 1 from promotion_campaigns c where c.event_id=e.id and c.id=$2 and c.stripe_livemode=$3))
 and (e.end_time>now() or $1 in ('events','campaign'))`, p.Audience, p.Subject, h.Env == "live").Scan(&count, &title); err != nil {
		return "", err
	}
	if count == 0 && t.ID == zero && p.Audience != "platform" {
		return "", invalid
	}
	raw, _ := json.Marshal([]any{p, t.ID, t.Revision, t.Reason, t.Options["decision"], count, title})
	digest := sha256.Sum256(raw)
	desc := fmt.Sprintf("%s %s %s %s %s v%d", h.Env, p.Mode, p.Module, p.Audience, p.Subject, revision+1)
	if t.Action == "preview" {
		var preview string
		if err = tx.QueryRow(ctx, "insert into admin_previews(actor,environment,digest)values($1,$2,$3) returning id::text", a.ID, h.Env, digest[:]).Scan(&preview); err != nil {
			return "", err
		}
		d.add(Entry{ID: t.ID, Target: preview, Kind: "preview", Title: p.Module, State: t.Options["decision"], Environment: h.Env, Facts: []Fact{
			{"mode", p.Mode}, {"audience", p.Audience}, {"subject", p.Subject}, {"venue", title}, {"events", num(count)}, {"enabled", strconv.FormatBool(p.Enabled)}, {"percentage", num(p.Percentage)}, {"starts_at", stamp(p.Starts)}, {"ends_at", stamp(p.Ends)}, {"message_ro", p.RO}, {"message_en", p.EN}, {"actor", a.ID}, {"reason", t.Reason}, {"preserved", "protectedOps"}, {"rollback", "resumeGuide"}}})
		return desc, nil
	}
	if !uuid.MatchString(t.Value) {
		return "", invalid
	}
	tag, err := tx.Exec(ctx, "delete from admin_previews where id=$1 and actor=$2 and environment=$3 and digest=$4 and expires_at>now()", t.Value, a.ID, h.Env, digest[:])
	if err != nil {
		return "", err
	}
	if tag.RowsAffected() != 1 {
		return "", conflict
	}
	if _, err = tx.Exec(ctx, "update admin_controls set superseded_at=now() where environment=$1 and module=$2 and mode=$3 and audience=$4 and subject=$5 and superseded_at is null", h.Env, p.Module, p.Mode, p.Audience, p.Subject); err != nil {
		return "", err
	}
	var id string
	if err = tx.QueryRow(ctx, `insert into admin_controls(environment,revision,mode,module,audience,subject,message_ro,message_en,starts_at,ends_at,percentage,enabled,actor,reason)values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id::text`, h.Env, revision+1, p.Mode, p.Module, p.Audience, p.Subject, p.RO, p.EN, p.Starts, p.Ends, p.Percentage, p.Enabled, a.ID, t.Reason).Scan(&id); err != nil {
		return "", err
	}
	_, err = tx.Exec(ctx, `insert into admin_control_notices(control_id,recipient)select $1,r.user_id from admin_recipients r join admin_members m on m.user_id=r.user_id join users u on u.id=m.user_id where r.inbox and m.role in ('owner','technical') and u.role='admin' and u.is_active`, id)
	return desc + " " + id, err
}

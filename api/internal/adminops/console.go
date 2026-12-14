package adminops

import (
	"context"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"net/http"
	db "pulse-api/db/generated"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type Filter struct {
	View, ID, Term, Scope, Environment, Severity, Domain, Organizer, Event, Assignee, Start, End, Currency string
	Page                                                                                                   int32
}
type Transition struct {
	Action, ID, Reason, Until, Value string
	Revision                         int
	Options                          map[string]string
}
type Fact struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}
type Entry struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"`
	Title       string `json:"title"`
	State       string `json:"state"`
	Time        string `json:"time,omitempty"`
	Environment string `json:"environment,omitempty"`
	Severity    string `json:"severity,omitempty"`
	Owner       string `json:"owner,omitempty"`
	Event       string `json:"event,omitempty"`
	Organizer   string `json:"organizer,omitempty"`
	Revision    int    `json:"revision,omitempty"`
	Facts       []Fact `json:"facts,omitempty"`
	Destination string `json:"destination,omitempty"`
	Target      string `json:"target,omitempty"`
}
type Dataset struct {
	CheckedAt   time.Time  `json:"checkedAt"`
	Heartbeat   *time.Time `json:"heartbeat,omitempty"`
	Rows        []Entry    `json:"rows"`
	More        bool       `json:"more,omitempty"`
	Unavailable []string   `json:"unavailable,omitempty"`
	CSV         string     `json:"csv,omitempty"`
}

func (d *Dataset) add(row Entry) { d.Rows = append(d.Rows, row) }
func (d *Dataset) page() {
	if len(d.Rows) > 50 {
		d.More = true
		d.Rows = d.Rows[:50]
	}
}
func newData() *Dataset        { return &Dataset{CheckedAt: time.Now().UTC(), Rows: []Entry{}} }
func stamp(t time.Time) string { return t.UTC().Format(time.RFC3339) }
func num(n int) string         { return strconv.Itoa(n) }

var invalid = errors.New("invalid request")
var forbidden = errors.New("forbidden")
var conflict = errors.New("version changed")

func respond(w http.ResponseWriter, d *Dataset, err error) {
	switch {
	case err == nil:
		reply(w, 200, d)
	case errors.Is(err, invalid):
		fail(w, 400, "ADMIN_INPUT")
	case errors.Is(err, conflict), errors.Is(err, pgx.ErrNoRows):
		fail(w, 409, "ADMIN_RELOAD")
	case errors.Is(err, forbidden):
		fail(w, 403, "ADMIN_FORBIDDEN")
	default:
		fail(w, 503, "ADMIN_SOURCE_UNAVAILABLE")
	}
}
func (h *Handler) inspect(w http.ResponseWriter, r *http.Request) {
	var f Filter
	a := actor(r)
	if !decode(r, &f) || f.Page < 0 || f.Page > 10000 || len(f.Term) > 150 {
		respond(w, nil, invalid)
		return
	}
	for _, v := range []string{f.ID, f.Event, f.Organizer} {
		if v != "" && !uuid.MatchString(v) {
			respond(w, nil, invalid)
			return
		}
	}
	if f.Environment != "" && f.Environment != "test" && f.Environment != "live" && f.Environment != "unknown" {
		respond(w, nil, invalid)
		return
	}
	if !a.can(f.View) {
		respond(w, nil, forbidden)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	d := newData()
	err := h.read(ctx, a, f, d)
	if !a.can("financial") {
		for i := range d.Rows {
			r := &d.Rows[i]
			facts := r.Facts[:0]
			for _, v := range r.Facts {
				if !strings.HasSuffix(v.Key, "Bani") {
					facts = append(facts, v)
				}
			}
			r.Facts = facts
		}
	}
	outcome := "ok"
	if err != nil {
		outcome = "failed"
	}
	if e := h.audit(ctx, a, map[bool]string{true: "export.", false: "read."}[f.Scope == "export" || f.Domain == "export"]+f.View, f.ID, outcome); e != nil {
		err = e
	}
	respond(w, d, err)
}
func (h *Handler) read(ctx context.Context, a Actor, f Filter, d *Dataset) error {
	q := db.New(h.Pool)
	switch f.View {
	case "errors":
		if f.Scope != "export" || !(a.can("export") || a.can("diagnosticExport")) || !a.Fresh {
			return forbidden
		}
		return nil
	case "team":
		members, err := q.ListAdminMembers(ctx, f.Page*50)
		for _, m := range members {
			status := "unconfigured"
			if h.stagingSession {
				status = "stagingSession"
			} else if len(h.secret(m.ID.String())) > 0 {
				status = "configured"
			}
			d.add(Entry{ID: m.ID.String(), Kind: "member", Title: m.Username, State: m.Membership, Revision: int(m.Revision), Facts: []Fact{{"MFA", status}}})
		}
		d.page()
		return err
	case "audit":
		records, err := q.ListAdminAudit(ctx, f.Page*50)
		for _, m := range records {
			d.add(Entry{ID: m.ID.String(), Kind: "audit", Title: m.Operation, State: m.Result, Time: stamp(m.CreatedAt.Time), Owner: m.Actor.String(), Facts: []Fact{{"object", m.ObjectID.String()}, {"reason", m.Reason}, {"change", m.ChangeSummary}}})
		}
		d.page()
		return err
	}
	return h.domain(ctx, a, f, d)
}

var sensitive = regexp.MustCompile("(?i)@|https?://|[a-z0-9_-]{32,}|[0-9]{12,}|bearer |secret|token|password|parol[aă]")

func reasonOK(s string) bool {
	return len(strings.TrimSpace(s)) >= 4 && len(s) <= 300 && !sensitive.MatchString(s) && !strings.ContainsAny(s, "\r\n")
}
func (h *Handler) transition(w http.ResponseWriter, r *http.Request) {
	a := actor(r)
	var t Transition
	if !decode(r, &t) || !uuid.MatchString(t.ID) || t.Revision < 0 || len(t.Action) > 32 || len(t.Value) > 500 {
		respond(w, nil, invalid)
		return
	}
	if t.Action != "claim" && !reasonOK(t.Reason) {
		respond(w, nil, invalid)
		return
	}
	if t.Action == "claim" {
		t.Reason = ""
	}
	if !a.Fresh && t.Action != "claim" {
		fail(w, 403, "ADMIN_REAUTH")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	d := newData()
	err := pgx.BeginFunc(ctx, h.Pool, func(tx pgx.Tx) error {
		var role string
		if tx.QueryRow(ctx, "select role from admin_members where user_id=$1 for share", a.ID).Scan(&role) != nil || role != a.Role {
			return forbidden
		}
		var change string
		var err error
		switch t.Action {
		case "role", "revokeSessions":
			change, err = h.team(ctx, tx, a, t)
		default:
			change, err = h.apply(ctx, tx, a, t, d)
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "insert into admin_audit(actor,operation,object_id,result,reason,change_summary) values($1,$2,$3,'ok',$4,$5)", a.ID, t.Action, t.ID, t.Reason, change)
		return err
	})
	if err != nil {
		_ = h.audit(ctx, a, "transition", t.ID, "rejected")
	}
	respond(w, d, err)
}
func (h *Handler) team(ctx context.Context, tx pgx.Tx, a Actor, t Transition) (string, error) {
	if !a.can("manage") || a.ID == t.ID {
		return "", forbidden
	}
	if _, err := tx.Exec(ctx, "select pg_advisory_xact_lock(71623069)"); err != nil {
		return "", err
	}
	var old string
	var rev int
	err := tx.QueryRow(ctx, `select coalesce(m.role,''),coalesce(m.revision,0) from users u left join admin_members m on m.user_id=u.id where u.id=$1 and u.role='admin' and u.is_active for update of u`, t.ID).Scan(&old, &rev)
	if err != nil || rev != t.Revision {
		return "", conflict
	}
	if t.Action == "role" {
		if t.Value != "revoked" && (rights[t.Value] == nil || !h.enrolled(t.ID)) {
			return "", invalid
		}
		if _, err = tx.Exec(ctx, `insert into admin_members(user_id,role)values($1,$2) on conflict(user_id) do update set role=excluded.role,revision=admin_members.revision+1,changed_at=now()`, t.ID, t.Value); err != nil {
			return "", err
		}
	} else {
		t.Value = old
	}
	var id pgtype.UUID
	if err = id.Scan(t.ID); err != nil {
		return "", err
	}
	if err = db.New(tx).RevokeAdminAccess(ctx, id); err != nil {
		return "", err
	}
	if _, err = tx.Exec(ctx, "update user_session_versions set version=version+1 where user_id=$1", t.ID); err != nil {
		return "", err
	}
	return fmt.Sprintf("%s → %s", old, t.Value), nil
}

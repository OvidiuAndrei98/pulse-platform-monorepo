// Package venues grants capabilities for a physical place, never for a merchant.
package venues

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"pulse-api/internal/auth"
)

type Handler struct{ Pool *pgxpool.Pool }
type object = map[string]any

var uuid = regexp.MustCompile("^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$")

func Enabled(feature string) bool {
	if value, ok := os.LookupEnv("SPOTTR_VENUE_" + feature); ok {
		return value == "1"
	}
	return os.Getenv("DB_NAME") == "spottr_staging" && os.Getenv("PUBLIC_API_URL") == "https://api-staging.spottr.ro"
}
func send(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

type fault struct {
	status int
	code   string
}

func (f fault) Error() string { return f.code }

var bad = fault{400, "INVALID_VENUE_INPUT"}
var denied = fault{403, "VENUE_FORBIDDEN"}
var stale = fault{409, "VENUE_CHANGED"}

func Fail(w http.ResponseWriter, err error) {
	f, ok := err.(fault)
	if !ok {
		f = fault{503, "VENUE_UNAVAILABLE"}
		if errors.Is(err, pgx.ErrNoRows) {
			f = fault{404, "VENUE_NOT_FOUND"}
		}
		var pg interface{ SQLState() string }
		if errors.As(err, &pg) {
			switch pg.SQLState() {
			case "23505", "40001", "40P01":
				f = stale
			case "22P02":
				f = bad
			}
		}
	}
	send(w, f.status, object{"code": f.code, "error": f.code, "message": f.code})
}
func member(r *http.Request) (string, bool) {
	uid, err := auth.GetUserIDFromContext(r.Context())
	role, _ := auth.GetRoleFromContext(r.Context())
	return uid, err == nil && uuid.MatchString(uid) && (role == "user" || role == "admin" || role == "organizer")
}

const summary = `((v.profile - 'coverEventId') || jsonb_strip_nulls(jsonb_build_object('id',v.id,'slug',v.slug,'status',v.status,
 'revision',v.revision,'locationRevision',v.location_revision,'designVersion',v.published_version))||coalesce((select jsonb_build_object('photo',cover.banner_url,'coverEventId',cover.id) from events cover where cover.id=nullif(v.profile->>'coverEventId','')::uuid and cover.status='published' and btrim(cover.banner_url)<>'' and cover.end_time>now() and not venue_location_hidden(cover.id)
 and exists(select from event_locations l where l.event_id=cover.id and l.venue_id=v.id and l.location_revision=v.location_revision)
 and exists(select from users cu where cu.id=cover.organizer_id and cu.is_active)
 and exists(select from event_venue_links cl where cl.event_id=cover.id and cl.venue_id=v.id and cl.status='confirmed' and cl.superseded_at is null)),'{}'::jsonb))`

// PublicDesign projects the currently published design for venue v and design d.
// A logo is also a link back to an edition, so recheck its eligibility on every
// public read without editing the saved design or making drafts public.
const PublicDesign = `case when d.spec#>>'{appearance,logoEventId}' is null or exists(
 select from events logo join users author on author.id=logo.organizer_id and author.is_active
 join event_locations ll on ll.event_id=logo.id and ll.venue_id=v.id and ll.location_revision=v.location_revision
 join event_venue_links bl on bl.event_id=logo.id and bl.venue_id=v.id and bl.superseded_at is null and bl.status='confirmed'
 where logo.id::text=d.spec#>>'{appearance,logoEventId}' and logo.status='published' and logo.end_time>now()
 and btrim(logo.banner_url)<>'' and not venue_location_hidden(logo.id))
 then d.spec else d.spec#-'{appearance,logoEventId}' end`
const edition = `jsonb_strip_nulls(jsonb_build_object('id',e.id,'title',e.title,'organizer',u.username,'startTime',e.start_time,'endTime',e.end_time,
 'program',e.program,'bannerUrl',e.banner_url,'isLive',e.status='published' and not venue_location_hidden(e.id) and e.start_time<=now() and e.end_time>now() and
 (coalesce(e.program->>'mode','single')<>'daily' or exists(select from event_night_sessions(e) s where s.start_time<=now() and s.end_time>now()))))`
const association = `jsonb_build_object('id',b.id,'eventId',e.id,'venueId',v.id,'venueName',v.profile->>'name','revision',b.revision,
 'status',case when x.id is not null then 'disputed' else b.status end,'origin',b.origin,'reason',coalesce(x.reason,b.reason),
 'reviewRequested',coalesce(x.appeal_reason<>'',false),'appealReason',coalesce(x.appeal_reason,''),
 'canAppeal',x.id is not null and x.appeal_reason='' and not x.refused,'event',` + edition + `)`
const eligible = ` from event_venue_links b join events e on e.id=b.event_id join users u on u.id=e.organizer_id and u.is_active
 join event_locations l on l.event_id=e.id and b.venue_id=l.venue_id
 left join venue_blocked_locations x on x.event_id=e.id and x.venue_id=b.venue_id
 where b.venue_id=v.id and b.superseded_at is null and l.location_revision=v.location_revision and e.status='published' and e.end_time>now() `
const claimSelf = `jsonb_strip_nulls(jsonb_build_object('id',c.id,'channel',c.channel,'contact',c.contact,'relation',c.relation,'venueId',c.venue_id,'proposal',c.proposal,'kind',c.kind,'status',c.status,'reason',c.reason,'revision',c.revision,'createdAt',c.created_at))`
const invites = `select jsonb_agg(jsonb_build_object('id',i.id,'name',u.username,'role',i.role,'revision',1,'kind',i.kind,'expires',i.expires,'venueId',i.venue_id,'venueName',v.profile->>'name'))
 from venue_invitations i join venues v on v.id=i.venue_id join users u on u.id=`

func (h *Handler) one(w http.ResponseWriter, r *http.Request, sql string, args ...any) {
	var result json.RawMessage
	if err := h.Pool.QueryRow(r.Context(), sql, args...).Scan(&result); err != nil {
		Fail(w, err)
		return
	}
	send(w, 200, result)
}
func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	bounds := []float64{-180, 180, -90, 90, 0}
	for i, k := range []string{"west", "east", "south", "north", "zoom"} {
		if q.Has(k) {
			n, err := strconv.ParseFloat(q.Get(k), 64)
			if err != nil || !(n >= -180 && n <= 180) {
				Fail(w, bad)
				return
			}
			bounds[i] = n
		}
	}
	uid, _ := member(r)
	h.page(w, r, `select rank.key,`+summary+`||case when $8 and d.spec is not null and v.status='active' then jsonb_build_object('design',`+PublicDesign+`) else '{}'::jsonb end
 from venues v left join venue_designs d on d.venue_id=v.id and d.version=v.published_version and d.location_revision=v.location_revision and d.published
 cross join lateral (select case
   when exists(select from venue_memberships where user_id=nullif($9,'')::uuid and venue_id=v.id) then '0'
   when exists(select from event_locations l join events e on e.id=l.event_id where l.venue_id=v.id and e.organizer_id=nullif($9,'')::uuid and e.created_at>now()-interval '180 days') then '1'
   when exists(select from venue_organizer_partners where organizer_id=nullif($9,'')::uuid and venue_id=v.id and active) then '2'
   else '3' end || v.id::text as key) rank
 where v.status in ('active','unclaimed') and outing_location_key(concat_ws(' ',v.profile->>'name',v.profile->>'city',v.profile->>'address')) like '%'||outing_location_key($1)||'%'
 and ($2='' or lower(v.profile->>'city')=lower($2)) and (v.profile->>'longitude')::float8 between $4 and $5 and (v.profile->>'latitude')::float8 between $6 and $7
 and rank.key>$3 order by rank.key limit 31`, false, strings.TrimSpace(q.Get("q")), q.Get("city"), q.Get("cursor"), bounds[0], bounds[1], bounds[2], bounds[3], Enabled("RENDER") && bounds[4] >= 16, uid)
}

func (h *Handler) page(w http.ResponseWriter, r *http.Request, sql string, admin bool, args ...any) {
	if len(r.URL.RawQuery) > 1500 {
		Fail(w, bad)
		return
	}
	rows, err := h.Pool.Query(r.Context(), sql, args...)
	if err != nil {
		Fail(w, err)
		return
	}
	defer rows.Close()
	items := []json.RawMessage{}
	result := object{"selection": Enabled("SELECTION"), "management": Enabled("MANAGEMENT"), "render": Enabled("RENDER")}
	var cursor string
	for rows.Next() {
		if len(items) == 30 {
			result["nextCursor"] = cursor
			break
		}
		var item json.RawMessage
		if err = rows.Scan(&cursor, &item); err != nil {
			Fail(w, err)
			return
		}
		items = append(items, item)
	}
	if rows.Err() != nil {
		Fail(w, rows.Err())
		return
	}
	result["items"] = items
	send(w, 200, result)
}
func (h *Handler) Public(w http.ResponseWriter, r *http.Request) {
	h.one(w, r, `select `+summary+`||jsonb_strip_nulls(jsonb_build_object('design',case when $2 and v.status='active' then `+PublicDesign+` end,'events',
 coalesce((select jsonb_agg(t.data order by t.start_time) from (select `+edition+` as data,e.start_time`+eligible+` and b.status='confirmed' and x.id is null and v.status='active' order by e.start_time limit 100) t),'[]')))
 from venues v left join venue_designs d on d.venue_id=v.id and d.version=v.published_version and d.location_revision=v.location_revision and d.published
 where v.status in ('active','unclaimed') and (v.id::text=$1 or v.slug=$1)`, chi.URLParam(r, "id"), Enabled("RENDER"))
}

const myMemberships = `coalesce((select jsonb_agg(jsonb_build_object('role',m.role,'venue',` + summary + `) order by v.id)
 from venue_memberships m join venues v on v.id=m.venue_id where m.user_id=a.id and v.status<>'archived'),'[]')`

func (h *Handler) Mine(w http.ResponseWriter, r *http.Request) {
	uid, ok := member(r)
	if !ok {
		Fail(w, denied)
		return
	}
	// Profile and the editor only need access flags and memberships. Keep private
	// application details, invitations and event history in the full workspace.
	if r.URL.Query().Get("summary") == "true" {
		h.one(w, r, `select jsonb_build_object('userId',a.id,'organizer',a.role,
 'memberships',`+myMemberships+`, 'selection',$2::boolean, 'management',$3::boolean,
 'render',$4::boolean,
 'hasPartnerships',exists(select from venue_organizer_partners p join venues v on v.id=p.venue_id where p.organizer_id=a.id and p.active and v.status='active'),
 'hasPendingActions',exists(select from venue_memberships m join venues v on v.id=m.venue_id
   where m.user_id=a.id and m.role<>'designer' and v.status='active' and exists(select 1 `+eligible+`
   and e.organizer_id<>a.id and ((b.status='pending' and x.id is null) or x.appeal_reason<>''))),
 'hasDisputes',exists(select from venue_blocked_locations x join events e on e.id=x.event_id join event_locations l on l.event_id=e.id and l.venue_id=x.venue_id
    where e.organizer_id=a.id and e.status='published' and e.end_time>now()),
 'hasApplications',exists(select from venue_claims c where c.applicant=a.id and c.status in ('pending','needs_info')),
 'hasInvitations',exists(select from venue_invitations i join venues v on v.id=i.venue_id
 where i.recipient=a.id and i.closed_at is null and i.expires>now() and v.status='active'),
 'claims','[]'::jsonb,'invitations','[]'::jsonb,'partnerships','[]'::jsonb)
 from users a where a.id=$1 and a.is_active`, uid, Enabled("SELECTION"), Enabled("MANAGEMENT"), Enabled("RENDER"))
		return
	}
	h.one(w, r, `select jsonb_build_object('userId',a.id,'organizer',coalesce((select verification_status::text from organizer_profiles where user_id=a.id),a.role::text),
 'selection',$2::boolean,'management',$3::boolean,'render',$4::boolean,
 'disputedEditions',coalesce((select jsonb_agg(q.data) from (
 select `+association+` as data
 from events e join users u on u.id=e.organizer_id join event_venue_links b on b.event_id=e.id
 join venues v on v.id=b.venue_id join event_locations l on l.event_id=e.id and b.venue_id=l.venue_id
 join venue_blocked_locations x on x.event_id=e.id and x.venue_id=v.id
 where e.organizer_id=a.id and e.status='published' and e.end_time>now() and b.superseded_at is null
 and v.status='active' and v.location_revision=l.location_revision order by e.start_time limit 40) q),'[]'),
 'memberships',`+myMemberships+`,
 'claims',coalesce((select jsonb_agg(`+claimSelf+` order by created_at desc) from venue_claims c where c.applicant=a.id),'[]'),
 'invitations',coalesce((`+invites+`i.sender where i.recipient=a.id and i.closed_at is null and i.expires>now() and v.status='active'),'[]'),
 'partnerships',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'role','organizer','kind','partner','name',v.profile->>'name','revision',p.revision,'venueId',v.id)) from venue_organizer_partners p join venues v on v.id=p.venue_id where p.organizer_id=a.id and p.active),'[]'))
 from users a where a.id=$1 and a.is_active`, uid, Enabled("SELECTION"), Enabled("MANAGEMENT"), Enabled("RENDER"))
}
func (h *Handler) Workspace(w http.ResponseWriter, r *http.Request) {
	uid, ok := member(r)
	if !ok {
		Fail(w, denied)
		return
	}
	h.one(w, r, `select jsonb_strip_nulls(jsonb_build_object('venue',`+summary+`,'role',m.role,
 'team',case when m.role='owner' then coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',u.username,'role',t.role,'kind','member','revision',t.revision,'venueId',v.id))
 from venue_memberships t join users u on u.id=t.user_id where t.venue_id=v.id),'[]')||coalesce((`+invites+`i.recipient where i.venue_id=m.venue_id and i.sender=m.user_id and i.closed_at is null and i.expires>now()),'[]') else '[]'::jsonb end,
 'partners',case when m.role='owner' then coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',u.username,'role','organizer','kind','partner','revision',p.revision,'venueId',v.id)) from venue_organizer_partners p join users u on u.id=p.organizer_id where p.venue_id=v.id and p.active),'[]') else '[]'::jsonb end,
 'pending',requests.total,'requests',requests.items,'nextCursor',requests.cursor,
 'program',program.items,'nextProgramCursor',program.cursor,
 'designRevision',v.design_revision,'draft',(select spec from venue_designs where venue_id=v.id and version=v.design_revision and location_revision=v.location_revision),
 'versions',coalesce((select jsonb_agg(version order by version desc) from venue_designs where venue_id=v.id and location_revision=v.location_revision and published),'[]')))
 from venue_memberships m join venues v on v.id=m.venue_id
 cross join lateral (`+workspaceEditions("requests")+`) requests
 cross join lateral (`+workspaceEditions("program")+`) program
 where m.user_id=$1 and m.venue_id=$2 and v.status='active'`, uid, chi.URLParam(r, "id"), r.URL.Query().Get("cursor"), r.URL.Query().Get("programCursor"))
}

// Keep the decision inbox independent of the program. The latter includes
// the organizer's own posters, but never offers a decision on their own behalf.
func workspaceEditions(section string) string {
	where := " and b.status='confirmed' and x.id is null"
	cursor := "$4"
	if section == "requests" {
		where = " and e.organizer_id<>m.user_id and ((b.status='pending' and x.id is null) or x.appeal_reason<>'')"
		cursor = "$3"
	}
	return `select (select count(*) ` + eligible + ` and m.role<>'designer'` + where + `) total,
 coalesce(jsonb_agg(data order by event_id) filter(where rn<=40),'[]') items,
 case when count(*)>40 then max(event_id) filter(where rn=40) end cursor
 from (select b.event_id::text event_id,row_number() over(order by b.event_id) rn,
 ` + association + `||jsonb_build_object('canDecide',e.organizer_id<>m.user_id) data ` + eligible + `
 and m.role<>'designer' and b.event_id::text>` + cursor + where + ` order by b.event_id limit 41) page`
}
func (h *Handler) Queue(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	h.page(w, r, `select c.id::text,`+claimSelf+`||jsonb_strip_nulls(jsonb_build_object('venueStatus',v.status,'venueRevision',v.revision,'applicant',u.username,'contact',c.contact,'channel',c.channel,'relation',c.relation,'internalReason',c.internal_reason,
 'history',coalesce((select jsonb_agg(jsonb_build_object('action',a.action,'at',a.at,'reason',a.reason) order by at desc) from venue_audit a where a.object_id=c.id),'[]')))
 from venue_claims c join users u on u.id=c.applicant left join venues v on v.id=c.venue_id where ($1='' or c.status=$1) and ($2='' or lower(c.proposal->>'city')=lower($2)) and c.id::text>$3 order by c.id limit 31`, true, q.Get("status"), q.Get("city"), q.Get("cursor"))
}

// Claiming an editorial venue may affect many editions. Reconcile in bounded batches after commit.
func (h *Handler) Sweep(ctx context.Context) error {
	_, err := h.Pool.Exec(ctx, `select reconcile_venue(e.id) from events e join event_venue_links b on b.event_id=e.id join venues v on v.id=b.venue_id
 where b.status='unclaimed' and v.status='active' and b.superseded_at is null and e.status='published' and e.end_time>now() order by e.id limit 40 for update of e skip locked`)
	return err
}

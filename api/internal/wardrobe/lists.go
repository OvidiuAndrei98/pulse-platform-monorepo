package wardrobe

import (
	"context"
	"encoding/json"
	"net/url"
	"strconv"

	"github.com/jackc/pgx/v5"
)

// Physical occupancy covers the full event even when the list is filtered or
// paged. Desk polling and older clients only need the counts.
func inventoryZones(ctx context.Context, tx pgx.Tx, event string, places bool) ([]json.RawMessage, error) {
	fields, slots := "", ""
	if places {
		fields = `,
 'storedNumbers',coalesce(jsonb_agg(s.number ORDER BY s.number) FILTER (WHERE d.status='stored'),'[]'::jsonb),
 'reservedNumbers',coalesce(jsonb_agg(s.number ORDER BY s.number) FILTER (WHERE d.status='reserved'),'[]'::jsonb),
 'storedItems',coalesce(sum((d.remaining->>'coat')::int+(d.remaining->>'bag')::int+(d.remaining->>'backpack')::int)
   FILTER (WHERE d.status='stored'),0)`
		slots = ` LEFT JOIN wardrobe_slots s ON s.id=d.slot_id`
	}
	return jsonRows(ctx, tx, `SELECT jsonb_build_object('id',z.id,'name',z.name,'prefix',z.prefix,'kind',z.kind,
 'capacity',z.capacity,'enabled',z.enabled,'revision',z.revision,'occupied',count(d.id)`+fields+`)
 FROM wardrobe_zones z LEFT JOIN wardrobe_deposits d ON d.event_id=z.event_id AND d.zone_id=z.id
 AND (d.status='stored' OR d.status='reserved' AND d.reserved_until>now())`+slots+`
 WHERE z.event_id=$1::uuid GROUP BY z.id ORDER BY z.prefix`, event)
}

type listFilters struct {
	zone, status, item, activity, outcome string
	minutes                               int
	auditBefore                           int64
	counts                                bool
}

func parseListFilters(q url.Values) (listFilters, error) {
	f := listFilters{zone: q.Get("zoneId"), status: q.Get("status"), item: q.Get("item"),
		activity: q.Get("activity"), outcome: q.Get("outcome")}
	invalid := fault{400, "WARDROBE_INVALID_FILTER"}
	if f.zone != "" && !validID(f.zone) {
		return f, invalid
	}
	switch f.status {
	case "", "reserved", "stored", "returned", "cancelled":
	default:
		return f, invalid
	}
	switch f.item {
	case "", "coat", "bag", "backpack":
	default:
		return f, invalid
	}
	if f.activity != "" && f.activity != "drop" && f.activity != "pickup" ||
		f.outcome != "" && f.outcome != "completed" && f.outcome != "cancelled" {
		return f, invalid
	}
	switch q.Get("minutes") {
	case "":
	case "15":
		f.minutes = 15
	case "60":
		f.minutes = 60
	default:
		return f, invalid
	}
	if raw := q.Get("auditBefore"); raw != "" {
		id, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || id < 1 || strconv.FormatInt(id, 10) != raw {
			return f, fault{400, "INVALID_CURSOR"}
		}
		f.auditBefore = id
	}
	f.counts = q.Get("counts") == "true" || f.zone != "" || f.status != "" || f.item != "" ||
		f.minutes != 0 || f.activity != "" || f.outcome != "" || f.auditBefore != 0
	return f, nil
}

// Each list uses a single statement for exact pre-cursor counts and the page.
// Only project deposit contents and audit details for the requested page.
const depositSearch = `position(lower($3) in lower(regexp_replace(coalesce(u.username,''),'\s+', ' ', 'g')||' '||z.prefix||lpad(s.number::text,greatest(3,length(s.number::text)),'0')))>0`
const depositScope = `WHERE d.event_id=$1::uuid
 AND (CASE WHEN $5 THEN d.status='stored' AND e.end_time<=now() WHEN $2 THEN d.status IN ('returned','cancelled') ELSE d.status='stored' OR d.status='reserved' AND d.reserved_until>now() END)
 AND ($3='' OR ` + depositSearch + `)`

func (f listFilters) deposits(ctx context.Context, tx pgx.Tx, event, query, before string, history, unclaimed bool) ([]json.RawMessage, int, error) {
	cursor := `($4='' OR (d.created_at,d.id)<(SELECT created_at,id FROM wardrobe_deposits WHERE id=nullif($4,'')::uuid AND event_id=$1::uuid))`
	order := `d.created_at DESC,d.id DESC`
	if unclaimed {
		cursor = `($4='' OR (coalesce(d.stored_at,d.created_at),d.id)>(SELECT coalesce(stored_at,created_at),id FROM wardrobe_deposits WHERE id=nullif($4,'')::uuid AND event_id=$1::uuid))`
		order = `coalesce(d.stored_at,d.created_at) ASC,d.id ASC`
	}
	if !f.counts {
		rows, err := jsonRows(ctx, tx, `SELECT `+depositJSON+depositJoins+depositScope+` AND `+cursor+` ORDER BY `+order+` LIMIT 61`, event, history, query, before, unclaimed)
		return rows, 0, err
	}
	var rows []json.RawMessage
	var count int
	err := tx.QueryRow(ctx, `WITH matches AS (
 SELECT d.id,d.created_at,d.stored_at `+depositJoins+depositScope+`
 AND ($6='' OR d.zone_id=nullif($6,'')::uuid)
 AND ($7='' OR d.status=$7)
 AND ($8='' OR ((CASE WHEN d.status='reserved' THEN d.items ELSE d.remaining END)->>$8)::int>0)
 AND ($9::int=0 OR coalesce(d.stored_at,d.created_at)>=now()-make_interval(mins=>$9))
 ), page AS (SELECT d.id FROM matches d WHERE `+cursor+` ORDER BY `+order+` LIMIT 61)
 SELECT (SELECT count(*) FROM matches),coalesce(jsonb_agg(`+depositJSON+` ORDER BY `+order+`),'[]'::jsonb)
 `+depositJoins+` JOIN page p ON p.id=d.id`,
		event, history, query, before, unclaimed, f.zone, f.status, f.item, f.minutes).Scan(&count, &rows)
	return rows, count, err
}

const auditJSON = `jsonb_build_object('id',a.id::text,'action',a.action,'actor',coalesce(u.username,''),'depositId',a.deposit_id,'details',a.details,'at',a.created_at)`
const auditJoins = ` FROM wardrobe_audit a LEFT JOIN users u ON u.id=a.actor_id `

func (f listFilters) audit(ctx context.Context, tx pgx.Tx, event, query string) ([]json.RawMessage, int, error) {
	if !f.counts {
		rows, err := jsonRows(ctx, tx, `SELECT `+auditJSON+auditJoins+`WHERE a.event_id=$1::uuid ORDER BY a.id DESC LIMIT 50`, event)
		return rows, 0, err
	}
	var rows []json.RawMessage
	var count int
	err := tx.QueryRow(ctx, `WITH matches AS (
 SELECT a.id `+auditJoins+`WHERE a.event_id=$1::uuid
 AND ($3='' OR position(lower($3) in lower(regexp_replace(u.username,'\s+', ' ', 'g')))>0
     OR a.deposit_id IN (SELECT d.id `+depositJoins+` WHERE d.event_id=$1::uuid AND `+depositSearch+`))
 AND ($4='' OR $4='drop' AND a.action IN ('reserve','store','cancel','expired')
     OR $4='pickup' AND a.action IN ('request-pickup','cancel-pickup','customer-confirm','return','recover'))
 AND ($5='' OR $5='completed' AND a.action IN ('store','return','recover')
     OR $5='cancelled' AND (a.action IN ('cancel','expired','cancel-pickup') OR a.action='customer-confirm' AND a.details->>'approved'='false'))
 AND ($6::int=0 OR a.created_at>=now()-make_interval(mins=>$6))
 ), page AS (SELECT id FROM matches WHERE $2::bigint=0 OR id<$2 ORDER BY id DESC LIMIT 51)
 SELECT (SELECT count(*) FROM matches),coalesce(jsonb_agg(`+auditJSON+` ORDER BY a.id DESC),'[]'::jsonb)
 `+auditJoins+` JOIN page p ON p.id=a.id`,
		event, f.auditBefore, query, f.activity, f.outcome, f.minutes).Scan(&count, &rows)
	return rows, count, err
}

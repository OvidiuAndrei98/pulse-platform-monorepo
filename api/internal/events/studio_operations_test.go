package events

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func studioResponse(h *Handler, actor, event string, query ...string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodGet, "/dashboard/events/"+event+"/operations", nil)
	if len(query) > 0 {
		r.URL.RawQuery = query[0]
	}
	route := chi.NewRouteContext()
	route.URLParams.Add("id", event)
	ctx := context.WithValue(r.Context(), chi.RouteCtxKey, route)
	if actor != "" {
		ctx = context.WithValue(ctx, auth.UserIDKey, actor)
	}
	w := httptest.NewRecorder()
	h.HandleGetStudioOperations(w, r.WithContext(ctx))
	return w
}

func TestStudioOperationsValidatesIdentityAndEdition(t *testing.T) {
	const id = "00000000-0000-4000-8000-000000000001"
	for _, test := range []struct {
		actor, event string
		status       int
	}{{"", id, 401}, {"bad", id, 401}, {id, "bad", 400}} {
		if got := studioResponse(&Handler{}, test.actor, test.event); got.Code != test.status || got.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("unexpected status or cache headers: %d", got.Code)
		}
	}
}

type studioSnapshot struct {
	EventID          string
	AsOf             time.Time
	TotalTicketsSold int
	TotalRevenueBani *int
	Scans            struct {
		ByType []struct {
			TicketTypeID    string
			Sold, Validated int
		}
		Hour                              []int
		Invitations                       struct{ Issued, Used int }
		TotalTickets, TotalScanned, Staff int
		Online                            int
		Report                            *struct {
			Total                int
			Duplicates, Refusals *int
			Minutes              []int
			Gates                []struct {
				ID, Name      string
				Total, Recent int
			}
		}
		Minutes              []int
		Duplicates, Refusals *int
		RecordedSince        *time.Time
		Latest               *struct {
			At         time.Time
			TicketType string
		}
	}
	Cloakroom struct {
		Capacity, Occupied, Reserved, StoredItems, Zones, Staff int
	}
	Social struct {
		Shares, Groups, Confirmations            int
		AttributedTickets, AttributedRevenueBani *int
	}
}

func TestStudioOperationsIntegration(t *testing.T) {
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	ctx := context.Background()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)
	h := NewHandler(q, pool)
	owner, other, event := f.ownerID.String(), f.otherOwnerID.String(), f.eventID.String()
	run := func(query string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	insert := func(query string, args ...any) pgtype.UUID {
		t.Helper()
		var id pgtype.UUID
		if err := tx.QueryRow(ctx, query+" RETURNING id", args...).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	read := func() studioSnapshot {
		t.Helper()
		w := studioResponse(h, owner, event)
		if w.Code != http.StatusOK || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("unexpected operations status or cache headers: %d", w.Code)
		}
		for _, private := range []string{owner, other, f.otherEventID.String(), "validationHash", "username", "@example.invalid", "PRIVATE"} {
			if strings.Contains(w.Body.String(), private) {
				t.Fatal("response contains personal data or another edition")
			}
		}
		var got studioSnapshot
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		if got.EventID != event || got.AsOf.IsZero() || len(got.Scans.Minutes) != 15 {
			t.Fatal("missing edition identity or incomplete scan window")
		}
		return got
	}

	empty := read()
	if empty.TotalRevenueBani == nil || *empty.TotalRevenueBani != 0 || empty.Scans.Latest != nil || !reflect.DeepEqual(empty.Scans.Minutes, make([]int, 15)) {
		t.Fatal("missing known zeroes for a new edition")
	}
	external := insert(`INSERT INTO events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,google_place_id,status,external_ticket_url)
	    VALUES($1,'External','House','Test','Test','Test',44,26,now(),now()+interval '1 hour','test','published','https://example.invalid/tickets')`, f.ownerID)
	var externalData studioSnapshot
	w := studioResponse(h, owner, external.String())
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &externalData) != nil || externalData.EventID != external.String() ||
		externalData.TotalRevenueBani != nil || externalData.Social.AttributedRevenueBani != nil || externalData.Social.AttributedTickets != nil {
		t.Fatal("external sales must remain unknown")
	}
	run(`DELETE FROM events WHERE id=$1`, external)
	run(`INSERT INTO event_validation_staff(event_id,user_id,added_by) VALUES($1,$2,$3)`, f.eventID, f.otherOwnerID, f.ownerID)
	run(`INSERT INTO wardrobe_staff(event_id,user_id,role) VALUES($1,$2,'supervisor')`, f.eventID, f.otherOwnerID)
	for _, invalid := range []string{"entryMinutes=32", "gateId=invalid", "result=refusals", "entryMinutes=15&result=unknown"} {
		if w := studioResponse(h, owner, event, invalid); w.Code != 400 {
			t.Fatalf("unvalidated report filter %s: %d", invalid, w.Code)
		}
	}
	if w := studioResponse(h, other, event); w.Code != 403 {
		t.Fatal("a second organizer with both staff assignments can read owner-only statistics")
	}
	if w := studioResponse(h, owner, f.otherEventID.String()); w.Code != 403 {
		t.Fatal("another organizer's event was readable")
	}
	run(`UPDATE users SET is_active=false WHERE id=$1`, f.ownerID)
	if w := studioResponse(h, owner, event); w.Code != 403 {
		t.Fatal("inactive account retained access")
	}
	run(`UPDATE users SET is_active=true,role='user' WHERE id=$1`, f.ownerID)
	if w := studioResponse(h, owner, event); w.Code != 403 {
		t.Fatal("demoted account retained access")
	}
	run(`UPDATE users SET role='organizer' WHERE id=$1`, f.ownerID)

	// Historical drafts have no invented edit date. Saving replaces it, but a
	// later operational update must not change the last editor save.
	run(`DELETE FROM event_editor_saves WHERE event_id=$1`, f.eventID)
	savedAt := func() *time.Time {
		t.Helper()
		row, err := q.GetEventWithStats(ctx, f.eventID)
		if err != nil {
			t.Fatal(err)
		}
		list, err := q.ListEventsWithStats(ctx, f.ownerID)
		if err != nil || len(list) != 1 || !reflect.DeepEqual(MapFromDBListEventsWithStats(list[0]).UpdatedAt, MapFromDBGetEventWithStats(row).UpdatedAt) {
			t.Fatal("inconsistent organizer edit timestamp")
		}
		return MapFromDBGetEventWithStats(row).UpdatedAt
	}
	if savedAt() != nil {
		t.Fatal("a historical edit time was fabricated")
	}
	run(`UPDATE events SET title='Updated',status='published',start_time=now()-interval '1 hour' WHERE id=$1`, f.eventID)
	saved := savedAt()
	run(`UPDATE events SET ticket_transfers_locked=true WHERE id=$1`, f.eventID)
	if saved == nil || !reflect.DeepEqual(savedAt(), saved) {
		t.Fatal("editor timestamp missing or overwritten by operational updates")
	}

	run(`UPDATE event_scan_rejections SET recorded_since=now()-interval '1 hour',duplicates=2,refusals=1 WHERE event_id=$1`, f.eventID)
	snapshot := insert(`INSERT INTO offline_validation_snapshots(event_id,created_by_user_id,ticket_count,expires_at,format_version)
	    VALUES($1,$2,0,now()+interval '1 hour',2)`, f.eventID, f.ownerID)
	run(`INSERT INTO offline_ticket_validations(event_id,snapshot_id,validated_by_user_id,device_id,client_scan_id,validation_hash,scanned_at,result)
	    SELECT $1,$2,$3,'PRIVATE',gen_random_uuid(),'PRIVATE',now(),status FROM unnest(ARRAY['already_validated','revoked','invalid','wrong_event','processing','accepted']) status`,
		f.eventID, snapshot, f.ownerID)
	order := insert(`INSERT INTO orders(event_id,user_id,status,total_amount,email,created_at)
	    VALUES($1,$2,'completed',1234,'test@example.invalid',now()-interval '2 hours')`, f.eventID, f.otherOwnerID)
	// One confirmed invitation fills the third entry in the latest minute.
	want := []int{1, 2, 4, 2, 3, 1, 2, 5, 3, 2, 1, 4, 6, 3, 3}
	counts := append([]int(nil), want...)
	counts[14]--
	run(`INSERT INTO tickets(order_id,ticket_type_id,validation_hash,is_validated,validated_at)
	    SELECT $1,$2,md5(gen_random_uuid()::text),true,now()-((15-i)*interval '1 minute')-interval '30 seconds'
	    FROM unnest($3::int[]) WITH ORDINALITY AS series(n,i) CROSS JOIN LATERAL generate_series(1,series.n)`,
		order, f.ticketID, counts)
	run(`INSERT INTO tickets(order_id,ticket_type_id,validation_hash,is_validated,validated_at) VALUES
	    ($1,$2,md5(gen_random_uuid()::text),true,now()-interval '16 minutes'),
	    ($1,$2,md5(gen_random_uuid()::text),false,NULL)`, order, f.ticketID)
	run(`INSERT INTO invitation_tickets(event_id,created_by,label,validation_hash,validated_at,revoked_at) VALUES
	    ($1,$2,'PRIVATE',md5(gen_random_uuid()::text),now()-interval '30 seconds',NULL),
	    ($1,$2,'PRIVATE',md5(gen_random_uuid()::text),NULL,now()),
	    ($3,$4,'PRIVATE',md5(gen_random_uuid()::text),now(),NULL)`, f.eventID, f.ownerID, f.otherEventID, f.otherOwnerID)
	for _, state := range []string{"refunded", "pending", "failed", "completed"} {
		ignored := insert(`INSERT INTO orders(event_id,user_id,status,total_amount,email,stripe_refund_needs_attention)
		    VALUES($1,$2,$3,123,'test@example.invalid',$4)`, f.eventID, f.otherOwnerID, state, state == "completed")
		run(`INSERT INTO tickets(order_id,ticket_type_id,validation_hash,is_validated,validated_at)
		    VALUES($1,$2,md5(gen_random_uuid()::text),true,now())`, ignored, f.ticketID)
	}
	got := read()
	if len(got.Scans.ByType) != 1 || got.Scans.ByType[0].TicketTypeID != f.ticketID.String() || got.Scans.ByType[0].Sold != 43 || got.Scans.ByType[0].Validated != 42 {
		t.Fatal("ticket type counts must exclude invitations and reversed orders")
	}
	if len(got.Scans.Hour) != 24 || got.Scans.Hour[23] < 3 || got.Scans.Invitations.Issued != 1 || got.Scans.Invitations.Used != 1 {
		t.Fatal("incorrect hourly window or non-revoked invitation counts")
	}
	if got.TotalTicketsSold != 43 || got.Scans.TotalScanned != 43 || got.Scans.TotalTickets != 44 ||
		got.Scans.Staff != 1 || !reflect.DeepEqual(got.Scans.Minutes, want) ||
		got.Scans.Latest == nil || got.Scans.Latest.At.IsZero() || got.Scans.Latest.TicketType == "" ||
		got.Scans.RecordedSince == nil || got.Scans.Duplicates == nil || *got.Scans.Duplicates != 3 ||
		got.Scans.Refusals == nil || *got.Scans.Refusals != 4 {
		t.Fatalf("invalid admission totals: %+v", got.Scans)
	}
	if got.TotalRevenueBani == nil || *got.TotalRevenueBani != 123400 {
		t.Fatal("revenue counted ticket rows or included unsettled orders")
	}
	t.Run("entry reports and expiring presence", func(t *testing.T) {
		run("SAVEPOINT report")
		defer run("ROLLBACK TO SAVEPOINT report")
		if got.Scans.Online != 0 || got.Scans.Report != nil {
			t.Fatal("default snapshot includes an unsolicited report or invented activity")
		}
		gate := insert(`INSERT INTO event_scanner_access(event_id,created_by,label,token_hash,starts_at,ends_at)
		    VALUES($1,$2,'North',md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text),now()-interval '1 hour',now()+interval '1 day')`, f.eventID, f.ownerID)
		run("UPDATE tickets SET validated_by_scanner_access_id=$2 WHERE order_id=$1 AND validated_at<now()-interval '15 minutes'", order, gate)
		for i := 0; i < 2; i++ {
			if err := q.CountOnlineRejection(ctx, db.CountOnlineRejectionParams{EventID: f.eventID, ScannerAccessID: gate, Duplicate: true}); err != nil {
				t.Fatal(err)
			}
		}
		if err := q.CountOnlineRejection(ctx, db.CountOnlineRejectionParams{EventID: f.eventID}); err != nil {
			t.Fatal(err)
		}
		if n, err := q.TouchStudioStation(ctx, db.TouchStudioStationParams{EventID: f.eventID, UserID: f.otherOwnerID, Station: "entry"}); err != nil || n != 1 {
			t.Fatalf("touch: %d %v", n, err)
		}
		for query, expected := range map[string]int{"15": 0, "30": 1, "60&result=duplicates": 2, "15&result=refusals": 0} {
			w := studioResponse(h, owner, event, "gateId="+gate.String()+"&entryMinutes="+query)
			var data studioSnapshot
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &data) != nil || data.Scans.Report == nil || data.Scans.Online != 1 || data.Scans.TotalScanned != 43 {
				t.Fatalf("incomplete report %q: %d %+v", query, w.Code, data.Scans)
			}
			report := data.Scans.Report
			sum := 0
			for _, v := range report.Minutes {
				sum += v
			}
			if sum != expected || len(report.Minutes) != 15 || report.Total != 1 || report.Duplicates == nil || *report.Duplicates != 2 || report.Refusals == nil || *report.Refusals != 0 ||
				len(report.Gates) != 2 || report.Gates[0].Name != "North" || report.Gates[0].Total != 1 || report.Gates[1].ID != "unassigned" || report.Gates[1].Total != 42 {
				t.Fatalf("incorrect gate or interval %q: %+v", query, report)
			}
		}
		run("UPDATE studio_staff_presence SET last_seen_at=now()-interval '80 seconds' WHERE event_id=$1", f.eventID)
		if read().Scans.Online != 0 {
			t.Fatal("expired station still online")
		}
	})
	zone := insert(`INSERT INTO wardrobe_zones(event_id,name,prefix,kind,capacity) VALUES($1,'Main','A','any',10)`, f.eventID)
	run(`INSERT INTO wardrobe_slots(zone_id,number) SELECT $1,n FROM generate_series(1,4) n`, zone)
	run(`INSERT INTO wardrobe_deposits(event_id,zone_id,slot_id,request_id,request_hash,status,items,remaining,reserved_until)
	    SELECT $1,$2,id,gen_random_uuid(),'PRIVATE',
	           CASE number WHEN 1 THEN 'stored' WHEN 4 THEN 'returned' ELSE 'reserved' END,
	           '{"coat":3,"bag":1,"backpack":0}', '{"coat":1,"bag":1,"backpack":0}',
	           now() + CASE WHEN number=3 THEN interval '-1 minute' ELSE interval '1 minute' END
	    FROM wardrobe_slots WHERE zone_id=$2`, f.eventID, zone)
	stock := read().Cloakroom
	if stock.Capacity != 10 || stock.Zones != 1 || stock.Staff != 1 || stock.Occupied != 1 || stock.Reserved != 1 || stock.StoredItems != 2 {
		t.Fatalf("partial returns or expired reservations counted incorrectly: %+v", stock)
	}
	run(`UPDATE wardrobe_zones SET enabled=false WHERE id=$1`, zone)
	stock = read().Cloakroom
	if stock.Capacity != 2 || stock.Occupied+stock.Reserved != 2 || stock.StoredItems != 2 {
		t.Fatal("disabled cloakroom offered free slots or lost custody")
	}

	group := insert(`INSERT INTO friend_groups(owner_id,created_by,name,request_id,request_fingerprint)
	    VALUES($1,$1,'PRIVATE',gen_random_uuid(),'PRIVATE')`, f.otherOwnerID)
	run(`INSERT INTO friend_group_messages(group_id,sender_id,request_id,seq,kind,event_id,content,created_at)
	    VALUES($1,$2,gen_random_uuid(),1,'event',$3,'PRIVATE',now()-interval '8 days'),
	          ($1,$2,gen_random_uuid(),2,'event',$3,'PRIVATE',now()-interval '1 hour'),
	          ($1,$2,gen_random_uuid(),3,'event',$4,'PRIVATE',now()-interval '4 hours')`, group, f.otherOwnerID, f.eventID, f.otherEventID)
	social := read().Social
	if social.Shares != 2 || social.Groups != 1 || social.AttributedTickets == nil || *social.AttributedTickets != 0 {
		t.Fatal("wrong edition, late or out-of-window activity received credit")
	}
	run(`INSERT INTO friend_group_messages(group_id,sender_id,request_id,seq,kind,event_id,content,created_at)
	    VALUES($1,$2,gen_random_uuid(),4,'event',$3,'PRIVATE',now()-interval '3 hours'),
	          ($1,$2,gen_random_uuid(),5,'event',$3,'PRIVATE',now()-interval '4 hours')`, group, f.otherOwnerID, f.eventID)
	plan := insert(`INSERT INTO outing_plans(group_id,owner_id,request_id,title,chosen_event_id)
	    VALUES($1,$2,gen_random_uuid(),'PRIVATE',$3)`, group, f.otherOwnerID, f.eventID)
	run(`INSERT INTO outing_plan_decisions(plan_id,round,event_id) VALUES($1,1,$2)`, plan, f.eventID)
	run(`INSERT INTO outing_plan_options(plan_id,event_id,position) VALUES($1,$2,0)`, plan, f.eventID)
	run(`INSERT INTO outing_attendance(plan_id,user_id,decision_round,answer,responded_at)
	    VALUES($1,$2,1,'yes',now()-interval '3 hours')`, plan, f.otherOwnerID)
	run(`INSERT INTO event_rsvps(event_id,user_id,status) VALUES($1,$2,'going'),($1,$3,'going')`, f.eventID, f.otherOwnerID, f.ownerID)
	social = read().Social
	if social.Shares != 4 || social.Groups != 1 || social.Confirmations != 2 ||
		social.AttributedTickets == nil || *social.AttributedTickets != 43 ||
		social.AttributedRevenueBani == nil || *social.AttributedRevenueBani != 123400 {
		t.Fatalf("group, person, ticket or revenue counted more than once: %+v", social)
	}
	run(`UPDATE orders SET status='refunded' WHERE id=$1`, order)
	got = read()
	if *got.TotalRevenueBani != 0 || *got.Social.AttributedRevenueBani != 0 || *got.Social.AttributedTickets != 0 || got.Scans.TotalScanned != 1 {
		t.Fatal("refund did not reconcile attributed and total sales")
	}
	if got.Scans.Latest == nil || got.Scans.Latest.TicketType != "Invitație" {
		t.Fatal("latest admission was missing or exposed an invitation label")
	}
	run(`DELETE FROM event_scan_rejections WHERE event_id=$1`, f.eventID)
	got = read()
	if got.Scans.Duplicates != nil || got.Scans.Refusals != nil || got.Scans.RecordedSince != nil {
		t.Fatal("unknown historical rejection counts reported as zero")
	}
}

package wardrobe

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

type deskPage struct {
	MatchedDeposits int
	MatchedAudit    *int
	NextCursor      string
	NextAuditCursor string
	StoredItems     int
	Deposits        []receipt
	Audit           []struct{ ID, Action string }
	Zones           []struct {
		Occupied, StoredItems          int
		StoredNumbers, ReservedNumbers []int
	}
}

func TestDeskPresenceIsRecentAndStationScopedForManagers(t *testing.T) {
	f := seed(t)
	_, err := f.pool.Exec(context.Background(), `INSERT INTO studio_staff_presence(event_id,user_id,station,last_seen_at)
 VALUES ($1,$2,'desk',now()),($1,$3,'desk',now()-interval '80 seconds'),($1,$3,'entry',now())`, f.event, f.staff, f.supervisor)
	if err != nil {
		t.Fatal(err)
	}
	for _, actor := range []string{f.owner, f.staff} {
		w := f.request(actor, "GET", "/events/"+f.event+"?places=true", nil)
		var data struct {
			Staff []struct {
				ID     string
				Online *bool
			}
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &data) != nil {
			t.Fatal("cannot read authorized overview")
		}
		if actor != f.owner {
			if len(data.Staff) != 0 {
				t.Fatal("operator received staff details")
			}
			continue
		}
		if len(data.Staff) != 2 {
			t.Fatal("unexpected staff count")
		}
		for _, member := range data.Staff {
			if member.Online == nil || *member.Online != (member.ID == f.staff) {
				t.Fatal("only a recent desk signal should set online")
			}
		}
	}
}

func TestDeskListFiltersAndCursors(t *testing.T) {
	f := seed(t)
	ctx := context.Background()
	run := func(sql string, args ...any) {
		t.Helper()
		if _, err := f.pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	path := "/events/" + f.event + "?counts=true&"
	read := func(query string, deposits, activity int) deskPage {
		t.Helper()
		w := f.request(f.staff, "GET", path+query, nil)
		var page deskPage
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil || page.Deposits == nil || page.Audit == nil || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("list %s failed (%d)", query, w.Code)
		}
		if page.MatchedDeposits != deposits || activity < 0 && page.MatchedAudit != nil || activity >= 0 && (page.MatchedAudit == nil || *page.MatchedAudit != activity) {
			t.Fatalf("list %s wrong counts, got %d deposits and %d audit rows on page", query, page.MatchedDeposits, len(page.Audit))
		}
		return page
	}
	for _, bad := range []string{"zoneId=wrong", "minutes=0", "minutes=16", "status=wrong", "activity=wrong", "item=wrong", "outcome=wrong", "auditBefore=-1", "auditBefore=9223372036854775808", "q=%00"} {
		if w := f.request(f.staff, "GET", path+bad, nil); w.Code != 400 {
			t.Fatalf("invalid parameter %s returned %d", bad, w.Code)
		}
	}
	run(`UPDATE wardrobe_zones SET capacity=70 WHERE id=$1::uuid`, f.zone)
	run(`INSERT INTO wardrobe_slots(zone_id,number) SELECT $1::uuid,generate_series(3,70)`, f.zone)
	run(`INSERT INTO wardrobe_deposits(event_id,user_id,zone_id,slot_id,request_id,request_hash,status,items,remaining,created_at,stored_at)
 SELECT $1::uuid,$2::uuid,$3::uuid,s.id,gen_random_uuid(),'list-test','stored','{"coat":1,"bag":1,"backpack":0}','{"coat":0,"bag":1,"backpack":0}',
 now()-interval '3 hours',now()-CASE WHEN s.number<30 THEN interval '5 minutes' ELSE interval '25 minutes' END
 FROM wardrobe_slots s WHERE s.zone_id=$3::uuid AND s.number<=65`, f.event, f.customer, f.zone)
	reserved := f.cmd(t, f.staff, f.reserve(f.other), 200)
	if reserved.Status != "reserved" {
		t.Fatal("missing reservation")
	}
	inventory := "includeAudit=false&zoneId=" + f.zone
	first := read(inventory+"&status=stored&item=bag", 65, -1)
	if len(first.Deposits) != 60 || first.NextCursor == "" || len(first.Audit) != 0 || first.StoredItems != 65 ||
		len(first.Zones) != 1 || first.Zones[0].StoredNumbers != nil || first.Zones[0].ReservedNumbers != nil {
		t.Fatal("wrong inventory page")
	}
	f.cmd(t, f.owner, Command{Action: "zone", Name: "Desk B", Prefix: "B", Kind: "bag", Capacity: 3}, 200)
	second := read(inventory+"&places=true&status=stored&item=bag&before="+first.NextCursor, 65, -1)
	if len(second.Deposits) != 5 || second.NextCursor != "" {
		t.Fatal("wrong next inventory page")
	}
	if len(second.Zones) != 2 {
		t.Fatal("list criteria hid a zone")
	}
	a, b := second.Zones[0], second.Zones[1]
	if a.Occupied != 66 || a.StoredItems != 65 || len(a.StoredNumbers) != 65 || a.StoredNumbers[64] != 65 ||
		len(a.ReservedNumbers) != 1 || a.ReservedNumbers[0] != 66 || b.Occupied != 0 ||
		b.StoredNumbers == nil || b.ReservedNumbers == nil || b.StoredItems != 0 {
		t.Fatal("expected all occupied numbers, including reservations, independently of filtered pages")
	}
	seen := map[string]bool{}
	for _, row := range append(first.Deposits, second.Deposits...) {
		seen[row.ID] = true
	}
	if len(seen) != 65 {
		t.Fatal("tied inventory timestamps caused duplicate results")
	}
	read(inventory+"&item=coat&status=stored", 0, -1)
	read(inventory+"&item=coat&status=reserved", 1, -1)
	read(inventory+"&item=backpack", 0, -1)
	read(inventory+"&minutes=60", 66, -1)
	read(inventory+"&minutes=15", 30, -1)
	read("includeAudit=false&zoneId="+uuid(), 0, -1)
	read(inventory+"&q=a065", 1, -1)
	read(inventory+"&q=A001", 1, -1)
	read(inventory+"&before="+uuid(), 66, -1)
	run(`UPDATE wardrobe_deposits SET reserved_until=now()-interval '1 minute' WHERE id=$1`, reserved.ID)
	after := read(inventory+"&status=reserved&places=true", 0, -1)
	if after.Zones[0].Occupied != 65 || len(after.Zones[0].ReservedNumbers) != 0 {
		t.Fatal("expired reservation still occupies a place")
	}
	run(`INSERT INTO wardrobe_audit(event_id,deposit_id,actor_id,action)
 SELECT $1::uuid,d.id,$2::uuid,'store' FROM wardrobe_deposits d WHERE d.event_id=$1::uuid AND d.status='stored'`, f.event, f.staff)
	run(`INSERT INTO wardrobe_audit(event_id,deposit_id,actor_id,action,details,created_at)
 SELECT $1::uuid,$2::uuid,$3::uuid,x.action,x.details::jsonb,now()-x.ago FROM (VALUES
 ('customer-confirm','{"approved":false}',interval '2 minutes'),
 ('customer-confirm','{"approved":true}',interval '2 minutes'),
 ('cancel-pickup','{}',interval '25 minutes'),
 ('recover','{}',interval '90 minutes'),
 ('return','{}',interval '1 minute'),
 ('cancel','{}',interval '10 minutes'),
 ('expired','{}',interval '20 minutes')) x(action,details,ago)`, f.event, reserved.ID, f.staff)
	activity := "history=true&includeAudit=true&activity="
	log := read(activity+"drop&outcome=completed", 0, 65)
	if len(log.Audit) != 50 || log.NextAuditCursor == "" {
		t.Fatal("wrong first activity page")
	}
	more := read(activity+"drop&outcome=completed&auditBefore="+log.NextAuditCursor, 0, 65)
	if len(more.Audit) != 15 || more.NextAuditCursor != "" || more.Audit[0].ID == log.NextAuditCursor {
		t.Fatal("wrong second activity page")
	}
	read(activity+"drop&outcome=completed&q=a065", 0, 1)
	read(activity+"drop&outcome=completed&q="+strings.ToUpper(f.customer), 0, 65)
	read(activity+"drop&outcome=completed&q="+strings.ToUpper(f.staff), 0, 65)
	read(activity+"drop&outcome=completed&q=absent", 0, 0)
	read(activity+"drop&outcome=cancelled", 0, 2)
	read(activity+"pickup&outcome=completed", 0, 2)
	read(activity+"pickup&outcome=completed&minutes=60", 0, 1)
	read(activity+"pickup&outcome=cancelled", 0, 2)
	read(activity+"pickup&outcome=cancelled&minutes=15", 0, 1)
	read(activity+"pickup&outcome=completed&auditBefore=1", 0, 2)
	run(`DELETE FROM wardrobe_staff WHERE event_id=$1 AND user_id=$2`, f.event, f.staff)
	for _, actor := range []string{f.staff, f.customer, f.outsider} {
		if w := f.request(actor, "GET", path+activity+"drop&places=true&auditBefore="+log.NextAuditCursor, nil); w.Code != 403 ||
			strings.Contains(w.Body.String(), "matchedAudit") || strings.Contains(w.Body.String(), "storedNumbers") {
			t.Fatal("denied staff received activity")
		}
	}
}

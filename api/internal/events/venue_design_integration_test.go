package events

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/go-chi/chi/v5"
	"pulse-api/internal/auth"
	"pulse-api/internal/venues"
)

func TestVenueDesignVersions(t *testing.T) {
	t.Setenv("SPOTTR_VENUE_MANAGEMENT", "1")
	t.Setenv("SPOTTR_VENUE_RENDER", "1")
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	owner, designer := f.ownerID.String(), f.otherOwnerID.String()
	ctx := context.Background()
	h := venues.Handler{Pool: pool}
	type object = map[string]any
	scalar := func(sql string, args ...any) string {
		t.Helper()
		var result string
		if err := pool.QueryRow(ctx, sql, args...).Scan(&result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	id := func() string { return scalar("select gen_random_uuid()::text") }
	venue := scalar(`insert into venues(status,candidate,profile)values('unclaimed',gen_random_uuid()::text,
 '{"name":"Geometry","city":"Test","address":"Fixture","latitude":44.4268,"longitude":26.1025}') returning id::text`)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() {
		exec("update venues set status='archived',published_version=null where id=$1", venue)
		exec("delete from venue_designs where venue_id=$1", venue)
		exec("delete from venue_memberships where venue_id=$1", venue)
		exec("delete from venue_audit where object_id=$1", venue)
		exec("delete from venues where id=$1", venue)
	})
	exec("insert into venue_memberships(venue_id,user_id,role)values($1,$2,'owner'),($1,$3,'designer')", venue, owner, designer)
	exec("update venues set status='active' where id=$1", venue)

	raw, err := os.ReadFile("../venues/testdata/venue_v2.json")
	if err != nil {
		t.Fatal(err)
	}
	var spec venues.Design
	if err := json.Unmarshal(raw, &spec); err != nil {
		t.Fatal(err)
	}
	request := func(action string, rev int, design *venues.Design) object {
		cmd := object{"venueId": venue, "idempotencyKey": id(), "revision": rev, "action": action, "designSchemaVersion": 2}
		if design != nil {
			cmd["design"] = design
		}
		return cmd
	}
	run := func(handler http.HandlerFunc, user string, cmd object) *httptest.ResponseRecorder {
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("id", venue)
		c := context.WithValue(ctx, chi.RouteCtxKey, rctx)
		c = context.WithValue(c, auth.UserIDKey, user)
		c = context.WithValue(c, auth.RoleKey, "organizer")
		data, _ := json.Marshal(cmd)
		r := httptest.NewRequest("POST", "/?designSchemaVersion=2", bytes.NewReader(data))
		w := httptest.NewRecorder()
		handler(w, r.WithContext(c))
		return w
	}
	invoke := func(handler http.HandlerFunc, user string, cmd object, want int) object {
		t.Helper()
		w := run(handler, user, cmd)
		if w.Code != want {
			t.Fatalf("%v got %d want %d %s", cmd["action"], w.Code, want, w.Body.String())
		}
		var result object
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	public := func() object { return invoke(h.Public, "", nil, 200) }
	legacy := spec
	legacy.SchemaVersion = 1
	legacy.Anchor, legacy.Host, legacy.Zones, legacy.Appearance, legacy.Entrance = nil, nil, nil, nil, nil
	old := request("publish", 0, &legacy)
	delete(old, "designSchemaVersion")
	invoke(h.Change, owner, old, 200)
	if public()["design"].(object)["schemaVersion"] != 1. {
		t.Fatal("legacy publish")
	}
	draft := request("draft", 1, &spec)
	invoke(h.Change, designer, draft, 200)
	invoke(h.Change, designer, draft, 200)
	if public()["design"].(object)["schemaVersion"] != 1. {
		t.Fatal("private conversion exposed")
	}
	if invoke(h.Workspace, owner, nil, 200)["draft"].(object)["schemaVersion"] != 2. {
		t.Fatal("private V2 not recovered")
	}
	invoke(h.Change, designer, request("publish", 2, &spec), 403)
	invoke(h.Change, owner, request("publish", 2, &legacy), 409)
	restore := request("restore", 2, nil)
	restore["version"] = 1
	delete(restore, "designSchemaVersion")
	invoke(h.Change, owner, restore, 409)
	invalid := spec
	invalid.Anchor = &venues.Anchor{LocationRevision: 2}
	invoke(h.Change, owner, request("publish", 2, &invalid), 409)
	invalid = spec
	entrance := *spec.Entrance
	entrance.Longitude += 0.01
	invalid.Entrance = &entrance
	if invoke(h.Change, owner, request("publish", 2, &invalid), 400)["code"] != "INVALID_ENTRANCE" {
		t.Fatal("untrusted entrance accepted")
	}
	// Racing writers both saw revision 2. Exactly one command may publish.
	out := make(chan int, 2)
	start := make(chan struct{})
	for range 2 {
		cmd := request("publish", 2, &spec)
		go func() { <-start; out <- run(h.Change, owner, cmd).Code }()
	}
	close(start)
	a, b := <-out, <-out
	if min(a, b) != 200 || max(a, b) != 409 {
		t.Fatalf("publish statuses %d %d", a, b)
	}
	before := public()
	if before["designVersion"] != 3. || before["design"].(object)["entrance"].(object)["longitude"] != spec.Entrance.Longitude {
		t.Fatal("published entrance did not round trip")
	}
	spec.Sign = "Private update"
	invoke(h.Change, owner, request("draft", 3, &spec), 200)
	if public()["design"].(object)["sign"] == spec.Sign {
		t.Fatal("draft leaked")
	}
	invoke(h.Change, designer, request("unpublish", 4, nil), 403)
	invoke(h.Change, owner, request("unpublish", 4, nil), 200)
	if public()["design"] != nil || invoke(h.Workspace, owner, nil, 200)["draft"].(object)["sign"] != spec.Sign {
		t.Fatal("withdrawal must retain the latest private edit")
	}
	restore = request("restore", 5, nil)
	restore["version"] = 3
	invoke(h.Change, owner, restore, 200)
	if public()["designVersion"] != 6. || public()["design"].(object)["sign"] == spec.Sign {
		t.Fatal("restore did not create an immutable version")
	}
	// A room supported by the roof must survive private edits, a public
	// round trip, an old writer and an explicit historical restore.
	next := spec
	next.SchemaVersion = 3
	room := venues.Space{ID: "salon", Footprint: venues.Polygon{Outer: []venues.Point{{X: 4, Y: 4}, {X: 18, Y: 4}, {X: 18, Y: 14}, {X: 4, Y: 14}}, Holes: [][]venues.Point{}}, Enclosure: "closed", Roof: "skylight", ClearHeight: 3.2, Walls: []venues.RoomWall{}, Door: &venues.RoomDoor{Segment: "4000,14000:4000,4000", Fraction: .5, Width: 2, Type: "sliding"}}
	next.Zones = []venues.Zone{{Kind: "roof", ID: "roof", Level: next.Levels, Whole: true, Polygons: []venues.Polygon{}, Spaces: []venues.Space{room}}}
	next.Appearance = &venues.Appearance{Objects: []venues.Decoration{{ID: "island", Kind: "bar", Bar: "island", ZoneID: "roof", Point: venues.Point{X: 11, Y: 9}, Scale: 1}}}
	modern := func(action string, rev int, d *venues.Design) object {
		cmd := request(action, rev, d)
		cmd["designSchemaVersion"] = 3
		return cmd
	}
	invoke(h.Change, owner, modern("draft", 6, &next), 200)
	if public()["design"].(object)["schemaVersion"] != 2. {
		t.Fatal("private room exposed")
	}
	invoke(h.Change, owner, request("draft", 7, &spec), 409)
	invoke(h.Change, owner, request("publish", 7, &next), 409)
	invoke(h.Change, owner, modern("publish", 7, &next), 200)
	rendered := public()["design"].(object)
	if rendered["zones"].([]any)[0].(object)["spaces"].([]any)[0].(object)["id"] != "salon" || rendered["appearance"].(object)["objects"].([]any)[0].(object)["id"] != "island" {
		t.Fatal("room lost")
	}
	for i, version := range []int{3, 8} {
		back := modern("restore", 8+i, nil)
		back["version"] = version
		invoke(h.Change, owner, back, 200)
	}
	t.Setenv("SPOTTR_VENUE_RENDER", "0")
	if public()["design"] != nil {
		t.Fatal("render disabled")
	}
	t.Setenv("SPOTTR_VENUE_RENDER", "1")
	exec("update venues set location_revision=2 where id=$1", venue)
	if public()["design"] != nil {
		t.Fatal("design survived a material address change")
	}
	if scalar("select count(*)::text from venue_designs where venue_id=$1", venue) != "10" {
		t.Fatal("history lost or duplicate retry")
	}
}

package events

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/go-chi/chi/v5"
	"io"
	"net/http"
	"net/http/httptest"
	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/venues"
	"testing"
	"time"
)

func TestVenueLifecycle(t *testing.T) {
	for _, key := range []string{"MANAGEMENT", "SELECTION", "RENDER"} {
		t.Setenv("SPOTTR_VENUE_"+key, "1")
	}
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	ctx := context.Background()
	h := venues.Handler{Pool: pool}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	scalar := func(sql string, args ...any) string {
		t.Helper()
		var x string
		if err := pool.QueryRow(ctx, sql, args...).Scan(&x); err != nil {
			t.Fatal(err)
		}
		return x
	}
	newID := func() string { return scalar("select gen_random_uuid()::text") }
	key := newID()[:8]
	newUser := func(role string) string {
		return scalar("insert into users(username,email,password_hash,role,is_active) values($1,$2,'test',$3,true) returning id::text", role+key, role+key+"@example.invalid", role)
	}
	admin, ana := newUser("admin"), newUser("user")
	exec("insert into admin_members(user_id,role)values($1,'owner')", admin)
	defer func() {
		exec("delete from events where id=$1", f.eventID)
		exec("delete from venue_claims where applicant=$1", ana)
		exec("delete from venue_memberships where user_id=$1", ana) // archived in cleanup below
		exec("delete from venues where profile->>'name'=$1", "Nova"+key)
		exec("delete from admin_members where user_id=$1", admin)
		exec("delete from users where id=$1 or id=$2", admin, ana)
	}()
	defer func() {
		exec("update venues set status='archived',published_version=null where profile->>'name'=$1", "Nova"+key)
		for _, table := range []string{"venue_invitations", "venue_organizer_partners", "venue_designs", "venue_memberships"} {
			exec("delete from "+table+" where venue_id in(select id from venues where profile->>'name'=$1)", "Nova"+key)
		}
	}()
	type M = map[string]any
	invoke := func(handler http.HandlerFunc, uid string, payload M, resource string, want int) M {
		t.Helper()
		if payload != nil && payload["idempotencyKey"] == nil {
			payload["idempotencyKey"] = newID()
		}
		data, _ := json.Marshal(payload)
		req := httptest.NewRequest("POST", "/", bytes.NewReader(data))
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("id", resource)
		x := context.WithValue(ctx, chi.RouteCtxKey, rctx)
		x = context.WithValue(x, auth.UserIDKey, uid)
		x = context.WithValue(x, auth.RoleKey, "user")
		x = context.WithValue(x, auth.IssuedAtKey, time.Now())
		w := httptest.NewRecorder()
		handler(w, req.WithContext(x))
		if w.Code != want {
			t.Fatalf("%v got %d want %d %s", payload["action"], w.Code, want, w.Body.String())
		}
		var result M
		json.Unmarshal(w.Body.Bytes(), &result)
		return result
	}
	overview := func(uid string) M {
		t.Helper()
		return invoke(func(w http.ResponseWriter, r *http.Request) {
			r.URL.RawQuery = "summary=true"
			h.Mine(w, r)
		}, uid, nil, "", 200)
	}
	p := M{"name": "Nova" + key, "city": "Brașov", "address": "Exemplu 9", "category": "Club", "latitude": 45, "longitude": 26, "floor": "2"}
	request := M{"action": "claim", "profile": p, "relation": "owner", "contact": "ana", "channel": "official"}
	invoke(h.Change, ana, request, "", 403)
	exec("update users set role='organizer' where id=$1", ana)
	claim := invoke(h.Change, ana, request, "", 200)
	// Simulate a pending application created with the previous personal signup.
	exec("update users set role='user' where id=$1", ana)
	role := func(uid string) string { return scalar("select role::text from users where id=$1", uid) }
	if info := overview(ana); info["hasApplications"] != true || len(info["claims"].([]any)) != 0 || info["hasInvitations"] != false {
		t.Fatal("summary must identify pending applications without disclosing their contents")
	}
	if role(ana) != "user" {
		t.Fatal("pending claim granted Studio")
	}
	if claim["id"] != invoke(h.Change, ana, request, "", 200)["id"] {
		t.Fatal("retry created another claim")
	}
	invoke(h.Queue, admin, nil, "", 200)
	approval := M{"action": "approve", "id": claim["id"], "revision": 1, "reason": "checked"}
	t.Run("race to approve the same club", func(t *testing.T) {
		keys := []string{newID(), newID()}
		results := make(chan [2]int, 2)
		start := make(chan struct{})
		for i, k := range keys {
			body, _ := json.Marshal(M{"action": "approve", "id": claim["id"], "revision": 1, "idempotencyKey": k, "reason": "checked"})
			go func() {
				<-start
				request := httptest.NewRequest("POST", "/", bytes.NewReader(body))
				rc := context.WithValue(ctx, auth.UserIDKey, admin)
				rc = context.WithValue(rc, auth.RoleKey, "admin")
				rc = context.WithValue(rc, auth.IssuedAtKey, time.Now())
				w := httptest.NewRecorder()
				h.Review(w, request.WithContext(rc))
				results <- [2]int{w.Code, i}
			}()
		}
		close(start)
		first, second := <-results, <-results
		if first[0] == 409 {
			first, second = second, first
		}
		if first[0] != 200 || second[0] != 409 {
			t.Fatalf("concurrent approvals %d %d", first[0], second[0])
		}
		approval["idempotencyKey"] = keys[first[1]]
	})
	invoke(h.Review, admin, approval, "", 200)
	approval["idempotencyKey"] = newID()
	invoke(h.Review, admin, approval, "", 409)
	venue := scalar("select venue_id::text from venue_memberships where user_id=$1", ana)
	if role(ana) != "organizer" || role(admin) != "admin" || scalar("select count(*)::text from organizer_profiles where user_id=$1", ana) != "0" {
		t.Fatal("approval must enable Studio without fabricating a commercial profile or changing the reviewer")
	}
	t.Run("concurrent duplicate approvals", func(t *testing.T) {
		competing := M{"action": "claim", "profile": p, "contact": "ana", "channel": "official", "relation": "manager"}
		other := invoke(h.Change, f.otherOwnerID.String(), competing, "", 200)
		defer exec("delete from venue_claims where id=$1", other["id"])
		results := make(chan int, 2)
		start := make(chan struct{})
		for range 2 {
			body, _ := json.Marshal(M{"action": "approve", "id": other["id"], "revision": 1, "idempotencyKey": newID(), "reason": "review"})
			go func() {
				<-start
				request := httptest.NewRequest("POST", "/", bytes.NewReader(body))
				context1 := context.WithValue(ctx, auth.UserIDKey, admin)
				context1 = context.WithValue(context1, auth.RoleKey, "admin")
				context1 = context.WithValue(context1, auth.IssuedAtKey, time.Now())
				w := httptest.NewRecorder()
				h.Review(w, request.WithContext(context1))
				results <- w.Code
			}()
		}
		close(start)
		first, second := <-results, <-results
		if first != 409 || second != 409 || scalar("select count(*)::text from venues where profile->>'name'=$1", "Nova"+key) != "1" {
			t.Fatalf("concurrent duplicate approvals %d %d", first, second)
		}
	})
	invoke(h.List, ana, nil, "", 200)
	invoke(h.Mine, ana, nil, "", 200)
	invoke(h.Workspace, f.ownerID.String(), nil, venue, 404)
	invoke(h.Workspace, ana, nil, venue, 200)
	if info := overview(ana); info["hasApplications"] != false || len(info["memberships"].([]any)) != 1 || info["selection"] != true {
		t.Fatal("summary did not reflect the approved club")
	}
	invoke(h.Public, ana, nil, venue, 200)
	invoke(h.Change, ana, M{"action": "remove", "venueId": venue, "id": ana, "revision": 1}, "", 409)
	username := scalar("select username from users where id=$1", f.ownerID)
	inv := invoke(h.Change, ana, M{"action": "invite", "venueId": venue, "role": "manager", "username": username}, "", 200)
	if info := overview(f.ownerID.String()); info["hasInvitations"] != true || len(info["invitations"].([]any)) != 0 {
		t.Fatal("summary must identify a pending invitation without disclosing its contents")
	}
	invoke(h.Change, f.otherOwnerID.String(), M{"action": "accept", "venueId": venue, "id": inv["id"]}, "", 409)
	invoke(h.Change, f.ownerID.String(), M{"action": "accept", "venueId": venue, "id": inv["id"]}, "", 200)
	design := M{"schemaVersion": 1, "placement": "whole", "levels": 2, "height": 3.6, "width": 3, "fraction": 0.5, "intensity": 0.8, "signSize": 1.5, "facade": "#162536", "light": "#ff0050", "roof": "#202020", "footprint": []M{{"x": -14, "y": -9}, {"x": 14, "y": -9}, {"x": 14, "y": 9}, {"x": -14, "y": 9}}, "decor": []string{}}
	invoke(h.Change, ana, M{"action": "draft", "venueId": venue, "revision": 0, "design": design}, "", 200)
	if invoke(h.Public, ana, nil, venue, 200)["design"] != nil {
		t.Fatal("unpublished design exposed")
	}
	invoke(h.Change, ana, M{"action": "publish", "venueId": venue, "revision": 1, "design": design}, "", 400)
	design["confirmed"] = true
	invoke(h.Change, ana, M{"action": "publish", "venueId": venue, "revision": 1, "design": design}, "", 200)
	invoke(h.Change, ana, M{"action": "draft", "venueId": venue, "revision": 1, "design": design}, "", 409)
	if invoke(h.Public, ana, nil, venue, 200)["design"] == nil {
		t.Fatal("missing published design")
	}
	invoke(h.Change, ana, M{"action": "restore", "venueId": venue, "revision": 2, "version": 2}, "", 200)
	handler := NewHandler(db.New(pool), pool)
	update := func(location any, want int) {
		t.Helper()
		r := inventoryRequest(t, f, "", nil)
		var input M
		json.NewDecoder(r.Body).Decode(&input)
		row, err := handler.Queries.GetEventWithStats(ctx, f.eventID)
		if err != nil {
			t.Fatal(err)
		}
		input["expectedUpdatedAt"] = MapFromDBGetEventWithStats(row).UpdatedAt
		input["googlePlaceId"] = ""
		input["locationSelection"] = location
		data, _ := json.Marshal(input)
		r.Body = io.NopCloser(bytes.NewReader(data))
		w := httptest.NewRecorder()
		handler.HandleEditEvent(w, r)
		if w.Code != want {
			t.Fatalf("venue edit %v got %v: %s", location, w.Code, w.Body.String())
		}
	}
	update(nil, 400)
	update(M{"kind": "manual", "name": "A", "city": "C", "address": "str", "latitude": 0}, 400)
	update(M{"kind": "venue", "venueId": venue, "expectedLocationRevision": 2}, 409)
	update(M{"kind": "venue", "venueId": venue, "expectedLocationRevision": 1}, 200)
	if scalar("select count(*)::text from event_venue_links where event_id=$1", f.eventID) != "0" {
		t.Fatal("draft sent request")
	}
	exec("update events set status='published' where id=$1", f.eventID)
	exec("update events set status='published',title='updated' where id=$1", f.eventID)
	if scalar("select count(*)::text from event_venue_links where event_id=$1", f.eventID) != "1" {
		t.Fatal("retry emitted duplicate request")
	}
	link := scalar("select id::text from event_venue_links where event_id=$1 and status='pending'", f.eventID)
	act := M{"venueId": venue, "action": "accept_partner", "id": link, "revision": 1}
	invoke(h.Change, f.ownerID.String(), act, "", 403)
	act["action"] = "accept_once"
	invoke(h.Change, f.ownerID.String(), act, "", 403)
	act["action"] = "accept_partner"
	invoke(h.Change, ana, act, "", 200)
	if len(invoke(h.Public, ana, nil, venue, 200)["events"].([]any)) != 1 {
		t.Fatal("no confirmed event")
	}
	exec("update events set end_time=end_time+interval '1 hour' where id=$1", f.eventID)
	act["action"] = "dispute"
	act["revision"] = 2
	act["reason"] = "wrong"
	act["idempotencyKey"] = newID()
	invoke(h.Change, ana, act, "", 409)
	act["id"] = scalar("select id::text from event_venue_links where event_id=$1 and status='confirmed' and origin='partner' and superseded_at is null", f.eventID)
	act["revision"] = 3
	invoke(h.Change, ana, act, "", 200)
	batch := []EventResponse{{ID: f.eventID.String()}}
	if !handler.hydrate(httptest.NewRecorder(), httptest.NewRequest("GET", "/", nil), batch, false) || !batch[0].LocationDisputed {
		t.Fatal("dispute not projected")
	}
	data, _ := json.Marshal(batch[0])
	if bytes.Contains(data, []byte("latitude")) || bytes.Contains(data, []byte("Nova")) {
		t.Fatal("location disclosure")
	}
	org := invoke(h.Mine, f.ownerID.String(), nil, "", 200)
	if len(org["disputedEditions"].([]any)) != 1 {
		t.Fatal("missing appeal path")
	}
	invoke(h.Change, f.ownerID.String(), M{"venueId": venue, "id": act["id"], "revision": 4, "action": "appeal", "reason": "requested review"}, "", 200)
	delegate := f.otherOwnerID.String()
	exec("update users set role='user' where id=$1", delegate)
	delegateName := scalar("select username from users where id=$1", delegate)
	invite := invoke(h.Change, ana, M{"action": "invite", "role": "designer", "username": delegateName, "venueId": venue}, "", 200)
	accept := M{"action": "accept", "venueId": venue, "id": invite["id"]}
	invoke(h.Change, delegate, accept, "", 200)
	if role(delegate) != "user" {
		t.Fatal("design access granted organizer permissions")
	}
	accept["idempotencyKey"] = newID()
	invoke(h.Change, delegate, accept, "", 409)
	invoke(h.Change, delegate, M{"action": "publish", "venueId": venue, "revision": 3, "design": design}, "", 403)
	draft := M{"action": "draft", "venueId": venue, "revision": 3, "design": design}
	invoke(h.Change, delegate, draft, "", 200)
	invoke(h.Change, ana, M{"action": "remove", "venueId": venue, "id": delegate, "revision": 1}, "", 200)
	invoke(h.Change, delegate, draft, "", 403)
	invoke(h.Workspace, delegate, nil, venue, 404)
	transfer := invoke(h.Change, ana, M{"action": "transfer", "venueId": venue, "username": delegateName}, "", 200)
	invoke(h.Change, delegate, M{"action": "accept", "venueId": venue, "id": transfer["id"]}, "", 200)
	invoke(h.Workspace, ana, nil, venue, 404)
	if role(delegate) != "organizer" || role(ana) != "organizer" {
		t.Fatal("transfer must enable Studio for the new owner and preserve the original organizer")
	}
	if scalar("select user_id::text from venue_memberships where venue_id=$1 and role='owner'", venue) != delegate ||
		scalar("select organizer_id::text from events where id=$1", f.eventID) != f.ownerID.String() {
		t.Fatal("transfer changed the merchant or failed to replace the owner")
	}
}

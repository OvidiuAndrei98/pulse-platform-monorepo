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
		exec("delete from orders where event_id=$1", f.eventID)
		exec("delete from events where id=$1 or organizer_id=$2", f.eventID, ana)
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
	if got := invoke(h.Mine, ana, nil, "", 200)["claims"].([]any)[0].(M); got["channel"] != "official" || got["contact"] != "ana" || got["relation"] != "owner" {
		t.Fatal("missing private application evidence")
	}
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
	t.Run("review changes, reauth and normalized duplicates", func(t *testing.T) {
		proposal := M{"name": "Nova " + key, "address": "Exemplu, 9", "city": "Brasov", "floor": "5", "category": "Club", "latitude": 45, "longitude": 26}
		application := M{"action": "claim", "profile": proposal, "contact": "ana", "channel": "official", "relation": "manager"}
		other := invoke(h.Change, f.otherOwnerID.String(), application, "", 200)
		defer exec("delete from venue_claims where id=$1", other["id"])
		decision := M{"action": "needs_info", "id": other["id"], "revision": 1, "reason": "official channel"}
		invoke(func(w http.ResponseWriter, r *http.Request) {
			h.Review(w, r.WithContext(context.WithValue(r.Context(), auth.IssuedAtKey, time.Now().Add(-15*time.Minute))))
		}, admin, decision, "", 403)
		invoke(h.Review, admin, decision, "", 200)
		application["action"], application["id"], application["revision"], application["channel"], application["idempotencyKey"] = "resubmit", other["id"], 2, "new contact", newID()
		invoke(h.Change, f.otherOwnerID.String(), application, "", 200)
		if got := invoke(h.Review, admin, M{"action": "approve", "id": other["id"], "revision": 3, "reason": "checked"}, "", 409); got["code"] != "VENUE_DUPLICATE_REVIEW" {
			t.Fatal("duplicate not detected")
		}
		invoke(h.Change, f.otherOwnerID.String(), M{"action": "withdraw", "id": other["id"], "revision": 3}, "", 200)
	})
	invoke(h.List, ana, nil, "", 200)
	invoke(h.Mine, ana, nil, "", 200)
	invoke(h.Workspace, f.ownerID.String(), nil, venue, 404)
	invoke(h.Workspace, ana, nil, venue, 200)
	if info := overview(ana); info["hasApplications"] != false || len(info["memberships"].([]any)) != 1 || info["selection"] != true {
		t.Fatal("summary did not reflect the approved club")
	}
	invoke(h.Public, ana, nil, venue, 200)
	t.Run("management selection and rendering are independent", func(t *testing.T) {
		t.Setenv("SPOTTR_VENUE_MANAGEMENT", "0")
		if result := overview(ana); result["management"] != false || result["selection"] != true || result["render"] != true {
			t.Fatal("incorrect club flags")
		}
		if result := invoke(h.Change, ana, M{"action": "profile", "venueId": venue, "revision": 1, "profile": p}, "", 409); result["code"] != "VENUE_READ_ONLY" {
			t.Fatal("write allowed when management disabled")
		}
		t.Setenv("SPOTTR_VENUE_SELECTION", "0")
		if _, ok := parseSelection(httptest.NewRecorder(), httptest.NewRequest("POST", "/", nil), json.RawMessage(`{"kind":"manual","name":"Loc","address":"Street","city":"Town","latitude":40,"longitude":19}`), ""); !ok {
			t.Fatal("manual pin unavailable")
		}
	})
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
	readDetail := func(user string, want int) M {
		t.Helper()
		return invoke(handler.HandleGetEventByID, user, nil, f.eventID.String(), want)
	}
	readDetail("", 404)
	readDetail(f.otherOwnerID.String(), 404)
	readDetail(f.ownerID.String(), 200)
	invoke(handler.HandleSaveEvent, f.otherOwnerID.String(), nil, f.eventID.String(), 404)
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
	if overview(ana)["hasPendingActions"] != true || overview(f.ownerID.String())["hasPendingActions"] != false {
		t.Fatal("invalid decision summary")
	}
	readDetail("", 200)
	invoke(handler.HandleSaveEvent, f.otherOwnerID.String(), nil, f.eventID.String(), 204)
	link := scalar("select id::text from event_venue_links where event_id=$1 and status='pending'", f.eventID)
	act := M{"venueId": venue, "action": "accept_partner", "id": link, "revision": 1}
	invoke(h.Change, f.ownerID.String(), act, "", 403)
	act["action"] = "accept_once"
	invoke(h.Change, f.ownerID.String(), act, "", 403)
	act["action"] = "accept_partner"
	invoke(h.Change, ana, act, "", 200)
	exec("update events set banner_url='https://example.invalid/logo' where id=$1", f.eventID)
	exec(`update venue_designs set spec=spec||jsonb_build_object('appearance',jsonb_build_object('logoEventId',$2::uuid)) where venue_id=$1 and version=3`, venue, f.eventID)
	if design := invoke(h.Public, ana, nil, venue, 200)["design"].(M); design["appearance"].(M)["logoEventId"] != f.eventID.String() {
		t.Fatal("missing eligible logo")
	}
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
	if overview(f.ownerID.String())["hasPartnerships"] != true {
		t.Fatal("missing partner activity")
	}
	order := scalar("insert into orders(event_id,user_id,email,status,total_amount) values($1,$2,'test@example.invalid','completed',50) returning id::text", f.eventID, f.otherOwnerID)
	exec("insert into order_items(order_id,ticket_type_id,quantity,unit_price_ron) values($1,$2,1,50)", order, f.ticketID)
	hash := newID()
	exec("insert into tickets(order_id,ticket_type_id,user_id,validation_hash) values($1,$2,$3,$4)", order, f.ticketID, f.otherOwnerID, hash)
	exec("insert into event_validation_staff(event_id,user_id,added_by) values($1,$2,$3)", f.eventID, f.otherOwnerID, f.ownerID)
	invoke(h.Change, ana, act, "", 200)
	invoke(h.Change, ana, act, "", 200)
	if overview(f.ownerID.String())["hasDisputes"] != true {
		t.Fatal("missing dispute in organizer summary")
	}
	invoke(h.Cases, f.ownerID.String(), nil, "", 403)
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
	assertHidden := func() {
		t.Helper()
		if !handler.hydrate(httptest.NewRecorder(), httptest.NewRequest("GET", "/", nil), batch, false) || !batch[0].LocationDisputed {
			t.Fatal("an unresolved appeal must keep the address private")
		}
		for _, user := range []string{"", f.otherOwnerID.String(), f.ownerID.String()} {
			item := readDetail(user, 200)
			if item["locationDisputed"] != true || item["latitude"] != nil || item["longitude"] != nil || item["locationAddress"] != nil || item["venueId"] != nil || item["venueDesign"] != nil || item["locationName"] != "Locație în curs de confirmare" || item["association"] != nil || item["isLive"] == true {
				t.Fatal("unsafe event detail")
			}
		}
		saved := httptest.NewRecorder()
		fav := httptest.NewRequest("GET", "/", nil)
		handler.HandleListSavedEvents(saved, fav.WithContext(context.WithValue(ctx, auth.UserIDKey, f.otherOwnerID.String())))
		if saved.Code != 200 || !bytes.Contains(saved.Body.Bytes(), []byte("locationDisputed")) || bytes.Contains(saved.Body.Bytes(), []byte("Nova")) {
			t.Fatal("favorites exposed location")
		}
		tickets, err := handler.Queries.GetUserTickets(ctx, f.otherOwnerID)
		if err != nil || len(tickets) != 1 || tickets[0].LocationName != "Locație în curs de confirmare" || tickets[0].ValidationHash != hash {
			t.Fatalf("ticket projection %+v", err)
		}
		orders, err := handler.Queries.ListUserOrders(ctx, f.otherOwnerID)
		if err != nil || len(orders) != 1 || orders[0].LocationName != "Locație în curs de confirmare" || orders[0].TotalAmount != 50 || orders[0].Status != "completed" {
			t.Fatalf("order projection %+v", err)
		}
		if scalar("select public_location_snapshot($1,jsonb_build_object('location','Nova','address','secret','previousLocation','old','previousAddress','hidden'))::text", f.eventID) != "{}" {
			t.Fatal("snapshot exposed location")
		}
		if scalar("select public_location_snapshot(null,jsonb_build_object('address','secret','venue','old'))::text") != "{}" {
			t.Fatal("detached notification repeated a stale address")
		}
		if len(invoke(h.Public, ana, nil, venue, 200)["events"].([]any)) != 0 {
			t.Fatal("public program exposed disputed edition")
		}
		if design := invoke(h.Public, ana, nil, venue, 200)["design"].(M); design["appearance"].(M)["logoEventId"] != nil {
			t.Fatal("public logo exposed disputed edition")
		}
	}
	assertHidden()
	exec("update events set start_time=start_time+interval '1 minute' where id=$1", f.eventID)
	assertHidden()
	if overview(ana)["hasPendingActions"] != true {
		t.Fatal("appeal not actionable")
	}
	space := invoke(h.Workspace, ana, nil, venue, 200)
	req := space["requests"].([]any)[0].(M)
	if req["reviewRequested"] != true || req["appealReason"] != "requested review" || req["status"] != "disputed" {
		t.Fatal("appeal status not preserved")
	}
	currentCase := invoke(h.Cases, admin, nil, "", 200)["items"].([]any)[0].(M)
	if currentCase["id"] != req["id"] || currentCase["tickets"] != float64(1) || currentCase["urgent"] != true || len(currentCase["history"].([]any)) < 2 {
		t.Fatal("admin triage lacks event context")
	}
	invoke(h.Change, ana, M{"action": "accept_partner", "id": req["id"], "revision": req["revision"], "venueId": venue, "reason": "invalid"}, "", 409)
	invoke(h.Change, ana, M{"action": "accept_once", "id": act["id"], "revision": 5, "venueId": venue, "reason": "stale"}, "", 409)
	invoke(h.Review, admin, M{"action": "confirm_location", "id": req["id"], "revision": req["revision"], "venueId": venue}, "", 400)
	decision := M{"action": "confirm_location", "id": req["id"], "revision": req["revision"], "venueId": venue, "reason": "checked"}
	invoke(h.Review, admin, decision, "", 200)
	invoke(h.Review, admin, decision, "", 200)
	decision["idempotencyKey"] = newID()
	invoke(h.Review, admin, decision, "", 409)
	if scalar("select count(*)::text from notifications where user_id=$1 and event_id=$2 and program_change ? 'locationStatus'", f.otherOwnerID, f.eventID) != "2" {
		t.Fatal("expected one notice per public visibility change")
	}
	if scalar("select count(*)::text from notifications where venue_action='edition' and user_id=$1 and event_id=$2 and venue_id=$3", f.ownerID, f.eventID, venue) != "4" {
		t.Fatal("missing edition links")
	}
	exec("update events set start_time=start_time+interval '2 minutes' where id=$1", f.eventID)
	if readDetail("", 200)["venueId"] != venue {
		t.Fatal("resolved case still blocks the club")
	}
	t.Setenv("SPOTTR_VENUE_RENDER", "0")
	if item := readDetail("", 200); item["venueId"] != venue || item["venueDesign"] != nil || item["latitude"] == nil {
		t.Fatal("render disabled lost the factual pin")
	}
	t.Setenv("SPOTTR_VENUE_RENDER", "1")
	t.Run("scheduled publication after partnership revocation and retries", func(t *testing.T) {
		id := scalar(`insert into events (organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,status,publish_at)
		values($1,'scheduled','house','Nova','Brașov','social',45,26,now()+interval '1 day',now()+interval '2 days','scheduled',now()-interval '1 minute') returning id::text`, f.ownerID)
		defer exec("delete from events where id=$1", id)
		exec("insert into event_locations(event_id,venue_id,source,location_revision) values($1,$2,'venue',1)", id, venue)
		if scalar("select count(*)::text from event_venue_links where event_id=$1", id) != "0" {
			t.Fatal("premature request")
		}
		invoke(h.Change, ana, M{"action": "unlink", "venueId": venue, "id": f.ownerID.String(), "revision": 1}, "", 200)
		for range 2 {
			if _, err := handler.Queries.PublishDueEvents(ctx); err != nil {
				t.Fatal(err)
			}
		}
		if scalar("select status from event_venue_links where event_id=$1", id) != "pending" || scalar("select count(*)::text from notifications where user_id=$1 and venue_action='request' and event_id=$2", ana, id) != "1" {
			t.Fatal("invalid scheduled request or duplicate alert")
		}
		request := invoke(h.Workspace, ana, nil, venue, 200)["requests"].([]any)[0].(M)
		invoke(h.Change, ana, M{"action": "decline", "venueId": venue, "id": request["id"], "revision": request["revision"], "reason": "other address"}, "", 200)
		if scalar("select venue_pin_blocked($1,45,26,'Brașov','renamed')::text", id) != "true" {
			t.Fatal("a cosmetic edit released a disputed pin")
		}
		invoke(h.Change, f.ownerID.String(), M{"action": "appeal", "venueId": venue, "id": request["id"], "revision": 2, "reason": "please verify"}, "", 200)
		invoke(h.Change, ana, M{"action": "accept_once", "venueId": venue, "id": request["id"], "revision": 3, "reason": "correct"}, "", 200)
		if scalar("select venue_location_hidden($1)::text", id) != "false" {
			t.Fatal("accepted appeal remains blocked")
		}
		invoke(h.Change, ana, M{"action": "dispute", "venueId": venue, "id": request["id"], "revision": 4, "reason": "wrong"}, "", 200)
		invoke(h.Review, admin, M{"action": "deny_location", "venueId": venue, "id": request["id"], "revision": 5, "reason": "move"}, "", 200)
		exec("update events set start_time=start_time+interval '1 minute' where id=$1", id)
		if scalar("select venue_location_hidden($1)::text", id) != "true" {
			t.Fatal("final rejection leaked after reschedule")
		}
		exec("update event_locations set source='manual', venue_id=null,location_revision=null where event_id=$1", id)
		if scalar("select venue_location_hidden($1)::text", id) != "true" {
			t.Fatal("same pin bypass")
		}
		exec("update events set latitude=46.5,longitude=27.5,city='Elsewhere',location_name='Park' where id=$1", id)
		if scalar("select venue_location_hidden($1)::text", id) != "false" {
			t.Fatal("unrelated address blocked")
		}
		invoke(h.Change, ana, M{"action": "accept_once", "venueId": venue, "id": request["id"], "revision": 6}, "", 409)
	})
	t.Run("own program, cover pagination and stale profile", func(t *testing.T) {
		exec(`with editions as (
		  insert into events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,status,banner_url)
		  select $1,'own','house','Nova','Brașov','social',45,26,now()+interval '1 day',now()+interval '2 days','published','https://example.invalid/photo'
		  from generate_series(1,42) returning id)
		  insert into event_locations(event_id,venue_id,source,location_revision) select id,$2,'venue',1 from editions`, ana, venue)
		defer exec("delete from events where organizer_id=$1", ana)
		first := invoke(h.Workspace, ana, nil, venue, 200)
		if len(first["program"].([]any)) != 40 || len(first["requests"].([]any)) != 0 || first["nextProgramCursor"] == nil {
			t.Fatal("missing or mixed program")
		}
		more := invoke(func(w http.ResponseWriter, r *http.Request) {
			r.URL.RawQuery = "programCursor=" + first["nextProgramCursor"].(string)
			h.Workspace(w, r)
		}, ana, nil, venue, 200)
		var cover M
		for _, item := range more["program"].([]any) {
			if item.(M)["canDecide"] == false {
				cover = item.(M)
				break
			}
		}
		if cover == nil {
			t.Fatal("own events missing from second page")
		}
		p["coverEventId"] = cover["eventId"]
		save := M{"action": "profile", "venueId": venue, "revision": first["venue"].(M)["revision"], "profile": p}
		invoke(h.Change, ana, save, "", 200)
		if invoke(h.Public, ana, nil, venue, 200)["photo"] != "https://example.invalid/photo" {
			t.Fatal("own poster missing")
		}
		save["idempotencyKey"] = newID()
		invoke(h.Change, ana, save, "", 409)
		invoke(h.Change, ana, M{"action": "dispute", "venueId": venue, "id": cover["id"], "revision": 1, "reason": "self"}, "", 403)
		exec("update events set banner_url=null where id=$1", cover["eventId"])
		if result := invoke(h.Public, ana, nil, venue, 200); result["photo"] != nil || result["coverEventId"] != nil {
			t.Fatal("stale poster leaked its edition")
		}
		save["revision"] = invoke(h.Workspace, ana, nil, venue, 200)["venue"].(M)["revision"]
		invoke(h.Change, ana, save, "", 403)
		delete(p, "coverEventId")
	})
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
	expired := invoke(h.Change, ana, M{"action": "transfer", "venueId": venue, "username": delegateName}, "", 200)
	exec("update venue_invitations set expires=now()-interval '1 day' where id=$1", expired["id"])
	invoke(h.Change, delegate, M{"action": "accept", "venueId": venue, "id": expired["id"]}, "", 409)
	declined := invoke(h.Change, ana, M{"action": "transfer", "venueId": venue, "username": delegateName}, "", 200)
	invoke(h.Change, delegate, M{"action": "reject", "venueId": venue, "id": declined["id"]}, "", 200)
	invoke(h.Change, delegate, M{"action": "accept", "venueId": venue, "id": declined["id"]}, "", 409)
	transfer := invoke(h.Change, ana, M{"action": "transfer", "venueId": venue, "username": delegateName}, "", 200)
	transferAccept := M{"action": "accept", "venueId": venue, "id": transfer["id"]}
	rev := invoke(h.Workspace, ana, nil, venue, 200)["venue"].(M)["revision"]
	suspended := invoke(h.Review, admin, M{"action": "suspend", "venueId": venue, "revision": rev, "reason": "review"}, "", 200)
	invoke(h.Change, delegate, transferAccept, "", 409)
	invoke(h.Workspace, ana, nil, venue, 404)
	invoke(h.Public, ana, nil, venue, 404)
	invoke(h.Review, admin, M{"action": "restore", "venueId": venue, "revision": suspended["revision"], "reason": "approved"}, "", 200)
	invoke(h.Change, delegate, M{"action": "transfer", "venueId": venue, "username": username}, "", 403)
	if result := invoke(h.Change, delegate, transferAccept, "", 403); result["code"] != "VENUE_ORGANIZER_REQUIRED" || role(delegate) != "user" || overview(delegate)["hasInvitations"] != true {
		t.Fatal("transfer bypassed organizer enrollment or consumed the invitation")
	}
	exec("delete from organizer_profiles where user_id=$1", delegate)
	invoke(h.Change, delegate, M{"action": "organize", "venueId": venue, "id": newID(), "cui": "123456789", "companyName": "Test Club"}, "", 403)
	invoke(h.Change, delegate, M{"action": "organize", "venueId": venue, "id": transfer["id"], "cui": "123456789", "companyName": "Test Club"}, "", 200)
	if scalar("select verification_status::text from organizer_profiles where user_id=$1", delegate) != "pending" {
		t.Fatal("commercial approval bypassed")
	}
	invoke(h.Change, delegate, transferAccept, "", 200)
	invoke(h.Change, delegate, transferAccept, "", 200)
	transferAccept["idempotencyKey"] = newID()
	invoke(h.Change, delegate, transferAccept, "", 409)
	invoke(h.Workspace, ana, nil, venue, 404)
	if role(delegate) != "organizer" || role(ana) != "organizer" {
		t.Fatal("transfer must enable Studio for the new owner and preserve the original organizer")
	}
	if scalar("select user_id::text from venue_memberships where venue_id=$1 and role='owner'", venue) != delegate ||
		scalar("select organizer_id::text from events where id=$1", f.eventID) != f.ownerID.String() {
		t.Fatal("transfer changed the merchant or failed to replace the owner")
	}
}

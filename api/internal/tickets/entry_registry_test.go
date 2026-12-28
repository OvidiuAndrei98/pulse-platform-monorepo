package tickets

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
)

func TestEntryCodeFormat(t *testing.T) {
	if normalizeEntryCode("1234-abcd efgh") != "1234ABCDEFGH" {
		t.Fatal("formatted code rejected")
	}
	for _, input := range []string{"", "1234567890", "1234567890OI", "1234567890<>", "1234567890é"} {
		if normalizeEntryCode(input) != "" {
			t.Fatal("invalid code accepted")
		}
	}
	if registryHolder("Ana Maria Popescu") != "Ana P." || registryHolder("email@example.invalid") != "" {
		t.Fatal("roster must minimize holder information")
	}
}

func TestTicketRegistryIntegration(t *testing.T) {
	dsn := os.Getenv("TICKET_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires a migrated local spottr_ticket_test database")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || cfg.ConnConfig.Database != "spottr_ticket_test" {
		t.Fatal("refusing non-isolated test database")
	}
	cfg.MaxConns = 4
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	one := func(q string, args ...any) string {
		t.Helper()
		var v string
		if err := pool.QueryRow(ctx, q, args...).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	run := func(q string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	user := func(name string) string {
		return one(`INSERT INTO users(username,email,password_hash,role,is_active) VALUES($1,$2,'test','user',true) RETURNING id::text`, fmt.Sprintf("%s%d", name, time.Now().UnixNano()), fmt.Sprintf("%s%d@example.invalid", name, time.Now().UnixNano()))
	}
	owner, staff, holder := user("owner"), user("staff"), user("holder")
	defer pool.Exec(ctx, `DELETE FROM users WHERE id=ANY($1::uuid[])`, []string{owner, staff, holder})
	makeEvent := func() string {
		return one(`INSERT INTO events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,google_place_id,status) VALUES($1,'Registry QA','house','QA','Bucuresti','social',44,26,now(),now()+interval '1 day','registry-qa','published') RETURNING id::text`, owner)
	}
	event, other := makeEvent(), makeEvent()
	defer pool.Exec(ctx, `DELETE FROM events WHERE id=ANY($1::uuid[])`, []string{event, other})
	run(`INSERT INTO event_validation_staff(event_id,user_id,added_by) VALUES($1,$2,$3)`, event, staff, owner)
	tier := one(`INSERT INTO ticket_types(event_id,name,price_ron,capacity,tickets_sold,start_sales,end_sales) VALUES($1,'VIP',50,100,3,now(),now()+interval '1 day') RETURNING id::text`, event)
	order := one(`INSERT INTO orders(user_id,event_id,email,status,total_amount) VALUES($1,$2,'registry@example.invalid','completed',150) RETURNING id::text`, holder, event)
	defer pool.Exec(ctx, `DELETE FROM orders WHERE id=$1`, order)
	ticket := func() string {
		return one(`INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash) VALUES($1,$2,$3,md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text)) RETURNING id::text`, order, tier, holder)
	}
	a, b, c := ticket(), ticket(), ticket()
	codeFor := func(id string) string { return one(`SELECT code FROM ticket_entry_codes WHERE ticket_id=$1`, id) }
	code, old, refund := codeFor(a), codeFor(b), codeFor(c)
	hash := one(`SELECT validation_hash FROM tickets WHERE id=$1`, a)
	if normalizeEntryCode(code) == "" || code == old || code == refund {
		t.Fatal("missing or duplicate code")
	}
	h := NewHandler(db.New(pool), pool, "https://example.invalid")
	var holderID pgtype.UUID
	if err := holderID.Scan(holder); err != nil {
		t.Fatal(err)
	}
	owned, err := h.Queries.GetUserTickets(ctx, holderID)
	if err != nil || len(owned) != 3 {
		t.Fatalf("reading holder tickets: %v", err)
	}
	for _, row := range owned {
		if MapUserTicket(row).ManualCode == "" {
			t.Fatal("missing eligible holder code")
		}
	}
	call := func(handler http.HandlerFunc, actor, event string, payload map[string]any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(payload)
		r := httptest.NewRequest("POST", "/", strings.NewReader(string(raw)))
		route := chi.NewRouteContext()
		route.URLParams.Add("id", event)
		requestCtx := context.WithValue(ctx, auth.UserIDKey, actor)
		w := httptest.NewRecorder()
		handler(w, r.WithContext(context.WithValue(requestCtx, chi.RouteCtxKey, route)))
		return w
	}
	t.Run("committed snapshots reach other instances and revocation ends the stream", func(t *testing.T) {
		id := makeEvent()
		defer pool.Exec(ctx, "DELETE FROM events WHERE id=$1", id)
		run("INSERT INTO event_validation_staff(event_id,user_id,added_by) VALUES($1,$2,$3)", id, staff, owner)
		kind := one("INSERT INTO ticket_types(event_id,name,price_ron,capacity,tickets_sold,start_sales,end_sales) VALUES($1,'General',0,100,100,now(),now()+interval '1 day') RETURNING id::text", id)
		purchase := one("INSERT INTO orders(user_id,event_id,email,status,total_amount) VALUES($1,$2,'test@example.invalid','completed',0) RETURNING id::text", holder, id)
		defer pool.Exec(ctx, "DELETE FROM orders WHERE id=$1", purchase)
		run(`INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash)
		SELECT $1,$2,$3,md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text) FROM generate_series(1,100)`, purchase, kind, holder)
		observer := NewHandler(db.New(pool), pool, "https://example.invalid")
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			route := chi.NewRouteContext()
			route.URLParams.Add("id", id)
			ctx := context.WithValue(r.Context(), auth.UserIDKey, staff)
			observer.HandleStreamAdmissions(w, r.WithContext(context.WithValue(ctx, chi.RouteCtxKey, route)))
		}))
		defer server.Close()
		client := server.Client()
		client.Timeout = 12 * time.Second
		res, err := client.Get(server.URL)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		stream := bufio.NewScanner(res.Body)
		next := func() int {
			t.Helper()
			for stream.Scan() {
				if stream.Text() == "" {
					continue
				}
				var totals struct{ TotalTickets, TotalScanned int }
				if json.Unmarshal([]byte(strings.TrimPrefix(stream.Text(), "data: ")), &totals) != nil || totals.TotalTickets != 100 {
					t.Fatal("invalid SSE payload")
				}
				return totals.TotalScanned
			}
			t.Fatalf("premature end of stream: %v", stream.Err())
			return -1
		}
		if next() != 0 {
			t.Fatal("wrong initial snapshot")
		}
		var eventUUID pgtype.UUID
		if err := eventUUID.Scan(id); err != nil {
			t.Fatal(err)
		}
		elapsed := make([]time.Duration, 0, 100)
		propagation := make([]time.Duration, 0, 5)
		for i := 1; i <= 100; i++ {
			credential := one("SELECT validation_hash FROM tickets WHERE order_id=$1 AND NOT is_validated LIMIT 1", purchase)
			attempt := one("SELECT gen_random_uuid()::text")
			start := time.Now()
			w := call(h.HandleValidateTicket, owner, id, map[string]any{"validationHash": credential, "attemptId": attempt})
			elapsed = append(elapsed, time.Since(start))
			var receipt TicketValidationResponse
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &receipt) != nil || receipt.Status != "valid" {
				t.Fatalf("scan %d: %d %s", i, w.Code, receipt.Status)
			}
			if i%20 == 0 {
				at := time.Now()
				for next() < i {
				}
				propagation = append(propagation, time.Since(at))
			}
		}
		run("DELETE FROM event_validation_staff WHERE event_id=$1", id)
		h.publishAdmission(ctx, eventUUID)
		for stream.Scan() {
			if stream.Text() != "" {
				t.Fatal("data after revocation")
			}
		}
		if stream.Err() != nil {
			t.Fatalf("expected clean close on revocation: %v", stream.Err())
		}
		sort.Slice(elapsed, func(i, j int) bool { return elapsed[i] < elapsed[j] })
		sort.Slice(propagation, func(i, j int) bool { return propagation[i] < propagation[j] })
		t.Logf("handler through commit + notify n=100 p50=%s p95=%s; last response to remote count n=5 p50=%s p95=%s", elapsed[49], elapsed[94], propagation[2], propagation[4])
	})
	totals := func(actor string, status, tickets, scanned int) {
		t.Helper()
		w := call(func(w http.ResponseWriter, r *http.Request) {
			r.URL.RawQuery = "totalsOnly=true"
			h.HandleSearchValidationTickets(w, r)
		}, actor, event, map[string]any{"limit": 1})
		if w.Code != status || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("unexpected totals response: %d", w.Code)
		}
		if status == 200 {
			var body ticketRegistryResponse
			if json.Unmarshal(w.Body.Bytes(), &body) != nil || body.Tickets == nil || len(body.Tickets) != 0 ||
				body.NextCursor != "" || body.TotalTickets != tickets || body.TotalScanned != scanned || body.TicketTypes != nil {
				t.Fatal("wrong counters or unexpected roster data")
			}
		}
	}
	totals(owner, 200, 3, 0)
	totals(holder, 403, 0, 0)
	t.Run("temporary access follows current edition hours and revocation", func(t *testing.T) {
		key, _, err := auth.GenerateSecureToken()
		if err != nil {
			t.Fatal(err)
		}
		t.Setenv("JWT_SECRET", key)
		target := makeEvent()
		defer pool.Exec(ctx, "DELETE FROM events WHERE id=$1", target)
		now := time.Now().UTC().Truncate(time.Second)
		start, end := now.Add(-time.Hour), now.Add(time.Hour)
		setHours := func(from, to time.Time) {
			run("UPDATE events SET start_time=$2,end_time=$3 WHERE id=$1", target, from, to)
		}
		setHours(start, end)
		issue := func(actor string, from, to time.Time, want int) CreateScannerAccessResponse {
			t.Helper()
			w := call(h.HandleCreateScannerAccess, actor, target, map[string]any{"label": "Poartă", "startsAt": from, "endsAt": to})
			var data CreateScannerAccessResponse
			if w.Code != want || (want == 201 && (json.Unmarshal(w.Body.Bytes(), &data) != nil || w.Header().Get("Cache-Control") != "no-store")) {
				t.Fatalf("issue access got %d want %d", w.Code, want)
			}
			return data
		}
		issue(holder, start, end, 403)
		issue(owner, start, now.Add(-time.Minute), 400)
		issue(owner, start.Add(-time.Second), end, 400)
		issue(owner, start, end.Add(time.Second), 400)
		link := issue(owner, start, end, 201)
		parsed, err := url.Parse(link.URL)
		if err != nil || parsed.RawQuery != "" {
			t.Fatal("sensitive temporary link query")
		}
		fragment, err := url.ParseQuery(parsed.Fragment)
		if err != nil || fragment.Get("token") == "" {
			t.Fatal("missing temporary link")
		}
		open := func(want int) ScannerSessionResponse {
			t.Helper()
			w := call(h.HandleCreateScannerSession, "", target, map[string]any{"token": fragment.Get("token")})
			var data ScannerSessionResponse
			if w.Code != want || (want == 200 && (json.Unmarshal(w.Body.Bytes(), &data) != nil || w.Header().Get("Cache-Control") != "no-store")) {
				t.Fatalf("temporary session got %d want %d", w.Code, want)
			}
			return data
		}
		session := open(200)
		if session.ExpiresAt != link.EndsAt {
			t.Fatal("session does not end at access deadline")
		}
		validate := func(want int) {
			t.Helper()
			w := call(func(w http.ResponseWriter, r *http.Request) {
				r.Header.Set("Authorization", "Bearer "+session.SessionToken)
				auth.ScannerAuthMiddleware(http.HandlerFunc(h.HandleQuickValidateTicket)).ServeHTTP(w, r)
			}, "", target, map[string]any{"validationHash": strings.Repeat("0", 64)})
			if w.Code != want {
				t.Fatalf("temporary validate got %d want %d", w.Code, want)
			}
		}
		validate(404) // Authorized session, unknown QR.
		t.Run("a temporary scanner admits invitations and recovers only its own attempt", func(t *testing.T) {
			invite := one(`INSERT INTO invitation_tickets(event_id,created_by,label,validation_hash)
			 VALUES($1,$2,'Private Guest',md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text)) RETURNING validation_hash`, target, owner)
			scan := func(id, hash string) *httptest.ResponseRecorder {
				return call(func(w http.ResponseWriter, r *http.Request) {
					r.Header.Set("Authorization", "Bearer "+session.SessionToken)
					auth.ScannerAuthMiddleware(http.HandlerFunc(h.HandleQuickValidateTicket)).ServeHTTP(w, r)
				}, "", target, map[string]any{"validationHash": hash, "attemptId": id})
			}
			attempt := one("SELECT gen_random_uuid()::text")
			for i, want := range []string{"valid", "valid", "already_validated"} {
				if i == 2 {
					attempt = one("SELECT gen_random_uuid()::text")
				}
				w := scan(attempt, invite)
				var data struct {
					Status   string
					Replayed bool
				}
				if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &data) != nil || data.Status != want || data.Replayed != (i == 1) || strings.Contains(w.Body.String(), "Private Guest") {
					t.Fatalf("scan %d returned HTTP %d status %q replay %t", i, w.Code, data.Status, data.Replayed)
				}
			}
			if scan(attempt, strings.Repeat("0", 64)).Code != 409 {
				t.Fatal("attempt ID must not authorize a different document")
			}
			if one("SELECT validated_by_scanner_access_id::text FROM invitation_tickets WHERE validation_hash=$1", invite) != link.ID {
				t.Fatal("wrong temporary actor")
			}
		})
		setHours(now.Add(time.Minute), end)
		open(403)
		validate(403)
		setHours(start, now.Add(-time.Minute))
		open(403)
		validate(403)
		setHours(start, now.Add(10*time.Minute))
		if open(200).ExpiresAt != now.Add(10*time.Minute).Format(time.RFC3339) {
			t.Fatal("temporary session outlives shortened event")
		}
		run("UPDATE events SET status='cancel_pending' WHERE id=$1", target)
		issue(owner, start, end, 409)
		open(403)
		validate(403)
		run("UPDATE events SET status='published' WHERE id=$1", target)
		w := call(func(w http.ResponseWriter, r *http.Request) {
			chi.RouteContext(r.Context()).URLParams.Add("accessId", link.ID)
			h.HandleRevokeScannerAccess(w, r)
		}, owner, target, nil)
		if w.Code != 204 {
			t.Fatal("could not revoke temporary link")
		}
		open(403)
		validate(403)
	})
	t.Run("partition is exclusive across offline and central gates", func(t *testing.T) {
		t.Setenv("SPOTTR_EXCLUSIVE_ENTRY", "1")
		target := makeEvent()
		defer pool.Exec(ctx, "DELETE FROM events WHERE id=$1", target)
		hash := one("INSERT INTO invitation_tickets(event_id,created_by,label,validation_hash) VALUES($1,$2,'Guest',md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text)) RETURNING validation_hash", target, owner)
		device := one("SELECT gen_random_uuid()::text")
		gate := one("SELECT (1+get_byte(sha256(convert_to($1,'UTF8')),0)%2)::text", hash)
		pack := func(g, d string, want int) OfflineValidationSnapshotResponse {
			w := call(func(w http.ResponseWriter, r *http.Request) {
				r.URL.RawQuery = "version=3&gate=" + g + "&gates=2&deviceId=" + d
				h.HandleCreateOfflineSnapshot(w, r)
			}, owner, target, nil)
			if w.Code != want {
				t.Fatalf("pack %d want %d", w.Code, want)
			}
			var result OfflineValidationSnapshotResponse
			if want == 200 && json.Unmarshal(w.Body.Bytes(), &result) != nil {
				t.Fatal("bad pack")
			}
			return result
		}
		a := pack(gate, device, 200)
		if again := pack(gate, device, 200); again.SnapshotID != a.SnapshotID || again.ExpiresAt != a.ExpiresAt {
			t.Fatal("lost response created another authority")
		}
		if len(a.Tickets) != 1 || a.Tickets[0].ValidationHash == hash || len(a.Tickets[0].Windows) != 1 {
			t.Fatal("missing protected invitation")
		}
		pack(gate, one("SELECT gen_random_uuid()::text"), 409)
		other := "1"
		if gate == "1" {
			other = "2"
		}
		if len(pack(other, one("SELECT gen_random_uuid()::text"), 200).Tickets) != 0 {
			t.Fatal("ticket assigned twice")
		}
		w := call(h.HandleValidateTicket, owner, target, map[string]any{"validationHash": hash})
		if w.Code != 200 || !strings.Contains(w.Body.String(), "other_gate") {
			t.Fatal("central writer must yield to exclusive device")
		}
		request := SyncOfflineTicketScansRequest{SnapshotID: a.SnapshotID, DeviceID: device, Scans: []OfflineTicketScanPayload{{ClientScanID: one("SELECT gen_random_uuid()::text"), ValidationHash: a.Tickets[0].ValidationHash, ScannedAt: time.Now().UTC().Format(time.RFC3339Nano)}}}
		for range 2 {
			w = call(h.HandleSyncOfflineScans, owner, target, map[string]any{"deviceId": device, "snapshotId": a.SnapshotID, "scans": request.Scans})
			if w.Code != 200 || !strings.Contains(w.Body.String(), "accepted") {
				t.Fatalf("expected offline acceptance on delivery and retry, got %d", w.Code)
			}
		}
		request.Scans[0].ScannedAt = time.Now().Add(20 * time.Millisecond).UTC().Format(time.RFC3339Nano)
		w = call(h.HandleSyncOfflineScans, owner, target, map[string]any{"deviceId": device, "snapshotId": a.SnapshotID, "scans": request.Scans})
		if w.Code != 200 || !strings.Contains(w.Body.String(), "attempt_mismatch") {
			t.Fatal("mismatched replay accepted")
		}
		late := one("INSERT INTO invitation_tickets(event_id,created_by,label,validation_hash) VALUES($1,$2,'Late',md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text)) RETURNING validation_hash", target, owner)
		w = call(h.HandleValidateTicket, owner, target, map[string]any{"validationHash": late})
		if w.Code != 200 || !strings.Contains(w.Body.String(), `"status":"valid"`) {
			t.Fatalf("unassigned sale must remain online only: %d", w.Code)
		}
	})
	t.Run("invitation batch boundaries and revocation", func(t *testing.T) {
		target := makeEvent()
		defer pool.Exec(ctx, "DELETE FROM events WHERE id=$1", target)
		tierID := one(`INSERT INTO ticket_types(event_id,name,price_ron,capacity,start_sales,end_sales)
			VALUES($1,'General',0,200,now(),now()+interval '1 day') RETURNING id::text`, target)
		create := func(actor, tier string, quantity any, want int) []map[string]any {
			t.Helper()
			input := map[string]any{"label": "Friends", "ticketTypeId": tier}
			if quantity != nil {
				input["quantity"] = quantity
			}
			w := call(h.HandleCreateInvitation, actor, target, input)
			var result []map[string]any
			if w.Code != want || (want == 201 && json.Unmarshal(w.Body.Bytes(), &result) != nil) {
				t.Fatalf("batch size %v got %d want %d", quantity, w.Code, want)
			}
			return result
		}
		create(holder, tierID, 1, 403)
		create(owner, tier, 1, 400)
		for _, invalid := range []any{-1, 0, 1.5, 101} {
			create(owner, tierID, invalid, 400)
		}
		single := create(owner, tierID, nil, 201)
		batch := create(owner, tierID, 100, 201)
		if len(single) != 1 || len(batch) != 100 || single[0]["batchId"] == batch[0]["batchId"] {
			t.Fatal("unexpected invitation grouping")
		}
		keys := map[string]bool{}
		for i, item := range batch {
			hash, _ := item["validationHash"].(string)
			if _, ok := parseValidationHash(hash); !ok || keys[hash] || item["batchId"] != batch[0]["batchId"] || item["batchIndex"] != float64(i+1) {
				t.Fatal("invalid or duplicate batch key")
			}
			keys[hash] = true
		}
		revoke := func(index int, want int) {
			t.Helper()
			w := call(func(w http.ResponseWriter, r *http.Request) {
				chi.RouteContext(r.Context()).URLParams.Add("invitationId", batch[index]["id"].(string))
				h.HandleRevokeInvitation(w, r)
			}, owner, target, nil)
			if w.Code != want {
				t.Fatalf("revoke got %d want %d", w.Code, want)
			}
		}
		revoke(0, 204)
		revoke(0, 409)
		run("UPDATE invitation_tickets SET validated_at=now() WHERE id=$1", batch[1]["id"])
		revoke(1, 409)
	})
	t.Run("a QR from another edition is rejected without leaking its details", func(t *testing.T) {
		target := makeEvent()
		defer pool.Exec(ctx, `DELETE FROM events WHERE id=$1`, target)
		payload := map[string]any{"validationHash": hash}
		w := call(h.HandleValidateTicket, owner, target, payload)
		var errorBody map[string]string
		if w.Code != 404 || json.Unmarshal(w.Body.Bytes(), &errorBody) != nil ||
			errorBody["code"] != "TICKET_WRONG_EVENT" || errorBody["error"] == "" || len(errorBody) != 2 {
			t.Fatal("wrong edition classification missing or private fields returned")
		}
		for _, private := range []string{hash, event, a, holder, "VIP", "Registry QA"} {
			if strings.Contains(w.Body.String(), private) {
				t.Fatal("wrong edition exposed ticket data")
			}
		}
		if denied := call(h.HandleValidateTicket, staff, target, payload); denied.Code != 403 ||
			strings.Contains(denied.Body.String(), "TICKET_WRONG_EVENT") {
			t.Fatal("an unassigned scanner received a ticket verdict")
		}
		unknown := call(h.HandleValidateTicket, owner, target, map[string]any{"validationHash": strings.Repeat("0", 64)})
		if unknown.Code != 404 || strings.Contains(unknown.Body.String(), "TICKET_WRONG_EVENT") {
			t.Fatal("unknown QR classified as a different edition")
		}
		totals(owner, 200, 3, 0)
	})
	t.Run("one admission on the same edition", func(t *testing.T) {
		read := func(query string, totalsOnly bool, want, scanned int) ticketRegistryResponse {
			t.Helper()
			limit := 30
			if totalsOnly {
				limit = 1
			}
			w := call(func(w http.ResponseWriter, r *http.Request) {
				if totalsOnly {
					r.URL.RawQuery = "totalsOnly=true"
				}
				h.HandleSearchValidationTickets(w, r)
			}, owner, other, map[string]any{"limit": limit, "query": query})
			var body ticketRegistryResponse
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &body) != nil || body.Tickets == nil ||
				body.TotalTickets != want || body.TotalScanned != scanned || totalsOnly && len(body.Tickets) != 0 {
				t.Fatalf("registry mismatch (status %d, totalsOnly %t)", w.Code, totalsOnly)
			}
			return body
		}
		read("", true, 0, 0)
		if page := read("", false, 0, 0); len(page.Tickets) != 0 || page.TicketTypes == nil || len(*page.TicketTypes) != 0 {
			t.Fatal("wrong edition returned")
		}
		tierID := one(`INSERT INTO ticket_types(event_id,name,price_ron,capacity,tickets_sold,start_sales,end_sales) VALUES($1,'General',50,10,1,now(),now()+interval '1 day') RETURNING id::text`, other)
		orderID := one(`INSERT INTO orders(user_id,event_id,email,status,total_amount) VALUES($1,$2,'test@example.invalid','completed',50) RETURNING id::text`, holder, other)
		defer pool.Exec(ctx, `DELETE FROM orders WHERE id=$1`, orderID)
		id := one(`INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash) VALUES($1,$2,$3,md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text)) RETURNING id::text`, orderID, tierID, holder)
		read("", true, 1, 0)
		for _, query := range []string{"", "HOLDER", codeFor(id)} {
			page := read(query, false, 1, 0)
			if len(page.Tickets) != 1 || page.Tickets[0].TicketID != id || page.Tickets[0].ValidatedAt != "" {
				t.Fatal("single admission missing from roster")
			}
		}
		if w := call(h.HandleValidateManualTicket, owner, other, map[string]any{"code": codeFor(id)}); w.Code != 200 {
			t.Fatalf("admission failed: %d", w.Code)
		}
		read("", true, 1, 1)
		if page := read("", false, 1, 1); len(page.Tickets) != 1 || page.Tickets[0].ValidatedAt == "" {
			t.Fatal("confirmed admission absent from roster")
		}
	})
	totals(owner, 200, 3, 0)
	search := func(query, cursor string) ticketRegistryResponse {
		t.Helper()
		w := call(h.HandleSearchValidationTickets, staff, event, map[string]any{"query": query, "limit": 2, "cursor": cursor})
		var body ticketRegistryResponse
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &body) != nil {
			t.Fatalf("roster request failed: %d", w.Code)
		}
		for _, secret := range []string{code, hash, old, refund, "@example.invalid", "validationHash", "manualCode"} {
			if strings.Contains(w.Body.String(), secret) {
				t.Fatal("private data exposed in roster")
			}
		}
		if w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("roster must not be cached")
		}
		return body
	}
	if w := call(h.HandleSearchValidationTickets, holder, event, map[string]any{}); w.Code != 403 {
		t.Fatal("holder has unintended access")
	}
	page := search("HOLDER", "")
	if page.TotalTickets != 3 || len(page.Tickets) != 2 || page.NextCursor == "" || len(search("holder", page.NextCursor).Tickets) != 1 {
		t.Fatal("name search or pagination failed")
	}
	if p := search(code, ""); len(p.Tickets) != 1 || p.Tickets[0].TicketID != a {
		t.Fatal("exact code search failed")
	}
	if len(search(code[:8], "").Tickets) != 0 {
		t.Fatal("partial credential search allowed")
	}
	manual := func(actor, event, code string) *httptest.ResponseRecorder {
		return call(h.HandleValidateManualTicket, actor, event, map[string]any{"code": code})
	}
	if manual(owner, other, code).Code != 404 {
		t.Fatal("wrong event admitted")
	}
	run(`UPDATE tickets SET user_id=$2,validation_hash=md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text) WHERE id=$1`, b, owner)
	if codeFor(b) == old || manual(owner, event, old).Code != 404 {
		t.Fatal("transfer did not revoke old credential")
	}
	const competitors = 20
	results := make(chan *httptest.ResponseRecorder, competitors)
	for i := range competitors {
		attempt := one("SELECT gen_random_uuid()::text")
		go func() {
			if i%2 == 0 {
				results <- call(h.HandleValidateManualTicket, staff, event, map[string]any{"code": code, "attemptId": attempt})
			} else {
				results <- call(h.HandleValidateTicket, owner, event, map[string]any{"validationHash": hash, "attemptId": attempt})
			}
		}()
	}
	counts := map[string]int{}
	for range competitors {
		w := <-results
		var result TicketValidationResponse
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &result) != nil {
			t.Fatalf("simultaneous validation failed: %d", w.Code)
		}
		counts[result.Status]++
	}
	if counts["valid"] != 1 || counts["already_validated"] != competitors-1 || search("", "").TotalScanned != 1 {
		t.Fatal("admission was not atomic")
	}
	checkRejections := func(edition string, duplicates, refusals int) {
		t.Helper()
		var gotDuplicates, gotRefusals int
		if err := pool.QueryRow(ctx, `SELECT duplicates,refusals FROM event_scan_rejections WHERE event_id=$1`, edition).Scan(&gotDuplicates, &gotRefusals); err != nil ||
			gotDuplicates != duplicates || gotRefusals != refusals {
			t.Fatalf("rejected scans for edition: duplicates %d, refusals %d, error %v", gotDuplicates, gotRefusals, err)
		}
	}
	checkRejections(event, competitors-1, 1)
	checkRejections(other, 0, 1)
	invite := one(`INSERT INTO invitation_tickets(event_id,created_by,label,validation_hash)
	 VALUES($1,$2,'Guest QA',md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text)) RETURNING validation_hash`, event, owner)
	var invited TicketValidationResponse
	if w := call(h.HandleValidateTicket, staff, event, map[string]any{"validationHash": invite}); w.Code != 200 ||
		json.Unmarshal(w.Body.Bytes(), &invited) != nil || invited.Status != "valid" || invited.EventTitle != "Registry QA" {
		t.Fatal("missing invitation QR result or edition title")
	}
	if page := search("guest", ""); page.TotalScanned != 2 || len(page.Tickets) != 1 || page.Tickets[0].ValidatedAt == "" {
		t.Fatal("missing invitation admission")
	}
	t.Run("Studio orders admissions before pagination", func(t *testing.T) {
		seen := map[string]bool{}
		cursor, previous := "", ""
		for i := 0; i < 4; i++ {
			w := call(func(w http.ResponseWriter, r *http.Request) {
				r.URL.RawQuery = "order=admission"
				h.HandleSearchValidationTickets(w, r)
			}, staff, event, map[string]any{"limit": 1, "cursor": cursor})
			var page ticketRegistryResponse
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil || len(page.Tickets) != 1 {
				t.Fatalf("unexpected registry page %d, status %d", i, w.Code)
			}
			item := page.Tickets[0]
			if seen[item.TicketID] || (item.ValidatedAt == "") != (i < 2) ||
				(previous != "" && item.ValidatedAt > previous) {
				t.Fatalf("unexpected admission order on page %d", i)
			}
			seen[item.TicketID] = true
			cursor, previous = page.NextCursor, item.ValidatedAt
			if (cursor == "") != (i == 3) {
				t.Fatalf("unexpected cursor on page %d", i)
			}
		}
	})
	t.Run("filters apply before cursor pagination and preserve event totals", func(t *testing.T) {
		run(`INSERT INTO ticket_types(event_id,name,price_ron,capacity,tickets_sold,start_sales,end_sales) VALUES($1,'Unissued',50,10,0,now(),now()+interval '1 day')`, event)
		for _, invalid := range []map[string]any{{"kind": "other"}, {"status": "maybe"}, {"source": "other"}, {"ticketTypeId": "invalid"}} {
			if call(h.HandleSearchValidationTickets, staff, event, invalid).Code != 400 {
				t.Fatal("accepted invalid roster criteria")
			}
		}
		filtered := func(params map[string]any, matches int) ticketRegistryResponse {
			t.Helper()
			w := call(h.HandleSearchValidationTickets, staff, event, params)
			var page ticketRegistryResponse
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil || page.TotalScanned != 2 || page.TotalTickets != 4 ||
				page.MatchedTickets == nil || *page.MatchedTickets != matches {
				t.Fatalf("wrong filtered count for %v, status %d", params, w.Code)
			}
			if page.TicketTypes == nil || len(*page.TicketTypes) != 1 || (*page.TicketTypes)[0] != (ticketRegistryType{ID: tier, Name: "VIP"}) {
				t.Fatal("filter choices must include only the selected edition's eligible types even on an empty page")
			}
			return page
		}
		first := filtered(map[string]any{"kind": "ticket", "ticketTypeId": tier, "status": "unused", "limit": 1}, 2)
		if len(first.Tickets) != 1 || first.Tickets[0].Source != "" || first.Tickets[0].TicketTypeID != tier || first.NextCursor == "" {
			t.Fatal("unscanned roster did not return a continuation")
		}
		second := filtered(map[string]any{"kind": "ticket", "ticketTypeId": tier, "status": "unused", "limit": 1, "cursor": first.NextCursor}, 2)
		if len(second.Tickets) != 1 || first.Tickets[0].TicketID == second.Tickets[0].TicketID || second.NextCursor != "" {
			t.Fatal("filtered pagination repeated or omitted an entry")
		}
		guest := filtered(map[string]any{"kind": "invitation", "query": "  GUest   QA  ", "source": "online", "status": "checked_in"}, 1)
		if len(guest.Tickets) != 1 || guest.Tickets[0].Kind != "invitation" || guest.Tickets[0].Source != "online" {
			t.Fatal("combined invitation filters ignored")
		}
		filtered(map[string]any{"kind": "ticket", "source": "online", "status": "unused"}, 0)
		filtered(map[string]any{"kind": "invitation", "ticketTypeId": tier}, 0)
	})
	w := call(h.HandleListValidationScans, staff, event, nil)
	var history ValidationScanHistoryResponse
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &history) != nil || history.TotalScans != 2 {
		t.Fatal("history and roster totals differ")
	}
	for _, row := range history.Scans {
		if row.TicketID != a && row.ScannedBy.UserID != staff {
			t.Fatal("invitation attributed to wrong scanner")
		}
	}
	totals(staff, 200, 4, 2)
	if w := call(h.HandleValidateTicket, staff, event, map[string]any{"validationHash": invite}); w.Code != http.StatusOK {
		t.Fatal("repeated invitation request failed")
	}
	checkRejections(event, competitors, 1)
	run(`DELETE FROM event_validation_staff WHERE event_id=$1 AND user_id=$2`, event, staff)
	totals(staff, 403, 0, 0)
	if manual(staff, event, refund).Code != 403 || call(h.HandleSearchValidationTickets, staff, event, map[string]any{}).Code != 403 {
		t.Fatal("access retained after removal")
	}
	checkRejections(event, competitors, 1)
	run(`UPDATE orders SET stripe_refund_needs_attention=true WHERE id=$1`, order)
	totals(owner, 200, 1, 1)
	if manual(owner, event, refund).Code != 404 {
		t.Fatal("refund hold admitted")
	}
	run(`UPDATE orders SET status='refunded', stripe_refund_needs_attention=false WHERE id=$1`, order)
	totals(owner, 200, 1, 1)
	if manual(owner, event, refund).Code != 404 {
		t.Fatal("refunded ticket admitted")
	}
	owned, err = h.Queries.GetUserTickets(ctx, holderID)
	if err != nil || len(owned) != 0 {
		t.Fatal("refunded tickets still available in wallet")
	}
}

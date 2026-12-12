package tickets

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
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
	results := make(chan *httptest.ResponseRecorder, 2)
	go func() { results <- manual(staff, event, code) }()
	go func() { results <- call(h.HandleValidateTicket, owner, event, map[string]any{"validationHash": hash}) }()
	counts := map[string]int{}
	for range 2 {
		w := <-results
		var result TicketValidationResponse
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &result) != nil {
			t.Fatalf("simultaneous validation failed: %d", w.Code)
		}
		counts[result.Status]++
	}
	if counts["valid"] != 1 || counts["already_validated"] != 1 || search("", "").TotalScanned != 1 {
		t.Fatal("admission was not atomic")
	}
	invite := one(`INSERT INTO invitation_tickets(event_id,created_by,label,validation_hash)
	 VALUES($1,$2,'Guest QA',md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text)) RETURNING validation_hash`, event, owner)
	if w := call(h.HandleValidateTicket, staff, event, map[string]any{"validationHash": invite}); w.Code != 200 {
		t.Fatal("invitation QR failed")
	}
	if page := search("guest", ""); page.TotalScanned != 2 || len(page.Tickets) != 1 || page.Tickets[0].ValidatedAt == "" {
		t.Fatal("missing invitation admission")
	}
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
	run(`DELETE FROM event_validation_staff WHERE event_id=$1 AND user_id=$2`, event, staff)
	if manual(staff, event, refund).Code != 403 || call(h.HandleSearchValidationTickets, staff, event, map[string]any{}).Code != 403 {
		t.Fatal("access retained after removal")
	}
	run(`UPDATE orders SET stripe_refund_needs_attention=true WHERE id=$1`, order)
	if manual(owner, event, refund).Code != 404 {
		t.Fatal("refund hold admitted")
	}
	run(`UPDATE orders SET status='refunded', stripe_refund_needs_attention=false WHERE id=$1`, order)
	if manual(owner, event, refund).Code != 404 {
		t.Fatal("refunded ticket admitted")
	}
	owned, err = h.Queries.GetUserTickets(ctx, holderID)
	if err != nil || len(owned) != 0 {
		t.Fatal("refunded tickets still available in wallet")
	}
}

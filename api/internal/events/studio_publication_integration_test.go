package events

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
)

func TestStudioEditPreservesIssuedTicketsInvitationsAndTeam(t *testing.T) {
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	h := NewHandler(db.New(pool), pool)
	ctx := context.Background()
	run := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() { run("DELETE FROM orders WHERE event_id=$1", f.eventID) })
	run("UPDATE events SET status='published' WHERE id=$1", f.eventID)
	run("UPDATE ticket_types SET tickets_sold=324, capacity=400 WHERE id=$1", f.ticketID)
	var order pgtype.UUID
	if err := pool.QueryRow(ctx, `INSERT INTO orders(event_id,user_id,email,status,total_amount)
		VALUES($1,$2,'test@example.invalid','completed',16200) RETURNING id`, f.eventID, f.otherOwnerID).Scan(&order); err != nil {
		t.Fatal(err)
	}
	run("INSERT INTO order_items(order_id,ticket_type_id,quantity,unit_price_ron) VALUES($1,$2,324,50)", order, f.ticketID)
	run(`INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash)
		SELECT $1,$2,$3,md5(gen_random_uuid()::text) FROM generate_series(1,324)`, order, f.ticketID, f.otherOwnerID)
	run("INSERT INTO event_validation_staff(event_id,user_id,added_by) VALUES($1,$2,$3)", f.eventID, f.otherOwnerID, f.ownerID)
	run(`INSERT INTO invitation_tickets(event_id,ticket_type_id,created_by,label,validation_hash)
		VALUES($1,$2,$3,'Guest',md5(gen_random_uuid()::text))`, f.eventID, f.ticketID, f.ownerID)
	run("INSERT INTO promo_codes(event_id,code,discount_percent) VALUES($1,'STUDIO',10)", f.eventID)
	read := func() EventResponse {
		t.Helper()
		row, err := h.Queries.GetEventWithStats(ctx, f.eventID)
		if err != nil {
			t.Fatal(err)
		}
		return MapFromDBGetEventWithStats(row)
	}
	edit := func(capacity int, revision string, want int) {
		t.Helper()
		tier := ticketPayload(f.ticketID.String(), "Regular")
		tier["capacity"], tier["priceRon"] = capacity, 50
		r := inventoryRequest(t, f, revision, []map[string]any{tier})
		var input EditEventRequest
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Fatal(err)
		}
		input.Status = "published"
		if capacity == 0 {
			input.ExternalTicketURL = "https://tickets.example.invalid/edition"
			input.TicketTypes = nil
		}
		body, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		w := httptest.NewRecorder()
		h.HandleEditEvent(w, r)
		if w.Code != want {
			t.Fatalf("capacity %d want %d got %d: %s", capacity, want, w.Code, w.Body.String())
		}
	}
	before := read()
	edit(323, before.TicketTypesRevision, 409)
	edit(420, before.TicketTypesRevision, 200)
	edit(430, before.TicketTypesRevision, 409)
	after := read()
	edit(0, after.TicketTypesRevision, 409)
	if len(after.TicketTypes) != 1 || after.TicketTypes[0].ID != f.ticketID.String() || after.TicketTypes[0].Capacity != 420 ||
		after.Stats.TotalTicketsSold == nil || *after.Stats.TotalTicketsSold != 324 || after.ID != f.eventID.String() || after.UpdatedAt == nil {
		t.Fatalf("unexpected edited inventory: %+v", after)
	}
	var kept bool
	if err := pool.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM tickets WHERE order_id=$1 AND ticket_type_id=$2)=324 AND
		EXISTS(SELECT 1 FROM invitation_tickets WHERE event_id=$3 AND ticket_type_id=$2 AND label='Guest') AND
		EXISTS(SELECT 1 FROM event_validation_staff WHERE event_id=$3 AND user_id=$4) AND
		EXISTS(SELECT 1 FROM promo_codes WHERE event_id=$3 AND code='STUDIO')`, order, f.ticketID, f.eventID, f.otherOwnerID).Scan(&kept); err != nil || !kept {
		t.Fatalf("existing access records lost: %v", err)
	}
	for _, status := range []string{"cancel_pending", "refunding", "cancelled", "completed"} {
		run("UPDATE events SET status=$2 WHERE id=$1", f.eventID, status)
		edit(430, after.TicketTypesRevision, 409)
	}
}

func TestStudioPublicationChecksFinalInventory(t *testing.T) {
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	h := NewHandler(db.New(pool), pool)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, "UPDATE organizer_profiles SET stripe_charges_enabled=false WHERE user_id=$1", f.ownerID); err != nil {
		t.Fatal(err)
	}
	// Legacy upserts preserve omitted tiers. An omitted paid tier still
	// requires payment eligibility when the draft is published.
	check := func(status string, want int) {
		t.Helper()
		r := inventoryRequest(t, f, "", nil)
		var input EditEventRequest
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Fatal(err)
		}
		input.Status = status
		if status == "scheduled" {
			publishAt := time.Now().UTC().Add(time.Hour).Format(time.RFC3339)
			input.PublishAt = &publishAt
		}
		body, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		w := httptest.NewRecorder()
		h.HandleEditEvent(w, r)
		if w.Code != want {
			t.Fatalf("status %s want %d got %d", status, want, w.Code)
		}
	}
	check("draft", 200)
	check("scheduled", 403)
	check("published", 403)
	due := func() {
		t.Helper()
		if _, err := pool.Exec(ctx, "UPDATE events SET status='scheduled',publish_at=now()-interval '1 minute' WHERE id=$1", f.eventID); err != nil {
			t.Fatal(err)
		}
	}
	worker := func(want string) {
		t.Helper()
		if _, err := h.Queries.PublishDueEvents(ctx); err != nil {
			t.Fatal(err)
		}
		var got string
		if err := pool.QueryRow(ctx, "SELECT status FROM events WHERE id=$1", f.eventID).Scan(&got); err != nil || got != want {
			t.Fatalf("publication worker state %s, expected %s: %v", got, want, err)
		}
	}
	due()
	worker("scheduled")
	if _, err := pool.Exec(ctx, "UPDATE organizer_profiles SET stripe_charges_enabled=true WHERE user_id=$1", f.ownerID); err != nil {
		t.Fatal(err)
	}
	worker("published")
	if _, err := pool.Exec(ctx, "UPDATE organizer_profiles SET stripe_charges_enabled=false WHERE user_id=$1", f.ownerID); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, "UPDATE ticket_types SET price_ron=0 WHERE id=$1", f.ticketID); err != nil {
		t.Fatal(err)
	}
	check("scheduled", 200)
	due()
	if _, err := pool.Exec(ctx, "UPDATE organizer_profiles SET is_verified=false WHERE user_id=$1", f.ownerID); err != nil {
		t.Fatal(err)
	}
	worker("scheduled")
	if _, err := pool.Exec(ctx, "UPDATE organizer_profiles SET is_verified=true WHERE user_id=$1", f.ownerID); err != nil {
		t.Fatal(err)
	}
	worker("published")
	check("published", 200)
	if _, _, err := publicationParams("published", nil, time.Now().Add(-time.Minute)); err == nil {
		t.Fatal("accepted publication of an ended event")
	}
}

func TestStudioConcurrentMetadataEditsRequireExactSave(t *testing.T) {
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	h := NewHandler(db.New(pool), pool)
	ctx := context.Background()
	read := func() EventResponse {
		t.Helper()
		row, err := h.Queries.GetEventWithStats(ctx, f.eventID)
		if err != nil {
			t.Fatal(err)
		}
		return MapFromDBGetEventWithStats(row)
	}
	request := func(title string, expected any) *http.Request {
		t.Helper()
		r := inventoryRequest(t, f, "", nil)
		var input map[string]any
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Fatal(err)
		}
		input["title"] = title
		input["expectedUpdatedAt"] = expected
		body, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		return r
	}
	write := func(r *http.Request) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.HandleEditEvent(w, r)
		return w
	}
	if _, err := pool.Exec(ctx, "DELETE FROM event_editor_saves WHERE event_id=$1", f.eventID); err != nil {
		t.Fatal(err)
	}
	if read().UpdatedAt != nil || write(request("Legacy", nil)).Code != 200 || write(request("Lost", nil)).Code != 409 || write(request("Malformed", "today")).Code != 400 {
		t.Fatal("invalid historical or malformed date handling")
	}
	first := read()
	if first.UpdatedAt == nil || first.Title != "Legacy" {
		t.Fatal("missing initial editor save")
	}
	start := make(chan struct{})
	done := make(chan *httptest.ResponseRecorder, 2)
	for _, name := range []string{"First device", "Second device"} {
		r := request(name, first.UpdatedAt)
		go func() {
			<-start
			done <- write(r)
		}()
	}
	close(start)
	saved, conflict := <-done, <-done
	if saved.Code != 200 {
		saved, conflict = conflict, saved
	}
	var response EventResponse
	if saved.Code != 200 || json.Unmarshal(saved.Body.Bytes(), &response) != nil || conflict.Code != 409 ||
		!strings.Contains(conflict.Body.String(), "EVENT_CONFIGURATION_CHANGED") || response.Title != read().Title ||
		response.UpdatedAt == nil || !response.UpdatedAt.After(*first.UpdatedAt) || response.TicketTypesRevision != first.TicketTypesRevision {
		t.Fatalf("concurrent metadata save failed: %d and %d", saved.Code, conflict.Code)
	}
}

func studioManageRequest(actor, edition pgtype.UUID, payload any) *http.Request {
	data, _ := json.Marshal(payload)
	r := httptest.NewRequest(http.MethodPost, "/", bytes.NewReader(data))
	route := chi.NewRouteContext()
	route.URLParams.Add("id", edition.String())
	ctx := context.WithValue(r.Context(), chi.RouteCtxKey, route)
	return r.WithContext(context.WithValue(ctx, auth.UserIDKey, actor.String()))
}

func TestStudioPromoCodeValidationAndDeactivation(t *testing.T) {
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	h := NewHandler(db.New(pool), pool)
	ctx := context.Background()
	create := func(actor, event pgtype.UUID, body map[string]any, want int) string {
		t.Helper()
		w := httptest.NewRecorder()
		h.HandleCreatePromoCode(w, studioManageRequest(actor, event, body))
		if w.Code != want {
			t.Fatalf("invalid result for %+v: %d want %d", body, w.Code, want)
		}
		var result struct{ ID string }
		if want == 201 && (json.Unmarshal(w.Body.Bytes(), &result) != nil || result.ID == "") {
			t.Fatal("missing promo ID")
		}
		return result.ID
	}
	for _, invalid := range []map[string]any{
		{"code": "AB"}, {"code": strings.Repeat("X", 41)}, {"code": "BAD CODE"},
		{"discountPercent": 0}, {"discountPercent": 91}, {"discountPercent": 5.5}, {"maxRedemptions": 0},
		{"startsAt": "not a date"}, {"startsAt": "2028-03-26T04:30:00+03:00", "endsAt": "2028-03-26T03:30:00+03:00"},
	} {
		body := map[string]any{"code": "PR_1-A", "discountPercent": 90}
		for k, v := range invalid {
			body[k] = v
		}
		create(f.ownerID, f.eventID, body, 400)
	}
	body := map[string]any{"code": "PR_1-A", "discountPercent": 90, "maxRedemptions": 1}
	create(f.otherOwnerID, f.eventID, body, 403)
	id := create(f.ownerID, f.eventID, body, 201)
	body["code"] = "pr_1-a"
	create(f.ownerID, f.eventID, body, 409)
	create(f.otherOwnerID, f.otherEventID, body, 201)
	if _, err := pool.Exec(ctx, "UPDATE promo_codes SET redemptions_count=1 WHERE id=$1", id); err != nil {
		t.Fatal(err)
	}
	r := studioManageRequest(f.ownerID, f.eventID, nil)
	chi.RouteContext(r.Context()).URLParams.Add("promoId", id)
	w := httptest.NewRecorder()
	h.HandleDeactivatePromoCode(w, r)
	var kept bool
	if err := pool.QueryRow(ctx, "SELECT NOT active AND redemptions_count=1 FROM promo_codes WHERE id=$1", id).Scan(&kept); err != nil || w.Code != 204 || !kept {
		t.Fatalf("deactivation lost usage, status %d: %v", w.Code, err)
	}
}

func TestStudioUpdateLimitSharedAcrossEditionsAndDevices(t *testing.T) {
	t.Setenv("PUBLIC_API_URL", "https://studio.example.invalid")
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	h := NewHandler(db.New(pool), pool)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, "UPDATE events SET organizer_id=$1,status='published' WHERE id IN ($2,$3)", f.ownerID, f.eventID, f.otherEventID); err != nil {
		t.Fatal(err)
	}
	post := func(event pgtype.UUID, name string, n int) int {
		req := studioManageRequest(f.ownerID, event, map[string]string{
			"imageUrl": "https://studio.example.invalid/api/v1/media/organizer-updates/" + f.ownerID.String() + "/" + name + ".webp",
			"caption":  strings.Repeat("ă", n),
		})
		w := httptest.NewRecorder()
		h.HandleCreateEventUpdate(w, req)
		return w.Code
	}
	if post(f.eventID, "long", 161) != 400 || post(f.eventID, "first", 160) != 201 || post(f.otherEventID, "second", 0) != 201 {
		t.Fatal("invalid caption validation or update creation")
	}
	start := make(chan struct{})
	done := make(chan int, 2)
	for _, event := range []pgtype.UUID{f.eventID, f.otherEventID} {
		go func() { <-start; done <- post(event, event.String(), 1) }()
	}
	close(start)
	a, b := <-done, <-done
	if !(a == 201 && b == 409 || b == 201 && a == 409) {
		t.Fatalf("competing final updates got %d and %d", a, b)
	}
	var valid bool
	if err := pool.QueryRow(ctx, `SELECT count(*)=3 AND bool_and(expires_at-created_at=interval '24 hours')
		AND NOT EXISTS (SELECT 1 FROM notifications WHERE event_id IN ($2,$3))
		FROM event_updates WHERE organizer_id=$1`, f.ownerID, f.eventID, f.otherEventID).Scan(&valid); err != nil || !valid {
		t.Fatalf("unexpected post count, lifetime or notification: %v", err)
	}
}

package events

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	db "pulse-api/db/generated"
)

func inventoryRequest(t *testing.T, f ownershipFixture, revision string, tiers []map[string]any, removed ...string) *http.Request {
	t.Helper()
	start := time.Now().Add(24 * time.Hour).UTC()
	r := newEditEventRequest(t, f.ownerID, f.eventID, tiers, "", start.Format(time.RFC3339), start.Add(time.Hour).Format(time.RFC3339))
	var input EditEventRequest
	if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
		t.Fatal(err)
	}
	input.TicketTypesRevision = revision
	input.RemovedTicketTypeIDs = removed
	body, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}
	r.Body = io.NopCloser(bytes.NewReader(body))
	return r
}

func TestEditTicketInventoryAndExplicitRemoval(t *testing.T) {
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	h := NewHandler(db.New(pool), pool)
	ctx := context.Background()
	id := f.ticketID.String()
	t.Cleanup(func() {
		if _, err := pool.Exec(ctx, "DELETE FROM orders WHERE event_id=$1", f.eventID); err != nil {
			t.Error(err)
		}
	})
	for _, status := range []string{"completed", "pending"} {
		var order pgtype.UUID
		if err := pool.QueryRow(ctx, `INSERT INTO orders(event_id,user_id,email,status,total_amount) VALUES ($1,$2,'test@example.invalid',$3,50) RETURNING id`, f.eventID, f.ownerID, status).Scan(&order); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO order_items(order_id,ticket_type_id,quantity,unit_price_ron) VALUES ($1,$2,1,50)`, order, f.ticketID); err != nil {
			t.Fatal(err)
		}
		if status == "completed" {
			if _, err := pool.Exec(ctx, `INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash) VALUES ($1,$2,$3,$4)`, order, f.ticketID, f.ownerID, order.String()); err != nil {
				t.Fatal(err)
			}
		}
	}
	if _, err := pool.Exec(ctx, "UPDATE ticket_types SET tickets_sold=2 WHERE id=$1", f.ticketID); err != nil {
		t.Fatal(err)
	}
	get := func() EventResponse {
		t.Helper()
		row, err := h.Queries.GetEventWithStats(ctx, f.eventID)
		if err != nil {
			t.Fatal(err)
		}
		return MapFromDBGetEventWithStats(row)
	}
	edit := func(want int, revision string, tiers []map[string]any, remove ...string) EventResponse {
		t.Helper()
		w := httptest.NewRecorder()
		h.HandleEditEvent(w, inventoryRequest(t, f, revision, tiers, remove...))
		if w.Code != want {
			t.Fatalf("want %d got %d: %s", want, w.Code, w.Body.String())
		}
		var response EventResponse
		if want == 200 {
			if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
				t.Fatal(err)
			}
			if response.TicketTypesRevision == "" || response.TicketTypesRevision != get().TicketTypesRevision {
				t.Fatal("edit returned a stale ticket snapshot")
			}
		}
		return response
	}
	first := get()
	if first.TicketTypesRevision == "" {
		t.Fatal("missing initial revision")
	}
	existing := ticketPayload(id, "Regular")
	existing["capacity"] = 2
	result := edit(200, first.TicketTypesRevision, []map[string]any{existing, ticketPayload("", "VIP")})
	if len(result.TicketTypes) != 2 || *result.Stats.TotalTicketsSold != 1 {
		t.Fatalf("expected two tiers, one completed sale, got %+v", result)
	}
	var vipID string
	for _, tier := range result.TicketTypes {
		if tier.Name == "VIP" {
			vipID = tier.ID
		}
	}
	if vipID == "" || vipID == id {
		t.Fatal("new type did not receive a separate ID")
	}
	vip := ticketPayload(vipID, "Gold")
	vip["capacity"] = 15
	edit(409, first.TicketTypesRevision, []map[string]any{existing})
	edit(409, result.TicketTypesRevision, []map[string]any{vip}, id)
	edit(409, result.TicketTypesRevision, []map[string]any{vip, ticketPayload("", "lost id")})
	edit(409, "", []map[string]any{existing}, vipID)
	edit(400, result.TicketTypesRevision, []map[string]any{existing, existing, vip})
	existing["capacity"] = 1
	edit(409, result.TicketTypesRevision, []map[string]any{vip, existing})
	if get().TicketTypesRevision != result.TicketTypesRevision {
		t.Fatal("failed edit changed inventory")
	}
	existing["capacity"] = 10
	changed := edit(200, result.TicketTypesRevision, []map[string]any{vip, existing})
	if len(changed.TicketTypes) != 2 {
		t.Fatal("lost an existing type")
	}
	for _, tier := range changed.TicketTypes {
		if tier.ID == id && (tier.Capacity != 10 || *tier.TicketsSold != 2) || tier.ID == vipID && (tier.Name != "Gold" || tier.Capacity != 15) {
			t.Fatalf("mixed tiers %+v", tier)
		}
	}
	legacy := edit(200, "", []map[string]any{existing})
	if len(legacy.TicketTypes) != 2 {
		t.Fatal("legacy upsert erased an omitted type")
	}
	last := edit(200, legacy.TicketTypesRevision, []map[string]any{existing}, vipID)
	if len(last.TicketTypes) != 1 || last.TicketTypes[0].ID != id {
		t.Fatal("only the unreferenced tier should have been removed")
	}
}

func TestConcurrentTicketEditsCannotOverwriteEachOther(t *testing.T) {
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	h := NewHandler(db.New(pool), pool)
	row, err := h.Queries.GetEventWithStats(context.Background(), f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	rev := MapFromDBGetEventWithStats(row).TicketTypesRevision
	start := make(chan struct{})
	done := make(chan int, 2)
	for _, name := range []string{"A ticket", "Another ticket"} {
		req := inventoryRequest(t, f, rev, []map[string]any{ticketPayload(f.ticketID.String(), name)})
		go func() {
			<-start
			w := httptest.NewRecorder()
			h.HandleEditEvent(w, req)
			done <- w.Code
		}()
	}
	close(start)
	a, b := <-done, <-done
	if !(a == 200 && b == 409 || b == 200 && a == 409) {
		t.Fatalf("expected one successful edit, one stale edit, got %d and %d", a, b)
	}
}

func TestEditWaitsForReservationAndChecksLatestStock(t *testing.T) {
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	h := NewHandler(db.New(pool), pool)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	row, err := h.Queries.GetEventWithStats(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	rev := MapFromDBGetEventWithStats(row).TicketTypesRevision
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `UPDATE ticket_types SET tickets_sold=4 WHERE id=$1`, f.ticketID); err != nil {
		t.Fatal(err)
	}
	tier := ticketPayload(f.ticketID.String(), "Regular")
	tier["capacity"] = 3
	r := inventoryRequest(t, f, rev, []map[string]any{tier})
	done := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		w := httptest.NewRecorder()
		h.HandleEditEvent(w, r)
		done <- w
	}()
	var blocked bool
	for !blocked {
		if err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid)))`, tx.Conn().PgConn().PID()).Scan(&blocked); err != nil {
			t.Fatal(err)
		}
		if !blocked {
			time.Sleep(10 * time.Millisecond)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	w := <-done
	if w.Code != 409 || !bytes.Contains(w.Body.Bytes(), []byte("TICKET_STOCK_CHANGED")) {
		t.Fatalf("late stock not honored: %d %s", w.Code, w.Body.String())
	}
	tier["capacity"] = 4
	w = httptest.NewRecorder()
	h.HandleEditEvent(w, inventoryRequest(t, f, rev, []map[string]any{tier}))
	if w.Code != 200 {
		t.Fatalf("safe edit at the reservation floor failed: %d %s", w.Code, w.Body.String())
	}
}

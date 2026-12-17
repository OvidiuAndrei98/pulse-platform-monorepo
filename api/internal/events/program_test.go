package events

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http/httptest"
	"testing"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/common"
)

func TestProgramChecksDeclaredMorningAndAccess(t *testing.T) {
	start, end, err := common.NightBounds("2026-03-28")
	if err != nil || end.Sub(start) != 23*time.Hour {
		t.Fatal(err)
	}
	opening, closing := end.Add(-30*time.Minute), end.Add(time.Hour)
	last := end.Add(-10 * time.Minute)
	session := EventSession{ID: "db2a2eb7-4e31-4c61-8db7-2e42e2c7d708", Date: "2026-03-29", StartTime: opening, EndTime: closing, LastEntryAt: &last}
	p := EventProgram{Mode: "daily", Sessions: []EventSession{session}}
	raw, err := p.encode(start, closing)
	if err != nil || eventLive(raw, start, closing, start) || !eventLive(raw, start, closing, end) {
		t.Fatal("the show is live even when admission has closed", err)
	}
	if _, err = p.access([]string{session.ID}); err != nil {
		t.Fatal(err)
	}
	for _, ids := range [][]string{nil, {session.ID, session.ID}, {"unknown"}} {
		if _, err = p.access(ids); err == nil {
			t.Fatal("accepted invalid tier coverage")
		}
	}
	for _, invalid := range []func(*EventSession){
		func(s *EventSession) { s.LastEntryAt = &opening }, func(s *EventSession) { s.Date = "2026-03-30" },
		func(s *EventSession) { s.ID = "invalid" }, func(s *EventSession) { s.StartTime = s.EndTime },
		func(s *EventSession) { s.EndTime = closing.Add(time.Second) },
	} {
		p.Sessions[0] = session
		invalid(&p.Sessions[0])
		if _, err := p.encode(start, closing); err == nil {
			t.Fatal("accepted invalid access window")
		}
	}
}

func TestStudioProgramPersistsAndProtectsSoldCoverage(t *testing.T) {
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	h := NewHandler(db.New(pool), pool)
	ctx := context.Background()
	start, boundary, _ := common.NightBounds(time.Now().In(common.BucharestZone).AddDate(0, 0, 5).Format(time.DateOnly))
	end := boundary.AddDate(0, 0, 1)
	first, second := f.eventID.String(), f.otherEventID.String()
	program := EventProgram{Mode: "continuous", Sessions: []EventSession{
		{ID: first, Date: start.Format(time.DateOnly), StartTime: start, EndTime: boundary},
		{ID: second, Date: boundary.Format(time.DateOnly), StartTime: boundary, EndTime: end},
	}}
	edit := func(ids []string, want int) {
		t.Helper()
		row, err := h.Queries.GetEventWithStats(ctx, f.eventID)
		if err != nil {
			t.Fatal(err)
		}
		current := MapFromDBGetEventWithStats(row)
		tier := ticketPayload(f.ticketID.String(), "Single admission")
		tier["sessionIds"] = ids
		r := newEditEventRequest(t, f.ownerID, f.eventID, []map[string]any{tier}, "", start.Format(time.RFC3339), end.Format(time.RFC3339))
		var input EditEventRequest
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			t.Fatal(err)
		}
		input.ExpectedUpdatedAt, _ = json.Marshal(current.UpdatedAt)
		input.TicketTypesRevision = current.TicketTypesRevision
		input.Program = &program
		body, _ := json.Marshal(input)
		r.Body = io.NopCloser(bytes.NewReader(body))
		w := httptest.NewRecorder()
		h.HandleEditEvent(w, r)
		if w.Code != want {
			t.Fatalf("expected %d, got %d: %s", want, w.Code, w.Body.String())
		}
	}
	edit([]string{first, second}, 200)
	if _, err := pool.Exec(ctx, `UPDATE ticket_types SET tickets_sold=1 WHERE id=$1`, f.ticketID); err != nil {
		t.Fatal(err)
	}
	edit([]string{second, first}, 200)
	edit([]string{second}, 409)
	edit(nil, 200)
	row, err := h.Queries.GetEventWithStats(ctx, f.eventID)
	event := MapFromDBGetEventWithStats(row)
	if err != nil || len(event.Program) == 0 || len(event.TicketTypes) != 1 || len(event.TicketTypes[0].SessionIDs) != 2 {
		t.Fatal("lost access on save", err)
	}
}

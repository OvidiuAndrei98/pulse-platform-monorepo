package simulator

import (
	"context"
	"strings"
	"testing"
	"time"
)

// Drives the human side through real HTTP too. It proves bot coordination,
// not native camera rendering, keyboard behavior or iPhone animation quality.
func testInteractiveHuman(t *testing.T, ctx context.Context, s *Server, reshare ...bool) {
	c := DefaultConfig("interactive")
	c.People = 4
	c.ThinkMinMS = 0
	c.ThinkMaxMS = 0
	c.DurationSeconds = 120
	r, err := s.Prepare(ctx, c)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		s.Stop()
		select {
		case <-r.done:
		case <-time.After(15 * time.Second):
			t.Error("interactive stop timeout")
		}
		if err := s.Cleanup(context.Background()); err != nil {
			t.Error(err)
		}
	}()
	if err = s.Start(false); err != nil {
		t.Fatal(err)
	}
	wait := func(label string) {
		t.Helper()
		deadline := time.Now().Add(20 * time.Second)
		for time.Now().Before(deadline) {
			if contains(r.Snapshot().WaitingFor, label) {
				return
			}
			if r.Snapshot().State != "RUNNING" {
				t.Fatalf("interactive stopped while waiting %s: %+v", label, r.Snapshot())
			}
			time.Sleep(50 * time.Millisecond)
		}
		t.Fatalf("waiting for %s; currently %s", label, r.Snapshot().WaitingFor)
	}
	wait("Creează grupul")
	owner := r.Manifest.Operator
	friendIDs := []string{}
	for _, a := range r.Manifest.Actors[1:] {
		friendIDs = append(friendIDs, a.ID)
	}
	var group groupDTO
	if _, err = s.Engine.request(ctx, r, &owner, "human-create-group", "POST", "/outings/groups", map[string]any{"friendIds": friendIDs, "requestId": ID(), "name": "SIM interactive"}, &group); err != nil {
		t.Fatal(err)
	}
	wait("Trimite evenimentul")
	if len(reshare) > 0 && reshare[0] {
		// A different outing in this group is unrelated to the current share.
		if _, err = s.Engine.request(ctx, r, &owner, "human-other-night", "POST", "/outings/groups/"+group.ID+"/outings", map[string]any{"date": time.Now().Add(48 * time.Hour).Format("2006-01-02"), "city": "Bucuresti", "requestId": ID()}, nil); err != nil {
			t.Fatal(err)
		}
	}
	key := ID()
	if _, err = s.Engine.request(ctx, r, &owner, "human-share", "POST", "/outings/groups/"+group.ID+"/messages", map[string]string{"eventId": r.Manifest.EventID, "requestId": key}, nil); err != nil {
		t.Fatal(err)
	}
	wait("Apasă Propune")
	if len(reshare) > 0 && reshare[0] {
		for i := 0; i < 2; i++ {
			key = ID()
			if _, err = s.Engine.request(ctx, r, &owner, "human-reshare", "POST", "/outings/groups/"+group.ID+"/messages", map[string]string{"eventId": r.Manifest.EventID, "requestId": key}, nil); err != nil {
				t.Fatal(err)
			}
		}
		// Let the observer see the third message before the operator proposes it.
		reads := r.Snapshot().Operations["observe-reference"].Count + 2
		deadline := time.Now().Add(10 * time.Second)
		for r.Snapshot().Operations["observe-reference"].Count < reads && time.Now().Before(deadline) {
			time.Sleep(50 * time.Millisecond)
		}
		if r.Snapshot().Operations["observe-reference"].Count < reads {
			t.Fatal("reference observer did not see the repeated shares")
		}
	}
	var messages struct {
		Items []messageDTO `json:"items"`
	}
	if _, err = s.Engine.request(ctx, r, &owner, "human-read-source", "GET", "/outings/groups/"+group.ID+"/messages", nil, &messages); err != nil {
		t.Fatal(err)
	}
	source := ""
	for _, m := range messages.Items {
		if m.RequestID == key {
			source = m.ID
		}
	}
	var plan planDTO
	if _, err = s.Engine.request(ctx, r, &owner, "human-propose", "POST", "/outings/groups/"+group.ID+"/outings", map[string]string{"eventId": r.Manifest.EventID, "sourceMessageId": source, "requestId": ID()}, &plan); err != nil {
		t.Fatal(err)
	}
	wait("Mihai ți-a oferit")
	var transfers []struct {
		ID     string `json:"id"`
		Status string `json:"status"`
	}
	if _, err = s.Engine.request(ctx, r, &owner, "human-gift-inbox", "GET", "/outings/transfers", nil, &transfers); err != nil {
		t.Fatal(err)
	}
	for _, x := range transfers {
		if x.Status == "pending" {
			if _, err = s.Engine.request(ctx, r, &owner, "human-accept-gift", "POST", "/outings/transfers/"+x.ID+"/respond", map[string]string{"status": "accepted"}, nil); err != nil {
				t.Fatal(err)
			}
		}
	}
	wait("Proba camerei")
	r.mu.Lock()
	hash := r.cameraHash
	r.mu.Unlock()
	gate := r.Manifest.Validators[0]
	if err = s.Engine.scan(ctx, r, &gate, hash); err != nil {
		t.Fatal(err)
	}
	wait("Încheie evenimentul")
	r.mu.Lock()
	r.advance = true
	r.mu.Unlock()
	wait("Cu contul participantului")
	if _, err = s.Engine.propose(ctx, r, &owner, group.ID, r.Manifest.SecondEventID); err != nil {
		t.Fatal(err)
	}
	select {
	case <-r.done:
	case <-time.After(10 * time.Second):
		t.Fatal("interactive completion timeout")
	}
	if report := r.Snapshot(); report.State != "PASS" {
		t.Fatalf("interactive: %s, checks %+v", report.State, report.Checks)
	}
}
func contains(value, part string) bool { return strings.Contains(value, part) }

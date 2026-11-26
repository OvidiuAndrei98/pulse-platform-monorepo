package simulator

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestTotalHTTPIntegration(t *testing.T) {
	file := os.Getenv("SPOTTR_SIMULATOR_QA_DATABASE_FILE")
	if file == "" {
		t.Skip("requires separate isolated QA cluster")
	}
	var cfg struct {
		URL string `json:"url"`
	}
	raw, err := os.ReadFile(file)
	if err != nil || json.Unmarshal(raw, &cfg) != nil {
		t.Fatal("invalid QA config")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	s, err := NewServer(ctx, cfg.URL, filepath.Join("..", "database", "migrations"), "127.0.0.1:8099", "127.0.0.1:8098", "http://127.0.0.1:8099", "http://localhost:8084", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if s.current != nil {
		if known := os.Getenv("SPOTTR_SIMULATOR_QA_CLEANUP_RUN_ID"); known != "" && known == s.current.Manifest.RunID {
			if err := s.Cleanup(ctx); err != nil {
				t.Fatalf("previous QA run cleanup: %v", err)
			}
		} else {
			t.Fatal("QA fixture already in use; refusing to modify it")
		}
	}
	api := httptest.NewServer(s.API)
	defer api.Close()
	s.Engine.APIURL = api.URL + "/api/v1"
	config := DefaultConfig("total")
	config.People = 8
	config.Organizers = 2
	config.DurationSeconds = 38
	config.ThinkMinMS = 250
	config.ThinkMaxMS = 450
	config.Concurrency = 3
	if people, _ := strconv.Atoi(os.Getenv("SPOTTR_SIMULATOR_TOTAL_QA_PEOPLE")); people > 8 {
		config.People = people
		config.Organizers = 3
		config.Concurrency = 8
		config.DurationSeconds = 60
		config.ThinkMinMS = 700
		config.ThinkMaxMS = 1100
	}
	if owners, _ := strconv.Atoi(os.Getenv("SPOTTR_SIMULATOR_TOTAL_QA_ORGANIZERS")); owners > 0 {
		config.Organizers = owners
	}
	setupWait := 15 * time.Second
	if config.People > 500 {
		// Full-cost bcrypt logins and real invitations take time at this scale.
		// Keep those operations real instead of bypassing auth for a faster test.
		config.DurationSeconds = 180
		setupWait = 150 * time.Second
	}
	r, err := s.Prepare(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if r.Snapshot().State == "RUNNING" {
			_ = s.Stop()
			<-r.done
		}
		if err := s.Cleanup(ctx); err != nil {
			t.Error("cleanup", err)
		}
	}()
	if err = s.Start(false); err != nil {
		t.Fatal(err)
	}
	// Real human-side requests through HTTP: no synthetic group state or messages.
	operator := r.Manifest.Operator
	accepted := false
	for until := time.Now().Add(setupWait); time.Now().Before(until); {
		if r.Snapshot().State != "RUNNING" {
			break
		}
		var groups []groupDTO
		if r.Snapshot().ReadyActors > 0 {
			if _, err = s.Engine.request(ctx, r, &operator, "qa-human-groups", "GET", "/outings/groups", nil, &groups); err != nil {
				t.Fatal(err)
			}
			for _, g := range groups {
				if g.Status == "pending" {
					if _, err = s.Engine.request(ctx, r, &operator, "qa-human-accept", "POST", "/outings/groups/"+g.ID+"/actions", map[string]string{"action": "accept"}, nil); err != nil {
						t.Fatal(err)
					}
					if _, err = s.Engine.request(ctx, r, &operator, "qa-human-message", "POST", "/outings/groups/"+g.ID+"/messages", map[string]string{"content": "Salut, cum luăm bilete?", "requestId": ID()}, nil); err != nil {
						t.Fatal(err)
					}
					accepted = true
					break
				}
			}
		}
		if accepted {
			var humanGroup groupDTO
			if _, err = s.Engine.request(ctx, r, &operator, "qa-human-new-group", "POST", "/outings/groups", map[string]any{"name": "QA human created", "friendIds": []string{r.Manifest.Actors[1].ID, r.Manifest.Actors[2].ID}, "requestId": ID()}, &humanGroup); err != nil {
				t.Fatal(err)
			}
			// New members cannot see messages from before their acceptance boundary.
			// Wait through the actual API, then send the message they can read.
			joined := false
			for until := time.Now().Add(12 * time.Second); time.Now().Before(until); {
				var detail groupDTO
				if _, err = s.Engine.request(ctx, r, &operator, "qa-human-await-members", "GET", "/outings/groups/"+humanGroup.ID, nil, &detail); err != nil {
					t.Fatal(err)
				}
				count := 0
				for _, m := range detail.Members {
					if m.Status == "accepted" {
						count++
					}
				}
				if count == 3 {
					joined = true
					break
				}
				time.Sleep(500 * time.Millisecond)
			}
			if !joined {
				t.Fatal("bots did not join human group")
			}
			if _, err = s.Engine.request(ctx, r, &operator, "qa-human-new-message", "POST", "/outings/groups/"+humanGroup.ID+"/messages", map[string]string{"content": "Salut!", "requestId": ID()}, nil); err != nil {
				t.Fatal(err)
			}
			for _, command := range []string{"event", "reconnect"} {
				req := httptest.NewRequest("POST", "/control/command", strings.NewReader(`{"action":"`+command+`"}`))
				req.Host = s.ControlAddress
				req.Header.Set("Authorization", "Bearer "+s.ControlToken)
				res := httptest.NewRecorder()
				s.controlRoutes().ServeHTTP(res, req)
				if res.Code != 200 {
					t.Fatalf("command HTTP %d", res.Code)
				}
			}
			for _, incident := range []string{"duplicate-scan", "permission-denied", "lost-response", "reconnect", "duplicate-confirmation", "delayed-confirmation", "payment-declined"} {
				req := httptest.NewRequest("POST", "/control/incident", strings.NewReader(`{"incident":"`+incident+`"}`))
				req.Host = s.ControlAddress
				req.Header.Set("Authorization", "Bearer "+s.ControlToken)
				res := httptest.NewRecorder()
				s.controlRoutes().ServeHTTP(res, req)
				if res.Code != 200 {
					t.Fatalf("incident HTTP %d", res.Code)
				}
			}
			break
		}
		// Keep the QA operator below the real outings limit during large setup.
		time.Sleep(500 * time.Millisecond)
	}
	select {
	case <-r.done:
	case <-ctx.Done():
		t.Fatal("Total did not finish")
	}
	report := r.Snapshot()
	// Keep technical evidence in the ignored local QA directory, no credentials.
	if body, err := json.MarshalIndent(report, "", "  "); err == nil {
		_ = os.WriteFile(filepath.Join(filepath.Dir(file), "total-report.json"), body, 0600)
	}
	if !accepted {
		t.Error("human invitation was not exercised")
	}
	var groups, replies int
	if err = s.Pool.QueryRow(ctx, `SELECT count(*) FROM friend_group_members m JOIN friend_groups g ON g.id=m.group_id WHERE g.created_by=$1 AND m.user_id<>$1 AND m.status='accepted'`, operator.ID).Scan(&groups); err != nil || groups != 2 {
		t.Errorf("bots did not accept human-created group: %d %v", groups, err)
	}
	if err = s.Pool.QueryRow(ctx, `SELECT count(*) FROM friend_group_messages m JOIN friend_groups g ON g.id=m.group_id WHERE g.created_by=$1 AND m.sender_id<>$1 AND m.kind='text'`, operator.ID).Scan(&replies); err != nil || replies != 1 {
		t.Errorf("human message reply count: %d %v", replies, err)
	}
	if report.State != "PASS" {
		t.Errorf("state=%s failures=%d coverage=%+v log=%+v", report.State, report.UnexpectedFailures, report.Coverage, report.Log)
	}
	for _, name := range []string{"organizer.events", "organizer.posts", "organizer.promotions", "organizer.permissions", "groups.proposals", "groups.responses", "groups.conversation", "tickets.purchase", "tickets.gifts", "scanner.online", "scanner.offline", "wardrobe", "tickets.abandoned", "auth.sessions", "favorites", "discovery", "admin"} {
		if report.Coverage[name].Completed == 0 {
			t.Errorf("not exercised: %s", name)
		}
	}
	var events, owners int
	ownerIDs := []string{}
	for _, a := range r.Manifest.organizers() {
		ownerIDs = append(ownerIDs, a.ID)
	}
	if err = s.Pool.QueryRow(ctx, `SELECT count(*),count(DISTINCT organizer_id) FROM events WHERE organizer_id=ANY($1::uuid[])`, ownerIDs).Scan(&events, &owners); err != nil || events < 4 || owners != config.Organizers {
		t.Errorf("API created events=%d owners=%d err=%v", events, owners, err)
	}
}

func TestTotalIndefinitePauseAndFinish(t *testing.T) {
	file := os.Getenv("SPOTTR_SIMULATOR_QA_DATABASE_FILE")
	if file == "" {
		t.Skip("requires separate QA cluster")
	}
	var cfg struct {
		URL string `json:"url"`
	}
	raw, err := os.ReadFile(file)
	if err != nil || json.Unmarshal(raw, &cfg) != nil {
		t.Fatal("invalid QA config")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	s, err := NewServer(ctx, cfg.URL, filepath.Join("..", "database", "migrations"), "127.0.0.1:8099", "127.0.0.1:8098", "http://127.0.0.1:8099", "http://localhost:8084", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if s.current != nil {
		t.Fatal("QA fixture already in use")
	}
	api := httptest.NewServer(s.API)
	defer api.Close()
	s.Engine.APIURL = api.URL + "/api/v1"
	c := DefaultConfig("total")
	c.People = 4
	c.Organizers = 1
	c.Concurrency = 2
	c.ThinkMinMS = 200
	c.ThinkMaxMS = 350
	r, err := s.Prepare(ctx, c)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		_ = s.Stop()
		select {
		case <-r.done:
		case <-ctx.Done():
		}
		if err := s.Cleanup(ctx); err != nil {
			t.Error(err)
		}
	}()
	if err = s.Start(false); err != nil {
		t.Fatal(err)
	}
	for r.Snapshot().ReadyActors == 0 {
		select {
		case <-ctx.Done():
			t.Fatal("startup timeout")
		case <-time.After(50 * time.Millisecond):
		}
	}
	req := httptest.NewRequest("POST", "/control/pause", strings.NewReader(`{}`))
	req.Host = s.ControlAddress
	req.Header.Set("Authorization", "Bearer "+s.ControlToken)
	result := httptest.NewRecorder()
	s.controlRoutes().ServeHTTP(result, req)
	if result.Code != 200 || !r.Snapshot().Paused {
		t.Fatal("pause unavailable")
	}
	if err = s.Stop(); err != nil {
		t.Fatal(err)
	}
	select {
	case <-r.done:
	case <-ctx.Done():
		t.Fatal("paused indefinite Total did not finish")
	}
	report := r.Snapshot()
	if report.State == "RUNNING" || report.State == "ABORTED" || report.State == "PASS" {
		t.Fatalf("short unfinished coverage must report incomplete, got %s", report.State)
	}
}

func TestTotalDateReuseKeepsDecisionAndSource(t *testing.T) {
	file := os.Getenv("SPOTTR_SIMULATOR_QA_DATABASE_FILE")
	if file == "" {
		t.Skip("requires separate QA cluster")
	}
	var cfg struct {
		URL string `json:"url"`
	}
	raw, err := os.ReadFile(file)
	if err != nil || json.Unmarshal(raw, &cfg) != nil {
		t.Fatal("invalid QA config")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	s, err := NewServer(ctx, cfg.URL, filepath.Join("..", "database", "migrations"), "127.0.0.1:8099", "127.0.0.1:8098", "http://127.0.0.1:8099", "http://localhost:8084", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if s.current != nil {
		t.Fatal("QA fixture already in use")
	}
	api := httptest.NewServer(s.API)
	defer api.Close()
	s.Engine.APIURL = api.URL + "/api/v1"
	c := DefaultConfig("total")
	c.People = 4
	c.Organizers = 1
	c.Concurrency = 2
	r, err := s.Prepare(ctx, c)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := s.Cleanup(ctx); err != nil {
			t.Error(err)
		}
	}()
	if err = s.Engine.authenticate(ctx, r); err != nil {
		t.Fatal(err)
	}
	first, err := s.Engine.totalCreateEvent(ctx, r, r.Manifest.Organizer, 1)
	if err != nil {
		t.Fatal(err)
	}
	second, err := s.Engine.totalCreateEvent(ctx, r, r.Manifest.Organizer, 331)
	if err != nil {
		t.Fatal(err)
	}
	g, err := s.Engine.totalCreateGroup(ctx, r, r.Manifest.Actors, 0)
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.Engine.propose(ctx, r, &g.Owner, g.ID, first.ID)
	if err != nil {
		t.Fatal(err)
	}
	alternative, err := s.Engine.propose(ctx, r, &g.Owner, g.ID, second.ID)
	if err != nil {
		t.Fatal(err)
	}
	if p.ID != alternative.ID || alternative.Chosen != first.ID || len(alternative.Options) != 2 {
		t.Fatalf("same night was not reused safely: %+v", alternative)
	}
	var countBefore, countAfter int
	if err = s.Pool.QueryRow(ctx, `SELECT count(*) FROM friend_group_messages WHERE group_id=$1 AND kind='event'`, g.ID).Scan(&countBefore); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Engine.propose(ctx, r, &g.Owner, g.ID, first.ID); err != nil {
		t.Fatal(err)
	}
	if err = s.Pool.QueryRow(ctx, `SELECT count(*) FROM friend_group_messages WHERE group_id=$1 AND kind='event'`, g.ID).Scan(&countAfter); err != nil || countAfter != countBefore {
		t.Fatal("repeat proposal posted another event card", err)
	}
	for _, check := range r.Snapshot().Checks {
		if !check.Passed {
			t.Error(check)
		}
	}
}

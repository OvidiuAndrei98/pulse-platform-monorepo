package simulator

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestStoppedRunCancelsInFlightResponseWithoutReportingHTTP200Failure(t *testing.T) {
	flushed := make(chan struct{})
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"items":[`))
		w.(http.Flusher).Flush()
		close(flushed)
		<-req.Context().Done()
	}))
	defer api.Close()
	r := newRun(Manifest{}, "", DefaultConfig("total"), nil, t.TempDir())
	e := Engine{APIURL: api.URL, Client: api.Client()}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	result := make(chan error, 1)
	go func() {
		var body any
		_, err := e.request(ctx, r, nil, "chat-read", "GET", "/messages", nil, &body)
		result <- err
	}()
	select {
	case <-flushed:
	case <-time.After(5 * time.Second):
		t.Fatal("response headers were not received")
	}
	cancel()
	select {
	case err := <-result:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("cancellation cause lost: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("in-flight request did not stop")
	}
	snapshot := r.Snapshot()
	if snapshot.UnexpectedFailures != 0 || snapshot.CancelledRequests != 1 || snapshot.Operations["chat-read"].Cancelled != 1 || snapshot.HTTPRequests != 1 {
		t.Fatalf("cancellation counted as failure/success: failures=%d cancelled=%d requests=%d", snapshot.UnexpectedFailures, snapshot.CancelledRequests, snapshot.HTTPRequests)
	}
}

func TestMalformedHTTP200ResponseStillFailsWhileRunIsActive(t *testing.T) {
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		_, _ = w.Write([]byte(`{"items":[`))
	}))
	defer api.Close()
	r := newRun(Manifest{}, "", DefaultConfig("total"), nil, t.TempDir())
	e := Engine{APIURL: api.URL, Client: api.Client()}
	var body any
	_, err := e.request(context.Background(), r, nil, "chat-read", "GET", "/messages", nil, &body)
	if err == nil || r.Snapshot().UnexpectedFailures != 1 || r.Snapshot().CancelledRequests != 0 {
		t.Fatal("invalid successful HTTP response was incorrectly ignored")
	}
}

func TestDuplicateServerPreservesExistingConsoleSession(t *testing.T) {
	for _, port := range []string{"api", "control"} {
		t.Run(port, func(t *testing.T) {
			occupied, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			defer occupied.Close()
			dir := t.TempDir()
			path := filepath.Join(dir, "session.json")
			previous := []byte(`{"token":"existing-session"}`)
			if err := os.WriteFile(path, previous, 0600); err != nil {
				t.Fatal(err)
			}
			s := &Server{Dir: dir, APIAddress: "127.0.0.1:0", ControlAddress: "127.0.0.1:0", ControlToken: "replacement-session"}
			if port == "api" {
				s.APIAddress = occupied.Addr().String()
			} else {
				s.ControlAddress = occupied.Addr().String()
			}
			if err := s.Serve(context.Background()); err == nil {
				t.Fatal("duplicate server unexpectedly acquired the occupied port")
			}
			actual, err := os.ReadFile(path)
			if err != nil || string(actual) != string(previous) {
				t.Fatal("duplicate startup overwrote the active console session")
			}
		})
	}
}

func TestAuthenticationReportsParticipantsBeforeSetupCompletes(t *testing.T) {
	m := Manifest{Actors: []Actor{{ID: ID()}, {ID: ID()}, {ID: ID()}}, Organizer: Actor{ID: ID()}, Admin: Actor{ID: ID()}, Validators: []Actor{{ID: ID()}, {ID: ID()}}}
	r := newRun(m, "", DefaultConfig("total"), nil, t.TempDir())
	logins := 0
	grants := 0
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if req.URL.Path == "/auth/login" {
			logins++
			if logins == 2 {
				snapshot := r.Snapshot()
				if snapshot.ReadyActors != 1 || snapshot.Phase != "authentication" {
					t.Errorf("first completed login not visible during startup: ready=%d phase=%s", snapshot.ReadyActors, snapshot.Phase)
				}
			}
			_, _ = w.Write([]byte(`{"token":"unit-test-token"}`))
			return
		}
		grants++
		_, _ = w.Write([]byte(`{}`))
	}))
	defer api.Close()
	e := Engine{APIURL: api.URL, Client: api.Client()}
	if err := e.authenticate(context.Background(), r); err != nil {
		t.Fatal(err)
	}
	if r.Snapshot().ReadyActors != 3 || logins != 7 || grants != 2 {
		t.Fatalf("roles inflated participant progress: ready=%d logins=%d grants=%d", r.Snapshot().ReadyActors, logins, grants)
	}
}

func TestConsoleWatchdogAllowsBackgroundTimerButStopsAbandonedRun(t *testing.T) {
	now := time.Now()
	r := &Run{webOwner: true, heartbeat: now.Add(-65 * time.Second)}
	if r.consoleExpired(now) {
		t.Fatal("background tab's minute-long timer delay interrupted the run")
	}
	r.heartbeat = now.Add(-121 * time.Second)
	if !r.consoleExpired(now) {
		t.Fatal("abandoned web-owned run was not stopped")
	}
	r.heartbeat = now
	if r.consoleExpired(now) {
		t.Fatal("fresh heartbeat did not restore the connection lease")
	}
	r.webOwner = false
	r.heartbeat = now.Add(-time.Hour)
	if r.consoleExpired(now) {
		t.Fatal("CLI run requires no browser heartbeat")
	}
}

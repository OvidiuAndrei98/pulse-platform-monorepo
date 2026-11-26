package simulator

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"pulse-api/internal/diagnostics"
	"strings"
	"testing"
	"time"
)

func TestDatabaseBoundary(t *testing.T) {
	good := "postgres://spottr_simulator:" + strings.Repeat("a", 32) + "@127.0.0.1:55437/spottr_simulator?sslmode=disable"
	if err := ValidateDatabaseURL(good); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{strings.Replace(good, "127.0.0.1", "api.spottr.ro", 1), strings.Replace(good, "/spottr_simulator", "/pulse", 1), good + "&hostaddr=10.0.0.1", good + "&dbname=production", good + "&user=postgres", good + "&service=production", good + "#x"} {
		if ValidateDatabaseURL(bad) == nil {
			t.Fatalf("unsafe URL accepted: %s", bad)
		}
	}
}
func TestConsoleRequiresLocalCapability(t *testing.T) {
	s := &Server{ControlAddress: "127.0.0.1:8090", ControlToken: secret()}
	for _, test := range []struct {
		path, host, token, origin string
		want                      int
	}{
		{"/control/status", "127.0.0.1:8090", "", "", 401},
		{"/control/status", "evil.test", s.ControlToken, "", 403},
		{"/control/stop", "127.0.0.1:8090", s.ControlToken, "https://evil.test", 403},
		{"/control/status", "127.0.0.1:8090", s.ControlToken, "", 200},
	} {
		req := httptest.NewRequest("POST", test.path, strings.NewReader(`{}`))
		req.Host = test.host
		req.Header.Set("Authorization", "Bearer "+test.token)
		req.Header.Set("Origin", test.origin)
		w := httptest.NewRecorder()
		s.controlRoutes().ServeHTTP(w, req)
		if w.Code != test.want {
			t.Fatalf("%s: got %d want %d", test.path, w.Code, test.want)
		}
	}
}

// Explicit opt-in; the same strict local database marker guard applies here.
func TestIsolatedJourneys(t *testing.T) {
	if os.Getenv("SPOTTR_SIMULATOR_INTEGRATION") != "1" {
		t.Skip("requires task simulator's dedicated local PostgreSQL")
	}
	var cfg struct {
		URL string `json:"url"`
	}
	file := os.Getenv("SPOTTR_SIMULATOR_QA_DATABASE_FILE")
	if file == "" {
		file = filepath.Join("..", "..", ".tmp", "night-simulator", "database.json")
	}
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if json.Unmarshal(raw, &cfg) != nil {
		t.Fatal("database config")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	s, err := NewServer(ctx, cfg.URL, filepath.Join("..", "database", "migrations"), "127.0.0.1:8091", "127.0.0.1:8090", "http://127.0.0.1:8091", "http://localhost:8083", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if s.current != nil {
		t.Fatal("database already has a run; refusing to modify it")
	}
	api := httptest.NewServer(s.API)
	defer api.Close()
	s.Engine.APIURL = api.URL + "/api/v1"
	for _, preset := range []string{"smoke", "regression", "incidents", "payment-declined", "delayed-confirmation", "duplicate-confirmation", "permission-denied", "reconnect", "lost-response", "flash-sale"} {
		t.Run(preset, func(t *testing.T) {
			c := DefaultConfig(preset)
			if incidents[preset] {
				c = DefaultConfig("incidents")
				c.Incident = preset
			}
			c.ThinkMinMS = 0
			c.ThinkMaxMS = 0
			r, err := s.Prepare(ctx, c)
			if err != nil {
				t.Fatal(err)
			}
			defer func() {
				if err := s.Cleanup(context.Background()); err != nil {
					t.Error("cleanup", err)
				}
			}()
			if err = s.Engine.Automated(ctx, r); err != nil {
				t.Error(err)
			}
			s.reconcile(r)
			report := r.Snapshot()
			for _, check := range report.Checks {
				if !check.Passed {
					t.Error(check)
				}
			}
			if report.UnexpectedFailures != 0 {
				t.Errorf("failures: %+v", report.Operations)
			}
		})
	}
	t.Run("interactive", func(t *testing.T) { testInteractiveHuman(t, ctx, s) })
	t.Run("admin-reporting", func(t *testing.T) {
		r, err := s.Prepare(ctx, DefaultConfig("smoke"))
		if err != nil {
			t.Fatal(err)
		}
		defer func() {
			if err := s.Cleanup(context.Background()); err != nil {
				t.Error(err)
			}
		}()
		if err = s.Engine.authenticate(ctx, r); err != nil {
			t.Fatal(err)
		}
		if _, err = s.Engine.request(ctx, r, &r.Manifest.Admin, "injected-unexpected", "GET", "/dashboard/invoicing/settings", nil, nil); err == nil {
			t.Fatal("unsupported test endpoint silently succeeded")
		}
		if r.Snapshot().DiagnosticsSaved != 1 {
			t.Fatal("unexpected failure was not recorded")
		}
		var list struct {
			Items []diagnostics.Entry `json:"items"`
		}
		if _, err = s.Engine.request(ctx, r, &r.Manifest.Admin, "read-admin-errors", "GET", "/admin/client-errors", nil, &list); err != nil {
			t.Fatal(err)
		}
		found := false
		for _, item := range list.Items {
			if item.Simulation != nil && item.Simulation.RunID == r.Manifest.RunID && item.Simulation.Step == "injected-unexpected" {
				found = true
			}
		}
		if !found {
			t.Fatal("diagnostic not visible through real admin API")
		}
		clientReport := diagnostics.Report{ID: ID(), OccurredAt: time.Now().UTC(), Platform: "ios", AppVersion: "1.0.0", BuildVersion: "1", OSVersion: "17.0", ErrorType: "Error", Category: "unknown", Fatal: true, Screen: "Home", Breadcrumbs: []string{}, Frames: []diagnostics.Frame{}}
		for i := 0; i < 2; i++ {
			if _, err = s.Engine.request(ctx, r, &r.Manifest.Operator, "client-diagnostic", "POST", "/diagnostics/errors", clientReport, nil); err != nil {
				t.Fatal(err)
			}
		}
		if r.Snapshot().DiagnosticsSaved != 2 || r.Snapshot().UnexpectedFailures != 2 {
			t.Fatal("client exceptions not counted exactly once alongside runner failure")
		}
		data, _ := json.Marshal(r.Snapshot())
		if strings.Contains(string(data), r.password) || strings.Contains(string(data), r.Manifest.Operator.Email) {
			t.Fatal("private credentials leaked into report")
		}
	})
}

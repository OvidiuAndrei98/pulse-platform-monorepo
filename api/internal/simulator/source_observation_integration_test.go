package simulator

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// Separate opt-in cluster: never reuses the phone's live simulator fixture.
func TestInteractiveReferenceHTTPRegression(t *testing.T) {
	file := os.Getenv("SPOTTR_SIMULATOR_QA_DATABASE_FILE")
	if file == "" {
		t.Skip("requires a separate marker-guarded QA PostgreSQL cluster")
	}
	var cfg struct {
		URL string `json:"url"`
	}
	raw, err := os.ReadFile(file)
	if err != nil || json.Unmarshal(raw, &cfg) != nil {
		t.Fatal("invalid QA database config")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	s, err := NewServer(ctx, cfg.URL, filepath.Join("..", "database", "migrations"), "127.0.0.1:8099", "127.0.0.1:8098", "http://127.0.0.1:8099", "http://localhost:8084", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if s.current != nil {
		t.Fatal("QA database already has a run; it will not be modified")
	}
	api := httptest.NewServer(s.API)
	defer api.Close()
	s.Engine.APIURL = api.URL + "/api/v1"
	t.Run("single-source", func(t *testing.T) { testInteractiveHuman(t, ctx, s) })
	t.Run("third-share-with-another-outing", func(t *testing.T) { testInteractiveHuman(t, ctx, s, true) })
}

package diagnostics

import (
	"context"
	"net/http"
	"testing"
	"time"
)

func TestSimulationProvenanceIsTrustedAndSeparated(t *testing.T) {
	source := SimulationContext{RunID: "00000000-0000-4000-8000-000000000001", Scenario: "party", Step: "checkout"}
	store := &memoryStore{}
	h := &Handler{Store: store, Now: func() time.Time { return testNow }, SimulationContext: func(_ *http.Request) *SimulationContext { return &source }}
	report := testReport(1)
	if w := ingest(h, body(report)); w.Code != 204 {
		t.Fatalf("trusted ingest: %d", w.Code)
	}
	if len(store.saved) != 1 || store.saved[0].Simulation == nil || *store.saved[0].Simulation != source {
		t.Fatal("provenance missing")
	}
	first := fingerprint(store.saved[0])
	source.RunID = "00000000-0000-4000-8000-000000000002"
	copied := store.saved[0]
	copied.Simulation = &source
	if first == fingerprint(copied) {
		t.Fatal("different runs merged")
	}
	report.Simulation = &source
	if w := ingest(h, body(report)); w.Code != 400 {
		t.Fatal("client spoof accepted")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if err := RecordSimulationFailure(ctx, store, report.ID, source, "Admin"); err != nil {
		t.Fatal(err)
	}
	source.Step = "checkout?token=private"
	if err := RecordSimulationFailure(ctx, store, report.ID, source, "Admin"); err == nil {
		t.Fatal("free-form context accepted")
	}
}

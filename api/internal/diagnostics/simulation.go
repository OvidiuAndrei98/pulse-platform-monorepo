package diagnostics

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"regexp"
	"time"
)

// Safe test provenance only: no actor names, URLs, tokens or free-form bodies.
type SimulationContext struct {
	RunID    string `json:"runId"`
	Scenario string `json:"scenario"`
	Step     string `json:"step"`
}

var simulationStep = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,63}$`)

func (s *SimulationContext) Valid() bool {
	return s != nil && uuid.MatchString(s.RunID) && simulationStep.MatchString(s.Scenario) && simulationStep.MatchString(s.Step)
}

// RecordSimulationFailure reuses the existing report store and admin listing.
// The caller must be the isolated runner, not a public ingestion request.
func RecordSimulationFailure(ctx context.Context, store Store, id string, source SimulationContext, screen string) error {
	if !source.Valid() || !Screen(screen) {
		return errors.New("invalid simulator diagnostic context")
	}
	report := Report{ID: id, OccurredAt: time.Now().UTC(), Platform: "web", AppVersion: "1.0.0", BuildVersion: "1", OSVersion: "unknown", ErrorType: "Error", Category: "unknown", Screen: screen, Breadcrumbs: []string{}, Frames: []Frame{}, ErrorCode: "UNEXPECTED_ERROR", ErrorSource: "javascript", SafeMessage: diagnosticMessages["UNEXPECTED_ERROR"], Simulation: &source}
	digest := sha256.Sum256([]byte(fingerprint(report) + ":" + source.RunID + ":" + source.Step))
	return store.Save(ctx, report, hex.EncodeToString(digest[:]))
}

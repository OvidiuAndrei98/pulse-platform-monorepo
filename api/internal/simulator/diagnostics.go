package simulator

import (
	"context"
	"pulse-api/internal/diagnostics"
)

// Client exceptions still use the existing sanitized ingestion and database.
// Count them in the run too, rather than claiming PASS while the phone reports
// a render/storage/API failure. Operator markers are tracked separately.
type appDiagnosticStore struct {
	diagnostics.PostgresStore
	server *Server
}

func (s appDiagnosticStore) Save(ctx context.Context, report diagnostics.Report, key string) error {
	if err := s.PostgresStore.Save(ctx, report, key); err != nil {
		return err
	}
	if report.Simulation == nil || report.Simulation.Step != "app-client" {
		return nil
	}
	s.server.mu.Lock()
	run := s.server.current
	s.server.mu.Unlock()
	if run == nil || report.Simulation.RunID != run.Manifest.RunID {
		return nil
	}
	run.mu.Lock()
	if run.clientErrorIDs == nil {
		run.clientErrorIDs = map[string]bool{}
	}
	if run.clientErrorIDs[report.ID] || len(run.clientErrorIDs) >= 1000 {
		run.mu.Unlock()
		return nil
	}
	run.clientErrorIDs[report.ID] = true
	run.report.DiagnosticsSaved++
	run.report.UnexpectedFailures++
	finished := run.report.State == "PASS"
	if finished {
		run.report.State = "FAIL"
	}
	run.mu.Unlock()
	if finished {
		return run.persist()
	}
	return nil
}

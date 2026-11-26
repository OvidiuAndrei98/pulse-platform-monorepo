package simulator

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"pulse-api/internal/diagnostics"
)

// A killed process must not orphan fixture data or pretend it finished. It can
// be inspected/cleaned after restart; credentials and bot sessions aren't restored.
func (s *Server) restoreInterrupted(ctx context.Context) error {
	rows, err := s.Pool.Query(ctx, `SELECT manifest FROM simulator_runs ORDER BY created_at LIMIT 2`)
	if err != nil {
		return err
	}
	defer rows.Close()
	var manifests []Manifest
	for rows.Next() {
		var raw []byte
		var m Manifest
		if err = rows.Scan(&raw); err != nil {
			return err
		}
		if json.Unmarshal(raw, &m) != nil {
			return errors.New("invalid stored simulator manifest")
		}
		manifests = append(manifests, m)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if len(manifests) > 1 {
		return errors.New("multiple unfinished simulator fixtures; inspect their manifests before cleanup")
	}
	if len(manifests) == 0 {
		return nil
	}
	m := manifests[0]
	config := DefaultConfig("party")
	config.People = len(m.Actors)
	r := newRun(m, "", config, diagnostics.PostgresStore{Pool: s.Pool}, filepath.Join(s.Dir, "reports"))
	if raw, err := os.ReadFile(filepath.Join(r.reportDir, m.RunID+".json")); err == nil {
		var report Report
		if json.Unmarshal(raw, &report) == nil && report.RunID == m.RunID {
			r.report = report
			r.Config = report.Config
		}
	}
	if r.report.State == "PREPARED" || r.report.State == "RUNNING" {
		r.report.State = "ABORTED"
	}
	close(r.done)
	r.log("restart", "Recovered manifest only. Clean this run before preparing another; temporary passwords are not restored.")
	s.current = r
	return nil
}

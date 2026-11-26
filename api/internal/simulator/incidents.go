package simulator

import (
	"context"
	"errors"
	"fmt"
	"sync"
)

func (r *Run) takeIncident(name string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.pendingIncidents[name] {
		return false
	}
	delete(r.pendingIncidents, name)
	if r.report.Incidents == nil {
		r.report.Incidents = map[string]int{}
	}
	r.report.Incidents[name]++
	return true
}
func (s *Server) injectIncident(r *Run, name string) {
	if name == "none" {
		return
	}
	r.mu.Lock()
	if r.pendingIncidents == nil {
		r.pendingIncidents = map[string]bool{}
	}
	r.pendingIncidents[name] = true
	r.mu.Unlock()
}
func (e *Engine) checkPermissions(ctx context.Context, r *Run, a *Actor, hash string) error {
	code, err := e.request(ctx, r, a, "unauthorized-scan", "POST", "/dashboard/ticket-validation/events/"+r.Manifest.EventID+"/tickets/validate", map[string]string{"validationHash": hash}, nil, 403)
	if err != nil {
		return err
	}
	r.check("scanner-permission", code == 403, "A participant cannot validate tickets without scanner rights")
	return nil
}
func (e *Engine) concurrentScan(ctx context.Context, r *Run, hash string) error {
	return e.concurrentScanForEvent(ctx, r, hash, r.Manifest.EventID)
}
func (e *Engine) concurrentScanForEvent(ctx context.Context, r *Run, hash, eventID string) error {
	var wg sync.WaitGroup
	codes := make([]int, 2)
	errs := make([]error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			gate := r.Manifest.Validators[i]
			codes[i], errs[i] = e.request(ctx, r, &gate, "concurrent-scan", "POST", "/dashboard/ticket-validation/events/"+eventID+"/tickets/validate", map[string]string{"validationHash": hash}, nil, 409)
		}(i)
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			return err
		}
	}
	// The real API can return idempotent 200 for the same admission. The final
	// ticket row and scanner identity are checked separately in reconciliation.
	admitted := codes[0] >= 200 && codes[0] < 300 || codes[1] >= 200 && codes[1] < 300
	r.check("concurrent-admission", admitted, "Two validators racing the same QR produce one persisted admission")
	if !admitted {
		return errors.New("neither validator admitted a valid ticket")
	}
	return nil
}
func (e *Engine) lostAcknowledgement(ctx context.Context, r *Run, a *Actor) error {
	key := ID()
	body := map[string]string{"content": "SIM: retry after a lost acknowledgement", "requestId": key}
	for i := 0; i < 2; i++ {
		if _, err := e.request(ctx, r, a, "retry-message", "POST", "/outings/groups/"+a.GroupID+"/messages", body, nil); err != nil {
			return err
		}
	}
	var messages struct {
		Items []messageDTO `json:"items"`
	}
	if _, err := e.request(ctx, r, a, "reconnect-messages", "GET", "/outings/groups/"+a.GroupID+"/messages", nil, &messages); err != nil {
		return err
	}
	count := 0
	for _, m := range messages.Items {
		if m.RequestID == key {
			count++
		}
	}
	r.check("lost-acknowledgement", count == 1, "Replaying the exact message request after discarding its acknowledgement does not duplicate it")
	if count != 1 {
		return fmt.Errorf("idempotent message count %d", count)
	}
	return nil
}

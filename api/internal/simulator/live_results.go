package simulator

import (
	"context"
	"fmt"
	"strings"
	"time"
)

var achievedQueries = map[string]string{
	"ordersCompleted":    `SELECT count(*) FROM orders WHERE event_id=$1 AND status='completed'`,
	"ordersPending":      `SELECT count(*) FROM orders WHERE event_id=$1 AND status='pending'`,
	"ordersFailed":       `SELECT count(*) FROM orders WHERE event_id=$1 AND status='failed'`,
	"ticketsIssued":      `SELECT count(*) FROM tickets t JOIN orders o ON o.id=t.order_id WHERE o.event_id=$1`,
	"ticketsScanned":     `SELECT count(*) FROM tickets t JOIN orders o ON o.id=t.order_id WHERE o.event_id=$1 AND t.is_validated`,
	"distinctValidators": `SELECT count(DISTINCT t.validated_by_user_id) FROM tickets t JOIN orders o ON o.id=t.order_id WHERE o.event_id=$1 AND t.is_validated`,
	"events":             `SELECT count(*) FROM events WHERE organizer_id=ANY($1::uuid[])`,
	"promotions":         `SELECT count(*) FROM promotion_campaigns WHERE organizer_id=ANY($1::uuid[]) AND status IN ('active','scheduled')`,
	"posts":              `SELECT count(*) FROM event_updates WHERE organizer_id=ANY($1::uuid[])`,
	"groups":             `SELECT count(*) FROM friend_groups g WHERE g.created_by IN(SELECT (actor->>'id')::uuid FROM simulator_runs r CROSS JOIN LATERAL jsonb_array_elements(r.manifest->'actors') actor WHERE r.id=$1)`,
}

func (s *Server) achievedCounts(ctx context.Context, r *Run) (map[string]int64, error) {
	values := map[string]int64{}
	ownerIDs := []string{}
	for _, a := range r.Manifest.organizers() {
		ownerIDs = append(ownerIDs, a.ID)
	}
	for name, query := range achievedQueries {
		var parameter any = ownerIDs
		query = strings.ReplaceAll(query, "event_id=$1", "event_id IN(SELECT id FROM events WHERE organizer_id=ANY($1::uuid[]))")
		if name == "groups" {
			parameter = r.Manifest.RunID
		}
		var value int64
		if err := s.Pool.QueryRow(ctx, query, parameter).Scan(&value); err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
		values[name] = value
	}
	return values, nil
}

// Console polls read actual current results, with a shared two-second limit.
// Waiting on a human action must not leave all ticket/group counters blank.
func (s *Server) refreshLiveCounts(ctx context.Context, r *Run) error {
	r.mu.Lock()
	if r.readingLiveCounts || time.Since(r.lastLiveCounts) < 2*time.Second {
		r.mu.Unlock()
		return nil
	}
	r.readingLiveCounts = true
	r.mu.Unlock()
	defer func() { r.mu.Lock(); r.readingLiveCounts = false; r.mu.Unlock() }()
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	values, err := s.achievedCounts(ctx, r)
	if err != nil {
		return err
	}
	r.mu.Lock()
	r.report.Achieved = values
	r.lastLiveCounts = time.Now()
	r.mu.Unlock()
	return nil
}

package simulator

import (
	"context"
	"errors"
	"time"
)

type Coverage struct {
	Status    string `json:"status"`
	Completed int    `json:"completed"`
	Failed    int    `json:"failed"`
	Limited   int    `json:"limited,omitempty"`
	Detail    string `json:"detail"`
}
type Activity struct {
	At     time.Time `json:"at"`
	Actor  string    `json:"actor"`
	Action string    `json:"action"`
	Target string    `json:"target,omitempty"`
}

func (r *Run) due(key string, interval time.Duration) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.rateSlots == nil {
		r.rateSlots = map[string]time.Time{}
	}
	if time.Now().Before(r.rateSlots[key]) {
		return false
	}
	r.rateSlots[key] = time.Now().Add(interval)
	return true
}

func (r *Run) activity(actor, action, target string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.report.Activity = append(r.report.Activity, Activity{time.Now().UTC(), actor, action, target})
	if len(r.report.Activity) > 300 {
		r.report.Activity = r.report.Activity[len(r.report.Activity)-300:]
	}
}
func (r *Run) feature(ctx context.Context, name string, fn func() error) error {
	err := fn()
	r.mu.Lock()
	if r.report.Coverage == nil {
		r.report.Coverage = map[string]Coverage{}
	}
	row := r.report.Coverage[name]
	if err == nil {
		row.Completed++
		if row.Failed == 0 && row.Limited == 0 {
			row.Status = "PASS"
		}
	} else if errors.Is(err, errContextChanged) {
		// The participant changed a choice while the bot was acting. Refresh next
		// turn instead of reporting an authorization bypass or fake success.
	} else if errors.Is(err, errRateLimited) {
		row.Limited++
		if row.Failed == 0 {
			row.Status = "LIMITED"
		}
		row.Detail = "Real API rate limit reached; reduce the configured traffic for a complete run."
	} else if ctx.Err() == nil {
		row.Failed++
		row.Status = "FAIL"
	}
	r.report.Coverage[name] = row
	r.mu.Unlock()
	if err != nil && ctx.Err() == nil && !errors.Is(err, errRateLimited) && !errors.Is(err, errContextChanged) {
		r.problem(name)
	}
	return err
}
func (r *Run) coverage(name, status, detail string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.report.Coverage == nil {
		r.report.Coverage = map[string]Coverage{}
	}
	r.report.Coverage[name] = Coverage{Status: status, Detail: detail}
}
func (r *Run) initializeTotalCoverage() {
	for _, name := range []string{"auth.sessions", "organizer.events", "organizer.posts", "organizer.promotions", "organizer.permissions", "groups.invitations", "groups.conversation", "groups.proposals", "groups.responses", "tickets.purchase", "tickets.gifts", "tickets.abandoned", "scanner.online", "scanner.offline", "wardrobe", "discovery", "favorites", "feed", "notifications", "profile", "friends", "admin"} {
		r.coverage(name, "NOT_RUN", "")
	}
	for name, detail := range map[string]string{
		"payments.external":  "Only the external Stripe boundary is simulated; no real charges, native sheet, 3DS or wallets.",
		"media.upload":       "Local owned image fixtures; AWS/S3 upload and deletion are not exercised.",
		"invoicing.external": "SmartBill/Oblio and real fiscal invoices require separately configured provider tests.",
		"device.ui":          "No claim of iPhone/Android FPS, keyboard, camera optics, gesture, biometric or local session-storage validation.",
		"push.delivery":      "Push delivery requires device credentials; in-app notifications use the real API.",
		"account.lifecycle":  "Activation, email/password recovery and organizer verification are setup fixtures; no email provider is contacted.",
	} {
		r.coverage(name, "BLOCKED", detail)
	}
}

package simulator

import "testing"

func TestReferenceObservationUsesTheProposedShare(t *testing.T) {
	first := messageDTO{ID: "first", Kind: "event", RequestID: "request-1", SenderID: "tester", EventID: "party", CreatedAt: "2026-11-16T20:00:00Z", Content: "First share"}
	third := first
	third.ID = "third"
	third.RequestID = "request-3"
	third.Content = "Chosen share"
	observed := sourceObservation{}
	observed.remember(groupMessagesPage{Items: []messageDTO{first}}, "party")
	observed.remember(groupMessagesPage{Items: []messageDTO{third, first}}, "party")
	plan := planDTO{ID: "outing"}
	plan.Options = append(plan.Options, struct {
		EventID     string `json:"eventId"`
		ReferenceID string `json:"referenceMessageId"`
	}{"party", "third"})
	after := third
	after.OutingID = plan.ID
	after.ReferenceID = third.ID
	after.CreatedAt = "2026-11-16T22:00:00+02:00"
	check := observed.verify(plan, "party", groupMessagesPage{Items: []messageDTO{first}, References: []messageDTO{after}})
	if !check.Passed || check.Unverified {
		t.Fatal("proposing the third share must verify that exact source, including equal timestamps with different offsets")
	}
	for _, mutate := range []struct {
		name   string
		change func(*messageDTO)
	}{
		{"author", func(m *messageDTO) { m.SenderID = "another" }},
		{"time", func(m *messageDTO) { m.CreatedAt = "2026-11-16T20:00:01Z" }},
		{"text", func(m *messageDTO) { m.Content = "Changed" }},
		{"request", func(m *messageDTO) { m.RequestID = "another" }},
		{"outing", func(m *messageDTO) { m.OutingID = "another" }},
		{"event", func(m *messageDTO) { m.EventID = "another" }},
		{"audit", func(m *messageDTO) { m.Kind = "outing" }},
	} {
		t.Run(mutate.name, func(t *testing.T) {
			changed := after
			mutate.change(&changed)
			c := observed.verify(plan, "party", groupMessagesPage{References: []messageDTO{changed}})
			if c.Passed || c.Unverified {
				t.Fatal("a real identity change must fail, not be hidden as unverified")
			}
		})
	}
	if c := observed.verify(plan, "party", groupMessagesPage{}); c.Passed || c.Unverified {
		t.Fatal("a missing canonical source must fail")
	}
}

func TestReferenceBeforeObservationIsIncompleteNotAnApplicationFailure(t *testing.T) {
	source := messageDTO{ID: "already-proposed", Kind: "event", SenderID: "friend", EventID: "party", OutingID: "outing", ReferenceID: "already-proposed", CreatedAt: "2026-11-16T20:00:00Z"}
	plan := planDTO{ID: "outing"}
	plan.Options = append(plan.Options, struct {
		EventID     string `json:"eventId"`
		ReferenceID string `json:"referenceMessageId"`
	}{"party", source.ID})
	o := sourceObservation{}
	o.remember(groupMessagesPage{Items: []messageDTO{source}}, "party")
	check := o.verify(plan, "party", groupMessagesPage{References: []messageDTO{source}})
	if !check.Unverified || check.Passed {
		t.Fatal("a post-propose snapshot cannot prove preservation")
	}
	r := newRun(Manifest{}, "", DefaultConfig("interactive"), nil, t.TempDir())
	r.observation(check)
	if r.report.DiagnosticsSaved != 0 || r.report.DiagnosticsFailed != 0 || r.report.UnexpectedFailures != 0 {
		t.Fatal("lack of observation must not emit a fake application incident")
	}
	if stateForChecks("PASS", r.report.Checks, false) != "INCOMPLETE" {
		t.Fatal("an unobserved required check cannot produce PASS")
	}
	if stateForChecks("PASS", append(r.report.Checks, Check{Name: "real-failure"}), false) != "FAIL" {
		t.Fatal("a real failure must remain FAIL")
	}
	if stateForChecks("ABORTED", r.report.Checks, true) != "ABORTED" {
		t.Fatal("cancellation must remain ABORTED")
	}
}

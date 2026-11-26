package simulator

import "time"

func stateForChecks(state string, checks []Check, interrupted bool) string {
	if interrupted {
		return state
	}
	for _, check := range checks {
		if check.Unverified {
			if state == "PASS" {
				state = "INCOMPLETE"
			}
		} else if !check.Passed {
			state = "FAIL"
		}
	}
	return state
}

type groupMessagesPage struct {
	Items      []messageDTO `json:"items"`
	References []messageDTO `json:"references"`
}

// Keep the first pre-association snapshot of each actual event message. The
// operator can propose a later share; an audit entry is never its source.
type sourceObservation map[string]messageDTO

func (o sourceObservation) remember(page groupMessagesPage, event string) {
	for _, m := range append(page.Items, page.References...) {
		if m.Kind == "event" && m.EventID == event && m.OutingID == "" {
			if _, exists := o[m.ID]; !exists {
				o[m.ID] = m
			}
		}
	}
}

func (o sourceObservation) verify(plan planDTO, event string, page groupMessagesPage) Check {
	check := Check{Name: "interactive-source", Detail: "Mesajul ales pentru propunere și-a păstrat identitatea, autorul, textul și ora."}
	var reference string
	for _, option := range plan.Options {
		if option.EventID == event {
			reference = option.ReferenceID
		}
	}
	if reference == "" {
		check.Detail = "Ieșirea nu indică mesajul de referință al evenimentului ales."
		return check
	}
	var source messageDTO
	for _, m := range append(page.Items, page.References...) {
		if m.ID == reference {
			source = m
			break
		}
	}
	if source.ID == "" || source.Kind != "event" || source.EventID != event || source.SenderID == "" || source.OutingID != plan.ID || source.ReferenceID != reference {
		check.Detail = "Mesajul de referință lipsește sau nu corespunde ieșirii, evenimentului și autorului."
		return check
	}
	before, observed := o[reference]
	if !observed {
		check.Unverified = true
		check.Detail = "Mesajul a fost propus înainte ca simulatorul să-i observe starea inițială. Păstrarea autorului și orei nu a putut fi verificată."
		return check
	}
	first, firstErr := time.Parse(time.RFC3339Nano, before.CreatedAt)
	last, lastErr := time.Parse(time.RFC3339Nano, source.CreatedAt)
	check.Passed = before.ID == source.ID && before.SenderID == source.SenderID && before.RequestID == source.RequestID && before.Content == source.Content && firstErr == nil && lastErr == nil && first.Equal(last)
	if !check.Passed {
		check.Detail = "Mesajul ales pentru propunere și-a schimbat identitatea, autorul, textul sau ora."
	}
	return check
}

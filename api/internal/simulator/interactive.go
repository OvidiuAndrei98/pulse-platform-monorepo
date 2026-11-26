package simulator

import (
	"context"
	"errors"
	"fmt"
	"github.com/skip2/go-qrcode"
	"math/rand/v2"
	"time"
)

func (e *Engine) poll(ctx context.Context, r *Run, step string, fn func() (bool, error)) error {
	r.waitFor(step)
	for {
		r.mu.Lock()
		paused := r.paused
		r.mu.Unlock()
		if !paused {
			if err := e.totalMonitorHuman(ctx, r); err != nil && !errors.Is(err, errRateLimited) {
				return err
			}
			ready, err := fn()
			if err != nil {
				return err
			}
			if ready {
				r.waitFor("")
				return nil
			}
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(1500 * time.Millisecond):
		}
	}
}
func (e *Engine) Interactive(ctx context.Context, r *Run) error {
	if err := e.authenticate(ctx, r); err != nil {
		return err
	}
	r.mu.Lock()
	r.report.ReadyActors = len(r.Manifest.Actors)
	r.report.Phase = "traffic"
	r.mu.Unlock()
	operator := r.Manifest.Operator
	var group groupDTO
	if err := e.poll(ctx, r, "Creează grupul pe iPhone și invită Ana, Mihai și Daria (opțional ceilalți prieteni).", func() (bool, error) {
		for _, a := range r.Manifest.Actors[1:] {
			var page []groupDTO
			if _, err := e.request(ctx, r, &a, "look-for-invitation", "GET", "/outings/groups", nil, &page); err != nil {
				return false, err
			}
			for _, g := range page {
				if g.Status == "pending" {
					if _, err := e.request(ctx, r, &a, "accept-group", "POST", "/outings/groups/"+g.ID+"/actions", map[string]string{"action": "accept"}, nil); err != nil {
						return false, err
					}
				}
			}
		}
		var page []groupDTO
		if _, err := e.request(ctx, r, &operator, "observe-group", "GET", "/outings/groups", nil, &page); err != nil {
			return false, err
		}
		for _, g := range page {
			if g.Status == "accepted" && len(g.Members) >= 4 {
				all := true
				for _, m := range g.Members {
					all = all && m.Status == "accepted"
				}
				if all {
					group = g
					return true, nil
				}
			}
		}
		return false, nil
	}); err != nil {
		return err
	}
	ana, mihai := r.Manifest.Actors[1], r.Manifest.Actors[2]
	observed := sourceObservation{}
	observeMessages := func() (groupMessagesPage, error) {
		var page groupMessagesPage
		_, err := e.request(ctx, r, &ana, "observe-reference", "GET", "/outings/groups/"+group.ID+"/messages", nil, &page)
		if err == nil {
			observed.remember(page, r.Manifest.EventID)
		}
		return page, err
	}
	if err := e.poll(ctx, r, "Trimite evenimentul SIM Party 1 în conversație. Simplul Share nu creează o ieșire.", func() (bool, error) {
		page, err := observeMessages()
		if err != nil {
			return false, err
		}
		for _, m := range append(page.Items, page.References...) {
			if m.Kind == "event" && m.EventID == r.Manifest.EventID && m.SenderID == operator.ID {
				return true, nil
			}
		}
		return false, nil
	}); err != nil {
		return err
	}
	var before groupDTO
	if _, err := e.request(ctx, r, &ana, "share-context", "GET", "/outings/groups/"+group.ID, nil, &before); err != nil {
		return err
	}
	companionMessage := "SIM: îmi place! Propune ieșirea și răspundem aici."
	currentOuting := false
	for _, outing := range before.Outings {
		currentOuting = currentOuting || outing.Chosen == r.Manifest.EventID
		for _, option := range outing.Options {
			currentOuting = currentOuting || option.EventID == r.Manifest.EventID
		}
	}
	if !currentOuting {
		r.check("share-only", true, "Sharing an event did not create an outing")
	} else {
		// The operator may already have proposed the outing before starting bots.
		// That is valid use, but this run cannot claim it observed the share-only state.
		r.observation(Check{Name: "share-only", Unverified: true, Detail: "Evenimentul era deja propus la prima observare. Starea de simplă distribuire nu a putut fi verificată."})
		companionMessage = "SIM: Am văzut evenimentul. Verificăm cine vine."
	}
	if _, err := e.request(ctx, r, &ana, "companion-message", "POST", "/outings/groups/"+group.ID+"/messages", map[string]string{"content": companionMessage, "requestId": ID()}, nil); err != nil {
		return err
	}
	var plan planDTO
	if err := e.poll(ctx, r, "Apasă Propune ieșirea; dacă sunt opțiuni, confirmă evenimentul ales.", func() (bool, error) {
		if _, err := observeMessages(); err != nil {
			return false, err
		}
		var g groupDTO
		if _, err := e.request(ctx, r, &ana, "observe-destination", "GET", "/outings/groups/"+group.ID, nil, &g); err != nil {
			return false, err
		}
		for _, p := range g.Outings {
			if p.Chosen == r.Manifest.EventID {
				plan = p
				return true, nil
			}
			for _, o := range p.Options {
				if o.EventID == r.Manifest.EventID {
					if _, err := e.request(ctx, r, &ana, "companion-preference", "POST", "/outings/plans/"+p.ID+"/vote", map[string]any{"eventId": o.EventID, "answer": "yes", "revision": p.Revision}, nil); err != nil {
						return false, err
					}
				}
			}
		}
		return false, nil
	}); err != nil {
		return err
	}
	var after groupMessagesPage
	if _, err := e.request(ctx, r, &ana, "same-source-after-propose", "GET", "/outings/groups/"+group.ID+"/messages", nil, &after); err != nil {
		return err
	}
	r.observation(observed.verify(plan, r.Manifest.EventID, after))
	random := rand.New(rand.NewPCG(uint64(r.Config.Seed), 1))
	for i, a := range r.Manifest.Actors[1:] {
		accepted := false
		for _, m := range group.Members {
			accepted = accepted || m.ID == a.ID && m.Status == "accepted"
		}
		if !accepted {
			continue
		}
		if err := e.think(ctx, r, random); err != nil {
			return err
		}
		answer := "yes"
		if i == 2 {
			answer = "no"
		}
		if err := e.attend(ctx, r, &a, plan, answer); err != nil {
			return err
		}
	}
	if _, err := e.buy(ctx, r, &ana, plan, []string{ana.ID}, false); err != nil {
		return err
	}
	if _, err := e.buy(ctx, r, &mihai, plan, []string{mihai.ID, operator.ID}, false); err != nil {
		return err
	}
	if err := e.poll(ctx, r, "Mihai ți-a oferit un bilet. Acceptă-l în aplicație; participarea ta rămâne o alegere separată.", func() (bool, error) {
		rows, err := e.wallet(ctx, r, &operator)
		if err != nil {
			return false, err
		}
		for _, t := range rows {
			if t.EventID == r.Manifest.EventID && (t.Assigned == "" || t.Assigned == operator.ID) {
				return true, nil
			}
		}
		return false, nil
	}); err != nil {
		return err
	}
	for i, a := range []Actor{ana, mihai} {
		rows, err := e.wallet(ctx, r, &a)
		if err != nil {
			return err
		}
		for _, ticket := range rows {
			if ticket.EventID == r.Manifest.EventID && (ticket.Assigned == "" || ticket.Assigned == a.ID) {
				gate := r.Manifest.Validators[i]
				if err = e.scan(ctx, r, &gate, ticket.Hash); err != nil {
					return err
				}
			}
		}
	}
	if _, err := e.CameraTicket(ctx, r); err != nil {
		return err
	}
	if err := e.poll(ctx, r, "Proba camerei: intră cu Gate 1 și scanează QR-ul din panou. Biletul tău personal nu este consumat automat.", func() (bool, error) {
		rows, err := e.wallet(ctx, r, &r.Manifest.Validators[0])
		if err != nil {
			return false, err
		}
		r.mu.Lock()
		hash := r.cameraHash
		r.mu.Unlock()
		for _, t := range rows {
			if t.Hash == hash && t.Validated {
				return true, nil
			}
		}
		return false, nil
	}); err != nil {
		return err
	}
	if err := e.poll(ctx, r, "Revino la contul participantului. Apasă «Încheie evenimentul de test» în panou pentru a verifica aceeași conversație după eveniment.", func() (bool, error) { r.mu.Lock(); defer r.mu.Unlock(); return r.advance, nil }); err != nil {
		return err
	}
	r.log("lifecycle-fixture", "The console requested an isolated event-time fixture; no system clock is changed")
	// Deliberate lifecycle fixture, not a fake admitted/paid/ready state. It is
	// applied by the server coordinator which owns this run, never public input.
	r.check("manual-camera", true, "Dedicated camera ticket was validated through the normal API")
	r.waitFor("Propune a doua ieșire (SIM Party 2) în același grup și trimite un mesaj.")
	// The second-outing check is performed after Server advances fixture times.
	if e.AdvanceNight == nil {
		return errors.New("lifecycle fixture unavailable")
	}
	if err := e.AdvanceNight(ctx, r); err != nil {
		return err
	}
	if err := e.poll(ctx, r, "Cu contul participantului, distribuie SIM Party 2 și propune ieșirea în același grup.", func() (bool, error) {
		var g groupDTO
		if _, err := e.request(ctx, r, &ana, "second-outing", "GET", "/outings/groups/"+group.ID, nil, &g); err != nil {
			return false, err
		}
		for _, p := range g.Outings {
			if p.Chosen == r.Manifest.SecondEventID {
				return true, nil
			}
		}
		return false, nil
	}); err != nil {
		return err
	}
	if _, err := e.request(ctx, r, &ana, "conversation-continues", "POST", "/outings/groups/"+group.ID+"/messages", map[string]string{"content": "SIM: același grup, următoarea seară!", "requestId": ID()}, nil); err != nil {
		return err
	}
	r.check("second-outing", true, "The permanent group and chat remain available for the next event")
	return nil
}
func (e *Engine) CameraTicket(ctx context.Context, r *Run) ([]byte, error) {
	r.mu.Lock()
	hash := r.cameraHash
	r.mu.Unlock()
	if hash != "" {
		return qrcode.Encode(hash, qrcode.Medium, 280)
	}
	gate := r.Manifest.Validators[0]
	r.mu.Lock()
	token := r.tokens[gate.ID]
	r.mu.Unlock()
	if token == "" {
		return nil, errors.New("start the run before preparing the camera ticket")
	}
	if _, err := e.request(ctx, r, &gate, "camera-ticket", "POST", "/events/"+r.Manifest.EventID+"/tickets/book", map[string]any{"items": []map[string]any{{"ticketTypeId": r.Manifest.FreeTierID, "quantity": 1}}}, nil); err != nil {
		return nil, err
	}
	rows, err := e.wallet(ctx, r, &gate)
	if err != nil {
		return nil, err
	}
	for _, t := range rows {
		if t.EventID == r.Manifest.EventID {
			r.mu.Lock()
			r.cameraHash = t.Hash
			r.mu.Unlock()
			return qrcode.Encode(t.Hash, qrcode.Medium, 280)
		}
	}
	return nil, fmt.Errorf("camera ticket missing after real booking")
}

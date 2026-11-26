package simulator

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"net/url"
	"strings"
	"sync"
	"time"
)

type totalEvent struct {
	ID, Tier, Title string
	Owner           Actor
	Number          int
}
type totalWorld struct {
	mu      sync.RWMutex
	events  []totalEvent
	pending []Actor
	queued  map[string]bool
}

func (w *totalWorld) enqueue(a Actor) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.queued == nil {
		w.queued = map[string]bool{}
	}
	if !w.queued[a.ID] {
		w.pending = append(w.pending, a)
		w.queued[a.ID] = true
	}
}
func (w *totalWorld) dequeue() (Actor, bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if len(w.pending) == 0 {
		return Actor{}, false
	}
	a := w.pending[0]
	w.pending = w.pending[1:]
	delete(w.queued, a.ID)
	return a, true
}

func (w *totalWorld) add(event totalEvent) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.events = append(w.events, event)
}
func (w *totalWorld) list() []totalEvent {
	w.mu.RLock()
	defer w.mu.RUnlock()
	return append([]totalEvent{}, w.events...)
}

type totalGroup struct {
	ID          string
	Actors      []Actor
	Owner       Actor
	Plans       map[string]planDTO
	Proposed    map[string]bool
	AutoReplies map[string]bool
	Seen        map[string]bool
	Bought      map[string]bool
	Greeted     map[string]bool
	Turns       int
}

// Total is a bounded, stateful role simulation. Human input is observed through
// the same group API as the apps. No actor impersonates the operator, bypasses
// membership permissions, or admits their personal ticket automatically.
func (e *Engine) Total(ctx context.Context, r *Run) error {
	r.initializeTotalCoverage()
	if err := r.feature(ctx, "auth.sessions", func() error { return e.authenticate(ctx, r) }); err != nil {
		return err
	}
	r.mu.Lock()
	r.report.ReadyActors = len(r.Manifest.Actors)
	r.report.Phase = "setup"
	r.mu.Unlock()
	world := &totalWorld{}
	for i, owner := range r.Manifest.organizers() {
		var event totalEvent
		err := r.feature(ctx, "organizer.events", func() error { var err error; event, err = e.totalCreateEvent(ctx, r, owner, i+1); return err })
		if err != nil {
			return err
		}
		world.add(event)
	}
	groups := []totalGroup{}
	for index, cohort := range totalCohorts(len(r.Manifest.Actors)) {
		actors := append([]Actor{}, r.Manifest.Actors[cohort[0]:cohort[1]]...)
		if len(actors) < 2 {
			continue
		}
		var group totalGroup
		err := r.feature(ctx, "groups.invitations", func() error { var err error; group, err = e.totalCreateGroup(ctx, r, actors, index); return err })
		if err != nil {
			return err
		}
		groups = append(groups, group)
	}
	r.mu.Lock()
	r.report.Phase = "traffic"
	r.mu.Unlock()
	// Let setup consume part of the configured time, then stop scheduling cleanly
	// before the server's hard deadline so reconciliation can finish honestly.
	began := time.Now()
	if t := r.Snapshot().StartedAt; t != nil {
		began = *t
	}
	remaining := time.Until(began.Add(time.Duration(r.Config.DurationSeconds) * time.Second))
	if remaining <= 0 && r.Config.DurationSeconds > 0 {
		return errors.New("Total setup exceeded configured duration")
	}
	work, cancel := context.WithCancel(ctx)
	defer cancel()
	limit := make(chan struct{}, r.Config.Concurrency)
	var workers sync.WaitGroup
	launch := func(seed uint64, actor string, step func(context.Context, *rand.Rand) error) {
		workers.Add(1)
		go func() {
			defer workers.Done()
			random := rand.New(rand.NewPCG(uint64(r.Config.Seed), seed))
			for {
				if actor == "Gate" {
					select {
					case <-work.Done():
						return
					case <-time.After(180 * time.Millisecond):
					}
					r.mu.Lock()
					paused := r.paused
					r.mu.Unlock()
					if paused {
						continue
					}
				} else if err := e.think(work, r, random); err != nil {
					return
				}
				select {
				case limit <- struct{}{}:
				case <-work.Done():
					return
				}
				r.actor(true)
				err := step(work, random)
				r.actor(false, err == nil)
				<-limit
				if err != nil && work.Err() == nil {
					r.log("total-action", actor+": action failed; continuing other roles")
				}
			}
		}()
	}
	for i := range groups {
		g := &groups[i]
		launch(uint64(i+1), g.Owner.Name, func(ctx context.Context, random *rand.Rand) error { return e.totalGroupTurn(ctx, r, world, g, random) })
	}
	for i, owner := range r.Manifest.organizers() {
		n := len(world.list()) + i
		turn := 0
		launch(uint64(10000+i), owner.Name, func(ctx context.Context, random *rand.Rand) error {
			turn++
			// New publications are paced independently for each organizer. Never one
			// per tick: a default run produces a new event about every 30-60 seconds.
			if turn == 1 || turn%12 == 0 {
				n += len(r.Manifest.organizers())
				var ev totalEvent
				err := r.feature(ctx, "organizer.events", func() error { var err error; ev, err = e.totalCreateEvent(ctx, r, owner, n); return err })
				if err != nil {
					return err
				}
				world.add(ev)
			}
			owned := []totalEvent{}
			for _, v := range world.list() {
				if v.Owner.ID == owner.ID {
					owned = append(owned, v)
				}
			}
			if len(owned) == 0 {
				return nil
			}
			event := owned[random.IntN(len(owned))]
			if turn%3 == 1 {
				return r.feature(ctx, "organizer.posts", func() error { return e.totalPost(ctx, r, event) })
			}
			if turn%6 == 2 {
				return e.totalPromotion(ctx, r, event, turn)
			}
			return r.feature(ctx, "organizer.permissions", func() error { return e.totalOrganizerRead(ctx, r, event) })
		})
	}
	launch(20000, "Gate", func(ctx context.Context, random *rand.Rand) error { return e.totalScan(ctx, r, world, random) })
	supportTurn := 0
	launch(21000, "Servicii", func(ctx context.Context, random *rand.Rand) error {
		supportTurn++
		a := r.Manifest.Actors[1+random.IntN(len(r.Manifest.Actors)-1)]
		switch supportTurn {
		case 1:
			return e.totalSocial(ctx, r)
		case 2:
			return e.totalAbandon(ctx, r, a)
		case 3:
			return e.totalOffline(ctx, r, a)
		case 4:
			return e.totalWardrobe(ctx, r, a)
		default:
			r.mu.Lock()
			offlineDone := r.report.Coverage["scanner.offline"].Completed > 0
			r.mu.Unlock()
			if !offlineDone && r.due("offline-retry", 10*time.Second) {
				return e.totalOffline(ctx, r, a)
			}
			if supportTurn%3 == 0 {
				return e.totalProfile(ctx, r, a)
			}
			if supportTurn%3 == 1 && r.due("wardrobe-cycle", 20*time.Second) {
				return e.totalWardrobe(ctx, r, a)
			}
			return nil
		}
	})
	launch(22000, "Comenzi", func(ctx context.Context, random *rand.Rand) error {
		name := r.nextCommand()
		if name == "" {
			return e.totalMonitorHuman(ctx, r)
		}
		r.activity("Panou", totalCommandDescription(name), "")
		g := &groups[random.IntN(len(groups))]
		a := g.Owner
		events := world.list()
		ev := events[random.IntN(len(events))]
		switch name {
		case "event":
			owner := r.Manifest.organizers()[random.IntN(len(r.Manifest.organizers()))]
			var event totalEvent
			err := r.feature(ctx, "organizer.events", func() error { var err error; event, err = e.totalCreateEvent(ctx, r, owner, len(events)+1); return err })
			if err == nil {
				world.add(event)
			}
			return err
		case "message":
			_, err := e.request(ctx, r, &a, "total-command-message", "POST", "/outings/groups/"+g.ID+"/messages", map[string]string{"content": "Văd că au apărut evenimente noi. Ce ziceți de următoarea ieșire?", "requestId": ID()}, nil)
			return err
		case "propose":
			_, err := e.propose(ctx, r, &a, g.ID, ev.ID)
			return err
		case "buy":
			_, err := e.buyEvent(ctx, r, &a, planDTO{}, nil, false, ev.ID, ev.Tier)
			if err == nil {
				world.enqueue(a)
			}
			return err
		case "scan":
			return e.totalScan(ctx, r, world, random)
		case "offline":
			return e.totalOffline(ctx, r, a)
		case "wardrobe":
			return e.totalWardrobe(ctx, r, a)
		case "abandon":
			return e.totalAbandon(ctx, r, a)
		case "session":
			return e.totalSessions(ctx, r, &a)
		case "reconnect":
			return e.totalReconnect(ctx, r, a, g.ID)
		}
		return nil
	})
	r.activity("Simulator", "Total activ: poți accepta invitațiile, scrie, propune și cumpăra din aplicație.", "")
	var deadline <-chan time.Time
	if r.Config.DurationSeconds > 0 {
		timer := time.NewTimer(remaining)
		defer timer.Stop()
		deadline = timer.C
	}
	select {
	case <-ctx.Done():
		cancel()
		workers.Wait()
		return ctx.Err()
	case <-deadline:
	case <-r.totalFinish:
	}
	cancel()
	workers.Wait()
	// Required paths must have actually run; a short or overloaded run is not a
	// successful whole-app test merely because no HTTP request failed.
	report := r.Snapshot()
	for _, name := range []string{"organizer.events", "groups.proposals", "groups.responses", "tickets.purchase", "scanner.online"} {
		row := report.Coverage[name]
		r.observation(Check{Name: "total-" + name, Passed: row.Completed > 0 && row.Failed == 0 && row.Limited == 0, Unverified: row.Failed == 0 && (row.Completed == 0 || row.Limited > 0), Detail: "Total executed " + name})
	}
	r.log("total-finished", "Configured activity window ended; draining payments and reconciling actual results")
	return nil
}

func (e *Engine) totalCreateEvent(ctx context.Context, r *Run, owner Actor, number int) (totalEvent, error) {
	event := totalEvent{Owner: owner, Number: number, Title: fmt.Sprintf("SIM %s · %s · Night %d", r.Manifest.RunID[:8], owner.Name, number)}
	start := time.Now().AddDate(0, 0, 1+number%330).Truncate(time.Minute)
	image := ""
	var err error
	if e.FixtureImage != nil {
		image, err = e.FixtureImage(ctx, &owner)
		if err != nil {
			return event, err
		}
	}
	body := map[string]any{"title": event.Title, "description": "Eveniment fictiv creat prin API de organizatorul simulatorului. Fără bani reali.", "category": "techno", "bannerUrl": image, "googlePlaceId": "simulator-local-venue", "locationName": "SPOTTR Test Club", "city": "Bucuresti", "vibe": "energetic", "latitude": 44.4268, "longitude": 26.1025, "startTime": start.Format(time.RFC3339), "endTime": start.Add(5 * time.Hour).Format(time.RFC3339), "status": "draft", "vatPercentage": 0, "ticketTypes": []map[string]any{{"name": "General · test", "priceRon": 50 + number%5*10, "capacity": r.Config.Capacity, "startSales": time.Now().Add(-time.Hour).Format(time.RFC3339), "endSales": start.Format(time.RFC3339)}}}
	var result struct {
		ID    string           `json:"id"`
		Types []map[string]any `json:"ticketTypes"`
	}
	if _, err = e.request(ctx, r, &owner, "organizer-event-create", "POST", "/dashboard/events", body, &result); err != nil {
		return event, err
	}
	event.ID = result.ID
	if event.ID == "" || len(result.Types) == 0 {
		return event, errors.New("created event/tier missing")
	}
	event.Tier, _ = result.Types[0]["id"].(string)
	body["status"] = "published"
	body["ticketTypes"] = result.Types
	if _, err = e.request(ctx, r, &owner, "organizer-event-publish", "POST", "/dashboard/events/"+event.ID, body, nil); err != nil {
		return event, err
	}
	for _, gate := range r.Manifest.Validators {
		if _, err = e.request(ctx, r, &owner, "organizer-grant-scanner", "POST", "/dashboard/ticket-validation/events/"+event.ID+"/staff", map[string]string{"email": gate.Email}, nil); err != nil {
			return event, err
		}
	}
	r.activity(owner.Name, "A publicat un eveniment nou", event.Title)
	return event, nil
}

func (e *Engine) totalCreateGroup(ctx context.Context, r *Run, actors []Actor, index int) (totalGroup, error) {
	owner := actors[0]
	if owner.ID == r.Manifest.Operator.ID {
		owner = actors[1]
	}
	g := totalGroup{Owner: owner, Actors: actors, Plans: map[string]planDTO{}, Seen: map[string]bool{}, Bought: map[string]bool{}, Greeted: map[string]bool{}}
	ids := []string{}
	for _, a := range actors {
		if a.ID != owner.ID {
			ids = append(ids, a.ID)
		}
	}
	var result groupDTO
	if _, err := e.request(ctx, r, &owner, "total-group-create", "POST", "/outings/groups", map[string]any{"name": fmt.Sprintf("SIM Crew %d", index+1), "friendIds": ids, "requestId": ID()}, &result); err != nil {
		return g, err
	}
	g.ID = result.ID
	for _, a := range actors {
		if a.ID == owner.ID || a.ID == r.Manifest.Operator.ID {
			continue
		}
		if _, err := e.request(ctx, r, &a, "total-group-accept", "POST", "/outings/groups/"+g.ID+"/actions", map[string]string{"action": "accept"}, nil); err != nil {
			return g, err
		}
	}
	_, err := e.request(ctx, r, &owner, "total-chat-welcome", "POST", "/outings/groups/"+g.ID+"/messages", map[string]string{"content": "Salut! Aici pregătim următoarele ieșiri. Trimite un eveniment sau spune-ne ce preferi.", "requestId": ID()}, nil)
	r.activity(owner.Name, "A creat grupul și a trimis invitațiile", fmt.Sprintf("Crew %d", index+1))
	return g, err
}

func (e *Engine) totalGroupTurn(ctx context.Context, r *Run, w *totalWorld, g *totalGroup, random *rand.Rand) error {
	if g.Proposed == nil {
		g.Proposed = map[string]bool{}
	}
	if !r.due("group-turn-"+g.ID, 1500*time.Millisecond) {
		return nil
	}
	if r.takeIncident("reconnect") || r.takeIncident("lost-response") {
		return e.totalReconnect(ctx, r, g.Owner, g.ID)
	}
	g.Turns++
	var live groupDTO
	if _, err := e.request(ctx, r, &g.Owner, "total-group-read", "GET", "/outings/groups/"+g.ID, nil, &live); err != nil {
		return err
	}
	for _, m := range live.Members {
		if m.Status == "pending" && m.ID != r.Manifest.Operator.ID {
			for _, a := range r.Manifest.Actors {
				if a.ID == m.ID {
					if _, err := e.request(ctx, r, &a, "total-invite-accept", "POST", "/outings/groups/"+g.ID+"/actions", map[string]string{"action": "accept"}, nil); err != nil {
						return err
					}
				}
			}
		}
	}
	var page groupMessagesPage
	if _, err := e.request(ctx, r, &g.Owner, "total-chat-read", "GET", "/outings/groups/"+g.ID+"/messages", nil, &page); err != nil {
		return err
	}
	// A human message is answered once by one companion; bots do not reply to
	// each other's canned replies indefinitely. Raw message text is never logged.
	for _, m := range page.Items {
		if m.SenderID != r.Manifest.Operator.ID || !r.claimHumanMessage(m.ID) {
			continue
		}
		g.Seen[m.ID] = true
		reply := totalReply(m.Content)
		if m.EventID != "" {
			reply = "Îmi place propunerea. Putem stabili ieșirea aici și fiecare își alege răspunsul."
		}
		return r.feature(ctx, "groups.conversation", func() error {
			_, err := e.request(ctx, r, &g.Owner, "total-chat-reply", "POST", "/outings/groups/"+g.ID+"/messages", map[string]string{"content": reply, "requestId": ID()}, nil)
			if err == nil {
				r.activity(g.Owner.Name, "A răspuns mesajului tău", g.ID)
			}
			return err
		})
	}
	events := w.list()
	if len(events) == 0 {
		return nil
	}
	// Human-created outings are discovered from the live group, not overwritten
	// by the generator's local model. Respond to those as well.
	for _, p := range live.Outings {
		if p.Chosen != "" {
			for key, old := range g.Plans {
				if old.ID == p.ID && key != p.Chosen {
					delete(g.Plans, key)
				}
			}
			g.Plans[p.Chosen] = p
			for _, option := range p.Options {
				g.Proposed[option.EventID] = true
			}
		}
	}
	event := events[random.IntN(len(events))]
	if len(g.Plans) == 0 || g.Turns%8 == 0 {
		for i := 0; i < len(events); i++ {
			candidate := events[(i+g.Turns)%len(events)]
			if !g.Proposed[candidate.ID] {
				event = candidate
				break
			}
		}
		if !g.Proposed[event.ID] {
			return r.feature(ctx, "groups.proposals", func() error {
				p, err := e.propose(ctx, r, &g.Owner, g.ID, event.ID)
				if err == nil {
					g.Proposed[event.ID] = true
					if p.Chosen == event.ID {
						g.Plans[event.ID] = p
					}
					r.activity(g.Owner.Name, "A propus o ieșire în grup", event.Title)
				}
				return err
			})
		}
	}
	// Deterministic iteration over event publication order, not randomized Go map
	// order, keeps each actor's decisions reproducible for a given seed.
	eligible := []totalEvent{}
	for _, ev := range events {
		if _, ok := g.Plans[ev.ID]; ok {
			eligible = append(eligible, ev)
		}
	}
	if len(eligible) > 0 {
		event = eligible[random.IntN(len(eligible))]
	}
	p, hasPlan := g.Plans[event.ID]
	bot := g.Actors[random.IntN(len(g.Actors))]
	if bot.ID == r.Manifest.Operator.ID {
		bot = g.Owner
	}
	switch g.Turns % 7 {
	case 1:
		if hasPlan {
			return r.feature(ctx, "groups.responses", func() error {
				answer := "yes"
				if random.IntN(5) == 0 {
					answer = "no"
				}
				return e.attend(ctx, r, &bot, p, answer)
			})
		}
	case 2:
		key := bot.ID + ":" + event.ID
		if hasPlan && !g.Bought[key] {
			var current planDTO
			if _, err := e.request(ctx, r, &bot, "total-purchase-context", "GET", "/outings/plans/"+p.ID, nil, &current); err != nil {
				return err
			}
			if current.Chosen != event.ID {
				delete(g.Plans, event.ID)
				return nil
			}
			p = current
			for _, member := range p.Members {
				if member.ID == bot.ID && member.HasTicket != nil && *member.HasTicket {
					g.Bought[key] = true
					return nil
				}
			}
			return r.feature(ctx, "tickets.purchase", func() error {
				checkout, err := e.buyEvent(ctx, r, &bot, p, []string{bot.ID}, false, event.ID, event.Tier)
				if err == nil && checkout.Confirmed {
					g.Bought[key] = true
					w.enqueue(bot)
					r.activity(bot.Name, "A cumpărat un bilet", event.Title)
				}
				return err
			})
		}
	case 3:
		return r.feature(ctx, "groups.conversation", func() error {
			lines := []string{"Eu ajung cu puțin înainte de începere.", "Mi-ar plăcea să mergem împreună. Cine mai vine?", "Mă uit la bilete, revin imediat.", "Mai vedem și propunerile noi?"}
			if g.AutoReplies == nil {
				g.AutoReplies = map[string]bool{}
			}
			var replyTo messageDTO
			for _, m := range page.Items {
				if m.Kind == "text" && m.SenderID != bot.ID && m.SenderID != r.Manifest.Operator.ID && !g.AutoReplies[m.RequestID] && !g.Seen[m.ID] && m.CreatedAt > replyTo.CreatedAt {
					replyTo = m
				}
			}
			content := lines[random.IntN(len(lines))]
			requestID := ID()
			if replyTo.ID != "" {
				content = totalReply(replyTo.Content)
			}
			_, err := e.request(ctx, r, &bot, "total-chat-message", "POST", "/outings/groups/"+g.ID+"/messages", map[string]string{"content": content, "requestId": requestID}, nil)
			if err == nil && replyTo.ID != "" {
				g.Seen[replyTo.ID] = true
				g.AutoReplies[requestID] = true
				r.activity(bot.Name, "A răspuns unui prieten", g.ID)
			}
			return err
		})
	case 4:
		return e.totalBrowse(ctx, r, &bot, event, random)
	case 5:
		err := e.totalAcceptGifts(ctx, r, &bot)
		if err == nil {
			w.enqueue(bot)
		}
		return err
	case 6:
		if hasPlan {
			return e.totalGift(ctx, r, w, g, bot, event, p)
		}
	case 0:
		return e.totalSessions(ctx, r, &bot)
	}
	return nil
}

func totalReply(message string) string {
	value := strings.ToLower(message)
	switch {
	case strings.Contains(value, "bilet") || strings.Contains(value, "ticket"):
		return "Biletele sunt în detaliul ieșirii. Fiecare își poate lua bilet sau poate accepta unul oferit de un prieten."
	case strings.Contains(value, "ora") || strings.Contains(value, "când") || strings.Contains(value, "cand"):
		return "Hai să ne vedem cu 20 de minute înainte de eveniment. Ora exactă e în propunerea din grup."
	case strings.Contains(value, "salut") || strings.Contains(value, "hello"):
		return "Salut! Mă bucur că ai intrat. Avem propuneri noi în grup; spune-ne care îți place."
	default:
		return "Am văzut mesajul. Hai să alegem dintre evenimentele propuse aici; răspunsul fiecăruia rămâne la alegerea lui."
	}
}

func (e *Engine) totalSessions(ctx context.Context, r *Run, a *Actor) error {
	if !r.due("login-"+a.ID, 50*time.Second) {
		return nil
	}
	return r.feature(ctx, "auth.sessions", func() error {
		// Backend auth check only. Local sign-out and navigation must be tested in
		// an actual app; deleting a token here does not certify its session store.
		status, err := e.request(ctx, r, nil, "total-signed-out", "GET", "/users/me", nil, nil, 401)
		if err != nil {
			return err
		}
		if status != 401 {
			return errors.New("private profile accepted unauthenticated request")
		}
		if err = e.login(ctx, r, a); err != nil {
			return err
		}
		var me struct {
			ID string `json:"id"`
		}
		if _, err = e.request(ctx, r, a, "total-login-identity", "GET", "/users/me", nil, &me); err != nil {
			return err
		}
		if me.ID != a.ID {
			return errors.New("login returned a different account")
		}
		return nil
	})
}

func (e *Engine) totalAcceptGifts(ctx context.Context, r *Run, a *Actor) error {
	var list []struct {
		ID, Status string
		Recipient  string `json:"recipientId"`
	}
	if _, err := e.request(ctx, r, a, "total-gift-inbox", "GET", "/outings/transfers", nil, &list); err != nil {
		return err
	}
	for _, gift := range list {
		if gift.Status == "pending" && gift.Recipient == a.ID {
			if err := r.feature(ctx, "tickets.gifts", func() error {
				_, err := e.request(ctx, r, a, "total-gift-accept", "POST", "/outings/transfers/"+gift.ID+"/respond", map[string]string{"status": "accepted"}, nil)
				return err
			}); err != nil {
				return err
			}
		}
	}
	return nil
}
func (e *Engine) totalGift(ctx context.Context, r *Run, w *totalWorld, g *totalGroup, buyer Actor, event totalEvent, p planDTO) error {
	for _, recipient := range g.Actors {
		if recipient.ID == buyer.ID || g.Bought[recipient.ID+":"+event.ID] {
			continue
		}
		// Human invitations/attendance/ticket acceptance remain manual. Gifts can
		// be offered only to an accepted member according to the checkout API.
		var live groupDTO
		if _, err := e.request(ctx, r, &buyer, "total-gift-members", "GET", "/outings/groups/"+g.ID, nil, &live); err != nil {
			return err
		}
		accepted := false
		for _, m := range live.Members {
			accepted = accepted || m.ID == recipient.ID && m.Status == "accepted"
		}
		if !accepted {
			continue
		}
		return r.feature(ctx, "tickets.gifts", func() error {
			checkout, err := e.buyEvent(ctx, r, &buyer, p, []string{recipient.ID}, false, event.ID, event.Tier)
			if err == nil && checkout.Confirmed {
				g.Bought[recipient.ID+":"+event.ID] = true
				if recipient.ID != r.Manifest.Operator.ID {
					w.enqueue(recipient)
				}
				r.activity(buyer.Name, "A oferit un bilet unui prieten", event.Title)
			}
			return err
		})
	}
	return nil
}

func (e *Engine) totalBrowse(ctx context.Context, r *Run, a *Actor, event totalEvent, random *rand.Rand) error {
	if err := e.totalMore(ctx, r, *a, event); err != nil {
		return err
	}
	for _, route := range []struct{ feature, path string }{{"discovery", "/events"}, {"feed", "/event-feed"}, {"notifications", "/notifications"}, {"friends", "/friends"}, {"profile", "/users/me"}} {
		if err := r.feature(ctx, route.feature, func() error {
			_, err := e.request(ctx, r, a, "total-read-"+route.feature, "GET", route.path, nil, nil)
			return err
		}); err != nil {
			return err
		}
	}
	if err := r.feature(ctx, "favorites", func() error {
		if _, err := e.request(ctx, r, a, "total-save", "POST", "/events/"+event.ID+"/favorite", nil, nil); err != nil {
			return err
		}
		if _, err := e.request(ctx, r, a, "total-saved", "GET", "/users/me/saved-events", nil, nil); err != nil {
			return err
		}
		_, err := e.request(ctx, r, a, "total-unsave", "DELETE", "/events/"+event.ID+"/favorite", nil, nil)
		return err
	}); err != nil {
		return err
	}
	_, err := e.request(ctx, r, a, "total-follow-organizer", "POST", "/organizers/"+event.Owner.ID+"/follow", nil, nil)
	return err
}

func (e *Engine) totalOrganizerRead(ctx context.Context, r *Run, event totalEvent) error {
	for _, path := range []string{"/dashboard/events", "/dashboard/events/" + event.ID, "/dashboard/finance", "/dashboard/promotions"} {
		if _, err := e.request(ctx, r, &event.Owner, "total-organizer-read", "GET", path, nil, nil); err != nil {
			return err
		}
	}
	owners := r.Manifest.organizers()
	if len(owners) > 1 {
		other := owners[0]
		if other.ID == event.Owner.ID {
			other = owners[1]
		}
		status, err := e.request(ctx, r, &other, "total-organizer-forbidden", "GET", "/dashboard/events/"+event.ID, nil, nil, 403)
		if err != nil {
			return err
		}
		if status != 403 {
			return errors.New("organizer read another owner's private event")
		}
	}
	if !r.due("admin-read", 15*time.Second) {
		return nil
	}
	return r.feature(ctx, "admin", func() error {
		_, err := e.request(ctx, r, &r.Manifest.Admin, "total-admin-errors", "GET", "/admin/client-errors", nil, nil)
		return err
	})
}

func (e *Engine) totalPost(ctx context.Context, r *Run, event totalEvent) error {
	var posts []struct {
		ID string `json:"id"`
	}
	if _, err := e.request(ctx, r, &event.Owner, "total-post-list", "GET", "/organizers/"+event.Owner.ID+"/updates", nil, &posts); err != nil {
		return err
	}
	if len(posts) >= 3 {
		if _, err := e.request(ctx, r, &event.Owner, "total-post-delete", "DELETE", "/dashboard/events/"+event.ID+"/updates/"+posts[0].ID, nil, nil); err != nil {
			return err
		}
	}
	image := ""
	if e.FixtureImage != nil {
		var err error
		image, err = e.FixtureImage(ctx, &event.Owner)
		if err != nil {
			return err
		}
	}
	image = strings.Replace(image, "/media/events/", "/media/organizer-updates/", 1)
	_, err := e.request(ctx, r, &event.Owner, "total-post-publish", "POST", "/dashboard/events/"+event.ID+"/updates", map[string]string{"imageUrl": image, "caption": "Pregătim o seară nouă. Postare fictivă a simulatorului."}, nil)
	if err == nil {
		r.activity(event.Owner.Name, "A publicat o postare", event.Title)
	}
	return err
}

func (e *Engine) totalPromotion(ctx context.Context, r *Run, event totalEvent, turn int) error {
	if !r.due("promotion-"+event.Owner.ID, 90*time.Second) {
		return nil
	}
	var campaigns []struct {
		EventID string `json:"eventId"`
	}
	if _, err := e.request(ctx, r, &event.Owner, "total-promotions-list", "GET", "/dashboard/promotions", nil, &campaigns); err != nil {
		return err
	}
	for _, c := range campaigns {
		if c.EventID == event.ID {
			return nil
		}
	}
	return r.feature(ctx, "organizer.promotions", func() error {
		placement := "feed"
		if turn == 2 {
			placement = "home_banner"
		}
		var result struct {
			URL string `json:"checkoutUrl"`
		}
		date := time.Now().In(bucharestZone()).Format("2006-01-02")
		if placement == "home_banner" {
			var available struct {
				Slots int `json:"availableSlots"`
			}
			if _, err := e.request(ctx, r, &event.Owner, "total-promotion-availability", "GET", "/dashboard/promotions/availability?plan=one_day&startDate="+date, nil, &available); err != nil {
				return err
			}
			if available.Slots == 0 {
				placement = "feed"
			}
		}
		if _, err := e.request(ctx, r, &event.Owner, "total-promotion-checkout", "POST", "/dashboard/promotions/checkout", map[string]any{"eventId": event.ID, "plan": "one_day", "placement": placement, "startDate": date, "billingDetails": map[string]string{"address": "Local fixture", "city": "Bucuresti", "county": "Bucuresti", "sector": "Sector 1", "country": "RO"}}, &result); err != nil {
			return err
		}
		u, err := url.Parse(result.URL)
		if err != nil {
			return err
		}
		id := strings.TrimPrefix(u.Path, "/__simulation/payment/")
		if !strings.HasPrefix(id, "cs_test_sim_") {
			return errors.New("promotion returned unexpected provider session")
		}
		if _, err = e.Provider.ConfirmFault(ctx, id, "duplicate-confirmation"); err != nil {
			return err
		}
		r.activity(event.Owner.Name, "A activat o promovare cu plată simulată", event.Title)
		return nil
	})
}
func bucharestZone() *time.Location {
	zone, err := time.LoadLocation("Europe/Bucharest")
	if err != nil {
		return time.FixedZone("Bucharest", 2*3600)
	}
	return zone
}

func (e *Engine) totalScan(ctx context.Context, r *Run, w *totalWorld, random *rand.Rand) error {
	// Read only bot-owned wallets; never consume the operator's personal ticket.
	a := r.Manifest.Actors[1+random.IntN(len(r.Manifest.Actors)-1)]
	if queued, ok := w.dequeue(); ok {
		a = queued
	}
	rows, err := e.wallet(ctx, r, &a)
	if err != nil {
		return err
	}
	allowed := map[string]bool{}
	for _, ev := range w.list() {
		allowed[ev.ID] = true
	}
	gate := r.Manifest.Validators[random.IntN(len(r.Manifest.Validators))]
	if !r.due("gate-"+gate.ID, 250*time.Millisecond) {
		other := r.Manifest.Validators[0]
		if other.ID == gate.ID {
			other = r.Manifest.Validators[1]
		}
		if !r.due("gate-"+other.ID, 250*time.Millisecond) {
			w.enqueue(a)
			return nil
		}
		gate = other
	}
	for _, ticket := range rows {
		if !ticket.Validated && allowed[ticket.EventID] && (ticket.Assigned == "" || ticket.Assigned == a.ID) {
			w.enqueue(a)
			return r.feature(ctx, "scanner.online", func() error {
				if r.takeIncident("permission-denied") {
					status, err := e.request(ctx, r, &a, "total-unauthorized-scan", "POST", "/dashboard/ticket-validation/events/"+ticket.EventID+"/tickets/validate", map[string]string{"validationHash": ticket.Hash}, nil, 403)
					if err != nil {
						return err
					}
					if status != 403 {
						return errors.New("participant admitted a ticket without scanner permission")
					}
				}
				if r.takeIncident("duplicate-scan") {
					return e.concurrentScanForEvent(ctx, r, ticket.Hash, ticket.EventID)
				}
				status, err := e.request(ctx, r, &gate, "total-scan", "POST", "/dashboard/ticket-validation/events/"+ticket.EventID+"/tickets/validate", map[string]string{"validationHash": ticket.Hash}, nil, 409)
				if err != nil {
					return err
				}
				if status == 200 {
					r.activity(gate.Name, "A scanat un bilet", ticket.EventID)
				}
				return nil
			})
		}
	}
	return nil
}

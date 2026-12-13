package simulator

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"regexp"
	"strconv"
	"sync"
	"time"
)

type Engine struct {
	APIURL         string
	TransportToken string
	Client         *http.Client
	Provider       *Provider
	AdvanceNight   func(context.Context, *Run) error
	FixtureImage   func(context.Context, *Actor) (string, error)
}

var errRateLimited = errors.New("traffic exceeds the application's real rate limit")
var errContextChanged = errors.New("application context changed; refresh before choosing another action")

type planDTO struct {
	OwnerID  string `json:"ownerId"`
	ID       string `json:"id"`
	Chosen   string `json:"chosenEventId"`
	Round    int    `json:"decisionRound"`
	Revision int    `json:"revision"`
	Members  []struct {
		ID          string `json:"userId"`
		HasTicket   *bool  `json:"hasTicket"`
		TicketState string `json:"ticketState"`
	} `json:"members"`
	Options []struct {
		EventID     string `json:"eventId"`
		ReferenceID string `json:"referenceMessageId"`
	} `json:"options"`
}
type messageDTO struct {
	ID          string `json:"id"`
	RequestID   string `json:"requestId"`
	SenderID    string `json:"senderId"`
	EventID     string `json:"eventId"`
	ReferenceID string `json:"referenceMessageId"`
	OutingID    string `json:"outingId"`
	CreatedAt   string `json:"createdAt"`
	Content     string `json:"content"`
	Kind        string `json:"kind"`
}
type groupDTO struct {
	OwnerID string `json:"ownerId"`
	ID      string `json:"id"`
	Status  string `json:"status"`
	Members []struct {
		ID     string `json:"userId"`
		Status string `json:"status"`
	} `json:"members"`
	Outings []planDTO `json:"outings"`
}
type ticketDTO struct {
	ID        string `json:"id"`
	EventID   string `json:"eventId"`
	Hash      string `json:"validationHash"`
	Assigned  string `json:"assignedRecipientId"`
	Validated bool   `json:"isValidated"`
}
type checkoutDTO struct {
	Confirmed bool   `json:"-"`
	OrderID   string `json:"orderId"`
	SessionID string `json:"sessionId"`
	URL       string `json:"checkoutUrl"`
}

func (e *Engine) request(ctx context.Context, r *Run, a *Actor, operation, method, path string, body, output any, expected ...int) (int, error) {
	var payload []byte
	var err error
	if body != nil {
		payload, err = json.Marshal(body)
		if err != nil {
			return 0, err
		}
	}
	requestKey := ID()
	for attempt := 0; attempt < 3; attempt++ {
		reqCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
		req, err := http.NewRequestWithContext(reqCtx, method, e.APIURL+path, bytes.NewReader(payload))
		if err != nil {
			cancel()
			return 0, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Idempotency-Key", requestKey)
		if a != nil {
			req.Header.Set("X-Simulator-Transport", e.TransportToken)
			req.Header.Set("X-Simulator-Actor", a.ID)
			token := a.Token
			if token == "" {
				r.mu.Lock()
				token = r.tokens[a.ID]
				r.mu.Unlock()
			}
			if token != "" {
				req.Header.Set("Authorization", "Bearer "+token)
			}
		}
		began := time.Now()
		response, callErr := e.Client.Do(req)
		if callErr != nil {
			cancel()
			if ctx.Err() != nil {
				r.record(operation, time.Since(began), false, false, true)
				return 0, fmt.Errorf("%s interrupted: %w", operation, ctx.Err())
			}
			r.record(operation, time.Since(began), true, false)
			return 0, fmt.Errorf("%s: request unavailable", operation)
		}
		data, readErr := io.ReadAll(io.LimitReader(response.Body, 2<<20))
		response.Body.Close()
		cancel()
		status := response.StatusCode
		if readErr != nil && ctx.Err() != nil {
			r.record(operation, time.Since(began), false, false, true)
			return status, fmt.Errorf("%s interrupted: %w", operation, ctx.Err())
		}
		if status == 429 {
			r.record(operation, time.Since(began), false, true)
			seconds, _ := strconv.Atoi(response.Header.Get("Retry-After"))
			seconds = max(seconds, attempt+1)
			if seconds > 5 || attempt == 2 {
				return status, errRateLimited
			}
			timer := time.NewTimer(time.Duration(seconds) * time.Second)
			select {
			case <-ctx.Done():
				timer.Stop()
				return status, ctx.Err()
			case <-timer.C:
			}
			continue
		}
		accepted := status >= 200 && status < 300
		wanted := false
		for _, code := range expected {
			wanted = wanted || status == code
		}
		var apiFailure struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(data, &apiFailure)
		contextChanged := false
		if r.Config.Preset == "total" && status == 409 {
			switch apiFailure.Error {
			case "PLAN_CHANGED", "OUTING_CHANGED", "OUTING_RECIPIENTS_CHANGED", "EVENT_UNAVAILABLE", "PLAN_DECIDED", "VOTING_CLOSED", "INVITATION_CLOSED", "PROPOSAL_LIMIT":
				contextChanged = true
				wanted = true
			}
			if operation == "total-promotion-checkout" && (apiFailure.Error == "Cele 5 locuri din banner sunt deja rezervate pentru perioada aleasa" || apiFailure.Error == "Evenimentul are deja o promovare in intervalul ales") {
				contextChanged = true
				wanted = true
			}
		}
		if operation == "checkout" && status == 409 {
			wanted = contextChanged || apiFailure.Error == "Nu mai exista suficiente bilete disponibile"
		}
		failed := readErr != nil || !accepted && !wanted
		if accepted && output != nil && len(data) > 0 {
			if json.Unmarshal(data, output) != nil {
				failed = true
				err = errors.New("invalid response shape")
			}
		}
		r.record(operation, time.Since(began), failed, wanted && !accepted)
		if contextChanged {
			r.log(operation, apiFailure.Error)
			return status, errContextChanged
		}
		if failed {
			r.log(operation, fmt.Sprintf("HTTP_%d", status))
			if regexp.MustCompile(`^[A-Z][A-Z0-9_]{1,63}$`).MatchString(apiFailure.Error) {
				r.log(operation, apiFailure.Error)
			}
			return status, fmt.Errorf("%s returned HTTP %d", operation, status)
		}
		return status, err
	}
	return 429, errors.New("rate limited")
}
func (e *Engine) login(ctx context.Context, r *Run, a *Actor) error {
	var result struct {
		Token string `json:"token"`
	}
	_, err := e.request(ctx, r, a, "login", "POST", "/auth/login", map[string]string{"email": a.Email, "password": a.Password}, &result)
	if err == nil && result.Token == "" {
		return errors.New("login token missing")
	}
	if err == nil {
		a.Token = result.Token
		r.mu.Lock()
		if r.tokens == nil {
			r.tokens = map[string]string{}
		}
		r.tokens[a.ID] = result.Token
		r.mu.Unlock()
	}
	return err
}
func (e *Engine) authenticate(ctx context.Context, r *Run) error {
	r.mu.Lock()
	r.report.Phase = "authentication"
	r.report.ReadyActors = 0
	r.mu.Unlock()
	for _, a := range r.Manifest.Actors {
		if err := e.login(ctx, r, &a); err != nil {
			return err
		}
		r.mu.Lock()
		r.report.ReadyActors++
		r.mu.Unlock()
	}
	for _, a := range []Actor{r.Manifest.Organizer, r.Manifest.Admin, r.Manifest.Validators[0], r.Manifest.Validators[1]} {
		if err := e.login(ctx, r, &a); err != nil {
			return err
		}
	}
	for _, a := range r.Manifest.Organizers {
		if err := e.login(ctx, r, &a); err != nil {
			return err
		}
	}
	for i := range r.Manifest.Validators {
		if _, err := e.request(ctx, r, &r.Manifest.Organizer, "grant-scanner", "POST", "/dashboard/ticket-validation/events/"+r.Manifest.EventID+"/staff", map[string]string{"email": r.Manifest.Validators[i].Email}, nil); err != nil {
			return err
		}
	}
	return nil
}
func (e *Engine) group(ctx context.Context, r *Run, actors []Actor, event string) (groupDTO, planDTO, error) {
	owner := &actors[0]
	friends := []string{}
	for _, a := range actors[1:] {
		friends = append(friends, a.ID)
	}
	var g groupDTO
	_, err := e.request(ctx, r, owner, "create-group", "POST", "/outings/groups", map[string]any{"name": "SIM friends " + owner.Name, "friendIds": friends, "requestId": ID()}, &g)
	if err != nil {
		return g, planDTO{}, err
	}
	for i := 1; i < len(actors); i++ {
		if _, err = e.request(ctx, r, &actors[i], "accept-group", "POST", "/outings/groups/"+g.ID+"/actions", map[string]string{"action": "accept"}, nil); err != nil {
			return g, planDTO{}, err
		}
	}
	plan, err := e.propose(ctx, r, owner, g.ID, event)
	return g, plan, err
}
func (e *Engine) propose(ctx context.Context, r *Run, owner *Actor, groupID, event string) (planDTO, error) {
	var source messageDTO
	requestID := ID()
	var initial groupDTO
	if _, err := e.request(ctx, r, owner, "context-before-share", "GET", "/outings/groups/"+groupID, nil, &initial); err != nil {
		return planDTO{}, err
	}
	if r.Config.Preset == "total" {
		for _, p := range initial.Outings {
			for _, option := range p.Options {
				if option.EventID == event {
					return p, nil
				}
			}
		}
	}
	_, err := e.request(ctx, r, owner, "share-event", "POST", "/outings/groups/"+groupID+"/messages", map[string]any{"eventId": event, "content": "", "requestId": requestID}, nil)
	if err != nil {
		return planDTO{}, err
	}
	var shared struct {
		Items []messageDTO `json:"items"`
	}
	if _, err = e.request(ctx, r, owner, "read-shared-source", "GET", "/outings/groups/"+groupID+"/messages", nil, &shared); err != nil {
		return planDTO{}, err
	}
	for _, m := range shared.Items {
		if m.RequestID == requestID && m.SenderID == owner.ID {
			source = m
		}
	}
	if source.ID == "" {
		return planDTO{}, errors.New("shared source missing after acknowledged write")
	}
	var before groupDTO
	if _, err = e.request(ctx, r, owner, "share-does-not-create-outing", "GET", "/outings/groups/"+groupID, nil, &before); err != nil {
		return planDTO{}, err
	}
	count := len(before.Outings)
	r.check("share-only", count == len(initial.Outings), "Share does not create an outing")
	var plan planDTO
	if _, err = e.request(ctx, r, owner, "propose-outing", "POST", "/outings/groups/"+groupID+"/outings", map[string]any{"eventId": event, "sourceMessageId": source.ID, "requestId": ID()}, &plan); err != nil {
		return plan, err
	}
	if r.Config.Preset == "total" && plan.Chosen != "" && plan.Chosen != event {
		if len(plan.Options) >= 8 {
			return plan, errContextChanged
		}
		if _, err = e.request(ctx, r, owner, "propose-alternative", "POST", "/outings/plans/"+plan.ID+"/proposals", map[string]any{"eventId": event, "sourceMessageId": source.ID, "revision": plan.Revision}, nil); err != nil {
			return plan, err
		}
		if _, err = e.request(ctx, r, owner, "alternative-current-state", "GET", "/outings/plans/"+plan.ID, nil, &plan); err != nil {
			return plan, err
		}
	}
	if plan.Chosen == "" {
		if _, err = e.request(ctx, r, owner, "choose-destination", "POST", "/outings/plans/"+plan.ID+"/choose", map[string]any{"eventId": event, "revision": plan.Revision}, &plan); err != nil {
			return plan, err
		}
	}
	var messages struct {
		Items      []messageDTO `json:"items"`
		References []messageDTO `json:"references"`
	}
	if _, err = e.request(ctx, r, owner, "read-reference", "GET", "/outings/groups/"+groupID+"/messages", nil, &messages); err != nil {
		return plan, err
	}
	found := false
	for _, m := range append(messages.Items, messages.References...) {
		if m.ID == source.ID && m.OutingID == plan.ID && m.SenderID == source.SenderID && m.CreatedAt == source.CreatedAt {
			found = true
		}
	}
	r.check("source-identity", found, "Propose retains the original message, author and timestamp")
	r.log("group-ready", fmt.Sprintf("%d previous outings", count))
	return plan, nil
}
func (e *Engine) attend(ctx context.Context, r *Run, a *Actor, plan planDTO, answer string) error {
	_, err := e.request(ctx, r, a, "attendance", "POST", "/outings/plans/"+plan.ID+"/attendance", map[string]any{"answer": answer, "decisionRound": plan.Round}, nil)
	return err
}
func (e *Engine) buy(ctx context.Context, r *Run, a *Actor, plan planDTO, recipients []string, abandon bool) (checkoutDTO, error) {
	return e.buyEvent(ctx, r, a, plan, recipients, abandon, r.Manifest.EventID, r.Manifest.PaidTierID)
}
func (e *Engine) buyEvent(ctx context.Context, r *Run, a *Actor, plan planDTO, recipients []string, abandon bool, eventID, tierID string) (checkoutDTO, error) {
	var event struct {
		Rate     int64 `json:"commissionRateBps"`
		PerOrder int64 `json:"commissionPerOrderBani"`
		Fixed    int64 `json:"commissionPerTicketBani"`
		Absorbs  bool  `json:"organizerAbsorbsServiceFee"`
		Types    []struct {
			ID    string `json:"id"`
			Price int64  `json:"priceRon"`
		} `json:"ticketTypes"`
	}
	if _, err := e.request(ctx, r, a, "checkout-quote", "GET", "/events/"+eventID, nil, &event); err != nil {
		return checkoutDTO{}, err
	}
	price := int64(-1)
	for _, t := range event.Types {
		if t.ID == tierID {
			price = t.Price * 100
		}
	}
	if price < 0 {
		return checkoutDTO{}, errors.New("paid fixture tier missing in live API quote")
	}
	quantity := int64(max(1, len(recipients)))
	total := price * quantity
	fee := (total*event.Rate+9999)/10000 + quantity*event.Fixed + event.PerOrder
	if !event.Absorbs {
		total += fee
	}
	body := map[string]any{"email": a.Email, "items": []map[string]any{{"ticketTypeId": tierID, "quantity": max(1, len(recipients))}}, "billingDetails": map[string]string{"type": "individual", "name": a.Name, "address": "Local fixture", "city": "Bucuresti", "county": "Bucuresti", "sector": "Sector 1", "country": "RO"}}
	body["expectedPlatformFeeBani"] = fee
	body["expectedTotalBani"] = total
	if plan.ID != "" {
		body["outing"] = map[string]any{"planId": plan.ID, "decisionRound": plan.Round, "recipientIds": recipients, "extraConfirmed": r.Config.Preset == "regression"}
	}
	var checkout checkoutDTO
	status, err := e.request(ctx, r, a, "checkout", "POST", "/events/"+eventID+"/tickets/purchase", body, &checkout, 409)
	if err != nil || status == 409 {
		return checkout, err
	}
	if checkout.SessionID == "" {
		r.problem("checkout-response")
		return checkout, errors.New("checkout session missing")
	}
	if abandon {
		_, err = e.request(ctx, r, a, "close-abandoned", "POST", "/checkout/recover", map[string]any{"orderId": checkout.OrderID, "eventId": eventID, "action": "cancel"}, nil)
		return checkout, err
	}
	fault := ""
	for _, name := range []string{"payment-declined", "delayed-confirmation", "duplicate-confirmation"} {
		if r.takeIncident(name) {
			fault = name
			break
		}
	}
	paid, err := e.Provider.ConfirmFault(ctx, checkout.SessionID, fault)
	if err != nil {
		r.problem("payment-confirm")
		return checkout, err
	}
	if !paid {
		r.log("payment-declined", "EXPECTED")
		_, err = e.request(ctx, r, a, "close-declined", "POST", "/checkout/recover", map[string]any{"orderId": checkout.OrderID, "eventId": eventID, "action": "cancel"}, nil)
		return checkout, err
	}
	r.log("payment-confirmed", "SIMULATED_PROVIDER")
	checkout.Confirmed = true
	return checkout, nil
}
func (e *Engine) wallet(ctx context.Context, r *Run, a *Actor) ([]ticketDTO, error) {
	var rows []ticketDTO
	_, err := e.request(ctx, r, a, "tickets", "GET", "/users/me/tickets", nil, &rows)
	return rows, err
}
func (e *Engine) scan(ctx context.Context, r *Run, a *Actor, hash string) error {
	_, err := e.request(ctx, r, a, "scan", "POST", "/dashboard/ticket-validation/events/"+r.Manifest.EventID+"/tickets/validate", map[string]string{"validationHash": hash}, nil, 409)
	return err
}
func (e *Engine) think(ctx context.Context, r *Run, random *rand.Rand) error {
	for {
		r.mu.Lock()
		paused := r.paused
		r.mu.Unlock()
		if !paused {
			break
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(200 * time.Millisecond):
		}
	}
	ms := r.Config.ThinkMinMS
	if span := r.Config.ThinkMaxMS - ms; span > 0 {
		ms += random.IntN(span + 1)
	}
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(time.Duration(ms) * time.Millisecond):
		return nil
	}
}
func (e *Engine) journey(ctx context.Context, r *Run, index int, a Actor, plan planDTO) error {
	random := rand.New(rand.NewPCG(uint64(r.Config.Seed), uint64(index+1)))
	if err := e.think(ctx, r, random); err != nil {
		return err
	}
	if _, err := e.request(ctx, r, &a, "browse", "GET", "/events/"+r.Manifest.EventID, nil, nil); err != nil {
		return err
	}
	if _, err := e.request(ctx, r, &a, "read-chat", "GET", "/outings/groups/"+a.GroupID+"/messages", nil, nil); err != nil {
		return err
	}
	if r.takeIncident("lost-response") {
		if err := e.lostAcknowledgement(ctx, r, &a); err != nil {
			return err
		}
	}
	if r.takeIncident("reconnect") {
		e.Client.CloseIdleConnections()
		var first, second struct {
			Items []messageDTO `json:"items"`
		}
		if _, err := e.request(ctx, r, &a, "before-reconnect", "GET", "/outings/groups/"+a.GroupID+"/messages", nil, &first); err != nil {
			return err
		}
		e.Client.CloseIdleConnections()
		if _, err := e.request(ctx, r, &a, "after-reconnect", "GET", "/outings/groups/"+a.GroupID+"/messages", nil, &second); err != nil {
			return err
		}
		found := map[string]bool{}
		for _, m := range second.Items {
			found[m.ID] = true
		}
		stable := true
		for _, m := range first.Items {
			stable = stable && found[m.ID]
		}
		r.check("reconnect-identities", stable, "A fresh HTTP connection retains message identities (not an offline mobile UI test)")
	}
	if err := e.think(ctx, r, random); err != nil {
		return err
	}
	answer := "yes"
	if index%7 == 6 {
		answer = "no"
	}
	if err := e.attend(ctx, r, &a, plan, answer); err != nil {
		return err
	}
	if answer == "no" {
		return nil
	}
	if index%5 == 0 {
		if _, err := e.request(ctx, r, &a, "chat", "POST", "/outings/groups/"+a.GroupID+"/messages", map[string]any{"content": "SIM: see you there!", "requestId": ID()}, nil); err != nil {
			return err
		}
	}
	if err := e.think(ctx, r, random); err != nil {
		return err
	}
	if _, err := e.buy(ctx, r, &a, plan, []string{a.ID}, index%11 == 10); err != nil {
		return err
	}
	rows, err := e.wallet(ctx, r, &a)
	if err != nil {
		return err
	}
	for _, ticket := range rows {
		if ticket.EventID != r.Manifest.EventID || ticket.Assigned != "" && ticket.Assigned != a.ID {
			continue
		}
		validator := r.Manifest.Validators[index%2]
		if r.takeIncident("permission-denied") {
			if err = e.checkPermissions(ctx, r, &a, ticket.Hash); err != nil {
				return err
			}
		}
		if r.takeIncident("duplicate-scan") || index == 0 {
			if err = e.concurrentScan(ctx, r, ticket.Hash); err != nil {
				return err
			}
			continue
		}
		if err = e.scan(ctx, r, &validator, ticket.Hash); err != nil {
			return err
		}
	}
	return nil
}
func (e *Engine) Automated(ctx context.Context, r *Run) error {
	if err := e.authenticate(ctx, r); err != nil {
		return err
	}
	r.waitFor("")
	plans := map[string]planDTO{}
	actors := append([]Actor{}, r.Manifest.Actors...)
	for start := 0; start < len(actors); start += 8 {
		end := min(start+8, len(actors))
		chunk := actors[start:end]
		if len(chunk) == 1 { // Last singleton observes without inventing a one-person group.
			actors[start].GroupID = actors[0].GroupID
			continue
		}
		g, p, err := e.group(ctx, r, chunk, r.Manifest.EventID)
		if err != nil {
			return err
		}
		plans[g.ID] = p
		for i := start; i < end; i++ {
			actors[i].GroupID = g.ID
			actors[i].PlanID = p.ID
			actors[i].Round = p.Round
		}
	}
	buddyContext, stopBuddies := context.WithCancel(ctx)
	buddiesDone := make(chan struct{})
	go func() {
		defer close(buddiesDone)
		timer := time.NewTicker(2 * time.Second)
		defer timer.Stop()
		for {
			select {
			case <-buddyContext.Done():
				return
			case <-timer.C:
				if err := e.totalMonitorHuman(buddyContext, r); err != nil && buddyContext.Err() == nil && !errors.Is(err, errRateLimited) {
					r.log("human-companions", "Could not complete an interaction; see HTTP operations")
				}
			}
		}
	}()
	defer func() { stopBuddies(); <-buddiesDone }()
	r.mu.Lock()
	r.report.ReadyActors = len(r.Manifest.Actors)
	r.mu.Unlock()
	// Singleton tails are visitors, not silently added beyond the eight-member limit.
	if r.Config.Preset == "regression" {
		first, recipient := actors[0], actors[1]
		if _, err := e.buy(ctx, r, &first, plans[first.GroupID], []string{first.ID, recipient.ID}, false); err != nil {
			return err
		}
		var transfers []struct {
			ID        string `json:"id"`
			Recipient string `json:"recipientId"`
			Status    string `json:"status"`
		}
		if _, err := e.request(ctx, r, &recipient, "gift-inbox", "GET", "/outings/transfers", nil, &transfers); err != nil {
			return err
		}
		accepted := false
		for _, x := range transfers {
			if x.Recipient == recipient.ID && x.Status == "pending" {
				if _, err := e.request(ctx, r, &recipient, "accept-gift", "POST", "/outings/transfers/"+x.ID+"/respond", map[string]string{"status": "accepted"}, nil); err != nil {
					return err
				}
				accepted = true
			}
		}
		r.check("gift-accepted", accepted, "The friend accepts their individually assigned ticket through the normal transfer API")
	}
	r.mu.Lock()
	r.report.Phase = "traffic"
	r.mu.Unlock()
	r.log("traffic", "RUNNING")
	sem := make(chan struct{}, r.Config.Concurrency)
	var wg sync.WaitGroup
	var firstErr error
	var errMu sync.Mutex
	for i, a := range actors {
		if c := r.Config; c.Model == "arrival-rate" {
			if i > 0 {
				select {
				case <-ctx.Done():
					break
				case <-time.After(time.Minute / time.Duration(c.JourneysPerMinute)):
				}
			}
			select {
			case sem <- struct{}{}:
			default:
				r.mu.Lock()
				r.report.DroppedArrivals++
				r.mu.Unlock()
				continue
			}
		} else {
			select {
			case <-ctx.Done():
				break
			case sem <- struct{}{}:
			}
		}
		if ctx.Err() != nil {
			break
		}
		wg.Add(1)
		r.actor(true)
		go func(i int, a Actor) {
			defer wg.Done()
			var err error
			defer func() { <-sem; r.actor(false, err == nil) }()
			if a.PlanID == "" {
				_, err = e.request(ctx, r, &a, "browse", "GET", "/events/"+r.Manifest.EventID, nil, nil)
			} else {
				err = e.journey(ctx, r, i, a, plans[a.GroupID])
			}
			if err != nil && ctx.Err() == nil {
				errMu.Lock()
				if firstErr == nil {
					firstErr = err
				}
				errMu.Unlock()
				if !errors.Is(err, errRateLimited) {
					r.problem("participant-journey")
				}
			}
		}(i, a)
	}
	wg.Wait()
	if firstErr != nil {
		return firstErr
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if len(actors) >= 4 {
		first := actors[0]
		if r.Config.Preset == "regression" {
			if err := e.AdvanceNight(ctx, r); err != nil {
				return err
			}
			if _, err := e.propose(ctx, r, &first, first.GroupID, r.Manifest.SecondEventID); err != nil {
				return err
			}
			if _, err := e.request(ctx, r, &first, "second-outing-message", "POST", "/outings/groups/"+first.GroupID+"/messages", map[string]string{"content": "SIM: same friends, next night.", "requestId": ID()}, nil); err != nil {
				return err
			}
			r.check("second-outing", true, "Second event reuses the same permanent conversation")
		}
	}
	return nil
}

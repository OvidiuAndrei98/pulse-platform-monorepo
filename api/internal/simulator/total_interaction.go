package simulator

import (
	"context"
	"errors"
	"time"
)

var totalCommands = map[string]bool{"event": true, "message": true, "propose": true, "buy": true, "scan": true, "offline": true, "wardrobe": true, "abandon": true, "session": true, "reconnect": true}

func (r *Run) queueCommand(name string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.Config.Preset != "total" || r.report.State != "RUNNING" {
		return errors.New("comenzile sunt disponibile când Total rulează")
	}
	if !totalCommands[name] {
		return errors.New("comandă necunoscută")
	}
	if len(r.commands) >= 16 {
		return errors.New("sunt deja 16 comenzi în așteptare")
	}
	r.commands = append(r.commands, name)
	return nil
}
func (r *Run) nextCommand() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.commands) == 0 {
		return ""
	}
	name := r.commands[0]
	r.commands = r.commands[1:]
	return name
}
func (r *Run) claimHumanMessage(id string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.botSeen == nil {
		r.botSeen = map[string]bool{}
	}
	if r.botSeen[id] {
		return false
	}
	r.botSeen[id] = true
	return true
}

// Also accepts invitations sent by the tester to a newly created group. This
// is independent of the generator's own groups and never accepts as the tester.
func (e *Engine) totalMonitorHuman(ctx context.Context, r *Run) error {
	if !r.due("human-monitor", 3*time.Second) {
		return nil
	}
	for _, bot := range r.Manifest.Actors[1:min(8, len(r.Manifest.Actors))] {
		var groups []groupDTO
		if _, err := e.request(ctx, r, &bot, "total-human-group-inbox", "GET", "/outings/groups", nil, &groups); err != nil {
			return err
		}
		for _, g := range groups {
			if g.Status == "pending" {
				if err := r.feature(ctx, "groups.invitations", func() error {
					_, err := e.request(ctx, r, &bot, "total-human-invitation-accept", "POST", "/outings/groups/"+g.ID+"/actions", map[string]string{"action": "accept"}, nil)
					return err
				}); err != nil {
					return err
				}
				r.activity(bot.Name, "A acceptat o invitație la grup", g.ID)
			}
			human := false
			for _, member := range g.Members {
				human = human || member.ID == r.Manifest.Operator.ID && member.Status == "accepted"
			}
			if !human {
				continue
			}
			// A single observer avoids polling as every member and consuming the
			// production per-user limit without adding any test coverage.
			representative := ""
			for _, candidate := range r.Manifest.Actors[1:] {
				if candidate.ID == g.OwnerID {
					continue
				}
				for _, member := range g.Members {
					if member.ID == candidate.ID && member.Status == "accepted" {
						representative = candidate.ID
						break
					}
				}
				if representative != "" {
					break
				}
			}
			if representative != "" && representative != bot.ID {
				continue
			}
			var page groupMessagesPage
			if _, err := e.request(ctx, r, &bot, "total-human-messages", "GET", "/outings/groups/"+g.ID+"/messages", nil, &page); err != nil {
				return err
			}
			for _, m := range page.Items {
				if m.SenderID != r.Manifest.Operator.ID || !r.claimHumanMessage(m.ID) {
					continue
				}
				if err := r.feature(ctx, "groups.conversation", func() error {
					_, err := e.request(ctx, r, &bot, "total-human-reply", "POST", "/outings/groups/"+g.ID+"/messages", map[string]string{"content": totalReply(m.Content), "requestId": ID()}, nil)
					return err
				}); err != nil {
					return err
				}
				r.activity(bot.Name, "A răspuns în conversația ta", g.ID)
			}
			for _, p := range g.Outings {
				if r.Config.Preset != "total" || p.Chosen == "" || p.OwnerID != r.Manifest.Operator.ID || !r.due("respond-"+bot.ID+":"+p.ID, time.Hour) {
					continue
				}
				if err := r.feature(ctx, "groups.responses", func() error { return e.attend(ctx, r, &bot, p, "yes") }); err != nil {
					return err
				}
			}
			if r.Config.Preset == "total" {
				if err := e.totalAcceptGifts(ctx, r, &bot); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

package simulator

import (
	"context"
	"errors"
	"fmt"
	"time"
)

func (e *Engine) totalOffline(ctx context.Context, r *Run, a Actor) error {
	return r.feature(ctx, "scanner.offline", func() error {
		checkout, err := e.buy(ctx, r, &a, planDTO{}, nil, false)
		if err != nil {
			return err
		}
		if !checkout.Confirmed {
			return errContextChanged
		}
		rows, err := e.wallet(ctx, r, &a)
		if err != nil {
			return err
		}
		hash := ""
		for _, t := range rows {
			if t.EventID == r.Manifest.EventID && !t.Validated && (t.Assigned == "" || t.Assigned == a.ID) {
				hash = t.Hash
				break
			}
		}
		if hash == "" {
			return errors.New("offline test ticket missing")
		}
		gate := r.Manifest.Validators[0]
		var snapshot struct {
			ID      string `json:"snapshotId"`
			Tickets []struct {
				Hash string `json:"validationHash"`
			} `json:"tickets"`
		}
		if _, err = e.request(ctx, r, &gate, "total-offline-download", "POST", "/dashboard/ticket-validation/events/"+r.Manifest.EventID+"/offline-snapshot", map[string]any{}, &snapshot); err != nil {
			return err
		}
		found := false
		for _, t := range snapshot.Tickets {
			found = found || t.Hash == hash
		}
		if !found {
			return errors.New("offline snapshot omitted purchased ticket")
		}
		body := map[string]any{"snapshotId": snapshot.ID, "deviceId": "simulator-offline-" + r.Manifest.RunID, "scans": []map[string]string{{"clientScanId": ID(), "validationHash": hash, "scannedAt": time.Now().UTC().Format(time.RFC3339Nano)}}}
		for i := 0; i < 2; i++ {
			var result struct {
				Results []struct {
					Status string `json:"status"`
				} `json:"results"`
			}
			if _, err = e.request(ctx, r, &gate, "total-offline-sync", "POST", "/dashboard/ticket-validation/events/"+r.Manifest.EventID+"/offline-sync", body, &result); err != nil {
				return err
			}
			if len(result.Results) != 1 || result.Results[0].Status != "accepted" {
				return errors.New("offline sync/retry did not retain accepted admission")
			}
		}
		r.activity(gate.Name, "A descărcat pachetul offline și a sincronizat o scanare, inclusiv retry", r.Manifest.EventID)
		return e.checkPermissions(ctx, r, &a, hash)
	})
}

type wardrobeDeposit struct {
	ID       string `json:"id"`
	Revision int    `json:"revision"`
	PickupID string `json:"pickupId"`
	Status   string `json:"status"`
}

func (e *Engine) totalWardrobe(ctx context.Context, r *Run, customer Actor) error {
	return r.feature(ctx, "wardrobe", func() error {
		owner, staff := r.Manifest.Organizer, r.Manifest.Validators[1]
		route := "/wardrobe/events/" + r.Manifest.EventID
		command := func(a *Actor, body any) (wardrobeDeposit, error) {
			var result struct {
				Deposit wardrobeDeposit `json:"deposit"`
			}
			_, err := e.request(ctx, r, a, "total-wardrobe-command", "POST", route+"/commands", body, &result)
			return result.Deposit, err
		}
		if _, err := command(&owner, map[string]any{"action": "staff", "email": staff.Email, "role": "operator"}); err != nil {
			return err
		}
		var overview struct {
			Zones []struct {
				ID string `json:"id"`
			} `json:"zones"`
		}
		if _, err := e.request(ctx, r, &owner, "total-wardrobe-overview", "GET", route, nil, &overview); err != nil {
			return err
		}
		if len(overview.Zones) == 0 {
			if _, err := command(&owner, map[string]any{"action": "zone", "name": "Test garderobă", "prefix": "SIM", "kind": "any", "capacity": max(20, r.Config.People), "enabled": true}); err != nil {
				return err
			}
			if _, err := e.request(ctx, r, &owner, "total-wardrobe-zones", "GET", route, nil, &overview); err != nil {
				return err
			}
		}
		if len(overview.Zones) == 0 {
			return errors.New("wardrobe zone missing after create")
		}
		items := map[string]int{"coat": 1, "bag": 0, "backpack": 0}
		d, err := command(&staff, map[string]any{"action": "reserve", "requestId": ID(), "zoneId": overview.Zones[0].ID, "code": "pulse://friend/" + customer.ID, "items": items})
		if err != nil {
			return err
		}
		if d.ID == "" {
			return errors.New("wardrobe reservation missing")
		}
		d, err = command(&staff, map[string]any{"action": "store", "depositId": d.ID, "revision": d.Revision})
		if err != nil {
			return err
		}
		if d.Status != "stored" {
			return errors.New("wardrobe store was not persisted")
		}
		if _, err = e.request(ctx, r, &customer, "total-wardrobe-receipt", "GET", "/wardrobe/mine", nil, nil); err != nil {
			return err
		}
		d, err = command(&staff, map[string]any{"action": "request-pickup", "depositId": d.ID, "revision": d.Revision, "items": items})
		if err != nil {
			return err
		}
		if d.PickupID == "" {
			return errors.New("wardrobe pickup request missing")
		}
		if _, err = e.request(ctx, r, &customer, "total-wardrobe-confirm", "POST", "/wardrobe/mine/"+d.ID+"/confirm", map[string]any{"pickupId": d.PickupID, "approve": true}, nil); err != nil {
			return err
		}
		var current struct {
			Deposit wardrobeDeposit `json:"deposit"`
		}
		if _, err = e.request(ctx, r, &staff, "total-wardrobe-revision", "GET", route+"/deposits/"+d.ID, nil, &current); err != nil {
			return err
		}
		d, err = command(&staff, map[string]any{"action": "return", "depositId": d.ID, "revision": current.Deposit.Revision, "pickupId": d.PickupID})
		if err != nil {
			return err
		}
		if d.Status != "returned" {
			return errors.New("wardrobe return was not persisted")
		}
		r.activity(staff.Name, "A primit și a restituit un obiect, cu confirmarea clientului", r.Manifest.EventID)
		return nil
	})
}

func (e *Engine) totalAbandon(ctx context.Context, r *Run, a Actor) error {
	return r.feature(ctx, "tickets.abandoned", func() error { _, err := e.buy(ctx, r, &a, planDTO{}, nil, true); return err })
}

func (e *Engine) totalSocial(ctx context.Context, r *Run) error {
	first, second := r.Manifest.Actors[1], r.Manifest.Actors[2]
	return r.feature(ctx, "friends", func() error {
		if _, err := e.request(ctx, r, &first, "total-remove-friend", "DELETE", "/friends/"+second.ID, nil, nil); err != nil {
			return err
		}
		if _, err := e.request(ctx, r, &first, "total-request-friend", "POST", "/friends/request/"+second.ID, nil, nil); err != nil {
			return err
		}
		var incoming []struct {
			ID              string
			FriendRequestID string
		}
		if _, err := e.request(ctx, r, &second, "total-incoming-requests", "GET", "/friends/requests", nil, &incoming); err != nil {
			return err
		}
		var requestID string
		for _, request := range incoming {
			if request.ID == first.ID {
				requestID = request.FriendRequestID
				break
			}
		}
		if requestID == "" {
			return errors.New("friend request identity missing")
		}
		if _, err := e.request(ctx, r, &second, "total-accept-friend", "PUT", "/friends/request/"+first.ID, map[string]string{"status": "accepted", "requestId": requestID}, nil); err != nil {
			return err
		}
		var inbox struct{ ReadSnapshot string }
		if _, err := e.request(ctx, r, &second, "total-notifications-list", "GET", "/notifications", nil, &inbox); err != nil {
			return err
		}
		if _, err := e.request(ctx, r, &second, "total-notifications-read", "POST", "/notifications/read-all", map[string]string{"snapshot": inbox.ReadSnapshot}, nil); err != nil {
			return err
		}
		r.activity(second.Name, "A acceptat o cerere de prietenie", first.Name)
		return nil
	})
}

func (e *Engine) totalProfile(ctx context.Context, r *Run, a Actor) error {
	return r.feature(ctx, "profile", func() error {
		if _, err := e.request(ctx, r, &a, "total-profile-edit", "PUT", "/users/me", map[string]any{"bio": "Profil fictiv actualizat de simulator.", "preferredLanguage": "ro", "showAttendancePublicly": false}, nil); err != nil {
			return err
		}
		_, err := e.request(ctx, r, &a, "total-profile-check", "GET", "/users/me", nil, nil)
		return err
	})
}

func (e *Engine) totalMore(ctx context.Context, r *Run, a Actor, event totalEvent) error {
	if !r.due("social-more-"+a.ID, 20*time.Second) {
		return nil
	}
	return r.feature(ctx, "feed", func() error {
		if _, err := e.request(ctx, r, &a, "total-event-like", "PUT", "/events/"+event.ID+"/likes", map[string]any{}, nil); err != nil {
			return err
		}
		if _, err := e.request(ctx, r, &a, "total-event-comments", "GET", "/events/"+event.ID+"/comments", nil, nil); err != nil {
			return err
		}
		// Does not claim camera or physical presence: this exercises feed APIs.
		r.activity(a.Name, "A descoperit și apreciat un eveniment", event.Title)
		return nil
	})
}

func (e *Engine) totalReconnect(ctx context.Context, r *Run, a Actor, group string) error {
	a.GroupID = group
	return r.feature(ctx, "groups.conversation", func() error { e.Client.CloseIdleConnections(); return e.lostAcknowledgement(ctx, r, &a) })
}

func totalCommandDescription(name string) string {
	labels := map[string]string{"event": "Creează un eveniment", "message": "Trimite un mesaj", "propose": "Propune o ieșire", "buy": "Cumpără un bilet", "scan": "Scanează bilete", "offline": "Testează scanarea offline", "wardrobe": "Garderobă: predare și ridicare", "abandon": "Abandonează un checkout", "session": "Login / sesiune anonimă", "reconnect": "Reconectare și retry"}
	if label, ok := labels[name]; ok {
		return label
	}
	return fmt.Sprintf("Comandă necunoscută")
}

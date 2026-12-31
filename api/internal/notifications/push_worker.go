package notifications

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"time"
)

type pushJob struct {
	EventTitle                                                       string
	ProgramChange                                                    []byte
	ID, DeviceID, UserID, Lease, Token, Hash, Type, Language, Ticket string
	Attempts                                                         int
	Valid                                                            bool
	Expires                                                          time.Time
}
type expoResult struct {
	Status  string `json:"status"`
	ID      string `json:"id"`
	Details struct {
		Error string `json:"error"`
	} `json:"details"`
}

// No provider response text/tokens are logged, including malformed responses.
func (p *PushService) exchange(ctx context.Context, path string, body any, out any) error {
	payload, err := json.Marshal(body)
	if err != nil {
		return err
	}
	endpoint := p.Endpoint
	if endpoint == "" {
		endpoint = "https://exp.host/--/api/v2/push"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint+path, bytes.NewReader(payload))
	if err != nil {
		return errors.New("push request invalid")
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+p.AccessToken)
	client := p.Client
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return errors.New("push provider unavailable")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return errors.New("push provider rejected request")
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 256*1024)).Decode(out); err != nil {
		return errors.New("push provider response invalid")
	}
	return nil
}

func pushCopy(kind, language string) (string, string) {
	if language == "ro" {
		switch kind {
		case "venue_update":
			return "Cluburi", "Verifică actualizarea în contul tău SPOTTR."
		case "friend_request":
			return "Cerere de prietenie", "Ai primit o cerere nouă de prietenie."
		case "friend_accepted":
			return "Sunteți prieteni", "Cererea ta de prietenie a fost acceptată."
		case "ticket_program_changed", "order_program_changed":
			return "Schimbare la eveniment", "Verifică detaliile în contul tău SPOTTR."
		case "ticket_purchased":
			return "Biletele tale sunt pregătite", "Le găsești în contul tău SPOTTR."
		case "organizer_event":
			return "Un eveniment nou", "Un organizator pe care îl urmărești a publicat un eveniment."
		case "friend_group_invite":
			return "Invitație în grup", "Un prieten te-a invitat într-un grup privat."
		case "friend_group_message":
			return "Un mesaj nou", "Deschide grupul tău privat pentru a citi conversația."
		case "friend_group_outing", "friend_group_chosen", "friend_group_changed", "friend_group_cancelled":
			return "Ieșirea voastră", "Deschide grupul pentru noutățile serii."
		default:
			return "SPOTTR", "Ai o notificare nouă. Deschide aplicația pentru detalii."
		}
	}
	switch kind {
	case "venue_update":
		return "Clubs", "Review the update in your SPOTTR account."
	case "friend_request":
		return "Friend request", "You have a new friend request."
	case "friend_accepted":
		return "You're now friends", "Your friend request was accepted."
	case "ticket_program_changed", "order_program_changed":
		return "Event update", "Review the new details in your SPOTTR account."
	case "ticket_purchased":
		return "Your tickets are ready", "Find them in your SPOTTR account."
	case "organizer_event":
		return "A new event", "An organizer you follow published an event."
	case "friend_group_invite":
		return "Group invitation", "A friend invited you to a private group."
	case "friend_group_message":
		return "A new message", "Open your private group to read the conversation."
	case "friend_group_outing", "friend_group_chosen", "friend_group_changed", "friend_group_cancelled":
		return "Your night out", "Open your group for the latest outing details."
	default:
		return "SPOTTR", "You have a new notification. Open the app for details."
	}
}

func pushMessage(job pushJob, now time.Time) map[string]any {
	title, body := pushCopy(job.Type, job.Language)
	if job.Type == "ticket_program_changed" || job.Type == "order_program_changed" {
		if change := summarizeChange(job.ProgramChange); change != nil {
			title, body = job.EventTitle, change.EN
			if job.Language == "ro" {
				body = change.RO
			}
			title, body = pushPreview(title, 100), pushPreview(body, 250)
		}
	}
	ttl := max(0, min(3600, int(job.Expires.Sub(now).Seconds())))
	return map[string]any{"to": job.Token, "title": title, "body": body, "sound": "default", "channelId": "spottr",
		"ttl": ttl, "data": map[string]string{"kind": "spottr_notification", "notificationId": job.ID, "userId": job.UserID}}
}

func pushPreview(value string, limit int) string {
	runes := []rune(value)
	if len(runes) <= limit {
		return value
	}
	return string(runes[:limit-1]) + "…"
}

func (p *PushService) claim(ctx context.Context, state string) ([]pushJob, error) {
	rows, err := p.Pool.Query(ctx, `WITH candidate AS (
        SELECT notification_id,device_id FROM notification_push_deliveries
        WHERE state=$1 AND available_at<=clock_timestamp() ORDER BY available_at
        LIMIT 50 FOR UPDATE SKIP LOCKED
    ), claimed AS (
        UPDATE notification_push_deliveries d SET lease_id=gen_random_uuid(),
        available_at=clock_timestamp()+interval '2 minutes',attempts=attempts+1
        FROM candidate c WHERE d.notification_id=c.notification_id AND d.device_id=c.device_id
        RETURNING d.*
    ) SELECT c.notification_id::text,c.device_id::text,c.user_id::text,c.lease_id::text,d.expo_token,c.registration_hash,
        n.type,d.language,coalesce(c.ticket_id,''),c.attempts,
        (d.enabled AND d.user_id=c.user_id AND d.revoke_hash=c.registration_hash
         AND d.updated_at>clock_timestamp()-interval '30 days' AND n.read_at IS NULL
         AND c.created_at>clock_timestamp()-interval '24 hours'
         AND (n.expires_at IS NULL OR n.expires_at>clock_timestamp())
         AND n.type NOT LIKE 'safety_%'
         AND ($1<>'queued' OR n.type NOT IN ('friend_request', 'friend_accepted')
              OR EXISTS (SELECT 1 FROM notification_inbox current_notice WHERE current_notice.id=n.id))
         AND ($1<>'queued' OR n.type<>'organizer_event'
              OR (event.id IS NOT NULL AND event.status='published' AND event.end_time>clock_timestamp()))
         AND (n.friend_group_id IS NULL OR EXISTS(SELECT 1 FROM friend_group_members gm WHERE gm.group_id=n.friend_group_id AND gm.user_id=n.user_id AND NOT gm.muted AND (gm.status='accepted' AND n.type<>'friend_group_invite' OR gm.status='pending' AND n.type='friend_group_invite')))),
        least(n.expires_at,c.created_at+interval '24 hours',event.end_time),
        CASE WHEN n.program_change IS NOT NULL THEN n.title ELSE '' END, public_location_snapshot(n.event_id,n.program_change)
    FROM claimed c JOIN notification_push_devices d ON d.id=c.device_id JOIN notifications n ON n.id=c.notification_id
    LEFT JOIN events event ON n.type='organizer_event' AND event.id=n.event_id`, state)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	jobs := []pushJob{}
	for rows.Next() {
		var j pushJob
		if err := rows.Scan(&j.ID, &j.DeviceID, &j.UserID, &j.Lease, &j.Token, &j.Hash, &j.Type, &j.Language, &j.Ticket, &j.Attempts, &j.Valid, &j.Expires, &j.EventTitle, &j.ProgramChange); err != nil {
			return nil, err
		}
		jobs = append(jobs, j)
	}
	return jobs, rows.Err()
}

func (p *PushService) finish(ctx context.Context, job pushJob, state, ticket string, delay time.Duration) {
	_, err := p.Pool.Exec(ctx, `UPDATE notification_push_deliveries SET state=$5,ticket_id=nullif($6,''),
        available_at=clock_timestamp()+($7*interval '1 second'),attempts=CASE WHEN state<>$5 THEN 0 ELSE attempts END
        WHERE notification_id=$1 AND device_id=$2 AND user_id=$3 AND lease_id=$4`, job.ID, job.DeviceID, job.UserID, job.Lease, state, ticket, int(delay.Seconds()))
	if err != nil {
		log.Print("push delivery persistence deferred")
	}
}

func retryPush(job pushJob, receipt bool) (string, time.Duration) {
	if receipt {
		return "receipt", 15 * time.Minute
	}
	if job.Attempts >= 8 {
		return "dropped", 0
	}
	return "queued", time.Duration(1<<min(job.Attempts, 7)) * 15 * time.Second
}

func (p *PushService) result(ctx context.Context, job pushJob, result expoResult, receipt bool) {
	if result.Status == "ok" {
		if receipt {
			p.finish(ctx, job, "done", "", 0)
			return
		}
		if result.ID != "" && len(result.ID) < 200 {
			p.finish(ctx, job, "receipt", result.ID, 15*time.Minute)
			return
		}
	}
	if result.Status == "error" {
		switch result.Details.Error {
		case "DeviceNotRegistered":
			// A late receipt cannot disable a newer registration/account.
			_, err := p.Pool.Exec(ctx, `UPDATE notification_push_devices SET enabled=false WHERE id=$1 AND user_id=$2 AND revoke_hash=$3`, job.DeviceID, job.UserID, job.Hash)
			if err != nil {
				log.Print("push device disable deferred")
				break
			}
			p.finish(ctx, job, "dropped", "", 0)
			return
		case "MessageTooBig":
			p.finish(ctx, job, "dropped", "", 0)
			return
		}
	}
	state, delay := retryPush(job, receipt)
	p.finish(ctx, job, state, job.Ticket, delay)
}

func (p *PushService) runBatch(ctx context.Context, receipts bool) {
	state := "queued"
	if receipts {
		state = "receipt"
	}
	jobs, err := p.claim(ctx, state)
	if err != nil {
		if ctx.Err() == nil {
			log.Print("push queue temporarily unavailable")
		}
		return
	}
	active := []pushJob{}
	for _, job := range jobs {
		if !job.Valid {
			p.finish(ctx, job, "dropped", "", 0)
		} else {
			active = append(active, job)
		}
	}
	if len(active) == 0 {
		return
	}
	if receipts {
		ids := make([]string, 0, len(active))
		for _, job := range active {
			ids = append(ids, job.Ticket)
		}
		var response struct {
			Data map[string]expoResult `json:"data"`
		}
		err = p.exchange(ctx, "/getReceipts", map[string]any{"ids": ids}, &response)
		for _, job := range active {
			result := expoResult{}
			if err == nil {
				result = response.Data[job.Ticket]
			}
			p.result(ctx, job, result, true)
		}
	} else {
		payload := make([]map[string]any, 0, len(active))
		for _, job := range active {
			message := pushMessage(job, time.Now())
			message["data"].(map[string]string)["projectId"] = p.ProjectID
			payload = append(payload, message)
		}
		var response struct {
			Data []expoResult `json:"data"`
		}
		err = p.exchange(ctx, "/send", payload, &response)
		for i, job := range active {
			result := expoResult{}
			if err == nil && len(response.Data) == len(active) {
				result = response.Data[i]
			}
			p.result(ctx, job, result, false)
		}
	}
}

func (p *PushService) StartWorker(ctx context.Context) {
	if !p.configured() {
		return
	}
	go func() {
		ticker := time.NewTicker(5 * time.Second)
		defer ticker.Stop()
		cleanupAt := time.Time{}
		for {
			runCtx, cancel := context.WithTimeout(ctx, 35*time.Second)
			p.runBatch(runCtx, false)
			p.runBatch(runCtx, true)
			if time.Now().After(cleanupAt) {
				// Bounded retention also removes rows exhausted during a provider outage.
				_, err := p.Pool.Exec(runCtx, `DELETE FROM notification_push_deliveries WHERE created_at<clock_timestamp()-interval '7 days'`)
				if err == nil {
					_, err = p.Pool.Exec(runCtx, `DELETE FROM notification_push_revocations WHERE created_at<clock_timestamp()-interval '7 days'`)
				}
				if err == nil {
					cleanupAt = time.Now().Add(time.Hour)
				}
			}
			cancel()
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
}

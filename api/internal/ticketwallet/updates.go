package ticketwallet

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
)

// Claim a short lease without holding a transaction over the network.
// A subsequent ledger change supersedes any acknowledgement of this revision.
func (s *Service) reconcile(ctx context.Context) bool {
	var serial string
	var revision int64
	var lease time.Time
	err := s.db.QueryRow(ctx, `WITH due AS (SELECT serial FROM ticket_wallet_passes
 WHERE next_attempt<=now() AND attempts<8 AND provider=ANY($1::text[])
 ORDER BY next_attempt LIMIT 1 FOR UPDATE SKIP LOCKED)
 UPDATE ticket_wallet_passes p SET attempts=attempts+1,next_attempt=now()+ interval '60 seconds' * (1<<attempts)
 FROM due WHERE p.serial=due.serial RETURNING p.serial::text,p.revision,p.next_attempt`, s.Providers()).Scan(&serial, &revision, &lease)
	if err != nil {
		return false
	}
	p, err := s.load(ctx, serial)
	if err == nil {
		if p.Provider == "google" {
			_, err = s.deliverGoogle(ctx, p)
		} else {
			err = s.push(ctx, serial)
		}
	}
	if err == nil {
		_ = s.acknowledge(ctx, serial, revision, lease)
	}
	return true
}

// A later write may have scheduled a repair of this same revision. Only
// acknowledge the specific lease acquired before this provider request.
func (s *Service) acknowledge(ctx context.Context, serial string, revision int64, lease time.Time) error {
	_, err := s.db.Exec(ctx, "UPDATE ticket_wallet_passes SET next_attempt=NULL,attempts=0 WHERE serial=$1 AND revision=$2 AND next_attempt=$3", serial, revision, lease)
	return err
}
func (s *Service) Start(ctx context.Context) {
	if len(s.Providers()) == 0 {
		return
	}
	go func() {
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
			for i := 0; i < 50 && ctx.Err() == nil; i++ {
				attempt, cancel := context.WithTimeout(ctx, 25*time.Second)
				claimed := s.reconcile(attempt)
				cancel()
				if !claimed {
					break
				}
			}
		}
	}()
}
func (s *Service) push(ctx context.Context, serial string) error {
	pair, err := tls.LoadX509KeyPair(s.apple.Cert, s.apple.Key)
	if err != nil {
		return err
	}
	client := http.Client{Timeout: 7 * time.Second, Transport: &http.Transport{ForceAttemptHTTP2: true, TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{pair}}}}
	defer client.CloseIdleConnections()
	rows, e := s.db.Query(ctx, "SELECT DISTINCT push_token FROM wallet_devices WHERE serial=$1", serial)
	if e != nil {
		return e
	}
	var tokens []string
	for rows.Next() {
		var token string
		if e = rows.Scan(&token); e != nil {
			rows.Close()
			return e
		}
		tokens = append(tokens, token)
	}
	if e = rows.Err(); e != nil {
		return e
	}
	return pushDevices(ctx, &client, s.apple.PassType, serial, tokens, func(token string) error {
		_, err := s.db.Exec(ctx, "DELETE FROM wallet_devices WHERE serial=$1 AND push_token=$2", serial, token)
		return err
	})
}

func pushDevices(ctx context.Context, client *http.Client, passType, serial string, tokens []string, prune func(string) error) error {
	var failed bool
	for _, token := range tokens {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		req, e := http.NewRequestWithContext(ctx, "POST", "https://api.push.apple.com/3/device/"+token, strings.NewReader("{}"))
		if e != nil {
			return e
		}
		req.Header.Set("apns-topic", passType)
		req.Header.Set("apns-push-type", "background")
		req.Header.Set("apns-priority", "5")
		req.Header.Set("apns-collapse-id", serial)
		res, e := client.Do(req)
		if e != nil {
			failed = true
			continue
		}
		var response struct {
			Reason string `json:"reason"`
		}
		if res.StatusCode == http.StatusBadRequest {
			_ = json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&response)
		}
		res.Body.Close()
		switch {
		case res.StatusCode == http.StatusGone || response.Reason == "BadDeviceToken" || response.Reason == "DeviceTokenNotForTopic":
			if prune(token) != nil {
				failed = true
			}
		case res.StatusCode != http.StatusOK:
			failed = true
		}
	}
	if failed {
		return errors.New("pass update delivery incomplete")
	}
	return nil
}

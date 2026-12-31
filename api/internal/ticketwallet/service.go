// Package ticketwallet projects existing admissions into provider passes.
// The ticket ledger remains the only source of admission rights.
package ticketwallet

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"pulse-api/internal/auth"
)

type fields map[string]any
type pass struct {
	Serial, Provider, Event, Title, Venue, Tier, QR, Code string
	Doors, Open, Start, Close                             time.Time
	Revision                                              int64
	Active                                                bool
}
type Service struct {
	db     *pgxpool.Pool
	apple  appleConfig
	google googleConfig
}

func New(pool *pgxpool.Pool) *Service {
	env := os.Getenv
	s := &Service{db: pool}
	if env("SPOTTR_APPLE_WALLET") == "1" {
		binary, _ := exec.LookPath("openssl")
		s.apple = appleConfig{Cert: env("WALLET_PASS_CERT"), Key: env("WALLET_PASS_KEY"), WWDR: env("WALLET_WWDR_CERT"), Team: env("WALLET_TEAM_ID"), PassType: env("WALLET_PASS_TYPE_ID"), OpenSSL: binary, Base: strings.TrimSuffix(strings.TrimRight(env("PUBLIC_API_URL"), "/"), "/api/v1") + "/api/v1", Secret: env("WALLET_PASS_SECRET")}
	}
	if env("SPOTTR_GOOGLE_WALLET") == "1" {
		s.google = readGoogle(env("WALLET_GOOGLE_ACCOUNT_FILE"), env("WALLET_GOOGLE_ISSUER"), env("PUBLIC_APP_URL"))
	}
	return s
}
func (s *Service) Providers() []string {
	var providers []string
	if s.apple.valid(time.Now()) {
		providers = append(providers, "apple")
	}
	if s.google.key != nil {
		providers = append(providers, "google")
	}
	return providers
}
func (c appleConfig) token(purpose, serial string) string {
	tag := hmac.New(sha256.New, []byte(c.Secret))
	tag.Write([]byte(purpose + "." + serial))
	return base64.RawURLEncoding.EncodeToString(tag.Sum(nil))
}

func (s *Service) load(ctx context.Context, serial string) (pass, error) {
	var p pass
	err := s.db.QueryRow(ctx, `SELECT p.serial::text,p.provider,e.id::text,e.title,public_venue_name(e.id,e.location_name),tt.name,
  greatest(e.access_starts_at,win.opens,CASE WHEN e.access_starts_at IS NULL THEN e.start_time END),
  e.start_time,least(e.end_time,e.access_ends_at,win.closes),
  CASE WHEN p.credential=sha256(convert_to(t.validation_hash,'UTF8')) THEN t.validation_hash ELSE '' END,
  coalesce(c.code,''), p.revision, coalesce(e.access_starts_at,e.start_time),
  o.status='completed' AND o.stripe_refund_status='none' AND o.stripe_amount_refunded_bani=0
  AND NOT o.stripe_refund_needs_attention AND NOT t.is_validated AND e.status IN ('published','scheduled')
  AND e.external_ticket_url IS NULL AND (tt.session_ids IS NULL OR coalesce(win.closes>now(),false))
  AND NOT EXISTS(SELECT FROM order_refund_operations rf WHERE rf.order_id=o.id AND rf.fee_state<>'customer_failed')
 FROM ticket_wallet_passes p JOIN tickets t ON t.id=p.ticket_id JOIN ticket_types tt ON tt.id=t.ticket_type_id
 JOIN orders o ON t.order_id=o.id JOIN events e ON e.id=tt.event_id AND o.event_id=e.id
 LEFT JOIN ticket_entry_codes c ON c.ticket_id=t.id
 LEFT JOIN LATERAL (SELECT min(start_time) AS opens,max(least(end_time,last_entry_at)) AS closes
  FROM event_night_sessions(e) WHERE session_id=ANY(tt.session_ids)) win ON true
 WHERE p.serial=$1`, serial).Scan(&p.Serial, &p.Provider, &p.Event, &p.Title, &p.Venue, &p.Tier, &p.Open, &p.Start, &p.Close, &p.QR, &p.Code, &p.Revision, &p.Doors, &p.Active)
	p.Active = p.Active && len(p.QR) == 64 && time.Now().Before(p.Close)
	if !p.Active {
		p.QR = ""
		p.Code = ""
	}
	return p, err
}

func private(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
}

func (s *Service) Issue(w http.ResponseWriter, r *http.Request) {
	private(w)
	user, err := auth.GetUserIDFromContext(r.Context())
	if err != nil || user == "" {
		w.WriteHeader(401)
		return
	}
	var ticket pgtype.UUID
	if ticket.Scan(chi.URLParam(r, "id")) != nil || !ticket.Valid {
		w.WriteHeader(400)
		return
	}
	provider := r.URL.Query().Get("provider")
	if (provider != "apple" || !s.apple.valid(time.Now())) && (provider != "google" || s.google.key == nil) {
		w.WriteHeader(404)
		return
	}
	// One durable serial per credential and provider. A transfer rotates the QR.
	var serial string
	err = s.db.QueryRow(r.Context(), `INSERT INTO ticket_wallet_passes(ticket_id,credential,provider)
 SELECT id,sha256(convert_to(validation_hash,'UTF8')),$3 FROM tickets WHERE id=$1 AND user_id=$2 AND NOT is_validated
 ON CONFLICT(ticket_id,credential,provider) DO UPDATE SET provider=EXCLUDED.provider RETURNING serial::text`, ticket, user, provider).Scan(&serial)
	if err != nil {
		w.WriteHeader(404)
		return
	}
	p, err := s.load(r.Context(), serial)
	if err != nil || !p.Active {
		w.WriteHeader(409)
		return
	}
	var link string
	if provider == "apple" {
		expiry := strconv.FormatInt(time.Now().Add(2*time.Minute).Unix(), 10)
		link = s.apple.Base + "/wallet/download?token=" + url.QueryEscape(serial+"."+expiry+"."+s.apple.token(expiry, serial))
	} else {
		ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
		defer cancel()
		link, err = s.deliverGoogle(ctx, p)
		if err != nil {
			w.WriteHeader(503)
			return
		}
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(fields{"url": link})
}
func (c appleConfig) downloadSerial(token string, now time.Time) (string, error) {
	parts := strings.Split(token, ".")
	if len(parts) == 3 {
		expiry, err := strconv.ParseInt(parts[1], 10, 64)
		if err == nil && expiry > now.Unix() && hmac.Equal([]byte(parts[2]), []byte(c.token(parts[1], parts[0]))) {
			return parts[0], nil
		}
	}
	return "", errors.New("invalid download")
}
func (s *Service) Download(w http.ResponseWriter, r *http.Request) {
	private(w)
	serial, err := s.apple.downloadSerial(r.URL.Query().Get("token"), time.Now())
	if err != nil || !s.apple.valid(time.Now()) {
		w.WriteHeader(404)
		return
	}
	s.passFile(w, r, serial, true)
}
func (s *Service) passFile(w http.ResponseWriter, r *http.Request, serial string, activeOnly bool) {
	p, err := s.load(r.Context(), serial)
	if err != nil || p.Provider != "apple" || activeOnly && !p.Active {
		w.WriteHeader(404)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	buf, err := s.apple.sign(ctx, p)
	if err != nil {
		w.WriteHeader(503)
		return
	}
	w.Header().Set("Content-Type", "application/vnd.apple.pkpass")
	w.Header().Set("Content-Disposition", "attachment; filename=SPOTTR.pkpass")
	w.Header().Set("Last-Modified", time.Now().UTC().Format(http.TimeFormat))
	w.Write(buf)
}
func (s *Service) AppleService(w http.ResponseWriter, r *http.Request) {
	private(w)
	if !s.apple.valid(time.Now()) || chi.URLParam(r, "type") != s.apple.PassType {
		w.WriteHeader(404)
		return
	}
	serial, device := chi.URLParam(r, "serial"), chi.URLParam(r, "device")
	if len(device) > 200 {
		w.WriteHeader(400)
		return
	}
	if serial == "" && device != "" && r.Method == "GET" {
		last, _ := strconv.ParseInt(r.URL.Query().Get("passesUpdatedSince"), 10, 64)
		rows, e := s.db.Query(r.Context(), `SELECT p.serial::text,p.revision FROM wallet_devices d JOIN ticket_wallet_passes p ON p.serial=d.serial WHERE device=$1 AND revision>$2 AND provider='apple' ORDER BY revision`, device, last)
		if e != nil {
			w.WriteHeader(503)
			return
		}
		defer rows.Close()
		var ids []string
		for rows.Next() {
			var id string
			if rows.Scan(&id, &last) != nil {
				w.WriteHeader(503)
				return
			}
			ids = append(ids, id)
		}
		if rows.Err() != nil {
			w.WriteHeader(503)
			return
		}
		if len(ids) == 0 {
			w.WriteHeader(204)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(fields{"lastUpdated": strconv.FormatInt(last, 10), "serialNumbers": ids})
		return
	}
	if !hmac.Equal([]byte(r.Header.Get("Authorization")), []byte("ApplePass "+s.apple.token("update", serial))) {
		w.WriteHeader(401)
		return
	}
	if device == "" {
		s.passFile(w, r, serial, false)
		return
	}
	if r.Method == "DELETE" {
		if _, e := s.db.Exec(r.Context(), "DELETE FROM wallet_devices WHERE device=$1 AND serial=$2", device, serial); e != nil {
			w.WriteHeader(503)
		}
		return
	}
	var payload struct {
		PushToken string `json:"pushToken"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048)).Decode(&payload) != nil || len(payload.PushToken) < 8 || len(payload.PushToken) > 512 || strings.Trim(payload.PushToken, "abcdefABCDEF0123456789") != "" {
		w.WriteHeader(400)
		return
	}
	var fresh bool
	err := s.db.QueryRow(r.Context(), `INSERT INTO wallet_devices(device,serial,push_token) VALUES($1,$2,$3)
 ON CONFLICT(device,serial) DO UPDATE SET push_token=EXCLUDED.push_token RETURNING xmax=0`, device, serial, payload.PushToken).Scan(&fresh)
	if err != nil {
		w.WriteHeader(503)
		return
	}
	if fresh {
		w.WriteHeader(201)
	}
}

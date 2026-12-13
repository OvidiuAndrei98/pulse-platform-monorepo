// Package simulator is used only by cmd/simulator, never by the public API.
package simulator

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"strings"
	"time"
)

const EnvironmentMarker = "spottr-isolated-night-simulator-v1"

const MaxParticipants = 5000

type Config struct {
	Preset            string `json:"preset"`
	Organizers        int    `json:"organizers"`
	People            int    `json:"people"`
	Concurrency       int    `json:"concurrency"`
	DurationSeconds   int    `json:"durationSeconds"`
	ThinkMinMS        int    `json:"thinkMinMs"`
	ThinkMaxMS        int    `json:"thinkMaxMs"`
	Model             string `json:"model"`
	JourneysPerMinute int    `json:"journeysPerMinute"`
	Seed              int64  `json:"seed"`
	Capacity          int    `json:"capacity"`
	Incident          string `json:"incident"`
}

func DefaultConfig(preset string) Config {
	c := Config{Preset: preset, People: 300, Concurrency: 20, DurationSeconds: 600, ThinkMinMS: 500, ThinkMaxMS: 1800, Model: "concurrent-actors", JourneysPerMinute: 30, Seed: 42017, Capacity: 300, Incident: "none"}
	switch preset {
	case "total":
		c.Organizers = 3
		c.People = 64
		c.Concurrency = 8
		c.DurationSeconds = 0
		c.Capacity = 200
		c.ThinkMinMS = 1000
		c.ThinkMaxMS = 3000
	case "interactive":
		c.People = 8
		c.Concurrency = 4
		c.Capacity = 20
		c.DurationSeconds = 1800
	case "smoke":
		c.People = 8
		c.Concurrency = 2
		c.DurationSeconds = 60
		c.Capacity = 8
	case "flash-sale":
		c.People = 100
		c.Concurrency = 20
		c.Capacity = 12
	case "entry":
		c.People = 50
		c.Concurrency = 5
		c.Capacity = 50
	case "incidents":
		c.People = 8
		c.Concurrency = 2
		c.Capacity = 10
		c.Incident = "duplicate-scan"
	case "regression":
		c.People = 8
		c.Concurrency = 2
		c.Capacity = 20
	}
	return c
}

var presets = map[string]bool{"total": true, "interactive": true, "party": true, "smoke": true, "flash-sale": true, "entry": true, "incidents": true, "regression": true}
var incidents = map[string]bool{"none": true, "payment-declined": true, "delayed-confirmation": true, "duplicate-confirmation": true, "duplicate-scan": true, "permission-denied": true, "reconnect": true, "lost-response": true}

func (c Config) Validate() error {
	if c.Organizers < 0 || c.Organizers > 10 || c.Preset != "total" && c.Organizers > 1 {
		return errors.New("use 1-10 organizers in Total; other presets use one")
	}
	if !presets[c.Preset] || !incidents[c.Incident] {
		return errors.New("unknown preset or incident")
	}
	if c.People < 4 || c.People > MaxParticipants || c.Concurrency < 1 || c.Concurrency > 100 || c.Concurrency > c.People {
		return fmt.Errorf("use 4-%d participants and 1-100 simultaneous actors, not above participant count", MaxParticipants)
	}
	if (c.DurationSeconds < 10 && !(c.Preset == "total" && c.DurationSeconds == 0)) || c.DurationSeconds > 1800 || c.ThinkMinMS < 0 || c.ThinkMaxMS < c.ThinkMinMS || c.ThinkMaxMS > 30000 {
		return errors.New("invalid duration (10-1800 seconds) or thinking times (0-30000 ms)")
	}
	if c.Capacity < 1 || c.Capacity > 2000 {
		return errors.New("capacity must be 1-2000 tickets")
	}
	if c.Model != "concurrent-actors" && c.Model != "arrival-rate" {
		return errors.New("unknown traffic model")
	}
	if c.Model == "arrival-rate" && (c.JourneysPerMinute < 1 || c.JourneysPerMinute > 300) {
		return errors.New("arrival rate must be 1-300 participant journeys per minute")
	}
	if c.Preset == "interactive" && c.People != 4 && c.People != 8 {
		return errors.New("interactive groups support the tester plus 3 or 7 companions")
	}
	return nil
}
func ID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	b[6] = (b[6] & 15) | 64
	b[8] = (b[8] & 63) | 128
	s := hex.EncodeToString(b[:])
	return s[:8] + "-" + s[8:12] + "-" + s[12:16] + "-" + s[16:20] + "-" + s[20:]
}
func secret() string {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b[:])
}
func allowedLocalHost(host string) bool {
	ip := net.ParseIP(strings.Trim(host, "[]"))
	return strings.EqualFold(host, "localhost") || ip != nil && (ip.IsLoopback() || ip.IsPrivate())
}
func ValidateDatabaseURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "postgres" && u.Scheme != "postgresql" || u.User == nil || u.RawQuery != "" && u.Query().Get("host") != "" {
		return errors.New("explicit local PostgreSQL URL required")
	}
	ip := net.ParseIP(u.Hostname())
	if ip == nil || !ip.IsLoopback() || u.Path != "/spottr_simulator" || u.User.Username() != "spottr_simulator" {
		return errors.New("refusing database: only loopback, database and role spottr_simulator are allowed")
	}
	if password, ok := u.User.Password(); !ok || len(password) < 24 {
		return errors.New("a dedicated generated database password is required")
	}
	if u.Fragment != "" || u.Opaque != "" {
		return errors.New("database indirection is not permitted")
	}
	if u.RawQuery != "" && u.RawQuery != "sslmode=disable" {
		return errors.New("unsupported database URL options")
	}
	for key, values := range u.Query() {
		if key != "sslmode" || len(values) != 1 || values[0] != "disable" {
			return errors.New("only sslmode=disable is permitted in the dedicated database URL")
		}
	}
	return nil
}
func ValidateRuntime(databaseURL, apiAddress, controlAddress, appURL string) error {
	for _, key := range []string{"APP_ENV", "ENVIRONMENT", "NODE_ENV"} {
		v := strings.ToLower(os.Getenv(key))
		if v == "production" || v == "prod" {
			return fmt.Errorf("simulator refuses %s=%s", key, v)
		}
	}
	for _, key := range []string{"STRIPE_SECRET_KEY", "STRIPE_PUBLISHABLE_KEY", "STRIPE_CONNECT_WEBHOOK_SECRET", "STRIPE_CONNECT_V2_WEBHOOK_SECRET", "STRIPE_WEBHOOK_SECRET", "AWS_EXECUTION_ENV", "S3_BUCKET", "GOOGLE_MAPS_API_KEY"} {
		if os.Getenv(key) != "" {
			return fmt.Errorf("clear inherited %s; simulator never uses external payment/cloud credentials", key)
		}
	}
	if err := ValidateDatabaseURL(databaseURL); err != nil {
		return err
	}
	host, _, err := net.SplitHostPort(controlAddress)
	if err != nil || !(host == "127.0.0.1" || host == "::1") {
		return errors.New("control console must listen on loopback")
	}
	host, port, err := net.SplitHostPort(apiAddress)
	if err != nil || port == "8081" || port == "8082" || host != "0.0.0.0" && !allowedLocalHost(host) {
		return errors.New("API must bind locally on a dedicated port (not 8081/8082)")
	}
	u, err := url.Parse(appURL)
	if err != nil || u.Scheme != "http" || !allowedLocalHost(u.Hostname()) || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Path != "" {
		return errors.New("app URL must be an exact local/private HTTP origin")
	}
	return nil
}
func timeoutContextSeconds(seconds int) time.Duration { return time.Duration(seconds) * time.Second }

package ticketwallet

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"errors"
	"io"
	"net/http"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestGoogleSchedulePerTicket(t *testing.T) {
	g := googleConfig{issuer: "123"}
	first := fixture()
	first.Doors = first.Open
	last := first
	last.Serial = "second"
	last.Open = last.Open.Add(24 * time.Hour)
	last.Close = last.Close.Add(24 * time.Hour)
	a, x := g.projection(first)
	b, y := g.projection(last)
	if !reflect.DeepEqual(a, b) {
		t.Fatal("session changed the shared event class")
	}
	if reflect.DeepEqual(x["validTimeInterval"], y["validTimeInterval"]) {
		t.Fatal("session lost on object")
	}
}

func TestAppleDeviceDelivery(t *testing.T) {
	var attempted, pruned []string
	client := &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
		token := strings.TrimPrefix(r.URL.Path, "/3/device/")
		attempted = append(attempted, token)
		status, body := 200, "{}"
		switch token {
		case "transport":
			return nil, errors.New("temporary network error")
		case "busy":
			status = 503
		case "retired":
			status = 410
		case "invalid":
			status = 400
			body = `{"reason":"BadDeviceToken"}`
		case "unrelated":
			status = 400
			body = `{"reason":"BadPriority"}`
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	prune := func(token string) error { pruned = append(pruned, token); return nil }
	tokens := []string{"busy", "retired", "transport", "invalid", "unrelated", "healthy"}
	err := pushDevices(t.Context(), client, "pass.test", "serial", tokens, prune)
	if err == nil || !slices.Equal(attempted, tokens) || !slices.Equal(pruned, []string{"retired", "invalid"}) {
		t.Fatal("all devices need delivery, only invalid registrations are pruned and transient failures need retry")
	}
	if err = pushDevices(t.Context(), client, "pass.test", "serial", []string{"retired", "healthy"}, prune); err != nil {
		t.Fatal("permanent device failure retried")
	}
	if err = pushDevices(t.Context(), client, "pass.test", "serial", []string{"retired"}, func(string) error { return errors.New("db down") }); err == nil {
		t.Fatal("lost prune when storage failed")
	}
}

func TestGoogleStaleWriteRequeuesLatestRevision(t *testing.T) {
	dsn := os.Getenv("TICKET_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires local spottr_ticket_test")
	}
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil || config.ConnConfig.Host != "127.0.0.1" || config.ConnConfig.Database != "spottr_ticket_test" {
		t.Fatal("wrong test database")
	}
	config.MaxConns = 1
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	// Isolate this delivery test on a single connection, including the mock provider.
	_, err = pool.Exec(ctx, `CREATE TEMP TABLE ticket_wallet_passes(serial text PRIMARY KEY,revision bigint,attempts int,next_attempt timestamptz);
 INSERT INTO pg_temp.ticket_wallet_passes VALUES ('local',1,0,NULL)`)
	if err != nil {
		t.Fatal(err)
	}
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	p := fixture()
	p.Revision = 1
	older, disconnect := context.WithCancel(ctx)
	defer disconnect()
	s := Service{db: pool, google: googleConfig{issuer: "123", email: "billing@example.invalid", key: key, origin: "https://test.invalid"}}
	s.google.client = &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
		body := "{}"
		if r.URL.String() == oauth {
			body = `{"access_token":"synthetic"}`
		}
		if strings.HasSuffix(r.URL.Path, "/eventTicketObject") && p.Revision == 1 {
			// Simulate a revocation already delivered by another worker while this older
			// active projection was still in transit. Losing the caller must not lose repair.
			if _, e := pool.Exec(ctx, "UPDATE pg_temp.ticket_wallet_passes SET revision=2,next_attempt=NULL"); e != nil {
				t.Fatal(e)
			}
			disconnect()
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	if link, e := s.deliverGoogle(older, p); link != "" || e == nil {
		t.Fatal("stale capability returned")
	}
	// A delayed acknowledgement of the current revision cannot erase a
	// repair queued after that worker sent its update.
	if err = s.acknowledge(ctx, p.Serial, 2, time.Now().Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	var due bool
	if err = pool.QueryRow(ctx, `SELECT next_attempt<=now() AND revision=2 FROM pg_temp.ticket_wallet_passes`).Scan(&due); err != nil || !due {
		t.Fatalf("missing repair %v", err)
	}
	p.Revision = 2
	p.Active = false
	if link, e := s.deliverGoogle(ctx, p); link != "" || e != nil {
		t.Fatal("current deactivation rejected")
	}
}

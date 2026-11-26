package promotions

import (
	"context"
	"errors"
	"github.com/stripe/stripe-go/v85"
	"net"
	"net/http"
	"net/url"
	"time"
)

// Only the standalone local simulator calls this. Neither client input nor a
// production flag can select the fake provider, and the transport cannot escape.
func (h *Handler) ConfigureIsolatedSimulatorBackend(ctx context.Context, origin string) error {
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "http" || u.Path != "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || net.ParseIP(u.Hostname()) == nil || !net.ParseIP(u.Hostname()).IsLoopback() {
		return errors.New("local provider origin required")
	}
	var isolated bool
	if h.pool == nil {
		return errors.New("simulator database missing")
	}
	if err = h.pool.QueryRow(ctx, `SELECT current_database()='spottr_simulator' AND current_user='spottr_simulator' AND COALESCE(shobj_description(oid,'pg_database'),'')='spottr-isolated-night-simulator-v1' FROM pg_database WHERE datname=current_database()`).Scan(&isolated); err != nil || !isolated {
		return errors.New("refusing promotion simulator outside isolated database")
	}
	client := &http.Client{Timeout: 8 * time.Second, Transport: simulatorTransport{origin: u.Scheme + "://" + u.Host}, CheckRedirect: func(*http.Request, []*http.Request) error { return errors.New("mock redirects disabled") }}
	h.client = stripe.NewClient("sk_test_isolated_simulator", stripe.WithBackends(stripe.NewBackendsWithConfig(&stripe.BackendConfig{URL: stripe.String(origin), HTTPClient: client, MaxNetworkRetries: stripe.Int64(0), LeveledLogger: &stripe.LeveledLogger{Level: stripe.LevelNull}})))
	h.configured = true
	h.liveMode = false
	h.modeKnown = true
	return nil
}

type simulatorTransport struct{ origin string }

func (t simulatorTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Scheme+"://"+r.URL.Host != t.origin {
		return nil, errors.New("simulator blocked external promotion request")
	}
	return http.DefaultTransport.RoundTrip(r)
}

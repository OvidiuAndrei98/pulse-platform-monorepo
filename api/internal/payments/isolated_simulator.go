package payments

import (
	"context"
	"errors"
	"github.com/stripe/stripe-go/v85"
	"net"
	"net/http"
	"net/url"
	"time"
)

// ConfigureIsolatedSimulatorBackend is never selected by a client request or
// production environment flag. Only cmd/simulator calls it, after checking a
// dedicated local database identity. Requests cannot leave the mock origin.
func (h *CheckoutHandler) ConfigureIsolatedSimulatorBackend(ctx context.Context, origin string) error {
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "http" || u.Path != "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return errors.New("local provider origin required")
	}
	ip := net.ParseIP(u.Hostname())
	if ip == nil || !ip.IsLoopback() {
		return errors.New("mock provider must be loopback")
	}
	var isolated bool
	if h.db == nil {
		return errors.New("simulator database missing")
	}
	if err = h.db.QueryRow(ctx, `SELECT current_database()='spottr_simulator' AND current_user='spottr_simulator' AND COALESCE(shobj_description(oid,'pg_database'),'')='spottr-isolated-night-simulator-v1' FROM pg_database WHERE datname=current_database()`).Scan(&isolated); err != nil || !isolated {
		return errors.New("refusing payment simulator outside its isolated database")
	}
	client := &http.Client{Timeout: 8 * time.Second, Transport: originOnlyTransport{origin: u.Scheme + "://" + u.Host, base: http.DefaultTransport}, CheckRedirect: func(*http.Request, []*http.Request) error { return errors.New("mock provider redirects disabled") }}
	h.client = stripe.NewClient("sk_test_isolated_simulator", stripe.WithBackends(stripe.NewBackendsWithConfig(&stripe.BackendConfig{URL: stripe.String(origin), HTTPClient: client, MaxNetworkRetries: stripe.Int64(0), LeveledLogger: &stripe.LeveledLogger{Level: stripe.LevelNull}})))
	h.configured = true
	h.expectedLiveMode = false
	h.expectedLiveModeKnown = true
	return nil
}

type originOnlyTransport struct {
	origin string
	base   http.RoundTripper
}

func (t originOnlyTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Scheme+"://"+r.URL.Host != t.origin {
		return nil, errors.New("simulator blocked external payment request")
	}
	return t.base.RoundTrip(r)
}

package payments

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSimulatorProviderCannotEscapeOrigin(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	defer server.Close()
	guarded := &http.Client{Transport: originOnlyTransport{origin: server.URL, base: http.DefaultTransport}}
	response, err := guarded.Get(server.URL + "/v1/test")
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if _, err := guarded.Get("https://api.stripe.com/v1/test"); err == nil {
		t.Fatal("external request accepted")
	}
	handler := &CheckoutHandler{}
	for _, origin := range []string{"https://api.stripe.com", "http://127.0.0.1:8091?host=external", "http://192.168.1.1:8091", "http://127.0.0.1:8091"} {
		if handler.ConfigureIsolatedSimulatorBackend(context.Background(), origin) == nil {
			t.Fatal("unverified database enabled payment mock")
		}
	}
}

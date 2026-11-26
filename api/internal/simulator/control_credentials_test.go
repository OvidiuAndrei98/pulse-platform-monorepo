package simulator

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestConsoleCredentialsAvailability(t *testing.T) {
	for _, password := range []string{"", fixturePassword} {
		t.Run(map[bool]string{true: "prepared", false: "recovered"}[password != ""], func(t *testing.T) {
			s := &Server{ControlAddress: "127.0.0.1:8090", ControlToken: secret(), current: &Run{
				Manifest: Manifest{RunID: "test-run", Operator: Actor{ID: "test-user", Email: "tu@spottr.test"}},
				password: password,
			}}
			req := httptest.NewRequest(http.MethodGet, "/control/credentials", nil)
			req.Host = s.ControlAddress
			req.Header.Set("Authorization", "Bearer "+s.ControlToken)
			w := httptest.NewRecorder()
			s.controlRoutes().ServeHTTP(w, req)
			var response struct {
				RunID     string `json:"runId"`
				Available bool   `json:"available"`
				Password  string `json:"password"`
			}
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &response) != nil {
				t.Fatalf("invalid response: HTTP %d", w.Code)
			}
			if response.RunID != "test-run" || response.Available != (password != "") || response.Password != password {
				t.Fatal("credentials must identify their run and distinguish an unavailable password")
			}
			if strings.Contains(w.Body.String(), s.ControlToken) {
				t.Fatal("private console capability leaked")
			}
		})
	}
}

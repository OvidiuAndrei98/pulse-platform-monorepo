package router

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHomeCityValidation(t *testing.T) {
	for _, tc := range []struct {
		query string
		city  string
		ok    bool
	}{
		{"", "", true}, {"?homeCity=Bucure%C8%99ti", "Bucuresti", true},
		{"?homeCity=", "", false}, {"?homeCity=Paris", "", false},
		{"?homeCity=Sibiu&homeCity=Iasi", "", false},
	} {
		w := httptest.NewRecorder()
		city, ok := HomeCity(w, httptest.NewRequest("GET", "/"+tc.query, nil))
		if city != tc.city || ok != tc.ok || (!ok && w.Code != 400) {
			t.Errorf("%s returned %q, %t, %d", tc.query, city, ok, w.Code)
		}
	}
}

func TestHomeCityHeaderIsReadableAcrossOrigins(t *testing.T) {
	list := func(w http.ResponseWriter, r *http.Request) {
		city, ok := HomeCity(w, r)
		if ok {
			w.Header().Set(HomeCityHeader, city)
			RespondWithJSON(w, http.StatusOK, []string{})
		}
	}
	routes := SetupRouter(HandlersConfig{ListEvents: list, ListActivePromotions: list})
	for _, path := range []string{"/api/v1/events", "/api/v1/promotions/active"} {
		req := httptest.NewRequest("GET", path+"?homeCity=Iasi", nil)
		req.Header.Set("Origin", "http://localhost:3000")
		w := httptest.NewRecorder()
		routes.ServeHTTP(w, req)
		exposed := strings.Join(w.Header().Values("Access-Control-Expose-Headers"), ",")
		if w.Code != 200 || w.Header().Get(HomeCityHeader) != "Iasi" || !strings.Contains(exposed, HomeCityHeader) {
			t.Errorf("%s returned %d and headers %v", path, w.Code, w.Header())
		}
	}
}

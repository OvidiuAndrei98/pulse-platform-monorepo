package promotions

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/events"
	"pulse-api/internal/router"
	"pulse-api/internal/users"
)

func TestLocalHomeFiltersBeforePaginationAndCampaignSampling(t *testing.T) {
	pool := promotionSecurityTestPool(t)
	f := seedPromotionInvoiceFixture(t, pool, false)
	ctx := context.WithValue(context.Background(), auth.UserIDKey, f.ownerID.String())
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() {
		pool.Exec(ctx, "DELETE FROM promotion_campaigns WHERE organizer_id=$1", f.ownerID)
		pool.Exec(ctx, "DELETE FROM events WHERE organizer_id=$1", f.ownerID)
	})
	prefix := "home-" + f.ownerID.String()[:8]
	exec(`UPDATE events SET city='Cluj' WHERE id=$1`, f.eventID)
	exec(`UPDATE promotion_campaigns SET placement='home_banner',status='active',starts_at=now()-interval '1 hour',ends_at=now()+interval '2 hours' WHERE id=$1`, f.campaignID)
	// All later global events sort before the local ones. Every published
	// candidate has a feed campaign, including the hidden category.
	exec(`WITH seeded AS (
	    INSERT INTO events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,status)
	    SELECT $1,$2::text||n,CASE WHEN n=24 THEN 'ROCK' ELSE 'HOUSE' END,'Venue',
	      CASE WHEN n > 24 THEN 'Municipiul Cluj-Napoca'
	           WHEN n % 3=0 THEN 'Municipiul București'
	           WHEN n % 3=1 THEN 'Sectorul 2, București'
	           ELSE 'Bucharest' END,
	      'social',CASE WHEN n=23 THEN 44.4268 ELSE 46 END,26.1025,
	      CASE WHEN n<=19 THEN now()-interval '1 hour' ELSE now()+n*interval '1 hour' END,
	      now()+(n+1)*interval '1 hour','published'
	    FROM generate_series(1,75) n RETURNING id,organizer_id
	) INSERT INTO promotion_campaigns(event_id,organizer_id,plan,placement,status,starts_at,ends_at,amount_bani)
	SELECT id,organizer_id,'one_day','feed','active',now()-interval '1 hour',now()+interval '1 hour',5000 FROM seeded`, f.ownerID, prefix)
	exec(`INSERT INTO user_hidden_event_categories(user_id,category) VALUES($1,'ROCK')`, f.ownerID)
	queries := db.New(pool)
	promotions := &Handler{queries: queries, pool: pool}
	catalog := events.NewHandler(queries, pool)
	get := func(handler http.HandlerFunc, path, header string, body any) {
		t.Helper()
		w := httptest.NewRecorder()
		handler(w, httptest.NewRequest(http.MethodGet, path, nil).WithContext(ctx))
		if w.Code != http.StatusOK || w.Header().Get(router.HomeCityHeader) != header {
			t.Fatalf("GET %s: %d %v %s", path, w.Code, w.Header(), w.Body)
		}
		if err := json.Unmarshal(w.Body.Bytes(), body); err != nil {
			t.Fatal(err)
		}
	}
	seen := map[string]bool{}
	for page, count := range []int{20, 3} {
		var rows []events.EventResponse
		get(catalog.HandleListEvents, fmt.Sprintf("/events?homeCity=Bucuresti&q=%s&page=%d", prefix, page+1), "Bucuresti", &rows)
		if len(rows) != count {
			t.Fatalf("local catalog page %d: %d, want %d", page+1, len(rows), count)
		}
		for _, event := range rows {
			if seen[event.ID] || event.Category == "ROCK" || strings.Contains(event.City, "Cluj") {
				t.Fatalf("unexpected local event: %s %s", event.City, event.Category)
			}
			seen[event.ID] = true
		}
	}
	var local, global []PromotedEventResponse
	get(promotions.HandleListActive, "/promotions/active?homeCity="+url.QueryEscape("București"), "Bucuresti", &local)
	if len(local) != len(seen) {
		t.Fatalf("local pool has %d campaigns, want all %d eligible event IDs", len(local), len(seen))
	}
	now := time.Now()
	live, future, nearby := 0, 0, 0
	for _, campaign := range local {
		if campaign.Placement != "feed" || !seen[campaign.Event.ID] {
			t.Fatalf("unexpected campaign on local Home: %s %s", campaign.Placement, campaign.Event.City)
		}
		if campaign.Event.StartTime.After(now) {
			future++
		} else {
			live++
		}
		if campaign.Event.Latitude == 44.4268 {
			nearby++
		}
	}
	if live != 19 || future != 4 || nearby != 1 {
		t.Fatalf("local inventory after eligibility: live=%d future=%d at viewer coordinates=%d", live, future, nearby)
	}
	var empty []PromotedEventResponse
	get(promotions.HandleListActive, "/promotions/active?homeCity=Sibiu", "Sibiu", &empty)
	if empty == nil || len(empty) != 0 {
		t.Fatal("city without campaigns did not return a confirmed empty array")
	}
	get(promotions.HandleListActive, "/promotions/active", "", &global)
	globalStandard := 0
	for _, campaign := range global {
		if campaign.Placement == "feed" {
			globalStandard++
		}
	}
	if globalStandard != 10 {
		t.Fatalf("Discover sample has %d standard campaigns, want 10", globalStandard)
	}
	if !slices.ContainsFunc(global, func(c PromotedEventResponse) bool { return c.CampaignID == f.campaignID.String() }) {
		t.Fatal("legacy global request lost paid premium campaign")
	}
	var old []events.EventResponse
	get(catalog.HandleListEvents, "/events?q="+prefix+"&city=Bucuresti", "", &old)
	if len(old) != 0 {
		t.Fatalf("existing Discover exact-city semantics changed: %d", len(old))
	}
}

func TestHomeGenresOrderedAtomicAccountPreference(t *testing.T) {
	pool := promotionSecurityTestPool(t)
	f := seedPromotionInvoiceFixture(t, pool, false)
	other := seedPromotionInvoiceFixture(t, pool, false)
	queries := db.New(pool)
	handler := users.NewHandler(queries, pool)
	call := func(method, user, payload string, want int, expected []string) {
		t.Helper()
		req := httptest.NewRequest(method, "/users/me/home-genres", strings.NewReader(payload))
		if user != "" {
			req = req.WithContext(context.WithValue(req.Context(), auth.UserIDKey, user))
		}
		w := httptest.NewRecorder()
		if method == http.MethodGet {
			handler.HandleGetHomeGenres(w, req)
		} else {
			handler.HandleSaveHomeGenres(w, req)
		}
		if w.Code != want {
			t.Fatalf("%s: status %d, want %d: %s", method, w.Code, want, w.Body)
		}
		if want == http.StatusOK {
			var body struct{ Genres []string }
			if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || body.Genres == nil || !slices.Equal(body.Genres, expected) {
				t.Fatalf("%s returned %s, want %v", method, w.Body, expected)
			}
		}
	}
	user := f.ownerID.String()
	call("GET", "", "", 401, nil)
	call("PUT", "", "{}", 401, nil)
	call("GET", user, "", 200, []string{})
	genres := []string{"JAZZ", "HOUSE", "DRUM & BASS", "TECHNO"}
	payload := `{"genres":["JAZZ","HOUSE","DRUM & BASS","TECHNO"]}`
	call("PUT", user, payload, 200, genres)
	call("PUT", user, payload, 200, genres)
	call("GET", user, "", 200, genres)
	call("GET", other.ownerID.String(), "", 200, []string{})
	for _, bad := range []string{
		`{}`, `{"genres":[]}`, `{"genres":["POP","POP","TRANCE","INDIE"]}`,
		`{"genres":["HOUSE","HIP-HOP","FESTIVAL","TRANCE"]}`, `{"genres":["HOUSE","TECHNO","POP","JAZZ","INDIE"]}`,
		`{"genres":["JAZZ","HOUSE","DRUM & BASS","TECHNO"],"userId":"another"}`,
	} {
		call("PUT", user, bad, 400, nil)
	}
	call("GET", user, "", 200, genres)
	// The older profile writer can still update unrelated preferences after a save.
	ctx := context.WithValue(context.Background(), auth.UserIDKey, user)
	req := httptest.NewRequest("PUT", "/users/me", strings.NewReader(`{"preferredLanguage":"en","showAttendancePublicly":false}`))
	w := httptest.NewRecorder()
	handler.HandleUpdateMe(w, req.WithContext(ctx))
	if w.Code != 200 {
		t.Fatalf("previous profile writer: %d %s", w.Code, w.Body)
	}
	call("GET", user, "", 200, genres)
	call("PUT", user, `{"genres":["TECHNO","POP","TRANCE","HIP-HOP"]}`, 200, []string{"TECHNO", "POP", "TRANCE", "HIP-HOP"})
	var preserved bool
	if err := pool.QueryRow(ctx, "SELECT preferred_language='en' AND NOT show_attendance_publicly FROM users WHERE id=$1", f.ownerID).Scan(&preserved); err != nil || !preserved {
		t.Fatalf("genre save did not preserve existing profile: %v", err)
	}
}

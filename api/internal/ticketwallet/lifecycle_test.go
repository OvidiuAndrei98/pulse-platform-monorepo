package ticketwallet

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"pulse-api/internal/auth"
)

func TestWalletLifecycle(t *testing.T) {
	dsn := os.Getenv("TICKET_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires local spottr_ticket_test")
	}
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil || config.ConnConfig.Host != "127.0.0.1" || config.ConnConfig.Database != "spottr_ticket_test" {
		t.Fatal("wrong test database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	read := func(sql string, args ...any) string {
		t.Helper()
		var out string
		if err := pool.QueryRow(ctx, sql, args...).Scan(&out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	user := func() string {
		return read(`INSERT INTO users(username,email,password_hash,role,is_active)
 VALUES('qa'||substr(md5(random()::text),1,12),gen_random_uuid()::text||'@example.invalid','test','user',true) RETURNING id::text`)
	}
	first, second := user(), user()
	defer pool.Exec(ctx, "DELETE FROM users WHERE id=ANY($1::uuid[])", []string{first, second})
	event := read(`INSERT INTO events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,google_place_id,status)
 VALUES($1,'After Dark','house','QA','Bucuresti','social',44,26,now()+interval '1 hour',now()+interval '1 day','wallet-qa','published') RETURNING id::text`, first)
	defer pool.Exec(ctx, "DELETE FROM events WHERE id=$1", event)
	tier := read("INSERT INTO ticket_types(event_id,name,price_ron,capacity,tickets_sold,start_sales,end_sales) VALUES($1,'VIP',50,10,1,now(),now()+interval '1 day') RETURNING id::text", event)
	order := read("INSERT INTO orders(user_id,event_id,email,status,total_amount) VALUES($1,$2,'test@example.invalid','completed',50) RETURNING id::text", first, event)
	defer pool.Exec(ctx, "DELETE FROM orders WHERE id=$1", order)
	ticket := read("INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash) VALUES($1,$2,$3,md5(random()::text)||md5(random()::text)) RETURNING id::text", order, tier, first)
	s := &Service{db: pool}
	issue := func(user string, want int) string {
		t.Helper()
		route := chi.NewRouteContext()
		route.URLParams.Add("id", ticket)
		r := httptest.NewRequest("POST", "/?provider=apple", nil).WithContext(context.WithValue(context.WithValue(ctx, auth.UserIDKey, user), chi.RouteCtxKey, route))
		w := httptest.NewRecorder()
		s.Issue(w, r)
		if w.Code != want || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
			t.Fatalf("issue %d want %d", w.Code, want)
		}
		if want != 200 {
			return ""
		}
		var payload struct{ URL string }
		if json.Unmarshal(w.Body.Bytes(), &payload) != nil {
			t.Fatal("invalid link")
		}
		u, err := url.Parse(payload.URL)
		if err != nil {
			t.Fatal("malformed link")
		}
		serial, err := s.apple.downloadSerial(u.Query().Get("token"), time.Now())
		if err != nil {
			t.Fatal(err)
		}
		return serial
	}
	issue(first, 404)
	s.apple, _ = synthetic(t)
	issue(second, 404)
	serial := issue(first, 200)
	if serial != issue(first, 200) {
		t.Fatal("second save issued another right")
	}
	original, err := s.load(ctx, serial)
	if err != nil || !original.Active || original.QR == "" || original.Code == "" {
		t.Fatalf("invalid pass %v", err)
	}
	update := func(method, path string) int {
		route := chi.NewRouteContext()
		route.URLParams.Add("type", s.apple.PassType)
		route.URLParams.Add("device", "synthetic-device")
		if path != "" {
			route.URLParams.Add("serial", path)
		}
		r := httptest.NewRequest(method, "/", strings.NewReader(`{"pushToken":"0000ffff"}`)).WithContext(context.WithValue(ctx, chi.RouteCtxKey, route))
		r.Header.Set("Authorization", "ApplePass "+s.apple.token("update", serial))
		w := httptest.NewRecorder()
		s.AppleService(w, r)
		return w.Code
	}
	if update("POST", serial) != 201 || update("POST", serial) != 200 {
		t.Fatal("registration must be idempotent")
	}
	read("UPDATE events SET start_time=start_time+interval '1 hour' WHERE id=$1 RETURNING id::text", event)
	revised, err := s.load(ctx, serial)
	if err != nil || revised.Start.Sub(original.Start) != time.Hour || update("GET", "") != 200 || read("SELECT count(*)::text FROM ticket_wallet_passes WHERE serial=$1 AND next_attempt IS NOT NULL", serial) != "1" {
		t.Fatal("program change not queued")
	}
	read("UPDATE tickets SET user_id=$2,validation_hash=md5(random()::text)||md5(random()::text) WHERE id=$1 RETURNING id::text", ticket, second)
	issue(first, 404)
	next := issue(second, 200)
	old, err := s.load(ctx, serial)
	if err != nil || old.Active || old.QR != "" || old.Code != "" || next == serial {
		t.Fatal("former holder received new credentials")
	}
	if update("DELETE", serial) != 200 || update("GET", "") != 204 {
		t.Fatal("device not unregistered")
	}
	read("UPDATE orders SET status='refunded' WHERE id=$1 RETURNING id::text", order)
	revoked, err := s.load(ctx, next)
	if err != nil || revoked.Active || revoked.QR != "" {
		t.Fatal("refunded ticket still active")
	}
}

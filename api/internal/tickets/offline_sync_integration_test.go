package tickets

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
)

func TestOfflineSyncAfterExpiryIntegration(t *testing.T) {
	dsn := os.Getenv("TICKET_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires a migrated local spottr_ticket_test database")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ConnConfig.Host != "127.0.0.1" || cfg.ConnConfig.Database != "spottr_ticket_test" {
		t.Fatal("refusing non-isolated test database")
	}
	// A sync must never borrow a second connection while holding its transaction.
	// One connection reproduces the same starvation as a full production pool.
	cfg.MaxConns = 1
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var secondScanner string
	defer func() {
		if secondScanner != "" {
			if _, err := pool.Exec(context.Background(), `DELETE FROM users WHERE id=$1`, secondScanner); err != nil {
				t.Error(err)
			}
		}
	}()
	id := func(query string, args ...any) string {
		t.Helper()
		var value string
		if err := pool.QueryRow(ctx, query, args...).Scan(&value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	suffix := fmt.Sprintf("offline-%d", time.Now().UnixNano())
	owner := id(`INSERT INTO users(username,email,password_hash,role,is_active) VALUES($1,$2,'unused','organizer',TRUE) RETURNING id::text`, suffix, suffix+"@example.invalid")
	defer func() { _, _ = pool.Exec(ctx, `DELETE FROM users WHERE id=$1`, owner) }()
	event := id(`INSERT INTO events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,google_place_id,status)
		VALUES($1,'Offline sync','house','Test','Bucuresti','social',44,26,now()-interval '4 hours',now()-interval '2 hours','offline-test','published') RETURNING id::text`, owner)
	defer func() { _, _ = pool.Exec(ctx, `DELETE FROM events WHERE id=$1`, event) }()
	tier := id(`INSERT INTO ticket_types(event_id,name,price_ron,capacity,tickets_sold,start_sales,end_sales) VALUES($1,'General',50,100,1,now()-interval '1 day',now()-interval '2 hours') RETURNING id::text`, event)
	order := id(`INSERT INTO orders(user_id,event_id,email,status,total_amount) VALUES($1,$2,'offline@example.invalid','completed',50) RETURNING id::text`, owner, event)
	defer func() { _, _ = pool.Exec(ctx, `DELETE FROM orders WHERE id=$1`, order) }()
	hash := strings.Repeat(strings.ReplaceAll(id(`SELECT gen_random_uuid()::text`), "-", ""), 2)
	exec(`INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash) VALUES($1,$2,$3,$4)`, order, tier, owner, hash)
	expires := time.Now().Add(-time.Hour).UTC().Truncate(time.Second)
	// Construct an issued v2 pack, then age the fixture to model a real delayed
	// sync after the lifecycle worker has completed the event.
	exec(`UPDATE events SET end_time=now()+interval '1 hour' WHERE id=$1`, event)
	snapshot := id(`INSERT INTO offline_validation_snapshots(event_id,created_by_user_id,ticket_count,created_at,expires_at,format_version) VALUES($1,$2,1,$3,$4,2) RETURNING id::text`, event, owner, expires.Add(-3*time.Hour), expires)
	exec(`UPDATE events SET end_time=now()-interval '2 hours',status='completed' WHERE id=$1`, event)
	scanID := id(`SELECT gen_random_uuid()::text`)
	scan := OfflineTicketScanPayload{ClientScanID: scanID, ValidationHash: hash, ScannedAt: expires.Add(-time.Hour).Format(time.RFC3339)}
	handler := NewHandler(db.New(pool), pool, "https://example.invalid")
	gateRequest := func(userID string, body []byte) *http.Request {
		r := httptest.NewRequest(http.MethodPost, "/offline-sync", bytes.NewReader(body))
		route := chi.NewRouteContext()
		route.URLParams.Add("id", event)
		requestCtx := context.WithValue(ctx, auth.UserIDKey, userID)
		return r.WithContext(context.WithValue(requestCtx, chi.RouteCtxKey, route))
	}
	t.Run("external checkout cannot enter the gate list or lock transfers for an offline pack", func(t *testing.T) {
		external := id(`INSERT INTO events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,google_place_id,status,external_ticket_url)
		    VALUES($1,'External','House','Test','Test','Test',44,26,now(),now()+interval '1 hour','test','published','https://example.invalid/tickets') RETURNING id::text`, owner)
		defer func() { _, _ = pool.Exec(ctx, `DELETE FROM events WHERE id=$1`, external) }()
		r := gateRequest(owner, nil)
		list := httptest.NewRecorder()
		handler.HandleListValidationEvents(list, r)
		var events []ValidationEventResponse
		if list.Code != 200 || json.Unmarshal(list.Body.Bytes(), &events) != nil || len(events) != 0 {
			t.Error("completed or external event is selectable for validation")
		}
		chi.RouteContext(r.Context()).URLParams.Values[0] = external
		response := httptest.NewRecorder()
		handler.HandleCreateOfflineSnapshot(response, r)
		if response.Code != http.StatusConflict || id(`SELECT ticket_transfers_locked::text FROM events WHERE id=$1`, external) != "false" {
			t.Error("external checkout received or locked an offline pack")
		}
	})
	request := func(scans []OfflineTicketScanPayload) *httptest.ResponseRecorder {
		payload, err := json.Marshal(SyncOfflineTicketScansRequest{SnapshotID: snapshot, DeviceID: "test-device", Scans: scans})
		if err != nil {
			t.Fatal(err)
		}
		w := httptest.NewRecorder()
		handler.HandleSyncOfflineScans(w, gateRequest(owner, payload))
		return w
	}
	for attempt := 0; attempt < 2; attempt++ {
		response := request([]OfflineTicketScanPayload{scan})
		if response.Code != http.StatusOK {
			t.Fatalf("delayed sync/retry: %d %s", response.Code, response.Body.String())
		}
		var result SyncOfflineTicketScansResponse
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		if len(result.Results) != 1 || result.Results[0].Status != "accepted" {
			t.Fatalf("retry must retain accepted result: %#v", result.Results)
		}
	}
	var count int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM offline_ticket_validations WHERE snapshot_id=$1`, snapshot).Scan(&count); err != nil || count != 1 {
		t.Fatalf("idempotency count=%d err=%v", count, err)
	}
	scan.ScannedAt = expires.Format(time.RFC3339)
	if response := request([]OfflineTicketScanPayload{scan}); response.Code != http.StatusBadRequest {
		t.Fatalf("scan at expiry accepted: %d", response.Code)
	}
	scan.ScannedAt = expires.Add(-time.Hour).Format(time.RFC3339)
	if response := request(make([]OfflineTicketScanPayload, 201)); response.Code != http.StatusBadRequest {
		t.Fatalf("oversize batch accepted: %d", response.Code)
	}
	if response := request(nil); response.Code != http.StatusBadRequest {
		t.Fatalf("empty batch accepted: %d", response.Code)
	}

	exec(`UPDATE events SET end_time=now()+interval '1 hour',status='published' WHERE id=$1`, event)
	parallelConfig := cfg.Copy()
	parallelConfig.MaxConns = 15
	parallelPool, err := pgxpool.NewWithConfig(ctx, parallelConfig)
	if err != nil {
		t.Fatal(err)
	}
	defer parallelPool.Close()
	parallelHandler := NewHandler(db.New(parallelPool), parallelPool, "https://example.invalid")
	t.Run("two gates synchronize the same ticket and retain separate results", func(t *testing.T) {
		exec(`UPDATE tickets SET is_validated=false,validated_at=NULL WHERE validation_hash=$1`, hash)
		secondScanner = id(`INSERT INTO users(username,email,password_hash,role,is_active) VALUES($1,$2,'unused','user',TRUE) RETURNING id::text`, suffix+"-gate", suffix+"-gate@example.invalid")
		exec(`INSERT INTO event_validation_staff(event_id,user_id,added_by) VALUES($1,$2,$3)`, event, secondScanner, owner)
		users := [2]string{owner, secondScanner}
		var payloads [2][]byte
		for i, scanner := range users {
			response := httptest.NewRecorder()
			parallelHandler.HandleCreateOfflineSnapshot(response, gateRequest(scanner, nil))
			var pack OfflineValidationSnapshotResponse
			if response.Code != http.StatusOK || json.Unmarshal(response.Body.Bytes(), &pack) != nil || len(pack.Tickets) != 1 || pack.Tickets[0].ValidationHash != hash {
				t.Fatalf("gate %d did not receive the same ticket: %d %s", i+1, response.Code, response.Body.String())
			}
			localScan := OfflineTicketScanPayload{ClientScanID: id(`SELECT gen_random_uuid()::text`), ValidationHash: hash, ScannedAt: pack.GeneratedAt}
			var err error
			payloads[i], err = json.Marshal(SyncOfflineTicketScansRequest{SnapshotID: pack.SnapshotID, DeviceID: fmt.Sprintf("gate-%d", i+1), Scans: []OfflineTicketScanPayload{localScan}})
			if err != nil {
				t.Fatal(err)
			}
		}
		start := make(chan struct{})
		results := make(chan [2]*httptest.ResponseRecorder, len(users))
		for i, scanner := range users {
			go func() {
				<-start
				var attempts [2]*httptest.ResponseRecorder
				for retry := range attempts {
					attempts[retry] = httptest.NewRecorder()
					parallelHandler.HandleSyncOfflineScans(attempts[retry], gateRequest(scanner, payloads[i]))
				}
				results <- attempts
			}()
		}
		close(start)
		counts := make(map[string]int)
		for range users {
			attempts := <-results
			var result SyncOfflineTicketScansResponse
			if attempts[0].Code != http.StatusOK || attempts[1].Code != http.StatusOK || attempts[0].Body.String() != attempts[1].Body.String() || json.Unmarshal(attempts[0].Body.Bytes(), &result) != nil || len(result.Results) != 1 {
				t.Fatalf("gate synchronization or repeat returned inconsistent results: %s / %s", attempts[0].Body, attempts[1].Body)
			}
			counts[result.Results[0].Status]++
		}
		if counts["accepted"] != 1 || counts["already_validated"] != 1 {
			t.Fatalf("unexpected offline gate results: %v", counts)
		}
	})
	t.Run("one winner across 100 concurrent online scans", func(t *testing.T) {
		exec(`UPDATE tickets SET is_validated=false,validated_at=NULL WHERE validation_hash=$1`, hash)
		var eventUUID, ownerUUID pgtype.UUID
		_ = eventUUID.Scan(event)
		_ = ownerUUID.Scan(owner)
		gate, results := make(chan struct{}), make(chan string, 100)
		for range 100 {
			go func() {
				<-gate
				result, code, message := parallelHandler.validateTicketForEvent(ctx, eventUUID, hash, ownerUUID, pgtype.UUID{})
				if code != 200 {
					results <- fmt.Sprintf("%d %s", code, message)
					return
				}
				results <- result.Status
			}()
		}
		close(gate)
		counts := map[string]int{}
		for range 100 {
			counts[<-results]++
		}
		if counts["valid"] != 1 || counts["already_validated"] != 99 {
			t.Fatalf("double consumption or scan failure: %v", counts)
		}
	})
	t.Run("four entries reconcile to three confirmations and one conflict, then an invitation is revoked", func(t *testing.T) {
		exec(`INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash)
		    SELECT $1,$2,$3,md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text) FROM generate_series(1,4)`, order, tier, owner)
		invite := id(`INSERT INTO invitation_tickets(event_id,created_by,label,validation_hash)
		    VALUES($1,$2,'test',md5(gen_random_uuid()::text)||md5(gen_random_uuid()::text)) RETURNING validation_hash`, event, owner)
		w := httptest.NewRecorder()
		handler.HandleCreateOfflineSnapshot(w, gateRequest(owner, nil))
		var pack OfflineValidationSnapshotResponse
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &pack) != nil {
			t.Fatalf("offline preparation failed: %d", w.Code)
		}
		snapshot = pack.SnapshotID
		var scans []OfflineTicketScanPayload
		var revoked OfflineTicketScanPayload
		for _, ticket := range pack.Tickets {
			entry := OfflineTicketScanPayload{ClientScanID: id(`SELECT gen_random_uuid()::text`), ValidationHash: ticket.ValidationHash, ScannedAt: pack.GeneratedAt}
			if ticket.ValidationHash == invite {
				revoked = entry
			} else if ticket.ValidationHash != hash {
				scans = append(scans, entry)
			}
		}
		if len(scans) != 4 || revoked.ClientScanID == "" {
			t.Fatal("incomplete offline pack")
		}
		exec(`UPDATE tickets SET is_validated=true,validated_at=now() WHERE validation_hash=$1`, scans[3].ValidationHash)
		exec(`UPDATE invitation_tickets SET revoked_at=now() WHERE validation_hash=$1`, invite)
		for range 2 {
			var sync SyncOfflineTicketScansResponse
			response := request(scans)
			if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &sync) != nil || len(sync.Results) != 4 {
				t.Fatalf("batch reconciliation failed: %d", response.Code)
			}
			for i, result := range sync.Results {
				if result.ClientScanID != scans[i].ClientScanID || (i < 3 && result.Status != "accepted") || (i == 3 && result.Status != "already_validated") {
					t.Fatal("reconciliation lost or duplicated a confirmation")
				}
			}
			response = request([]OfflineTicketScanPayload{revoked})
			var verdict struct {
				Results []struct{ Status, Reason string }
			}
			if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &verdict) != nil || len(verdict.Results) != 1 ||
				verdict.Results[0].Status != "invalid" || verdict.Results[0].Reason != "revoked" {
				t.Fatalf("revoked invitation must reconcile as an invalid entry with a reason, HTTP %d", response.Code)
			}
		}
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM offline_ticket_validations WHERE snapshot_id=$1`, snapshot).Scan(&count); err != nil || count != 5 {
			t.Fatal("retry duplicated reconciliation rows")
		}
		roster := httptest.NewRecorder()
		handler.HandleSearchValidationTickets(roster, gateRequest(owner, []byte(`{"source":"offline","status":"checked_in","limit":1}`)))
		var page ticketRegistryResponse
		if roster.Code != 200 || json.Unmarshal(roster.Body.Bytes(), &page) != nil || page.MatchedTickets == nil ||
			*page.MatchedTickets < 3 || len(page.Tickets) != 1 || page.Tickets[0].Source != "offline" {
			t.Fatal("confirmed offline admissions missing from registry")
		}
		history, request := httptest.NewRecorder(), gateRequest(owner, nil)
		request.URL.RawQuery = "scope=all&source=offline&kind=ticket"
		handler.HandleListValidationScans(history, request)
		var result ValidationScanHistoryResponse
		if history.Code != 200 || json.Unmarshal(history.Body.Bytes(), &result) != nil || result.TotalScans != int64(*page.MatchedTickets) {
			t.Fatal("registry and scan history disagree on offline confirmations")
		}
		for _, row := range result.Scans {
			if row.Source != "offline" || row.Kind != "ticket" {
				t.Fatal("wrong source on confirmed offline entry")
			}
		}
	})
}

package releasecheck

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/router"
	"pulse-api/internal/tickets"
	"pulse-api/internal/users"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Last migration in 92811e4180ad5422c72eebfcaad27389303431ce, before the
// promotion checkout recovery columns. Keep a populated upgrade path even
// after newer migrations are added.
const previousSchema = "20261115200000"

func TestUpgradePreservesPurchasesAndPreviousClientContracts(t *testing.T) {
	dsn := os.Getenv("SPOTTR_UPGRADE_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires an empty local spottr_upgrade_test database and goose on PATH")
	}
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil || config.ConnConfig.Host != "127.0.0.1" || config.ConnConfig.Database != "spottr_upgrade_test" {
		t.Fatal("refusing non-isolated upgrade database")
	}
	goosePath, err := exec.LookPath("goose")
	if err != nil {
		t.Fatal("goose is required on PATH for the upgrade check")
	}
	migrations, err := filepath.Abs("../database/migrations")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var empty bool
	if err := pool.QueryRow(ctx, `SELECT current_database()='spottr_upgrade_test' AND NOT EXISTS(
		SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r'
	)`).Scan(&empty); err != nil || !empty {
		t.Fatal("upgrade target must be an empty spottr_upgrade_test database")
	}
	applyMigrations := func(args ...string) {
		t.Helper()
		cmd := exec.CommandContext(ctx, goosePath, append([]string{"-dir", migrations}, args...)...)
		cmd.Dir = t.TempDir()
		cmd.Env = append(os.Environ(), "GOOSE_DRIVER=postgres", "GOOSE_DBSTRING="+dsn, "GOOSE_TABLE=goose_db_version")
		if output, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("goose %s: %v\n%s", args[0], err, strings.ReplaceAll(string(output), dsn, "[test database]"))
		}
	}
	applyMigrations("up-to", previousSchema)

	t.Setenv("JWT_SECRET", "spottr-local-upgrade-test-secret-0123456789")
	fixture := seedPreviousSchema(t, ctx, pool)
	queries := db.New(pool)
	login := auth.NewHandler(queries, pool, nil, nil, "https://example.invalid")
	account := users.NewHandler(queries, pool)
	admission := tickets.NewHandler(queries, pool, "https://example.invalid")
	routes := router.SetupRouter(router.HandlersConfig{
		AuthMiddleware:   login.AuthMiddleware,
		Login:            login.Login,
		GetMe:            account.HandleGetMe,
		GetUserTickets:   admission.HandleGetUserTickets,
		GetUserOrders:    admission.HandleGetUserOrders,
		SyncOfflineScans: admission.HandleSyncOfflineScans,
	})
	scanPath := "/api/v1/dashboard/ticket-validation/events/" + fixture.eventID + "/offline-sync"

	// These JSON shapes match AuthProvider.tsx and scanner/offline.ts at the
	// previous client revision above. Keep the wire assertions independent of
	// current API DTOs so a simultaneous DTO change cannot silently update them.
	loginBody := `{"email":"upgrade-owner@example.invalid","password":"upgrade-fixture-password"}`
	loginToken := func() string {
		t.Helper()
		var response struct {
			Token string `json:"token"`
		}
		callPreviousClient(t, routes, http.MethodPost, "/api/v1/auth/login", "", loginBody, &response)
		if response.Token == "" {
			t.Fatal("previous client could not read login token")
		}
		return response.Token
	}
	previousToken := loginToken()
	// An existing order stays on its original pricing model after Express is
	// installed. Extend only the expected snapshot so changes to old values,
	// missing new fields or an unexpected policy assignment still fail.
	const legacyOrderDefaults = `{
		"processing_model": "legacy",
		"commission_basis": null,
		"commission_rate_bps": null,
		"commission_fixed_bani": null,
		"fee_absorbed": null,
		"refund_policy_version": null,
		"buyer_refund_policy": null,
		"policy_accepted_at": null,
		"policy_organizer_id": null,
		"refund_checked_at": null
	}`
	before := fixture.persistedState(t, ctx, pool, legacyOrderDefaults, `{"group_count":0,"offer_terms":null,"unit_amounts_bani":null}`, `{"device_id":null,"gate":null,"gates":null,"schedule_changed_at":null}`)
	applyMigrations("up")
	applyMigrations("up") // Deployment jobs can retry a completed upgrade.
	if after := fixture.persistedState(t, ctx, pool, "{}", "{}", "{}"); !bytes.Equal(before, after) {
		t.Fatal("upgrade changed an existing order, ticket, invoice, campaign or offline pack")
	}
	var hasCreditSource bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS (
		SELECT FROM billing_invoice_credit_sources src JOIN billing_invoices i ON i.id=src.invoice_id
		WHERE i.order_id=$1
	)`, fixture.orderID).Scan(&hasCreditSource); err != nil || hasCreditSource {
		t.Fatal("upgrade must not fabricate credit lines for historical invoices", err)
	}

	for _, token := range []string{previousToken, loginToken()} {
		var profile struct {
			ID          string `json:"id"`
			Username    string `json:"username"`
			Email       string `json:"email"`
			Role        string `json:"role"`
			HasPassword *bool  `json:"hasPassword"`
		}
		callPreviousClient(t, routes, http.MethodGet, "/api/v1/users/me", token, "", &profile)
		if profile.ID != fixture.ownerID || profile.Username != "upgrade-owner" || profile.Email != "upgrade-owner@example.invalid" ||
			profile.Role != "organizer" || profile.HasPassword == nil || !*profile.HasPassword {
			t.Fatalf("previous client could not read profile: %+v", profile)
		}
	}
	var wallet []struct {
		ID      string `json:"id"`
		OrderID string `json:"orderId"`
	}
	callPreviousClient(t, routes, http.MethodGet, "/api/v1/users/me/tickets", previousToken, "", &wallet)
	if len(wallet) != 1 || wallet[0].ID != fixture.ticketID || wallet[0].OrderID != fixture.orderID {
		t.Fatalf("purchased ticket missing after upgrade: %+v", wallet)
	}
	var orders []struct {
		ID            string `json:"id"`
		Status        string `json:"status"`
		InvoiceNumber string `json:"invoiceNumber"`
	}
	callPreviousClient(t, routes, http.MethodGet, "/api/v1/users/me/orders", previousToken, "", &orders)
	if len(orders) != 1 || orders[0].ID != fixture.orderID || orders[0].Status != "completed" || orders[0].InvoiceNumber != "42" {
		t.Fatalf("existing order or invoice missing after upgrade: %+v", orders)
	}

	const scanID = "8bdbed69-2290-4bbf-a8ce-80f8d2fa8f0b"
	scanBody := fmt.Sprintf(`{"snapshotId":%q,"deviceId":"819ec26c-c56d-41bb-9430-e2cfdd2ed706","scans":[{"clientScanId":%q,"validationHash":%q,"scannedAt":%q}]}`,
		fixture.snapshotID, scanID, fixture.hash, fixture.scannedAt.Format(time.RFC3339))
	var firstScan string
	for attempt := range 2 {
		var sync struct {
			Results []struct {
				ClientScanID string `json:"clientScanId"`
				Status       string `json:"status"`
				TicketID     string `json:"ticketId"`
				ValidatedAt  string `json:"validatedAt"`
			} `json:"results"`
		}
		callPreviousClient(t, routes, http.MethodPost, scanPath, previousToken, scanBody, &sync)
		if len(sync.Results) != 1 {
			t.Fatalf("expected one offline result: %+v", sync)
		}
		result := sync.Results[0]
		if result.ClientScanID != scanID || result.Status != "accepted" || result.TicketID != fixture.ticketID || result.ValidatedAt == "" {
			t.Fatalf("previous client could not sync its offline pack: %+v", result)
		}
		if attempt == 0 {
			firstScan = result.ValidatedAt
		} else if result.ValidatedAt != firstScan {
			t.Fatal("retry changed the original admission time")
		}
	}
	var admissions int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM offline_ticket_validations WHERE snapshot_id=$1`, fixture.snapshotID).Scan(&admissions); err != nil || admissions != 1 {
		t.Fatalf("offline retry persisted %d admissions: %v", admissions, err)
	}
}

type previousSchemaFixture struct {
	ownerID, eventID, orderID, ticketID, campaignID, snapshotID, hash string
	scannedAt                                                         time.Time
}

func seedPreviousSchema(t *testing.T, ctx context.Context, pool *pgxpool.Pool) previousSchemaFixture {
	t.Helper()
	insertID := func(query string, args ...any) string {
		t.Helper()
		var id string
		if err := pool.QueryRow(ctx, query, args...).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	insert := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	password, err := auth.HashPassword("upgrade-fixture-password")
	if err != nil {
		t.Fatal(err)
	}
	f := previousSchemaFixture{hash: strings.Repeat("ab", 32), scannedAt: time.Now().UTC().Truncate(time.Second).Add(-time.Minute)}
	f.ownerID = insertID(`INSERT INTO users(username,email,password_hash,role,is_active)
		VALUES('upgrade-owner','upgrade-owner@example.invalid',$1,'organizer',true) RETURNING id::text`, password)
	f.eventID = insertID(`INSERT INTO events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,google_place_id,status)
		VALUES($1,'Existing event','house','Venue','Bucuresti','social',44,26,now()-interval '1 hour',now()+interval '2 days','test-place','published') RETURNING id::text`, f.ownerID)
	tier := insertID(`INSERT INTO ticket_types(event_id,name,price_ron,capacity,tickets_sold,start_sales,end_sales)
		VALUES($1,'General',50,100,1,now()-interval '1 day',now()+interval '1 hour') RETURNING id::text`, f.eventID)
	f.orderID = insertID(`INSERT INTO orders(user_id,event_id,email,status,total_amount,stripe_payment_intent_id,stripe_livemode,completed_at)
		VALUES($1,$2,'upgrade-owner@example.invalid','completed',50,'pi_existing_upgrade_fixture',true,now()-interval '2 hours') RETURNING id::text`, f.ownerID, f.eventID)
	insert(`INSERT INTO order_items(order_id,ticket_type_id,quantity,unit_price_ron) VALUES($1,$2,1,50)`, f.orderID, tier)
	f.ticketID = insertID(`INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash) VALUES($1,$2,$3,$4) RETURNING id::text`, f.orderID, tier, f.ownerID, f.hash)
	insert(`INSERT INTO billing_invoices(order_id,organizer_id,provider,status,external_series,external_number,issued_at)
		VALUES($1,$2,'oblio','issued','TEST','42',now()-interval '2 hours')`, f.orderID, f.ownerID)
	f.campaignID = insertID(`INSERT INTO promotion_campaigns(event_id,organizer_id,plan,placement,status,starts_at,ends_at,amount_bani,stripe_checkout_session_id,stripe_payment_intent_id,paid_at)
		VALUES($1,$2,'one_day','home_banner','active',now()-interval '1 hour',now()+interval '23 hours',5000,'cs_existing_upgrade_fixture','pi_existing_promotion_fixture',now()-interval '2 hours') RETURNING id::text`, f.eventID, f.ownerID)
	insert(`INSERT INTO promotion_invoices(campaign_id,organizer_id,event_id,payment_intent_id,stripe_livemode,provider,
		issuer_account_email,issuer_company_vat_code,issuer_series_name,vat_name,vat_percentage,send_email,send_to_spv,payment_type,
		customer_email,billing_type,billing_name,billing_address,billing_city,billing_country,event_title,plan,placement,starts_at,ends_at,amount_bani,status,external_number)
		SELECT id,organizer_id,event_id,stripe_payment_intent_id,true,'oblio','fiscal@example.invalid','RO1234','TEST','Normal',21,false,false,'Card',
		'upgrade-owner@example.invalid','company','Fixture','Test street','Bucuresti','RO','Existing event',plan,placement,starts_at,ends_at,amount_bani,'issued','43'
		FROM promotion_campaigns WHERE id=$1`, f.campaignID)
	f.snapshotID = insertID(`INSERT INTO offline_validation_snapshots(event_id,created_by_user_id,ticket_count,created_at,expires_at,format_version)
		VALUES($1,$2,1,now()-interval '20 minutes',now()+interval '1 hour',2) RETURNING id::text`, f.eventID, f.ownerID)
	return f
}

func (f previousSchemaFixture) persistedState(t *testing.T, ctx context.Context, pool *pgxpool.Pool, orderDefaults, itemDefaults, packDefaults string) []byte {
	t.Helper()
	var snapshot []byte
	err := pool.QueryRow(ctx, `SELECT jsonb_build_object(
		'order',(SELECT $5::jsonb || to_jsonb(o) FROM orders o WHERE id=$1),
		'items',(SELECT jsonb_agg($6::jsonb || to_jsonb(i) ORDER BY id) FROM order_items i WHERE order_id=$1),
		'ticket',(SELECT to_jsonb(t) FROM tickets t WHERE id=$2),
		'invoice',(SELECT to_jsonb(i) FROM billing_invoices i WHERE order_id=$1),
		'campaign',(SELECT to_jsonb(c)-ARRAY['checkout_request_key','checkout_request_hash','stripe_checkout_request','stripe_checkout_expires_at','stripe_checkout_retry_at'] FROM promotion_campaigns c WHERE id=$3),
		'promotion_invoice',(SELECT to_jsonb(i) FROM promotion_invoices i WHERE campaign_id=$3),
		'pack',(SELECT $7::jsonb || to_jsonb(s) FROM offline_validation_snapshots s WHERE id=$4)
	)`, f.orderID, f.ticketID, f.campaignID, f.snapshotID, orderDefaults, itemDefaults, packDefaults).Scan(&snapshot)
	if err != nil {
		t.Fatal(err)
	}
	return snapshot
}

func callPreviousClient(t *testing.T, routes http.Handler, method, path, token, body string, result any) {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	response := httptest.NewRecorder()
	routes.ServeHTTP(response, req)
	if response.Code != http.StatusOK {
		t.Fatalf("%s %s returned %d: %s", method, path, response.Code, response.Body.String())
	}
	if err := json.Unmarshal(response.Body.Bytes(), result); err != nil {
		t.Fatalf("%s %s returned invalid JSON: %v", method, path, err)
	}
}

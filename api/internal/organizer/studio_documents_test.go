package organizer

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"

	"github.com/jackc/pgx/v5/pgtype"
)

func documentRequest(h *Handler, actor, role, payload string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/dashboard/finance/documents/search", strings.NewReader(payload))
	ctx := context.WithValue(r.Context(), auth.UserIDKey, actor)
	w := httptest.NewRecorder()
	h.HandleSearchStudioDocuments(w, r.WithContext(context.WithValue(ctx, auth.RoleKey, role)))
	return w
}

func TestStudioDocumentGuard(t *testing.T) {
	const actor = "ec26c65c-f9b2-45fb-82b9-56d1fdcc7cea"
	if documentRequest(&Handler{}, "", "", "{}").Code != 401 || documentRequest(&Handler{}, actor, "user", "{}").Code != 403 {
		t.Fatal("document access did not fail closed")
	}
	for _, invalid := range []string{
		`{"organizerId":"other"}`, `{"from":"2026-02-29"}`, `{"from":"2026-12-01","until":"2026-12-01"}`,
		`{"query":"` + strings.Repeat("a", 161) + `"}`, `{"provider":"other"}`, `{"collection":"all"}`,
		`{"cursor":"no"}`, `{"kind":"receipt"}`, `{"state":"processing"}`, `{"eventId":"x"}`, `{"limit":0}`, `{"limit":101}`,
	} {
		if got := documentRequest(&Handler{}, actor, "organizer", invalid); got.Code != 400 || got.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("malformed document search accepted, code %d", got.Code)
		}
	}
}

func TestStudioDocumentIntegration(t *testing.T) {
	ctx := context.Background()
	tx, err := organizerIsolationPool(t).Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	h := NewHandler(db.New(tx))
	insert := func(query string, args ...any) string {
		t.Helper()
		var id string
		if err := tx.QueryRow(ctx, query+" RETURNING id::text", args...).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	run := func(query string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	create := func() (string, string, string, string) {
		owner := insert(`INSERT INTO users(username,email,password_hash,role,is_active)
			VALUES(gen_random_uuid()::text,gen_random_uuid()::text||'@example.invalid','PRIVATE','organizer',true)`)
		event := insert(`INSERT INTO events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,google_place_id,status)
			VALUES($1,'Seară în București','house','Venue','Bucuresti','social',44,26,now(),now()+interval '2 hours','studio','published')`, owner)
		order := insert(`INSERT INTO orders(event_id,email,status,total_amount,customer_ticketing_fee_bani,stripe_amount_refunded_bani)
			VALUES($1,'PRIVATE@example.invalid','refunded',100,125,10125)`, event)
		invoice := insert(`INSERT INTO billing_invoices(order_id,organizer_id,provider,status,external_series,external_number,document_url,created_at,issued_at,error_message)
			VALUES($1,$2,'oblio','issued','MB','0001','https://invoice.invalid/1','2025-03-01','2025-03-02','PRIVATE')`, order, owner)
		run(`INSERT INTO billing_invoice_refunds(billing_invoice_id,order_id,organizer_id,provider,status,external_series,external_number,document_url,created_at,issued_at)
			VALUES($1,$2,$3,'oblio','issued','SP','0042','https://invoice.invalid/42','2025-03-03','2025-03-29 22:00:00+00')`, invoice, order, owner)
		return owner, event, order, invoice
	}
	owner, event, order, original := create()
	other, otherEvent, _, _ := create()
	run(`WITH added AS (
		INSERT INTO orders(event_id,email,status,total_amount)
		SELECT $1,'PRIVATE@example.invalid','completed',50 FROM generate_series(1,105) RETURNING id)
		INSERT INTO billing_invoices(order_id,organizer_id,provider,status,created_at,issued_at,external_series,external_number)
		SELECT id,$2,'smartbill','issued','2026-01-01','2026-01-02','AB',row_number() OVER ()::text FROM added`, event, owner)
	additional := insert(`INSERT INTO orders(event_id,email,status,total_amount,customer_ticketing_fee_bani,platform_fee_bani,platform_fee_status)
		VALUES($1,'PRIVATE@example.invalid','completed',55,31,347,'earned')`, event)
	run(`INSERT INTO billing_invoices(order_id,organizer_id,provider,status,created_at,error_message,document_url)
		VALUES($1,$2,'smartbill','failed','2026-01-04','PRIVATE','javascript:PRIVATE')`, additional, owner)
	run(`INSERT INTO platform_commission_invoices(organizer_id,provider,period_start,period_end,status,transaction_count,total_fee_bani,created_at)
		SELECT $1,'oblio',d,d+interval '1 month','processing',1,351,d+interval '1 month'
		FROM generate_series('2017-01-01'::timestamp,'2026-01-01',interval '1 month') d`, owner)
	run(`INSERT INTO promotion_invoices(campaign_id,organizer_id,event_id,payment_intent_id,stripe_livemode,provider,
		issuer_account_email,issuer_company_vat_code,issuer_series_name,vat_name,vat_percentage,send_email,send_to_spv,payment_type,
		customer_email,billing_type,billing_name,billing_address,billing_city,billing_country,event_title,plan,placement,starts_at,ends_at,amount_bani,status)
		VALUES(gen_random_uuid(),$1,$2,'PRIVATE',true,'oblio','PRIVATE','PRIVATE','PRIVATE','TVA',21,false,false,'card',
		'PRIVATE','company','PRIVATE','PRIVATE','PRIVATE','RO','Seară în București','one_day','feed',now(),now()+interval '1 day',32100,'pending')`, owner, event)
	page := func(actor, payload string, count int64) documentPage {
		t.Helper()
		w := documentRequest(h, actor, "organizer", payload)
		var got documentPage
		if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || json.Unmarshal(w.Body.Bytes(), &got) != nil ||
			got.Items == nil || got.Providers == nil || got.Total != count {
			t.Fatalf("status %d, received count %d, expected %d", w.Code, got.Total, count)
		}
		if strings.Contains(w.Body.String(), "PRIVATE") || strings.Contains(w.Body.String(), "@example.invalid") {
			t.Fatal("search leaked billing details, credentials, unsafe URLs or provider errors")
		}
		return got
	}
	issued := page(owner, `{"collection":"buyer","kind":"credit_note","state":"issued","query":" sP  0042 ","provider":"oblio","from":"2025-03-30","until":"2025-03-31"}`, 1)
	if len(issued.Items) != 1 || issued.UnfilteredTotal != 108 || len(issued.Providers) != 2 {
		t.Fatal("missing full count or disconnected providers")
	}
	credit := issued.Items[0]
	if credit.AmountBani != -10125 || credit.OriginalSeries != "MB" || credit.OriginalNumber != "0001" || credit.Number != "0042" ||
		credit.InvoiceID != original || credit.OrderID != order || credit.CanRetry || credit.OriginalDocumentURL != "https://invoice.invalid/1" ||
		credit.DocumentURL != "https://invoice.invalid/42" || credit.IssuedAt == nil {
		t.Fatal("incorrect credit note or source reference")
	}
	page(owner, `{"collection":"buyer","kind":"credit_note","state":"pending"}`, 0)
	page(owner, `{"query":"SP0042","until":"2025-03-30"}`, 0)
	page(owner, `{"query":"SP42"}`, 0)
	page(owner, `{"query":"SP0042"}`, 1)
	page(owner, `{"query":"`+order+`"}`, 2)
	page(owner, `{"query":"seara in bucuresti","collection":"buyer"}`, 108)
	page(owner, `{"eventId":"`+otherEvent+`"}`, 0)
	if retry := page(owner, `{"state":"needs_review","from":"2026-01-04","until":"2026-01-05"}`, 1); !retry.Items[0].CanRetry {
		t.Fatal("eligible retry missing")
	}
	if count := page(owner, `{"state":"issued","countOnly":true}`, 107); len(count.Items) != 0 || count.NextCursor != "" {
		t.Fatal("count-only response materialized documents")
	}
	seen := map[string]bool{}
	for cursor := ""; ; {
		response := page(owner, `{"collection":"buyer","limit":11,"cursor":"`+cursor+`"}`, 108)
		if len(response.Items) > 11 {
			t.Fatal("limit ignored")
		}
		for _, item := range response.Items {
			if seen[item.ID] {
				t.Fatal("duplicate across cursor pages")
			}
			seen[item.ID] = true
		}
		cursor = response.NextCursor
		if cursor == "" {
			break
		}
	}
	if len(seen) != 108 || !seen[credit.ID] {
		t.Fatal("a document beyond the previous 100-row cap is missing")
	}
	monthly := page(owner, `{"collection":"commission","query":"ianuarie 2017","state":"pending"}`, 1)
	if monthly.Items[0].PeriodStart != "2017-01-01" || monthly.UnfilteredTotal != 109 || monthly.Items[0].AmountBani != 351 {
		t.Fatal("monthly commission query was incomplete")
	}
	promotion := page(owner, `{"collection":"promotion","query":"one_day"}`, 1).Items[0]
	page(owner, `{"query":"`+promotion.CampaignID+`"}`, 1)
	page(owner, "{}", 218)
	foreign := page(other, `{"query":"SP0042"}`, 1)
	if foreign.Items[0].ID == credit.ID || foreign.Items[0].EventID != otherEvent || foreign.UnfilteredTotal != 2 || len(foreign.Providers) != 1 {
		t.Fatal("another organizer received private records or counts")
	}
	var actor pgtype.UUID
	_ = actor.Scan(owner)
	stats, err := h.Queries.ListOrganizerFinanceEvents(ctx, actor)
	if err != nil || len(stats) != 1 || stats[0].GrossRevenueRon != 5305 || stats[0].GrossCollectedBani != 540656 ||
		stats[0].RefundedBani != 10125 || !stats[0].RefundsKnown || stats[0].PlatformFeeBani != 347 {
		t.Fatalf("financial amounts mismatch, query error %v", err)
	}
	run(`UPDATE orders SET stripe_amount_refunded_bani=0 WHERE id=$1`, order)
	if stats, err := h.Queries.ListOrganizerFinanceEvents(ctx, actor); err != nil || stats[0].RefundsKnown {
		t.Fatal("missing historical refund treated as zero")
	}
	run(`UPDATE users SET is_active=false WHERE id=$1`, owner)
	if documentRequest(h, owner, "organizer", "{}").Code != 403 {
		t.Fatal("inactive organizer still sees documents")
	}
}

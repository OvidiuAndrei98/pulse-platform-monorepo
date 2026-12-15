package organizer

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
)

func paymentRequest(h *Handler, actor, role, payload string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/dashboard/finance/payments/search", strings.NewReader(payload))
	ctx := context.WithValue(r.Context(), auth.UserIDKey, actor)
	w := httptest.NewRecorder()
	h.HandleSearchStudioPayments(w, r.WithContext(context.WithValue(ctx, auth.RoleKey, role)))
	return w
}

func TestStudioPaymentGuard(t *testing.T) {
	const actor = "ec26c65c-f9b2-45fb-82b9-56d1fdcc7cea"
	if paymentRequest(&Handler{}, "", "", "{}").Code != 401 || paymentRequest(&Handler{}, actor, "user", "{}").Code != 403 {
		t.Fatal("missing guard")
	}
	for _, body := range []string{`{"orderView":true}`, `{"access":"full"}`, `{"state":"booked"}`, `{"ticketTypeId":"bad"}`, `{"orderView":true,"eventId":"00000000-0000-4000-8000-000000000001","access":"bad"}`, `{"limit":0}`, `{"limit":51}`, `{"eventId":"bad"}`, `{"query":"` + strings.Repeat("x", 161) + `"}`, `{"state":"other"}`, `{"cursor":"bad"}`, `{"from":"2026-02-31"}`, `{"from":"2026-12-01","until":"2026-12-01"}`} {
		if w := paymentRequest(&Handler{}, actor, "organizer", body); w.Code != 400 || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("guard: %d", w.Code)
		}
	}
}

func TestStudioPaymentPages(t *testing.T) {
	ctx := context.Background()
	tx, err := organizerIsolationPool(t).Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	h := NewHandler(db.New(tx))
	insert := func(sql string, args ...any) string {
		t.Helper()
		var id string
		if e := tx.QueryRow(ctx, sql+" RETURNING id::text", args...).Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	setup := func() (string, string) {
		user := insert(`INSERT INTO users(username,email,password_hash,role,is_active)
   VALUES(gen_random_uuid()::text,gen_random_uuid()::text||'@example.invalid','PRIVATE','organizer',true)`)
		event := insert(`INSERT INTO events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,google_place_id,status)
   VALUES($1,'Seară în oraș','house','Venue','Bucuresti','social',44,26,now(),now()+interval '2 hours','studio','published')`, user)
		return user, event
	}
	actor, event := setup()
	_, foreign := setup()
	add := func(id string, price int, flag bool) string {
		return insert(`INSERT INTO orders(event_id,email,status,total_amount,stripe_refund_needs_attention,created_at,stripe_refund_updated_at)
  VALUES($1,'fixture@example.invalid','completed',$2,$3,'2026-11-30 22:00:00+00','2026-12-03 14:50:00+00')`, id, price, flag)
	}
	add(foreign, 100, true)
	add(event, 0, false)
	attention := add(event, 12, true)
	normal := add(event, 44, false)
	read := func(body string) paymentPage {
		t.Helper()
		start := time.Now()
		w := paymentRequest(h, actor, "organizer", body)
		var page paymentPage
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil {
			t.Fatalf("payments %d %s", w.Code, w.Body.String())
		}
		t.Logf("page size %d, %d bytes, %s", len(page.Items), w.Body.Len(), time.Since(start))
		return page
	}
	first := read(`{"query":"seara in oras","from":"2026-12-01","until":"2026-12-02","limit":1}`)
	if len(first.Items) != 1 || *first.Total != 2 || first.NextCursor == "" {
		t.Fatal("unscoped or missing page")
	}
	second := read(fmt.Sprintf(`{"limit":1,"cursor":%q}`, first.NextCursor))
	if len(second.Items) != 1 || second.NextCursor != "" || second.Total != nil || string(first.Items[0]) == string(second.Items[0]) {
		t.Fatal("timestamp tie pagination")
	}
	for _, q := range []string{normal, strings.ToUpper(normal[:8]), "#" + normal[:8]} {
		p := read(fmt.Sprintf(`{"query":%q}`, q))
		if len(p.Items) != 1 || strings.Contains(string(p.Items[0]), "buyerEmail") {
			t.Fatal("order lookup or privacy")
		}
	}
	p := read(`{"state":"attention","from":"2026-12-03"}`)
	if len(p.Items) != 1 || !strings.Contains(string(p.Items[0]), attention) || !strings.Contains(string(p.Items[0]), "buyerEmail") {
		t.Fatal("review filter")
	}
	if *read(fmt.Sprintf(`{"eventId":%q,"countOnly":true}`, foreign)).Total != 0 {
		t.Fatal("foreign event visible")
	}
	if os.Getenv("SPOTTR_LARGE_LEDGER_TEST") == "1" {
		_, err = tx.Exec(ctx, `INSERT INTO orders(event_id,email,status,total_amount,created_at)
  SELECT $1,'fixture@example.invalid','completed',50,timestamptz '2026-11-20 22:00:00+00' - i * interval '1 second'
  FROM generate_series(1,99998) i`, event)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = tx.Exec(ctx, "ANALYZE orders"); err != nil {
			t.Fatal(err)
		}
		top := read("{}")
		if *top.Total != 100000 || len(top.Items) != 25 || top.NextCursor == "" {
			t.Fatal("unbounded payments")
		}
		more := read(fmt.Sprintf(`{"cursor":%q}`, top.NextCursor))
		if len(more.Items) != 25 || more.NextCursor == "" {
			t.Fatal("missing next page")
		}
		at := time.Date(2026, 11, 20, 22, 0, 0, 0, time.UTC).Add(-99973 * time.Second)
		raw, err := json.Marshal(paymentCursor{At: at, ID: "00000000-0000-0000-0000-000000000000"})
		if err != nil {
			t.Fatal(err)
		}
		last := read(fmt.Sprintf(`{"cursor":%q}`, base64.RawURLEncoding.EncodeToString(raw)))
		if len(last.Items) != 25 || last.NextCursor != "" || last.Total != nil {
			t.Fatal("unexpected final page")
		}
		if *read(`{"state":"attention","countOnly":true}`).Total != 1 {
			t.Fatal("incorrect preview")
		}
	}

	// A date-change request is visible before a Stripe operation exists. The
	// same eligibility rules as the refund queue must apply after a check-in.
	insert(`UPDATE orders SET completed_at=created_at, processing_model='express_v1',
  stripe_connected_account_id='acct_test', stripe_charge_type='direct', stripe_payment_intent_id=gen_random_uuid()::text,
  refund_policy_version='2026-12-14', policy_accepted_at=created_at, policy_organizer_id=$2 WHERE id=$1`, normal, actor)
	kind := insert(`INSERT INTO ticket_types(event_id,name,price_ron,capacity,start_sales,end_sales)
  VALUES($1,'General',44,5,now()-interval '1 day',now())`, event)
	ticket := insert(`INSERT INTO tickets(order_id,ticket_type_id,validation_hash) VALUES($1,$2,gen_random_uuid()::text)`, normal, kind)
	insert(`UPDATE orders SET billing_name='Ștefan Test',customer_ticketing_fee_bani=200 WHERE id=$1`, normal)
	insert(`INSERT INTO order_items(order_id,ticket_type_id,quantity,unit_price_ron) VALUES($1,$2,1,44)`, normal, kind)
	orders := func(id, filters string) paymentPage {
		return read(fmt.Sprintf(`{"orderView":true,"eventId":%q%s}`, id, filters))
	}
	if *orders(foreign, "").Total != 0 || *orders(event, "").Total != 3 {
		t.Fatal("event isolation or missing free booking")
	}
	if *orders(event, `,"state":"booked"`).Total != 1 || *orders(event, `,"state":"paid"`).Total != 1 {
		t.Fatal("free reservations must be separate from paid orders")
	}
	filter := fmt.Sprintf(`,"query":"stefan","ticketTypeId":%q`, kind)
	page := orders(event, filter+`,"access":"unused"`)
	if len(page.Items) != 1 || *orders(event, filter+`,"access":"full"`).Total != 0 {
		t.Fatal("wrong name, type or access filter")
	}
	var order struct {
		BuyerName                          string
		TicketValueBani, CustomerTotalBani int
		Lines                              []struct {
			Name        string
			Validations []bool
		}
	}
	if json.Unmarshal(page.Items[0], &order) != nil || order.BuyerName != "Ștefan Test" || order.TicketValueBani != 4400 || order.CustomerTotalBani != 4600 ||
		len(order.Lines) != 1 || order.Lines[0].Name != "General" || len(order.Lines[0].Validations) != 1 || order.Lines[0].Validations[0] {
		t.Fatal("incorrect order details")
	}
	finance := read(fmt.Sprintf(`{"query":%q}`, normal))
	if strings.Contains(string(finance.Items[0]), "buyerName") || strings.Contains(string(finance.Items[0]), "lines") {
		t.Fatal("order details leaked into finance")
	}
	if _, err := tx.Exec(ctx, `INSERT INTO order_reschedules(order_id,original_start_time,changed_at,requested_at)
  VALUES($1,'2026-12-10','2026-12-04','2026-12-05')`, normal); err != nil {
		t.Fatal(err)
	}
	query := fmt.Sprintf(`{"state":"attention","query":%q,"from":"2026-12-05"}`, normal)
	request := read(query)
	if len(request.Items) != 1 || *request.Total != 1 || !strings.Contains(string(request.Items[0]), `"requested"`) {
		t.Fatal("missing reschedule request")
	}
	insert(`UPDATE tickets SET is_validated=true WHERE id=$1`, ticket)
	if *orders(event, filter+`,"access":"full"`).Total != 1 {
		t.Fatal("missing admission")
	}
	if *read(query).Total != 0 {
		t.Fatal("ineligible reschedule request after admission")
	}
}

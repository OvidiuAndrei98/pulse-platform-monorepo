package payments

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"net/http"
	"net/http/httptest"
	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/invoicing"
	"strings"
	"testing"
)

func TestExpressSettlementFlow(t *testing.T) {
	for _, scenario := range []string{"studio", "external", "cancel", "retry", "race"} {
		t.Run(scenario, func(t *testing.T) {
			pool := paymentSecurityTestPool(t)
			f := seedFreeBookingFixture(t, pool)
			ctx := context.Background()
			q := db.New(pool)
			h := &CheckoutHandler{db: pool, queries: q, expectedLiveModeKnown: true}
			total := int64(10700)
			request := testQuote(t, h, ctx, f, &total, 700)
			o, _, _, _, _, _, err := h.reserveOrder(request, f.eventID, f.buyerID, f.buyerEmail, nil, map[string]int32{f.paidTicketID.String(): 2}, 2, "", BillingDetailsRequest{Type: "individual", Country: "RO"})
			if err != nil {
				t.Fatal(err)
			}
			id := o.ID.String()
			account := o.StripeConnectedAccountID.String
			exec := func(sql string, args ...any) {
				if _, e := pool.Exec(ctx, sql, args...); e != nil {
					t.Fatal(e)
				}
			}
			exec(`UPDATE orders SET status='completed',stripe_payment_intent_id=$2,stripe_charge_id=$3,stripe_livemode=false WHERE id=$1`, o.ID, "pi_"+id, "ch_"+id)
			exec(`INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash) SELECT $1,$2,$3,$4::text||n FROM generate_series(1,2) n`, o.ID, f.paidTicketID, f.buyerID, id)
			h.invoicing = invoicing.NewService(q, pool, "")
			exec(`WITH promo AS (INSERT INTO promo_codes(event_id,code,discount_percent,redemptions_count) VALUES($1,'REFUND',20,2) RETURNING id)
 UPDATE orders SET promo_code_id=promo.id,automatic_invoice_refund_enabled=true FROM promo WHERE orders.id=$2`, f.eventID, o.ID)
			exec(`INSERT INTO billing_invoices(order_id,organizer_id,provider,status,external_series,external_number) VALUES($1,$2,'oblio','issued','FIXTURE','1')`, o.ID, f.ownerID)
			t.Cleanup(func() {
				for _, table := range []string{"billing_invoice_refunds", "billing_invoices", "refund_decisions", "refund_ledger", "stripe_refund_observations", "order_refund_operations", "tickets", "order_items"} {
					_, _ = pool.Exec(ctx, "DELETE FROM "+table+" WHERE order_id=$1", o.ID)
				}
			})
			var refunds []map[string]any
			var feeReturned, submitted, adjusted, links int
			var lastKey string
			add := func(amount int, status string) {
				refunds = append(refunds, map[string]any{"id": fmt.Sprintf("re_%s_%d", id, len(refunds)), "charge": "ch_" + id, "amount": amount, "currency": "ron", "status": status})
			}
			useNativeStripeMock(t, h, func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				path := r.URL.Path
				if strings.HasSuffix(path, "/login_links") {
					links++
					fmt.Fprintf(w, `{"url":"https://connect.stripe.com/express/test/%d"}`, links)
					return
				}
				if mockExpressAccount(w, r) {
					return
				}
				platform := strings.HasPrefix(path, "/v1/application_fees/")
				if acct := r.Header.Get("Stripe-Account"); platform && acct != "" || !platform && acct != account {
					t.Errorf("wrong scope for %s", path)
				}
				switch path {
				case "/v1/charges/ch_" + id:
					sum := 0
					for _, r := range refunds {
						if r["status"] == "succeeded" {
							sum += r["amount"].(int)
						}
					}
					fmt.Fprintf(w, `{"id":"ch_%s","paid":true,"captured":true,"payment_intent":"pi_%s","application_fee":"fee_test","amount":10700,"currency":"ron","amount_refunded":%d}`, id, id, sum)
				case "/v1/refunds":
					if r.Method == "POST" {
						submitted++
						key := r.Header.Get("Idempotency-Key")
						if key == "" || key == lastKey || r.FormValue("charge") != "ch_"+id || r.FormValue("reverse_transfer") != "" || r.FormValue("refund_application_fee") != "false" {
							t.Error("wrong customer refund")
						}
						lastKey = key
						want := 10700
						if scenario == "cancel" {
							want = 6700
						}
						if r.FormValue("amount") != fmt.Sprint(want) {
							t.Error("wrong debit")
						}
						add(want, "pending")
						_ = json.NewEncoder(w).Encode(refunds[len(refunds)-1])
						return
					}
					_ = json.NewEncoder(w).Encode(map[string]any{"object": "list", "data": refunds})
				case "/v1/application_fees/fee_test":
					fmt.Fprintf(w, `{"id":"fee_test","amount":700,"amount_refunded":%d,"currency":"ron","account":%q,"charge":"ch_%s"}`, feeReturned, account, id)
				case "/v1/application_fees/fee_test/refunds":
					adjusted++
					want := 439 - feeReturned
					if feeReturned == 439 {
						want = 261
					}
					if r.FormValue("amount") != fmt.Sprint(want) || r.Header.Get("Idempotency-Key") == "" {
						t.Error("incorrect adjustment")
					}
					feeReturned += want
					if scenario == "studio" && adjusted == 1 {
						http.Error(w, "{}", 500)
						return
					}
					fmt.Fprintf(w, `{"id":"fr_test","amount":%d}`, want)
				default:
					t.Errorf("unexpected endpoint %s", path)
					http.NotFound(w, r)
				}
			})
			call := func(admin bool, role string, user pgtype.UUID, body string, want int) refundQuote {
				method := "GET"
				if body != "" {
					method = "POST"
				}
				r := httptest.NewRequest(method, "/", strings.NewReader(body))
				route := chi.NewRouteContext()
				route.URLParams.Add("id", id)
				c := context.WithValue(ctx, chi.RouteCtxKey, route)
				c = context.WithValue(c, auth.UserIDKey, user.String())
				c = context.WithValue(c, auth.RoleKey, role)
				w := httptest.NewRecorder()
				if role == "login" {
					handler := &ConnectHandler{queries: q, client: h.client, modeKnown: true}
					handler.HandleCreateDashboardLoginLink(w, r.WithContext(context.WithValue(c, auth.RoleKey, "organizer")))
					if w.Code != 200 || !strings.Contains(w.Header().Get("Cache-Control"), "no-store") {
						t.Fatalf("login %d", w.Code)
					}
					return refundQuote{}
				}
				h.refundAction(w, r.WithContext(c), admin)
				if w.Code != want {
					t.Fatalf("want %d got %d: %s", want, w.Code, w.Body.String())
				}
				var a refundQuote
				if want == 200 {
					if err := json.Unmarshal(w.Body.Bytes(), &a); err != nil {
						t.Fatal(err)
					}
				}
				return a
			}
			sync := func() {
				if err := h.syncExpressRefund(ctx, o.ID, false); err != nil {
					t.Fatal(err)
				}
			}
			process := func(expectErr bool) {
				exec(`UPDATE order_refund_operations SET next_attempt_at=now() WHERE order_id=$1`, o.ID)
				jobs, err := q.ClaimOrderRefundOperations(ctx, db.ClaimOrderRefundOperationsParams{BatchSize: 100, IsLive: false})
				if err != nil {
					t.Fatal(err)
				}
				for _, job := range jobs {
					if job.OrderID == o.ID {
						if e := h.processRefundOperation(ctx, job.ID); (e != nil) != expectErr {
							t.Fatalf("worker error %v", e)
						}
						return
					}
				}
				t.Fatal("job not claimed")
			}
			studio := func() {
				preview := call(false, "organizer", f.ownerID, "", 200)
				if !preview.Eligible || preview.Cost != nil || preview.Tickets != 2 {
					t.Fatalf("invalid preview %+v", preview)
				}
				body := fmt.Sprintf(`{"revision":%q,"reason":"requested","confirmed":true}`, preview.Revision)
				call(false, "organizer", f.ownerID, body, 200)
				call(false, "organizer", f.ownerID, body, 409)
				if scenario == "studio" {
					original, e := q.GetOrderRefundOperation(ctx, o.ID)
					if e != nil {
						t.Fatal(e)
					}
					exec(`UPDATE order_refund_operations SET status='needs_review',attempt_count=10,requested_bani=10700 WHERE order_id=$1`, o.ID)
					resume := call(false, "organizer", f.ownerID, "", 200)
					if !resume.Resume || !resume.Eligible {
						t.Fatal("resume unavailable")
					}
					call(false, "organizer", f.ownerID, fmt.Sprintf(`{"revision":%q,"reason":"resume attempt","confirmed":true}`, resume.Revision), 200)
					current, e := q.GetOrderRefundOperation(ctx, o.ID)
					if e != nil || current.DecisionRevision != original.DecisionRevision || current.ID != original.ID {
						t.Fatal("resume changed Stripe key", e)
					}
				}
				if scenario == "race" {
					// Express accepts the full debit after confirmation but before the worker.
					add(10700, "pending")
				}
				process(false)
			}
			switch scenario {
			case "studio", "retry", "race":
				call(false, "login", f.ownerID, "", 200)
				call(false, "login", f.ownerID, "", 200)
				if links != 2 {
					t.Fatal("cached login link")
				}
				call(false, "scanner", f.ownerID, "", 403)
				call(false, "organizer", f.buyerID, "", 404)
				call(true, "organizer", f.ownerID, "", 403)
				studio()
				if scenario == "retry" {
					refunds[0]["status"] = "failed"
					sync()
					if _, err = q.GetTicketByHash(ctx, id+"1"); err != nil {
						t.Fatal("failed hold", err)
					}
					studio()
				}
			case "external", "cancel":
				add(4000, "succeeded")
				sync()
				part, e := q.GetOrderForUpdate(ctx, o.ID)
				if e != nil || part.Status != "completed" || part.StripeAmountRefundedBani != 4000 || !part.StripeRefundNeedsAttention {
					t.Fatal("partial", e)
				}
				if scenario == "cancel" {
					var request pgtype.UUID
					if err = pool.QueryRow(ctx, `INSERT INTO event_cancellation_requests(event_id,organizer_id,previous_event_status,reason,status) VALUES($1,$2,'published','test','pending') RETURNING id`, f.eventID, f.ownerID).Scan(&request); err != nil {
						t.Fatal(err)
					}
					if _, err = q.ApproveEventCancellation(ctx, db.ApproveEventCancellationParams{ID: request, ReviewedBy: f.ownerID, FeePolicy: pgtype.Text{String: "refund", Valid: true}}); err != nil {
						t.Fatal(err)
					}
					process(false)
				} else {
					feeReturned = 100
					add(6700, "pending")
				}
			}
			sync()
			pending, e := q.GetOrderForUpdate(ctx, o.ID)
			if e != nil || pending.StripeRefundStatus != "pending" || adjusted != 0 {
				t.Fatal("pending funds", e)
			}
			refunds[len(refunds)-1]["status"] = "succeeded"
			sync()
			sync()
			if _, err = q.GetTicketByHash(ctx, id+"1"); err == nil {
				t.Fatal("ticket still valid")
			}
			if available, e := q.ListOfflineValidationTickets(ctx, f.eventID); e != nil || len(available) != 0 {
				t.Fatal("offline access", e)
			}
			if wallet, e := q.GetUserTickets(ctx, f.buyerID); e != nil || len(wallet) != 0 {
				t.Fatal("wallet access", e)
			}
			var sold int
			if err = pool.QueryRow(ctx, "SELECT tickets_sold FROM ticket_types WHERE id=$1", f.paidTicketID).Scan(&sold); err != nil || sold != 0 {
				t.Fatal("inventory", sold, err)
			}
			decide := func(who string) {
				a := call(true, "admin", f.secondBuyerID, "", 200)
				if !a.Eligible || a.CustomerReturned != 10700 {
					t.Fatal("decision unavailable")
				}
				call(true, "admin", f.secondBuyerID, fmt.Sprintf(`{"revision":%q,"reason":"verified","confirmed":true,"costBani":261,"responsibility":%q,"evidence":%q}`, a.Revision, who, "line-"+id), 200)
			}
			decide("organizer")
			process(scenario == "studio")
			sync()
			sync()
			op, e := q.GetOrderRefundOperation(ctx, o.ID)
			if e != nil || op.Status != "succeeded" || feeReturned != 439 || adjusted != 1 {
				t.Fatal("settlement", op.Status, feeReturned, adjusted, e)
			}
			decide("spottr")
			process(false)
			sync()
			if feeReturned != 700 || adjusted != 2 || submitted != map[string]int{"race": 0, "external": 0, "studio": 1, "cancel": 1, "retry": 2}[scenario] {
				t.Fatal("duplicate or missing movements")
			}
			var uses, corrections int
			if err = pool.QueryRow(ctx, `SELECT p.redemptions_count,(SELECT count(*) FROM billing_invoice_refunds WHERE order_id=o.id) FROM orders o JOIN promo_codes p ON p.id=o.promo_code_id WHERE o.id=$1`, o.ID).Scan(&uses, &corrections); err != nil || uses != 1 || corrections != 1 {
				t.Fatal("promo or correction duplicated", err, uses, corrections)
			}
			redacted := call(false, "organizer", f.ownerID, "", 200)
			if redacted.Cost != nil || strings.Contains(strings.Join(redacted.History, " "), "verified") {
				t.Error("private decision leaked")
			}
			if scenario == "external" {
				refunds[1]["status"] = "failed"
				sync()
				sync()
				late, e := q.GetOrderForUpdate(ctx, o.ID)
				if e != nil || late.StripeAmountRefundedBani != 4000 || !late.StripeRefundNeedsAttention || late.Status != "refunded" || adjusted != 2 || submitted != 0 {
					t.Fatal("late reversal", e)
				}
				var failures int
				if err = pool.QueryRow(ctx, `SELECT count(*) FROM refund_ledger WHERE order_id=$1 AND state='failed'`, o.ID).Scan(&failures); err != nil || failures != 1 {
					t.Fatal("duplicate or missing reversal", err)
				}
			}
		})
	}
}

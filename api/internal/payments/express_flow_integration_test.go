package payments

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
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
	for _, scenario := range []string{"studio", "external", "externalIntact", "externalReview", "externalDisputed", "cancel", "retry", "race", "buyer", "buyerRace", "buyerCancel", "buyerPendingCancel", "technical", "technicalRecovery", "absorbed", "buyerLostResponse", "buyerExternalFull", "rescheduled", "movedAfterFailure", "laterSale", "sameDay"} {
		t.Run(scenario, func(t *testing.T) {
			pool := paymentSecurityTestPool(t)
			f := seedFreeBookingFixture(t, pool)
			ctx := context.Background()
			q := db.New(pool)
			h := &CheckoutHandler{db: pool, queries: q, expectedLiveModeKnown: true}
			total := int64(10700)
			if scenario == "absorbed" {
				if _, err := pool.Exec(ctx, `UPDATE events SET organizer_absorbs_service_fee=true WHERE id=$1`, f.eventID); err != nil {
					t.Fatal(err)
				}
				total = 10000
			}
			request := testQuote(t, h, ctx, f, &total, 700)
			buyer := strings.HasPrefix(scenario, "buyer") || scenario == "sameDay" || scenario == "laterSale"
			technical := strings.HasPrefix(scenario, "technical")
			if buyer || technical || scenario == "absorbed" || (scenario == "rescheduled" || scenario == "movedAfterFailure") {
				sale := request.Value(verifiedSaleKey{}).(verifiedSale)
				sale.buyerPolicy = buyerPolicyVersion
				request = context.WithValue(request, verifiedSaleKey{}, sale)
			}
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
			exec(`UPDATE orders SET status='completed',completed_at=now(),stripe_payment_intent_id=$2,stripe_charge_id=$3,stripe_livemode=false WHERE id=$1`, o.ID, "pi_"+id, "ch_"+id)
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
			var retryKey string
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
					fmt.Fprintf(w, `{"id":"ch_%s","paid":true,"captured":true,"payment_intent":"pi_%s","application_fee":"fee_test","amount":%d,"currency":"ron","amount_refunded":%d,"disputed":%t}`, id, id, total, sum, scenario == "externalDisputed")
				case "/v1/refunds":
					if r.Method == "POST" {
						submitted++
						key := r.Header.Get("Idempotency-Key")
						if scenario == "buyerCancel" && submitted == 2 {
							if retryKey == "" {
								retryKey = key
								submitted--
								http.Error(w, `{"error":{"message":"temporary test failure"}}`, 400)
								return
							}
							if key != retryKey {
								t.Error("cancellation retry changed Stripe key")
							}
						}
						if key == "" || key == lastKey || r.FormValue("charge") != "ch_"+id || r.FormValue("reverse_transfer") != "" || r.FormValue("refund_application_fee") != "false" {
							t.Error("wrong customer refund")
						}
						lastKey = key
						want := int(total)
						if scenario == "cancel" {
							want = 6700
						} else if scenario == "movedAfterFailure" && submitted == 1 {
							want = 10000
						} else if buyer {
							want = 10000
							if submitted == 2 {
								want = 700
							}
						}
						if r.FormValue("amount") != fmt.Sprint(want) {
							t.Error("wrong debit")
						}
						add(want, "pending")
						if buyer {
							refunds[len(refunds)-1]["metadata"] = map[string]string{"spottr_refund_operation_id": r.FormValue("metadata[spottr_refund_operation_id]"), "spottr_refund_revision": r.FormValue("metadata[spottr_refund_revision]")}
						}
						_ = json.NewEncoder(w).Encode(refunds[len(refunds)-1])
						return
					}
					_ = json.NewEncoder(w).Encode(map[string]any{"object": "list", "data": refunds})
				case "/v1/application_fees/fee_test":
					fmt.Fprintf(w, `{"id":"fee_test","amount":700,"amount_refunded":%d,"currency":"ron","account":%q,"charge":"ch_%s"}`, feeReturned, account, id)
				case "/v1/application_fees/fee_test/refunds":
					adjusted++
					if !technical || feeReturned != 0 || r.FormValue("amount") != "700" || r.Header.Get("Idempotency-Key") == "" {
						t.Error("unexpected fee movement")
					}
					want := 700
					feeReturned += want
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
				if scenario == "rescheduled" || scenario == "movedAfterFailure" {
					if preview.Kind != "rescheduled" || preview.Refund != 10700 || preview.Target == nil || *preview.Target != 0 || preview.OriginalStartTime == preview.CurrentStartTime {
						t.Fatal("wrong reschedule quote", preview)
					}
					call(false, "organizer", f.ownerID, body, 409)
					body = fmt.Sprintf(`{"revision":%q,"reason":"requested","confirmed":true,"expectedRefundBani":10700}`, preview.Revision)
				}
				if buyer {
					if preview.Kind != "buyer" || preview.Refund != 10000 || preview.Target == nil || *preview.Target != 0 {
						t.Fatal("wrong buyer quote")
					}
					call(false, "organizer", f.ownerID, body, 409)
					call(false, "organizer", f.ownerID, fmt.Sprintf(`{"revision":%q,"reason":"requested","confirmed":true,"expectedRefundBani":10700}`, preview.Revision), 409)
					body = fmt.Sprintf(`{"revision":%q,"reason":"requested","confirmed":true,"expectedRefundBani":10000}`, preview.Revision)
				}
				if ownerView := call(false, "admin", f.ownerID, "", 200); ownerView.Eligible || ownerView.Resume || ownerView.PaymentReference != "" {
					t.Fatal("admin in Studio must only see a read-only organizer view")
				}
				call(false, "admin", f.buyerID, "", 404)
				call(false, "admin", f.ownerID, body, 403)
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
				if scenario == "buyerRace" {
					add(10000, "succeeded")
				}
				process(false)
			}
			cancelEvent := func() {
				var request pgtype.UUID
				if err = pool.QueryRow(ctx, `INSERT INTO event_cancellation_requests(event_id,organizer_id,previous_event_status,reason,status) VALUES($1,$2,'published','test','pending') RETURNING id`, f.eventID, f.ownerID).Scan(&request); err != nil {
					t.Fatal(err)
				}
				if _, err = q.ApproveEventCancellation(ctx, db.ApproveEventCancellationParams{ID: request, ReviewedBy: f.ownerID, FeePolicy: pgtype.Text{String: "refund", Valid: true}}); err != nil {
					t.Fatal(err)
				}
			}
			switch scenario {
			case "rescheduled", "movedAfterFailure", "laterSale", "sameDay":
				before := call(false, "organizer", f.ownerID, "", 200)
				if before.Kind != "buyer" {
					t.Fatal("ordinary buyer return expected")
				}
				if scenario == "movedAfterFailure" {
					call(false, "organizer", f.ownerID, fmt.Sprintf(`{"revision":%q,"reason":"requested","confirmed":true,"expectedRefundBani":10000}`, before.Revision), 200)
					process(false)
					refunds[0]["status"] = "failed"
					sync()
				}
				if scenario == "laterSale" {
					// The reservation already existed when the date was changed.
					exec(`UPDATE orders SET status='pending',completed_at=NULL WHERE id=$1`, o.ID)
				}
				if scenario == "sameDay" {
					exec(`UPDATE events SET start_time=CASE WHEN extract(hour from start_time AT TIME ZONE 'Europe/Bucharest')<12
						THEN start_time+interval '1 hour' ELSE start_time-interval '1 hour' END WHERE id=$1`, f.eventID)
				} else {
					exec(`UPDATE events SET start_time=start_time+interval '1 day',end_time=end_time+interval '1 day' WHERE id=$1`, f.eventID)
				}
				if scenario == "laterSale" {
					exec(`UPDATE orders SET status='completed',completed_at=now() WHERE id=$1`, o.ID)
				}
				requestRefund := func(user pgtype.UUID, date string, want int) {
					r := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(fmt.Sprintf(`{"startTime":%q,"confirmed":true}`, date)))
					route := chi.NewRouteContext()
					route.URLParams.Add("id", id)
					c := context.WithValue(ctx, chi.RouteCtxKey, route)
					w := httptest.NewRecorder()
					h.HandleRequestRescheduleRefund(w, r.WithContext(context.WithValue(c, auth.UserIDKey, user.String())))
					if w.Code != want {
						t.Fatalf("request: got %d want %d %s", w.Code, want, w.Body.String())
					}
				}
				wallet := func(state string) string {
					rows, e := q.ListUserOrders(ctx, f.buyerID)
					if e != nil || len(rows) != 1 || rows[0].RescheduleRefund != state {
						t.Fatal("unexpected availability", state, e)
					}
					return rows[0].StartTime.Time.UTC().Format("2006-01-02T15:04:05Z")
				}
				if scenario == "rescheduled" || scenario == "movedAfterFailure" {
					call(false, "organizer", f.ownerID, fmt.Sprintf(`{"revision":%q,"confirmed":true,"reason":"old quote","expectedRefundBani":10000}`, before.Revision), 409)
					date := wallet("available")
					if call(false, "organizer", f.ownerID, "", 200).Eligible {
						t.Fatal("missing buyer request")
					}
					requestRefund(f.secondBuyerID, date, 409)
					requestRefund(f.buyerID, "2020-01-01T12:00:00Z", 409)
					requestRefund(f.buyerID, date, 200)
					requestRefund(f.buyerID, date, 200)
					wallet("requested")
					items, e := q.ListOrganizerRefundsRequiringAttention(ctx, f.ownerID)
					if e != nil || len(items) != 1 || items[0].OperationStatus != "requested" || items[0].RefundOrigin != "rescheduled" {
						t.Fatal("missing Studio request", e)
					}
					if _, e = q.GetOrderRefundOperation(ctx, o.ID); scenario == "rescheduled" && (!errors.Is(e, pgx.ErrNoRows) || submitted != 0) {
						t.Fatal("request must not refund")
					}
					exec(`UPDATE tickets SET is_validated=true WHERE order_id=$1`, o.ID)
					wallet("")
					if call(false, "organizer", f.ownerID, "", 200).Eligible {
						t.Fatal("scanned ticket")
					}
					exec(`UPDATE tickets SET is_validated=false WHERE order_id=$1`, o.ID)
					// Moving it again must not erase the first date or duplicate the request.
					exec(`UPDATE events SET start_time=start_time+interval '1 day',end_time=end_time+interval '1 day' WHERE id=$1`, f.eventID)
					requestRefund(f.buyerID, date, 409)
					wallet("requested")
				} else {
					requestRefund(f.buyerID, wallet(""), 409)
				}
				studio()
				wallet("")
			case "technical", "technicalRecovery":
				a := call(true, "admin", f.secondBuyerID, "", 200)
				if !a.Eligible || a.Kind != "technical" || a.Refund != 10700 || a.Responsibility != "spottr" {
					t.Fatal("technical quote")
				}
				body := fmt.Sprintf(`{"revision":%q,"reason":"platform error","confirmed":true,"expectedRefundBani":10700,"responsibility":"spottr","evidence":%q`, a.Revision, "incident-"+id)
				call(true, "admin", f.secondBuyerID, body+"}", 409)
				body += `,"technicalRefund":true}`
				call(false, "organizer", f.ownerID, body, 400)
				call(true, "admin", f.secondBuyerID, body, 200)
				call(true, "admin", f.secondBuyerID, body, 409)
				view := call(false, "organizer", f.ownerID, "", 200)
				if view.Reason != "" || strings.Contains(strings.Join(view.History, " "), "platform error") || view.Eligible {
					t.Fatal("internal incident leaked into Studio")
				}
				process(false)
			case "absorbed":
				quote := call(false, "organizer", f.ownerID, "", 200)
				if quote.Kind != "standard" || quote.Refund != total || quote.Fee != 700 {
					t.Fatal("absorbed fee deducted twice")
				}
				studio()
			case "buyer", "buyerCancel", "buyerPendingCancel", "buyerRace", "buyerLostResponse", "buyerExternalFull":
				studio()
				if scenario == "buyerLostResponse" {
					exec(`UPDATE order_refund_operations SET stripe_refund_id=NULL WHERE order_id=$1`, o.ID)
				}
				if scenario == "buyerRace" {
					sync()
					order, e := q.GetOrderForUpdate(ctx, o.ID)
					if e != nil || order.Status != "completed" || !order.StripeRefundNeedsAttention || submitted != 0 {
						t.Fatal("unrelated partial marked complete", e)
					}
					return
				}
				if scenario == "buyerPendingCancel" {
					cancelEvent()
				}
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
			case "externalIntact", "externalReview", "externalDisputed":
				add(10700, "succeeded")
				if scenario == "externalReview" {
					// Before this fix a confirmed dashboard refund was left in review.
					exec(`UPDATE orders SET status='refunded', stripe_refund_status='succeeded', stripe_amount_refunded_bani=10700,
						stripe_refund_needs_attention=true, platform_fee_status='needs_review', refund_origin='stripe_dashboard' WHERE id=$1`, o.ID)
					exec(`INSERT INTO order_refund_operations(order_id,source,fee_policy,status,refund_amount_bani,reason,fee_state)
						VALUES($1,'stripe_dashboard','actual','needs_review',10700,'external','review')`, o.ID)
				}
				sync()
				sync()
				order, e := q.GetOrderForUpdate(ctx, o.ID)
				if e != nil || order.Status != "refunded" || order.StripeAmountRefundedBani != 10700 || adjusted != 0 || submitted != 0 {
					t.Fatal("external refund reconciliation moved money or lost the refund", e)
				}
				if scenario == "externalDisputed" {
					if !order.StripeRefundNeedsAttention {
						t.Fatal("dispute needs review")
					}
					return
				}
				preview := call(false, "organizer", f.ownerID, "", 200)
				if order.StripeRefundNeedsAttention || order.PlatformFeeStatus != "earned" || preview.Eligible ||
					preview.FeeStatus != "settled" || preview.Target == nil || *preview.Target != 0 || preview.Responsibility != "organizer" {
					t.Fatalf("intact fee still unresolved: status=%s attention=%v fee=%s", order.PlatformFeeStatus, order.StripeRefundNeedsAttention, preview.FeeStatus)
				}
				attention, e := q.ListOrganizerRefundsRequiringAttention(ctx, f.ownerID)
				if e != nil || len(attention) != 0 {
					t.Fatal("resolved refund still in Studio review", e)
				}
				if scenario == "externalReview" {
					refunds[0]["status"] = "failed"
					sync()
					refunds[0]["status"] = "succeeded"
					sync()
					sync()
					reversed, err := q.GetOrderRefundOperation(ctx, o.ID)
					preview = call(false, "organizer", f.ownerID, "", 200)
					if err != nil || reversed.Status != "needs_review" || reversed.FeeState != "reversed" ||
						preview.Target != nil || preview.Eligible || adjusted != 0 || submitted != 0 {
						t.Fatal("later snapshot cleared a reversal", err)
					}
					return
				}
				feeReturned = 100
				sync()
				order, e = q.GetOrderForUpdate(ctx, o.ID)
				if e != nil || !order.StripeRefundNeedsAttention || adjusted != 0 || submitted != 0 {
					t.Fatal("later fee return must reopen review", e)
				}
				feeReturned = 0
				sync()
				sync()
				order, e = q.GetOrderForUpdate(ctx, o.ID)
				preview = call(false, "organizer", f.ownerID, "", 200)
				if e != nil || !order.StripeRefundNeedsAttention || order.PlatformFeeRefundedBani != 100 ||
					preview.Target != nil || preview.Eligible || adjusted != 0 || submitted != 0 {
					t.Fatal("stale snapshot erased a previously observed fee credit", e)
				}
				return
			case "external", "cancel":
				add(4000, "succeeded")
				sync()
				part, e := q.GetOrderForUpdate(ctx, o.ID)
				if e != nil || part.Status != "completed" || part.StripeAmountRefundedBani != 4000 || !part.StripeRefundNeedsAttention {
					t.Fatal("partial", e)
				}
				if scenario == "cancel" {
					cancelEvent()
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
			if buyer {
				if scenario != "buyerPendingCancel" {
					order, e := q.GetOrderForUpdate(ctx, o.ID)
					if e != nil || order.Status != "refunded" || order.StripeAmountRefundedBani != 10000 || order.StripeRefundNeedsAttention || order.PlatformFeeStatus != "earned" || submitted != 1 || adjusted != 0 {
						t.Fatal("ticket-only settlement", e, order.Status, order.StripeRefundStatus, order.PlatformFeeStatus)
					}
					if _, e = q.GetTicketByHash(ctx, id+"1"); e == nil {
						t.Fatal("ticket still valid")
					}
					var state string
					if e = pool.QueryRow(ctx, "SELECT status FROM billing_invoice_refunds WHERE order_id=$1", o.ID).Scan(&state); e != nil || state != "needs_review" {
						t.Fatal("unsafe invoice correction", e, state)
					}
					if scenario == "buyerExternalFull" {
						add(700, "succeeded")
						sync()
						a := call(true, "admin", f.secondBuyerID, "", 200)
						if a.Eligible || a.CustomerReturned != 10700 || a.Responsibility != "review" || submitted != 1 || adjusted != 0 {
							t.Fatal("unexpected external refund is not under review")
						}
						return
					}
					if scenario == "buyer" {
						exec(`DELETE FROM billing_invoice_refunds WHERE order_id=$1`, o.ID)
						if _, err := q.BackfillBillingInvoiceRefunds(ctx); err != nil {
							t.Fatal(err)
						}
						var invoiceID pgtype.UUID
						if err := pool.QueryRow(ctx, `SELECT billing_invoice_id,status FROM billing_invoice_refunds WHERE order_id=$1`, o.ID).Scan(&invoiceID, &state); err != nil || state != "needs_review" {
							t.Fatal("unsafe invoice backfill", err, state)
						}
						if _, err := q.RetryBillingInvoiceRefund(ctx, db.RetryBillingInvoiceRefundParams{BillingInvoiceID: invoiceID, OrganizerID: f.ownerID}); !errors.Is(err, pgx.ErrNoRows) {
							t.Fatal("partial correction allowed full retry", err)
						}
						return
					}
					if scenario == "buyerLostResponse" || scenario == "sameDay" || scenario == "laterSale" {
						return
					}
					// A successful last attempt must not exhaust the later cancellation.
					exec(`UPDATE order_refund_operations SET attempt_count=10 WHERE order_id=$1`, o.ID)
					cancelEvent()
					process(true)
					retry, err := q.GetOrderRefundOperation(ctx, o.ID)
					if err != nil || retry.Status != "failed" || retry.RequestedBani.Int64 != 700 || retry.AttemptCount != 1 {
						t.Fatal("lost cancellation retry", err, retry.Status)
					}
				}
				process(false)
				if submitted != 2 || adjusted != 0 {
					t.Fatal("missing cancellation balance")
				}
				refunds[1]["status"] = "succeeded"
				sync()
				sync()
			}
			if scenario == "absorbed" {
				order, err := q.GetOrderForUpdate(ctx, o.ID)
				if err != nil || order.Status != "refunded" || order.StripeAmountRefundedBani != total || submitted != 1 {
					t.Fatal("absorbed return")
				}
				return
			}
			if technical {
				if scenario == "technicalRecovery" {
					cancelEvent()
					exec(`UPDATE order_refund_operations SET status='needs_review',attempt_count=10,fee_state='adjusting' WHERE order_id=$1`, o.ID)
					a := call(true, "admin", f.secondBuyerID, "", 200)
					if !a.Eligible || !a.Resume || a.CustomerReturned != 10700 || a.Kind != "technical" {
						t.Fatal("missing fee-only recovery")
					}
					body := fmt.Sprintf(`{"revision":%q,"reason":"retry adjustment","confirmed":true,"technicalRefund":true,"expectedRefundBani":10700,"responsibility":"spottr","evidence":%q}`, a.Revision, "incident-"+id)
					call(true, "admin", f.secondBuyerID, body, 200)
					call(true, "admin", f.secondBuyerID, body, 409)
				}
				process(false)
				sync()
				order, e := q.GetOrderForUpdate(ctx, o.ID)
				if e != nil || order.Status != "refunded" || order.StripeAmountRefundedBani != 10700 || order.StripeRefundNeedsAttention || submitted != 1 || adjusted != 1 || feeReturned != 700 {
					t.Fatal("technical settlement", e)
				}
				return
			}
			ownerView := call(false, "admin", f.ownerID, "", 200)
			wantFeeState := "settled"
			if scenario == "external" {
				wantFeeState = "review"
			}
			if ownerView.Eligible || ownerView.PaymentReference != "" || ownerView.CustomerStatus != "succeeded" ||
				ownerView.CustomerReturned != total || ownerView.FeeStatus != wantFeeState {
				t.Fatalf("unexpected owner view: refund=%s fee=%s", ownerView.CustomerStatus, ownerView.FeeStatus)
			}
			check := httptest.NewRecorder()
			h.reconcileRefundAttention(check, httptest.NewRequest(http.MethodPost, "/", nil), pending)
			var result RefundReconciliationResponse
			if check.Code != http.StatusOK || json.Unmarshal(check.Body.Bytes(), &result) != nil ||
				result.RefundStatus != "succeeded" || result.RefundedAmountBani != total || result.CustomerTotalBani != total || result.RequiresAttention != (scenario == "external") {
				t.Fatalf("full refund awaiting fee review: status %d, result %+v", check.Code, result)
			}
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
			a := call(true, "admin", f.secondBuyerID, "", 200)
			if a.Eligible {
				t.Fatal("unexpected fee adjustment available")
			}
			call(true, "admin", f.secondBuyerID, fmt.Sprintf(`{"revision":%q,"reason":"verified","confirmed":true,"costBani":261,"responsibility":"organizer","evidence":%q}`, a.Revision, "line-"+id), 409)
			op, e := q.GetOrderRefundOperation(ctx, o.ID)
			if e != nil || adjusted != 0 || (scenario != "external" && (op.Status != "succeeded" || feeReturned != 0 || op.FeeTargetBani.Int64 != 0)) {
				t.Fatal("commission must be retained", op.Status, feeReturned, adjusted, e)
			}
			if submitted != map[string]int{"race": 0, "external": 0, "studio": 1, "cancel": 1, "retry": 2, "rescheduled": 1, "movedAfterFailure": 2, "buyerCancel": 2, "buyerPendingCancel": 2}[scenario] {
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
			if scenario == "studio" {
				cancelEvent()
				prior, err := q.GetOrderRefundOperation(ctx, o.ID)
				if err != nil || prior.Responsibility != "organizer" || prior.Status != "succeeded" {
					t.Fatal("historical settlement changed", err)
				}
			}
			if scenario == "external" {
				refunds[1]["status"] = "failed"
				sync()
				sync()
				late, e := q.GetOrderForUpdate(ctx, o.ID)
				if e != nil || late.StripeAmountRefundedBani != 4000 || !late.StripeRefundNeedsAttention || late.Status != "refunded" || adjusted != 0 || submitted != 0 {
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

package invoicing

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	db "pulse-api/db/generated"

	"github.com/jackc/pgx/v5"
)

func TestPartialCreditLifecycle(t *testing.T) {
	for _, scenario := range []string{
		"normal", "early", "backfill", "missingOriginal", "fullBeforeOriginal",
		"external", "wrongStripeID", "testMode", "noSnapshot", "differentIssuer", "changedBuyer",
		"timeout", "lostCommit", "staleClaim", "overlap", "laterFull",
	} {
		t.Run(scenario, func(t *testing.T) {
			ctx := context.Background()
			s, pool, org, event := seedInvoiceService(t)
			must := func(err error) {
				t.Helper()
				if err != nil {
					t.Fatal(err)
				}
			}
			exec := func(sql string, args ...any) {
				t.Helper()
				_, err := pool.Exec(ctx, sql, args...)
				must(err)
			}
			var err error
			s.cipher, err = newCredentialCipher(base64.StdEncoding.EncodeToString(make([]byte, 32)))
			must(err)
			token, err := s.cipher.encrypt([]byte("fixture-key"), credentialContext(org, ProviderOblio))
			must(err)
			exec("UPDATE organizer_invoicing_settings SET credentials_encrypted=$1 WHERE organizer_id=$2", token, org)
			fake := &invoiceServiceProviderFake{}
			fake.result = InvoiceResult{Series: "TEST", Number: "101"}
			s.providers = map[string]invoiceProvider{ProviderOblio: fake}
			job := serviceJob(t, s, org, event, 0)
			id := job.OrderID
			t.Cleanup(func() {
				for _, table := range []string{"billing_invoice_refunds", "billing_invoices", "stripe_refund_observations", "order_refund_operations"} {
					_, _ = pool.Exec(ctx, "DELETE FROM "+table+" WHERE order_id=$1", id)
				}
			})
			policy := "2026-12-14"
			if scenario == "backfill" {
				policy = "2026-12-13"
			}
			exec(`UPDATE orders SET total_amount=10, platform_fee_bani=205, customer_ticketing_fee_bani=205,
				fee_absorbed=false, processing_model='express_v1', buyer_refund_policy='ticket-only-v1',
				refund_policy_version=$3, policy_accepted_at=created_at, policy_organizer_id=$2,
				automatic_invoice_refund_enabled=true, billing_name='Fixture Buyer' WHERE id=$1`, id, org, policy)
			exec(`WITH ticket AS (INSERT INTO ticket_types(event_id,name,price_ron,capacity,start_sales,end_sales)
				VALUES($1,'Ticket',20,10,now(),now()+interval '1 day') RETURNING id)
				INSERT INTO order_items(order_id,ticket_type_id,quantity,unit_price_ron) SELECT $2,id,1,10 FROM ticket`, event, id)
			missing := scenario == "missingOriginal" || scenario == "fullBeforeOriginal"
			if missing {
				exec("DELETE FROM billing_invoices WHERE id=$1", job.ID)
			} else if scenario != "early" {
				s.processJob(ctx, job)
			}
			exec(`UPDATE orders SET status='refunded', refund_origin='studio', stripe_refund_status='partial',
				stripe_amount_refunded_bani=1000 WHERE id=$1`, id)
			exec(`INSERT INTO order_refund_operations(order_id,source,actor_id,fee_policy,status,refund_kind,refund_amount_bani,requested_bani,stripe_refund_id)
				VALUES ($1,'studio',$2,'actual','succeeded','buyer',1000,1000,'re_'||$1::uuid::text)`, id, org)
			exec(`INSERT INTO stripe_refund_observations(order_id,refund_id,amount_bani,status)
				VALUES ($1,'re_'||$1::uuid::text,1000,'succeeded')`, id)
			switch scenario {
			case "external":
				exec("UPDATE order_refund_operations SET source='stripe_dashboard' WHERE order_id=$1", id)
			case "testMode":
				exec("UPDATE orders SET stripe_livemode=false WHERE id=$1", id)
			case "wrongStripeID":
				exec("UPDATE stripe_refund_observations SET refund_id='other' WHERE order_id=$1", id)
			case "noSnapshot":
				exec("DELETE FROM billing_invoice_credit_sources WHERE invoice_id=$1", job.ID)
			case "early":
				s.processJob(ctx, job)
			case "fullBeforeOriginal", "missingOriginal":
				if scenario == "fullBeforeOriginal" {
					exec("UPDATE orders SET stripe_refund_status='succeeded',stripe_amount_refunded_bani=1205 WHERE id=$1", id)
				}
				_, err := s.queries.BackfillBillingInvoices(ctx)
				must(err)
				if scenario == "fullBeforeOriginal" {
					var exists bool
					must(pool.QueryRow(ctx, "SELECT EXISTS(SELECT FROM billing_invoices WHERE order_id=$1)", id).Scan(&exists))
					if exists {
						t.Fatal("incorrectly issued after full refund")
					}
					return
				}
				jobs, err := s.queries.ClaimBillingInvoices(ctx, 100)
				must(err)
				for _, j := range jobs {
					if j.OrderID == id {
						job = j
						s.processJob(ctx, job)
					}
				}
			}
			if fake.calls != 1 || fake.request.Total != 12.05 || len(fake.request.Items) != 2 {
				var reason string
				_ = pool.QueryRow(ctx, "SELECT COALESCE(error_message,status) FROM billing_invoices WHERE order_id=$1", id).Scan(&reason)
				t.Fatal("original missing or wrong total", fake.calls, fake.request.Total, reason)
			}
			exec("UPDATE events SET title='Edited' WHERE id=$1", event)
			exec("UPDATE ticket_types SET name='Edited',price_ron=200 WHERE event_id=$1", event)
			exec("UPDATE organizer_invoicing_settings SET vat_name='Changed',vat_percentage=21 WHERE organizer_id=$1", org)
			if scenario == "backfill" {
				_, err = s.queries.BackfillBillingInvoiceRefunds(ctx)
				must(err)
			}
			must(s.QueueOrderRefund(ctx, id))
			state := func(want string) {
				t.Helper()
				var status, reason string
				must(pool.QueryRow(ctx, `SELECT status,COALESCE(error_message,'') FROM billing_invoice_refunds WHERE order_id=$1`, id).Scan(&status, &reason))
				if status != want {
					t.Fatalf("want %s, got %s (%s)", want, status, reason)
				}
			}
			switch scenario {
			case "external", "testMode", "wrongStripeID", "noSnapshot":
				state("needs_review")
				return
			case "differentIssuer":
				exec("UPDATE organizer_invoicing_settings SET company_vat_code='RO123456' WHERE organizer_id=$1", org)
			case "changedBuyer":
				exec("UPDATE orders SET billing_name='Other' WHERE id=$1", id)
			}
			state("pending")
			claim := func() db.BillingInvoiceRefunds {
				t.Helper()
				jobs, err := s.queries.ClaimBillingInvoiceRefunds(ctx, 100)
				must(err)
				for _, j := range jobs {
					if j.OrderID == id {
						return j
					}
				}
				t.Fatal("refund not claimed")
				return db.BillingInvoiceRefunds{}
			}
			refund := claim()
			if scenario == "staleClaim" {
				exec("UPDATE billing_invoice_refunds SET updated_at=now()-interval '11 minutes' WHERE order_id=$1", id)
				stale := refund
				refund = claim()
				s.processInvoiceRefund(ctx, stale)
				state("processing")
				if fake.calls != 1 {
					t.Fatal("expired claim issued a credit")
				}
			}
			fake.result.Number = "102"
			if scenario == "timeout" {
				fake.err = context.DeadlineExceeded
			}
			runCtx, cancel := context.WithCancel(ctx)
			defer cancel()
			if scenario == "lostCommit" {
				fake.after = func(InvoiceRequest) { cancel() }
			}
			if scenario == "overlap" {
				fake.after = func(InvoiceRequest) {
					fake.after = nil
					s.processInvoiceRefund(ctx, refund)
					state("processing")
				}
			}
			s.processInvoiceRefund(runCtx, refund)
			if scenario == "changedBuyer" || scenario == "differentIssuer" {
				state("needs_review")
				if fake.calls != 1 {
					t.Fatal("credit sent after party change")
				}
				return
			}
			if fake.calls != 2 || fake.request.Total != -10 || fake.request.VATName != "Zero" || fake.request.VATPercentage != 0 ||
				len(fake.request.Items) != 1 || fake.request.Items[0].Quantity != -1 || fake.request.Items[0].UnitPrice != 10 ||
				fake.request.Items[0].Name != "Bilet Invoice test - Ticket" || !strings.Contains(fake.request.CreditReference, "TEST nr. 101") {
				t.Fatal("expected a single ticket credit with original VAT and price", fake.calls, fake.request.Total)
			}
			want := "issued"
			if scenario == "lostCommit" {
				state("processing")
				exec("UPDATE billing_invoice_refunds SET updated_at=now()-interval '11 minutes' WHERE order_id=$1", id)
				want = "needs_review"
			}
			if scenario == "laterFull" {
				state("issued")
				exec("UPDATE orders SET stripe_refund_status='succeeded',stripe_amount_refunded_bani=1205 WHERE id=$1", id)
				want = "needs_review"
			}
			if scenario == "timeout" {
				want = "needs_review"
			}
			must(s.QueueOrderRefund(ctx, id))
			_, err = s.queries.ReconcilePartialInvoiceCredits(ctx)
			must(err)
			_, err = s.queries.BackfillBillingInvoiceRefunds(ctx)
			must(err)
			s.processInvoiceRefund(ctx, refund)
			state(want)
			page, err := s.queries.SearchStudioDocuments(ctx, db.SearchStudioDocumentsParams{
				ActorID: org, Collection: "buyer", Kind: "credit_note", PageSize: 5,
			})
			must(err)
			var docs []struct {
				AmountBani     int64  `json:"amountBani"`
				CanRetry       bool   `json:"canRetry"`
				OriginalNumber string `json:"originalNumber"`
				Number         string `json:"number"`
			}
			must(json.Unmarshal(page.Items, &docs))
			if len(docs) != 1 || docs[0].AmountBani != -1000 || docs[0].CanRetry || docs[0].OriginalNumber != "101" ||
				((want == "issued" || scenario == "laterFull") && docs[0].Number != "102") {
				t.Fatal("incorrect credit in Studio", docs)
			}
			_, err = s.queries.RetryBillingInvoiceRefund(ctx, db.RetryBillingInvoiceRefundParams{BillingInvoiceID: job.ID, OrganizerID: org})
			if !errors.Is(err, pgx.ErrNoRows) || fake.calls != 2 {
				t.Fatal("unsafe retry", err, fake.calls)
			}
		})
	}
}

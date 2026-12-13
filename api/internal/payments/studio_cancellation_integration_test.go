package payments

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
)

func TestStudioCancellationRequiresExplicitReviewBeforeRefund(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	f := seedCheckoutRetryFixture(t, pool, "completed", 2, 10)
	ctx := context.Background()
	q := db.New(pool)
	h := &CheckoutHandler{queries: q, db: pool}
	var reviewer pgtype.UUID
	name := fmt.Sprintf("review-%d", time.Now().UnixNano())
	if err := pool.QueryRow(ctx, `INSERT INTO users(username,email,password_hash,role,is_active)
		VALUES($1,$2,'test-only','admin',true) RETURNING id`, name, name+"@example.invalid").Scan(&reviewer); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		for _, row := range []struct {
			sql string
			id  pgtype.UUID
		}{
			{"DELETE FROM order_refund_operations WHERE order_id=$1", f.orderID},
			{"DELETE FROM event_cancellation_requests WHERE event_id=$1", f.eventID},
			{"DELETE FROM users WHERE id=$1", reviewer},
		} {
			if _, err := pool.Exec(ctx, row.sql, row.id); err != nil {
				t.Error(err)
			}
		}
	})
	submit := func(actor pgtype.UUID, reason, evidence string, want int) pgtype.UUID {
		t.Helper()
		body, _ := json.Marshal(map[string]string{"reason": reason, "evidenceUrl": evidence})
		r := httptest.NewRequest(http.MethodPost, "/", bytes.NewReader(body))
		route := chi.NewRouteContext()
		route.URLParams.Add("id", f.eventID.String())
		ctx := context.WithValue(ctx, chi.RouteCtxKey, route)
		r = r.WithContext(context.WithValue(ctx, auth.UserIDKey, actor.String()))
		w := httptest.NewRecorder()
		h.HandleCreateEventCancellationRequest(w, r)
		if w.Code != want {
			t.Fatalf("request got %d want %d", w.Code, want)
		}
		var id pgtype.UUID
		if want == 201 {
			var data CancellationRequestResponse
			if json.Unmarshal(w.Body.Bytes(), &data) != nil || id.Scan(data.ID) != nil || !id.Valid || data.Status != "pending" ||
				data.EventID != f.eventID.String() || data.Reason != reason || data.EvidenceURL != evidence {
				t.Fatal("cancellation details missing or incorrect")
			}
		}
		return id
	}
	state := func(status string, jobs int) {
		t.Helper()
		var eventStatus, orderStatus string
		var count int
		if err := pool.QueryRow(ctx, `SELECT e.status,o.status,
			(SELECT count(*) FROM order_refund_operations WHERE order_id=o.id AND status='pending')
			FROM events e JOIN orders o ON o.event_id=e.id WHERE e.id=$1 AND o.id=$2`, f.eventID, f.orderID).Scan(&eventStatus, &orderStatus, &count); err != nil || eventStatus != status || orderStatus != "completed" || count != jobs {
			t.Fatalf("unexpected event=%s, order=%s, jobs=%d, error=%v", eventStatus, orderStatus, count, err)
		}
	}
	reason := strings.Repeat("ă", 10)
	submit(f.ownerID, strings.Repeat("ă", 9), "", 400)
	submit(f.ownerID, strings.Repeat("ă", 4001), "", 400)
	submit(f.ownerID, reason, "https:invalid", 400)
	submit(reviewer, reason, "", 409)
	state("published", 0)
	first := submit(f.ownerID, strings.Repeat("ă", 4000), "https://evidence.example.invalid/proof", 201)
	submit(f.ownerID, reason, "", 409)
	state("cancel_pending", 0)
	if _, err := q.RejectEventCancellation(ctx, db.RejectEventCancellationParams{ID: first, ReviewedBy: reviewer}); err != nil {
		t.Fatal(err)
	}
	state("published", 0)
	again := submit(f.ownerID, reason, "", 201)
	state("cancel_pending", 0)
	// A paid legacy order, a new paid order and a free reservation share
	// the approval transaction. Only legacy follows the admin fee policy.
	var newer, free pgtype.UUID
	if err := pool.QueryRow(ctx, `INSERT INTO orders(event_id,email,status,total_amount,customer_ticketing_fee_bani,platform_fee_bani,stripe_livemode,processing_model) VALUES($1,'example@example.invalid','completed',100,700,700,TRUE,'express_v1') RETURNING id`, f.eventID).Scan(&newer); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM order_refund_operations WHERE order_id=$1`, newer)
		_, _ = pool.Exec(ctx, `DELETE FROM orders WHERE id IN ($1,$2)`, newer, free)
	})
	if err := pool.QueryRow(ctx, `INSERT INTO orders(event_id,email,status,total_amount) VALUES($1,'free@example.invalid','completed',0) RETURNING id`, f.eventID).Scan(&free); err != nil {
		t.Fatal(err)
	}
	// Exercise the approval transaction without launching a provider worker.
	if _, err := q.ApproveEventCancellation(ctx, db.ApproveEventCancellationParams{IsLive: true,
		ID: again, ReviewedBy: reviewer, FeePolicy: pgtype.Text{String: "refund", Valid: true},
	}); err != nil {
		t.Fatal(err)
	}
	state("refunding", 1)
	legacy, err := q.GetOrderRefundOperation(ctx, f.orderID)
	if err != nil || legacy.FeePolicy != "refund" {
		t.Fatal("legacy policy", err)
	}
	current, err := q.GetOrderRefundOperation(ctx, newer)
	if err != nil || current.FeePolicy != "actual" || current.Responsibility != "organizer" || current.RefundAmountBani != 10700 {
		t.Fatal("express policy", err)
	}
	booking, err := q.GetOrderForUpdate(ctx, free)
	if err != nil || booking.Status != "refunded" {
		t.Fatal("free reservation", err)
	}
	if _, err = q.GetOrderRefundOperation(ctx, free); err == nil {
		t.Error("free booking sent to Stripe")
	}
}

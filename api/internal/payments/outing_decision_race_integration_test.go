package payments

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
	"pulse-api/internal/common"
	"pulse-api/internal/outings"
)

// Hold a real admission lock as a barrier. Start the second request only when
// the first is waiting inside its transaction, then verify both commits.
func TestGroupDecisionAgainstNominalReservation(t *testing.T) {
	for _, action := range []string{"context", "reopen", "choose"} {
		for _, checkoutFirst := range []bool{false, true} {
			order := "edit-first"
			if checkoutFirst {
				order = "reservation-first"
			}
			t.Run(action+"/"+order, func(t *testing.T) {
				pool := paymentSecurityTestPool(t)
				ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
				defer cancel()
				f := seedFreeBookingFixture(t, pool)
				plan := purchasePlan(t, pool, f, []pgtype.UUID{f.buyerID, f.secondBuyerID})
				// A competing old checkout cannot jump onto the destination chosen in
				// this transaction. Conversely a cart that already owns the decision
				// must not be silently retargeted to a different event.
				if action == "choose" && !checkoutFirst {
					if _, err := pool.Exec(ctx, `UPDATE outing_plans SET chosen_event_id=NULL WHERE id=$1`, plan); err != nil {
						t.Fatal(err)
					}
				}
				reviewed := reviewedPlan(t, pool, f.buyerID, &OutingRecipientsRequest{PlanID: plan, DecisionRound: 1, RecipientIDs: []string{common.UUIDToString(f.secondBuyerID)}, ExtraConfirmed: true})
				checkout := &CheckoutHandler{db: pool, queries: db.New(pool)}
				total := int64(5425)
				run := context.WithValue(testQuote(t, checkout, ctx, f, &total, 425), outingPurchaseKey{}, reviewed)
				purchaseResult := make(chan error, 1)
				purchase := func() {
					_, _, _, _, _, _, err := checkout.reserveOrder(run, f.eventID, f.buyerID, f.buyerEmail, nil, map[string]int32{common.UUIDToString(f.paidTicketID): 1}, 1, "", BillingDetailsRequest{Type: "individual", Country: "RO"})
					purchaseResult <- err
				}
				editResult := make(chan *httptest.ResponseRecorder, 1)
				payload := map[string]any{"revision": reviewed.Revision, "membershipId": reviewed.MembershipID}
				switch action {
				case "reopen":
					payload["reason"] = "cancelled"
				case "context":
					payload["confirmImpact"] = true
					payload["city"] = "Iasi"
					payload["date"] = time.Now().UTC().AddDate(0, 0, 4).Format("2006-01-02")
				case "choose":
					payload["eventId"] = common.UUIDToString(f.eventID)
					if checkoutFirst {
						payload["eventId"] = common.UUIDToString(f.ownerID)
					}
				}
				raw, err := json.Marshal(payload)
				if err != nil {
					t.Fatal(err)
				}
				edit := func() {
					req := httptest.NewRequest("POST", "/plans/"+plan+"/"+action, bytes.NewReader(raw))
					req = req.WithContext(context.WithValue(ctx, auth.UserIDKey, common.UUIDToString(f.buyerID)))
					response := httptest.NewRecorder()
					(&outings.Handler{Pool: pool}).Routes().ServeHTTP(response, req)
					editResult <- response
				}
				barrier, err := pool.Begin(ctx)
				if err != nil {
					t.Fatal(err)
				}
				defer barrier.Rollback(ctx)
				if err = common.LockAdmissionAccounts(ctx, barrier, f.eventID, reviewed.RecipientIDs); err != nil {
					t.Fatal(err)
				}
				waitForBlocked := func(depth int) {
					t.Helper()
					for {
						var count int
						if err := barrier.QueryRow(ctx, `WITH RECURSIVE blocked(pid) AS (
         SELECT pg_backend_pid() UNION SELECT l.pid FROM pg_locks l JOIN blocked b ON b.pid=ANY(pg_blocking_pids(l.pid)) WHERE NOT l.granted
       ) SELECT count(*)-1 FROM blocked`).Scan(&count); err != nil {
							t.Fatal(err)
						}
						if count >= depth {
							return
						}
						if len(purchaseResult) > 0 || len(editResult) > 0 {
							// NOWAIT on the second connection is also a bounded conflict.
							if depth == 2 {
								return
							}
							select {
							case e := <-purchaseResult:
								t.Fatalf("purchase bypassed barrier: %v", e)
							case e := <-editResult:
								t.Fatalf("decision bypassed barrier: %d %s", e.Code, e.Body.String())
							}
						}
						time.Sleep(5 * time.Millisecond)
					}
				}
				if checkoutFirst {
					go purchase()
					waitForBlocked(1)
					go edit()
				} else {
					go edit()
					waitForBlocked(1)
					go purchase()
				}
				waitForBlocked(2)
				if err = barrier.Commit(ctx); err != nil {
					t.Fatal(err)
				}
				res, err := <-editResult, <-purchaseResult
				expected := 0
				if checkoutFirst {
					expected = 1
					if err != nil || res.Code != 409 {
						t.Fatalf("reservation lost: %v, edit %d %s", err, res.Code, res.Body.String())
					}
				} else if err == nil || err.Error() != "OUTING_RECIPIENTS_CHANGED" || res.Code != 200 {
					t.Fatalf("stale purchase: %v, edit %d %s", err, res.Code, res.Body.String())
				}
				var orders, assignments int
				if err = pool.QueryRow(ctx, `SELECT count(DISTINCT o.id),count(r.order_id) FILTER (WHERE r.event_id=$1 AND r.plan_id=$2 AND r.decision_round=1)
      FROM orders o LEFT JOIN outing_ticket_recipients r ON r.order_id=o.id WHERE o.event_id=$1`, f.eventID, plan).Scan(&orders, &assignments); err != nil || orders != expected || assignments != expected {
					t.Fatalf("detached or duplicate order: %d orders, %d recipients, %v", orders, assignments, err)
				}
			})
		}
	}
}

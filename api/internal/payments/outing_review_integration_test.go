package payments

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "pulse-api/db/generated"
	"pulse-api/internal/common"
)

func reviewedPlan(t *testing.T, pool *pgxpool.Pool, buyer pgtype.UUID, r *OutingRecipientsRequest) *OutingRecipientsRequest {
	t.Helper()
	ctx := context.Background()
	if err := pool.QueryRow(ctx, `SELECT p.revision,gm.membership_id::text FROM outing_plans p JOIN friend_group_members gm ON p.group_id=gm.group_id
 WHERE p.id=$1 AND gm.user_id=$2`, r.PlanID, buyer).Scan(&r.Revision, &r.MembershipID); err != nil {
		t.Fatal(err)
	}
	r.SelectionMode = "explicit"
	r.RecipientMembershipIDs = make([]string, len(r.RecipientIDs))
	for i, id := range r.RecipientIDs {
		if err := pool.QueryRow(ctx, `SELECT gm.membership_id::text FROM outing_plans p JOIN friend_group_members gm ON p.group_id=gm.group_id
 WHERE p.id=$1 AND gm.user_id=$2`, r.PlanID, id).Scan(&r.RecipientMembershipIDs[i]); err != nil {
			t.Fatal(err)
		}
	}
	return r
}

func TestPlanCheckoutRevalidatesAttendanceAndMembership(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	f := seedFreeBookingFixture(t, pool)
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	plan := purchasePlan(t, pool, f, []pgtype.UUID{f.buyerID, f.secondBuyerID})
	h := &CheckoutHandler{db: pool, queries: db.New(pool)}
	total := int64(5425)
	id := common.UUIDToString(f.secondBuyerID)
	selection := reviewedPlan(t, pool, f.buyerID, &OutingRecipientsRequest{PlanID: plan, DecisionRound: 1, RecipientIDs: []string{id}})
	run := context.WithValue(testQuote(t, h, ctx, f, &total, 425), outingPurchaseKey{}, selection)
	reserve := func(want string) db.Orders {
		t.Helper()
		order, _, _, _, _, _, err := h.reserveOrder(run, f.eventID, f.buyerID, f.buyerEmail, nil, map[string]int32{common.UUIDToString(f.paidTicketID): 1}, 1, "", BillingDetailsRequest{Type: "individual", Country: "RO"})
		if (err == nil) != (want == "") || err != nil && err.Error() != want {
			t.Fatalf("expected %q, got %v", want, err)
		}
		return order
	}
	const rejected = "OUTING_RECIPIENTS_CHANGED"
	change, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer change.Rollback(ctx)
	if _, err = change.Exec(ctx, `SELECT id FROM friend_groups WHERE id=(SELECT group_id FROM outing_plans WHERE id=$1) FOR UPDATE`, plan); err != nil {
		t.Fatal(err)
	}
	reserve(rejected) // NOWAIT. The other transaction is considering a move.
	if err = change.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	selection.Revision++
	reserve(rejected)
	selection.Revision--
	selection.RecipientMembershipIDs[0] = selection.MembershipID
	reserve(rejected)
	reviewedPlan(t, pool, f.buyerID, selection)
	if _, err = pool.Exec(ctx, `INSERT INTO outing_attendance(plan_id,user_id,decision_round,answer) VALUES($1,$2,1,'no')`, plan, f.secondBuyerID); err != nil {
		t.Fatal(err)
	}
	selection.SelectionMode = "confirmed"
	reserve(rejected)
	selection.SelectionMode = "explicit"
	reserve(rejected)
	selection.DeclinedConfirmedIDs = []string{id}
	if _, err = pool.Exec(ctx, `UPDATE ticket_types SET price_ron=100 WHERE id=$1`, f.paidTicketID); err != nil {
		t.Fatal(err)
	}
	reserve("CHECKOUT_PRICE_CHANGED")
	if _, err = pool.Exec(ctx, `UPDATE ticket_types SET price_ron=50 WHERE id=$1`, f.paidTicketID); err != nil {
		t.Fatal(err)
	}
	order := reserve("")
	var recipients, orders, sold int
	if err = pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM outing_ticket_recipients WHERE order_id=$1 AND selection_mode='explicit'
 AND declined_confirmed AND recipient_membership_id::text=$2 AND buyer_membership_id::text=$3 AND plan_revision=$4),
 (SELECT count(*) FROM orders WHERE event_id=$5), (SELECT tickets_sold FROM ticket_types WHERE id=$6)`,
		order.ID, selection.RecipientMembershipIDs[0], selection.MembershipID, selection.Revision, f.eventID, f.paidTicketID).Scan(&recipients, &orders, &sold); err != nil || recipients != 1 || orders != 1 || sold != 1 {
		t.Fatalf("unexpected reservations or stock %d %d %d %v", recipients, orders, sold, err)
	}
	if reason, err := h.checkoutRecoverySelectionReason(ctx, order); err != nil || reason != "" {
		t.Fatalf("unexpected recovery conflict %q %v", reason, err)
	}
	if _, err = pool.Exec(ctx, `UPDATE friend_group_members SET membership_id=gen_random_uuid() WHERE user_id=$2 AND group_id=(SELECT group_id FROM outing_plans WHERE id=$1)`, plan, f.secondBuyerID); err != nil {
		t.Fatal(err)
	}
	if reason, err := h.checkoutRecoverySelectionReason(ctx, order); err != nil || reason != "review_recipients" {
		t.Fatalf("stale recovery %q %v", reason, err)
	}
}

func TestPlanCheckoutRejectsUnboundLegacyGesture(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	f := seedFreeBookingFixture(t, pool)
	plan := purchasePlan(t, pool, f, []pgtype.UUID{f.buyerID, f.secondBuyerID})
	tx, err := pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	run := context.WithValue(context.Background(), outingPurchaseKey{}, &OutingRecipientsRequest{PlanID: plan, DecisionRound: 1, RecipientIDs: []string{common.UUIDToString(f.secondBuyerID)}})
	if err = lockPurchaseGroup(run, tx, f.buyerID); err == nil || err.Error() != "OUTING_RECIPIENTS_CHANGED" {
		t.Fatalf("unbound selection should require review, got %v", err)
	}
}

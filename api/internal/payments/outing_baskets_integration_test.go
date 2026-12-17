package payments

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "pulse-api/db/generated"
	"pulse-api/internal/common"
)

func purchasePlan(t *testing.T, pool *pgxpool.Pool, f freeBookingFixture, members []pgtype.UUID) string {
	t.Helper()
	ctx := context.Background()
	var plan pgtype.UUID
	if err := pool.QueryRow(ctx, `INSERT INTO outing_plans(owner_id,request_id,title,chosen_event_id,city,outing_date)
 VALUES($1,gen_random_uuid(),'Basket race',$2,'Bucuresti',CURRENT_DATE+1) RETURNING id`, f.buyerID, f.eventID).Scan(&plan); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO outing_plan_members(plan_id,user_id,status) SELECT $1,u,'accepted' FROM unnest($2::uuid[]) u`, plan, members); err != nil {
		t.Fatal(err)
	}
	attachPermanentPurchaseGroup(t, pool, plan, f.buyerID)
	return common.UUIDToString(plan)
}

func TestOutingBasketRace(t *testing.T) {
	for _, tc := range []struct {
		name                      string
		left, right               []int
		twoPlans, sameBuyer, free bool
		want                      int
	}{
		{"reverse", []int{0, 1}, []int{1, 0}, false, false, false, 1},
		{"partial", []int{0, 2}, []int{1, 2}, false, false, false, 1},
		{"distinct", []int{0}, []int{1}, false, false, false, 2},
		{"other group", []int{2}, []int{2}, true, false, false, 1},
		{"two devices", []int{2}, []int{2}, false, true, false, 1},
		{"gift only buyer is not recipient", []int{2}, []int{0}, false, false, false, 2},
		{"free reverse", []int{0, 1}, []int{1, 0}, false, false, true, 1},
		{"free partial across groups", []int{0, 2}, []int{1, 2}, true, false, true, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			pool := paymentSecurityTestPool(t)
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			var friend pgtype.UUID
			if err := pool.QueryRow(ctx, `INSERT INTO users(username,email,password_hash,role,is_active) VALUES('Recipient',gen_random_uuid()::text||'@example.invalid','fixture','user',true) RETURNING id`).Scan(&friend); err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _, _ = pool.Exec(context.Background(), `DELETE FROM users WHERE id=$1`, friend) })
			f := seedFreeBookingFixture(t, pool)
			members := []pgtype.UUID{f.buyerID, f.secondBuyerID, friend}
			plan := purchasePlan(t, pool, f, members)
			plans := []string{plan, plan}
			if tc.twoPlans {
				plans[1] = purchasePlan(t, pool, f, members)
			}
			h := &CheckoutHandler{db: pool, queries: db.New(pool)}
			tier := f.paidTicketID
			if tc.free {
				tier = f.freeTicketID
			}
			count := int32(len(tc.left))
			items := map[string]int32{common.UUIDToString(tier): count}
			fee := int64(275*count + 150)
			total := int64(count)*5000 + fee
			quote := testQuote(t, h, ctx, f, &total, fee)
			var ready sync.WaitGroup
			ready.Add(2)
			start := make(chan struct{})
			results := make(chan error, 2)
			for i, indices := range [][]int{tc.left, tc.right} {
				ids := make([]string, 0, len(indices))
				for _, index := range indices {
					ids = append(ids, common.UUIDToString(members[index]))
				}
				selection := &OutingRecipientsRequest{PlanID: plans[i], DecisionRound: 1, RecipientIDs: ids, ExtraConfirmed: true}
				buyer := members[i]
				if tc.sameBuyer {
					buyer = f.buyerID
				}
				run := context.WithValue(quote, outingPurchaseKey{}, reviewedPlan(t, pool, buyer, selection))
				var requestID pgtype.UUID
				if tc.free {
					var key pgtype.UUID
					if err := pool.QueryRow(ctx, `SELECT gen_random_uuid()`).Scan(&key); err != nil {
						t.Fatal(err)
					}
					var err error
					requestID, _, err = h.claimCheckoutRequest(ctx, key, "free:user:"+common.UUIDToString(buyer), []byte("synthetic"))
					if err != nil {
						t.Fatal(err)
					}
					defer h.releaseUnreservedRequest(requestID)
				}
				go func() {
					ready.Done()
					<-start
					if tc.free {
						_, err := h.bookFreeRecipients(run, f.eventID, buyer, f.buyerEmail, items, count, requestID)
						results <- err
					} else {
						_, _, _, _, _, _, err := h.reserveOrder(run, f.eventID, buyer, f.buyerEmail, nil, items, count, "", BillingDetailsRequest{Type: "individual", Country: "RO"})
						results <- err
					}
				}()
			}
			ready.Wait()
			close(start)
			winners := 0
			for range 2 {
				err := <-results
				var conflict *checkoutSelectionError
				if err == nil {
					winners++
				} else if !errors.As(err, &conflict) || conflict.Error() != "OUTING_RECIPIENTS_CHANGED" {
					t.Errorf("unexpected rejection: %v", err)
				}
			}
			var sold, orders, recipients, distinct, issued, attempts int
			if err := pool.QueryRow(ctx, `SELECT tt.tickets_sold,
     (SELECT count(*) FROM orders WHERE event_id=$1),
     (SELECT count(*) FROM outing_ticket_recipients WHERE event_id=$1),
     (SELECT count(DISTINCT recipient_id) FROM outing_ticket_recipients WHERE event_id=$1),
     (SELECT count(*) FROM tickets WHERE ticket_type_id=$2),
     (SELECT count(*) FROM checkout_payment_attempts a JOIN orders o ON o.id=a.order_id WHERE o.event_id=$1)
    FROM ticket_types tt WHERE tt.id=$2`, f.eventID, tier).Scan(&sold, &orders, &recipients, &distinct, &issued, &attempts); err != nil {
				t.Fatal(err)
			}
			wantUnits := tc.want * len(tc.left)
			if winners != tc.want || orders != tc.want || recipients != wantUnits || distinct != wantUnits || sold != wantUnits || attempts != 0 || tc.free && issued != wantUnits || !tc.free && issued != 0 {
				t.Fatalf("winners=%d orders=%d recipients=%d distinct=%d sold=%d issued=%d attempts=%d", winners, orders, recipients, distinct, sold, issued, attempts)
			}
		})
	}
}

func TestStaleGroupConsentCannotAuthorizeAnotherRecipient(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	f := seedFreeBookingFixture(t, pool)
	ctx := context.Background()
	h := &CheckoutHandler{db: pool, queries: db.New(pool)}
	plan := purchasePlan(t, pool, f, []pgtype.UUID{f.buyerID, f.secondBuyerID})
	free := map[string]int32{common.UUIDToString(f.freeTicketID): 1}
	_, _, err := h.bookFreeTicket(ctx, f.eventID, f.buyerID, f.buyerEmail, free)
	if err != nil {
		t.Fatal(err)
	}
	selection := &OutingRecipientsRequest{PlanID: plan, DecisionRound: 1, RecipientIDs: []string{common.UUIDToString(f.buyerID), common.UUIDToString(f.secondBuyerID)}, ExtraConfirmed: true}
	reviewedPlan(t, pool, f.buyerID, selection)
	if _, _, err = h.bookFreeTicket(ctx, f.eventID, f.secondBuyerID, f.secondBuyerEmail, free); err != nil {
		t.Fatal(err)
	}
	expected := int64(10700)
	run := context.WithValue(testQuote(t, h, ctx, f, &expected, 700), outingPurchaseKey{}, selection)
	_, _, _, _, _, _, err = h.reserveOrder(run, f.eventID, f.buyerID, f.buyerEmail, nil, map[string]int32{common.UUIDToString(f.paidTicketID): 2}, 2, "", BillingDetailsRequest{Type: "individual", Country: "RO"})
	if err == nil || err.Error() != "OUTING_RECIPIENTS_CHANGED" {
		t.Fatalf("stale consent: %v", err)
	}
	var sold, orders int
	if err = pool.QueryRow(ctx, `SELECT tickets_sold,(SELECT count(*) FROM orders WHERE event_id=$1) FROM ticket_types WHERE id=$2`, f.eventID, f.paidTicketID).Scan(&sold, &orders); err != nil || sold != 0 || orders != 2 {
		t.Fatalf("changed inventory or orders: %d %d %v", sold, orders, err)
	}
}

func TestOutingPassOverlapAcrossGroups(t *testing.T) {
	for _, tc := range []struct {
		name                        string
		pass, passFirst, concurrent bool
	}{
		{"B then A+B", true, false, false},
		{"A+B then B", true, true, false},
		{"B versus A+B", true, false, true},
		{"B versus A", false, false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			pool := paymentSecurityTestPool(t)
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			f := seedFreeBookingFixture(t, pool)
			members := []pgtype.UUID{f.buyerID, f.secondBuyerID}
			var a, b pgtype.UUID
			if err := pool.QueryRow(ctx, `SELECT gen_random_uuid(),gen_random_uuid()`).Scan(&a, &b); err != nil {
				t.Fatal(err)
			}
			if _, err := pool.Exec(ctx, `UPDATE events SET end_time=start_time+interval '26 hours',program=jsonb_build_object('mode','daily','sessions',jsonb_build_array(
  jsonb_build_object('id',$2::uuid,'date',(start_time AT TIME ZONE 'Europe/Bucharest')::date,
    'startTime',start_time,'endTime',start_time+interval '2 hours'),
  jsonb_build_object('id',$3::uuid,'date',((start_time+interval '24 hours') AT TIME ZONE 'Europe/Bucharest')::date,
    'startTime',start_time+interval '24 hours','endTime',start_time+interval '26 hours'))) WHERE id=$1`, f.eventID, a, b); err != nil {
				t.Fatal(err)
			}
			plans := []string{purchasePlan(t, pool, f, members), purchasePlan(t, pool, f, members)}
			tiers := []pgtype.UUID{f.freeTicketID, f.paidTicketID}
			sessions := []pgtype.UUID{a, b}
			for i, id := range sessions {
				if _, err := pool.Exec(ctx, `UPDATE outing_plan_options SET session_id=$2 WHERE plan_id=$1`, plans[i], id); err != nil {
					t.Fatal(err)
				}
				covered := []pgtype.UUID{id}
				if tc.pass && i == 0 {
					covered = sessions
				}
				if _, err := pool.Exec(ctx, `UPDATE ticket_types SET price_ron=50,session_ids=$2 WHERE id=$1`, tiers[i], covered); err != nil {
					t.Fatal(err)
				}
				if _, err := pool.Exec(ctx, `UPDATE outing_plans SET destination_session_id=$2,outing_date=((e.start_time AT TIME ZONE 'Europe/Bucharest')::date+$3::int)
 FROM events e WHERE outing_plans.id=$1::uuid AND e.id=chosen_event_id`, plans[i], id, i); err != nil {
					t.Fatal(err)
				}
			}
			h := &CheckoutHandler{db: pool, queries: db.New(pool)}
			total := int64(5425)
			quote := testQuote(t, h, ctx, f, &total, 425)
			var snapshots [2]*OutingRecipientsRequest
			for i := range 2 {
				selection := &OutingRecipientsRequest{PlanID: plans[i], DecisionRound: 1, SessionID: common.UUIDToString(sessions[i]), RecipientIDs: []string{common.UUIDToString(f.secondBuyerID)}}
				snapshots[i] = reviewedPlan(t, pool, members[i], selection)
			}
			reserve := func(i int) error {
				run := context.WithValue(quote, outingPurchaseKey{}, snapshots[i])
				_, _, _, _, _, _, err := h.reserveOrder(run, f.eventID, members[i], []string{f.buyerEmail, f.secondBuyerEmail}[i], nil, map[string]int32{common.UUIDToString(tiers[i]): 1}, 1, "", BillingDetailsRequest{Type: "individual", Country: "RO"})
				return err
			}
			var results [2]error
			if tc.concurrent {
				start := make(chan struct{})
				var wg sync.WaitGroup
				for i := range 2 {
					wg.Go(func() { <-start; results[i] = reserve(i) })
				}
				close(start)
				wg.Wait()
			} else {
				first := 1
				if tc.passFirst {
					first = 0
				}
				if err := reserve(first); err != nil {
					t.Fatal(err)
				}
				results[1-first] = reserve(1 - first)
			}
			var conflicts, orders, sold int
			for _, err := range results {
				if err == nil {
					continue
				}
				var conflict *checkoutSelectionError
				if !errors.As(err, &conflict) || conflict.reason != "pending_access" || conflict.orderID != "" {
					t.Fatalf("unexpected conflict %v", err)
				}
				conflicts++
			}
			if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM orders WHERE event_id=$1),sum(tickets_sold) FROM ticket_types WHERE event_id=$1`, f.eventID).Scan(&orders, &sold); err != nil {
				t.Fatal(err)
			}
			want := 2
			if tc.pass {
				want = 1
			}
			if orders != want || sold != want || conflicts != 2-want {
				t.Fatalf("orders=%d sold=%d conflicts=%d, wanted %d reservations", orders, sold, conflicts, want)
			}
		})
	}
}

func TestOutingSessionAdmissionAndScan(t *testing.T) {
	pool := paymentSecurityTestPool(t)
	f := seedFreeBookingFixture(t, pool)
	ctx := context.Background()
	h := &CheckoutHandler{db: pool, queries: db.New(pool)}
	var first, second pgtype.UUID
	var start time.Time
	if err := pool.QueryRow(ctx, `SELECT gen_random_uuid(),gen_random_uuid(),start_time FROM events WHERE id=$1`, f.eventID).Scan(&first, &second, &start); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE events SET end_time=start_time+interval '26 hours',program=jsonb_build_object('mode','daily','sessions',jsonb_build_array(
  jsonb_build_object('id',$2::uuid,'date',(start_time AT TIME ZONE 'Europe/Bucharest')::date,
   'startTime',start_time,'endTime',start_time+interval '2 hours','lastEntryAt',start_time+interval '1 hour'),
  jsonb_build_object('id',$3::uuid,'date',((start_time+interval '24 hours') AT TIME ZONE 'Europe/Bucharest')::date,
   'startTime',start_time+interval '24 hours','endTime',start_time+interval '26 hours'))) WHERE id=$1`, f.eventID, first, second); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE ticket_types SET session_ids=ARRAY[CASE WHEN id=$2 THEN $3::uuid ELSE $4::uuid END] WHERE event_id=$1`, f.eventID, f.freeTicketID, first, second); err != nil {
		t.Fatal(err)
	}
	order, _, err := h.bookFreeTicket(ctx, f.eventID, f.buyerID, f.buyerEmail, map[string]int32{common.UUIDToString(f.freeTicketID): 1})
	if err != nil {
		t.Fatal(err)
	}
	check := func(session pgtype.UUID, wantUsable, wantEntered bool, wantStatus string) string {
		t.Helper()
		var usable, entered bool
		var status, version string
		err := pool.QueryRow(ctx, `SELECT usable,entered,private_status,access_version FROM outing_admission($1,$2,$3)`, f.eventID, f.buyerID, session).Scan(&usable, &entered, &status, &version)
		if err != nil || usable != wantUsable || entered != wantEntered || status != wantStatus || ((usable || entered) != (version != "")) {
			t.Fatalf("usable=%v entered=%v status=%q err=%v", usable, entered, status, err)
		}
		return version
	}
	original := check(first, true, false, "")
	check(second, false, false, "other_session")
	var scan db.ValidateTicketOnceParams
	if err := pool.QueryRow(ctx, `SELECT id,validation_hash FROM tickets WHERE order_id=$1`, order).Scan(&scan.ID, &scan.ValidationHash); err != nil {
		t.Fatal(err)
	}
	scan.ValidatedByUserID = f.ownerID
	for _, offset := range []time.Duration{-time.Second, time.Hour, 24 * time.Hour, 0, 10 * time.Minute} {
		scan.AdmissionAt = pgtype.Timestamptz{Time: start.Add(offset), Valid: true}
		_, err := h.queries.ValidateTicketOnce(ctx, scan)
		if offset == 0 && err != nil || offset != 0 && !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("scan %s: %v", offset, err)
		}
	}
	if original == check(first, false, true, "") {
		t.Fatal("scan did not invalidate extra confirmation")
	}
	if _, err := pool.Exec(ctx, `INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash) VALUES ($1,$2,$3,gen_random_uuid()::text)`, order, f.freeTicketID, f.buyerID); err != nil {
		t.Fatal(err)
	}
	check(first, true, true, "")
	check(second, false, false, "other_session")
	checkWallet := func(blocked bool) {
		t.Helper()
		tickets, err := h.queries.GetUserTickets(ctx, f.buyerID)
		if err != nil || len(tickets) != 2 {
			t.Fatalf("wallet count=%d err=%v", len(tickets), err)
		}
		for _, ticket := range tickets {
			if ticket.AdmissionBlocked != blocked || len(ticket.SessionIds) != 1 || ticket.SessionIds[0] != first {
				t.Fatal("wallet admission does not match the ticket's session")
			}
		}
	}
	checkWallet(false)
	// A pass is one credential even though both nights are eligible.
	var pass pgtype.UUID
	if err := pool.QueryRow(ctx, `INSERT INTO ticket_types (event_id,name,price_ron,capacity,start_sales,end_sales,session_ids)
     VALUES($1,'Pass',0,10,now()-interval '1 day',now()+interval '1 day',ARRAY[$2::uuid,$3::uuid]) RETURNING id`,
		f.eventID, first, second).Scan(&pass); err != nil {
		t.Fatal(err)
	}
	passOrder, _, err := h.bookFreeTicket(ctx, f.eventID, f.secondBuyerID, f.secondBuyerEmail, map[string]int32{common.UUIDToString(pass): 1})
	if err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT id,validation_hash FROM tickets WHERE order_id=$1`, passOrder).Scan(&scan.ID, &scan.ValidationHash); err != nil {
		t.Fatal(err)
	}
	scan.AdmissionAt = pgtype.Timestamptz{Time: start.Add(time.Minute), Valid: true}
	if _, err := h.queries.ValidateTicketOnce(ctx, scan); err != nil {
		t.Fatal(err)
	}
	scan.AdmissionAt.Time = start.Add(24*time.Hour + time.Minute)
	if _, err := h.queries.ValidateTicketOnce(ctx, scan); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("pass reused on second night: %v", err)
	}
	if _, err := pool.Exec(ctx, `UPDATE events SET program=jsonb_set(program,'{sessions,0,cancelled}','true') WHERE id=$1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	checkWallet(true)
	// An admission on the first night must not block a ticket for the second.
	total := int64(5425)
	selection := &OutingRecipientsRequest{SessionID: common.UUIDToString(second), RecipientIDs: []string{common.UUIDToString(f.buyerID)}}
	run := context.WithValue(testQuote(t, h, ctx, f, &total, 425), outingPurchaseKey{}, selection)
	if _, _, _, _, _, _, err := h.reserveOrder(run, f.eventID, f.buyerID, f.buyerEmail, nil, map[string]int32{common.UUIDToString(f.paidTicketID): 1}, 1, "", BillingDetailsRequest{Type: "individual", Country: "RO"}); err != nil {
		t.Fatal(err)
	}
}

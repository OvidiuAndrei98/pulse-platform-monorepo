package notifications

import (
	"context"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "pulse-api/db/generated"
	"pulse-api/internal/auth"
)

func TestInboxFromAuthoritativeFriendshipsAndTickets(t *testing.T) {
	dsn := os.Getenv("ISOLATION_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("local migrated isolation database required")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || cfg.ConnConfig.Database != "spottr_security_test" {
		t.Fatal("refusing non-isolated database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	q := db.New(pool)
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	exec := func(sql string, args ...any) { t.Helper(); _, err := pool.Exec(ctx, sql, args...); check(err) }
	var people [7]pgtype.UUID
	var event, secondEvent, tier, secondTier pgtype.UUID
	defer func() {
		cleanup := context.Background()
		for _, eventID := range []pgtype.UUID{event, secondEvent} {
			if !eventID.Valid {
				continue
			}
			_, _ = pool.Exec(cleanup, `DELETE FROM orders WHERE event_id=$1`, eventID)
			_, _ = pool.Exec(cleanup, `DELETE FROM events WHERE id=$1`, eventID)
		}
		_, _ = pool.Exec(cleanup, `DELETE FROM users WHERE id=ANY($1::uuid[])`, people[:])
	}()
	for i := range people {
		name := fmt.Sprintf("inbox-%d-%d", time.Now().UnixNano(), i)
		check(pool.QueryRow(ctx, `INSERT INTO users(username,email,password_hash,role,is_active) VALUES($1,$2,'test','user',TRUE) RETURNING id`, name, name+"@example.invalid").Scan(&people[i]))
	}
	viewer := people[0]
	makeEvent := func(event, tier *pgtype.UUID) {
		check(pool.QueryRow(ctx, `INSERT INTO events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,status)
			VALUES($1,'Same edition title','Techno','Venue','Bucuresti','Test',44,26,now()+interval '2 days',now()+interval '3 days','published') RETURNING id`, viewer).Scan(event))
		check(pool.QueryRow(ctx, `INSERT INTO ticket_types(event_id,name,price_ron,capacity,start_sales,end_sales)
			VALUES($1,'Pass',10,100,now(),now()+interval '2 days') RETURNING id`, *event).Scan(tier))
	}
	makeEvent(&event, &tier)
	makeEvent(&secondEvent, &secondTier)
	for _, friend := range people[1:6] {
		exec(`INSERT INTO friendships(user_id,friend_id,status) VALUES($1,$2,'accepted')`, viewer, friend)
	}
	var crossed sync.WaitGroup
	crossedResults := make(chan error, 2)
	for _, pair := range [][2]pgtype.UUID{{people[5], people[6]}, {people[6], people[5]}} {
		crossed.Go(func() {
			_, err := q.CreateFriendRequest(ctx, db.CreateFriendRequestParams{UserID: pair[0], FriendID: pair[1]})
			crossedResults <- err
		})
	}
	crossed.Wait()
	check(<-crossedResults)
	check(<-crossedResults)
	var crossedCount int
	check(pool.QueryRow(ctx, `SELECT count(*) FROM notification_inbox WHERE type='friend_request'
		AND user_id=ANY($1::uuid[]) AND actor_id=ANY($1::uuid[])`, people[5:7]).Scan(&crossedCount))
	if crossedCount != 1 {
		t.Fatalf("simultaneous opposite friend requests created %d active notices", crossedCount)
	}
	exec(`INSERT INTO notification_push_devices(user_id,expo_token,revoke_hash,platform,language) VALUES($1,$2,$3,'ios','ro')`, viewer, "ExpoPushToken["+viewer.String()+"]", strings.Repeat("c", 64))

	buy := func(holder, eventID, tierID pgtype.UUID, quantity int, at time.Time) error {
		tx, err := pool.Begin(ctx)
		if err != nil {
			return err
		}
		defer tx.Rollback(ctx)
		var order pgtype.UUID
		err = tx.QueryRow(ctx, `INSERT INTO orders(user_id,event_id,email,status,total_amount) VALUES($1,$2,'test@example.invalid','pending',10) RETURNING id`, holder, eventID).Scan(&order)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash,created_at)
			SELECT $1,$2,$3,replace(gen_random_uuid()::text,'-',''),$4 FROM generate_series(1,$5)`, order, tierID, holder, at, quantity)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE orders SET status='completed',completed_at=$2 WHERE id=$1`, order, at)
		if err != nil {
			return err
		}
		if err = db.New(tx).CreateTicketPurchaseNotification(ctx, order); err != nil {
			return err
		}
		return tx.Commit(ctx)
	}
	list := func(user pgtype.UUID) []db.ListNotificationsRow {
		rows, err := q.ListNotifications(ctx, db.ListNotificationsParams{UserID: user, Limit: 100})
		check(err)
		return rows
	}
	aggregate := func(eventID pgtype.UUID) db.ListNotificationsRow {
		t.Helper()
		var rows []db.ListNotificationsRow
		for _, row := range list(viewer) {
			if row.Type == "friend_event_tickets" && row.EventID == eventID {
				rows = append(rows, row)
			}
		}
		if len(rows) != 1 {
			t.Fatalf("want exactly one social notice for %s, got %d", eventID.String(), len(rows))
		}
		return rows[0]
	}
	now := time.Now()
	check(buy(people[1], event, tier, 2, now.Add(-31*24*time.Hour)))
	check(buy(people[2], event, tier, 1, now.Add(-30*24*time.Hour)))
	first := aggregate(event)
	if first.FriendCount != 2 || first.ActivityVersion != 2 {
		t.Fatalf("initial count/version %d/%d", first.FriendCount, first.ActivityVersion)
	}
	snapshot, err := q.NotificationReadSnapshot(ctx)
	check(err)
	check(q.MarkObservedNotificationsRead(ctx, db.MarkObservedNotificationsReadParams{UserID: viewer, Snapshot: snapshot}))
	check(buy(people[2], event, tier, 1, now.Add(-time.Minute)))
	if second := aggregate(event); !second.ReadAt.Valid || second.ActivityVersion != first.ActivityVersion {
		t.Fatal("extra ticket changed the activity")
	}
	check(buy(people[3], event, tier, 1, now))
	next := aggregate(event)
	if next.ID != first.ID || next.FriendCount != 3 || next.ReadAt.Valid || next.ActivityVersion != 3 || list(viewer)[0].ID != first.ID {
		t.Fatal("two to three did not reactivate the same row")
	}
	check(q.MarkObservedNotificationsRead(ctx, db.MarkObservedNotificationsReadParams{UserID: viewer, Snapshot: snapshot}))
	check(q.MarkNotificationRead(ctx, db.MarkNotificationReadParams{UserID: viewer, ID: first.ID, ObservedVersion: first.ActivityVersion}))
	check(q.MarkNotificationRead(ctx, db.MarkNotificationReadParams{UserID: viewer, ID: first.ID, ObservedVersion: 999}))
	if aggregate(event).ReadAt.Valid {
		t.Fatal("old or future acknowledgement marked the new version")
	}
	check(q.MarkNotificationRead(ctx, db.MarkNotificationReadParams{UserID: viewer, ID: next.ID, ObservedVersion: next.ActivityVersion}))
	check(q.MarkNotificationRead(ctx, db.MarkNotificationReadParams{UserID: viewer, ID: next.ID, ObservedVersion: first.ActivityVersion}))
	if !aggregate(event).ReadAt.Valid {
		t.Fatal("late ACK regressed read state")
	}

	var wg sync.WaitGroup
	failures := make(chan error, 2)
	for i := 4; i <= 5; i++ {
		wg.Go(func() { failures <- buy(people[i], event, tier, 1, now.Add(-time.Hour)) })
	}
	wg.Wait()
	close(failures)
	for err := range failures {
		check(err)
	}
	after := aggregate(event)
	if after.FriendCount != 5 || after.ActivityVersion != 5 || !after.LastActivityAt.Time.Equal(next.LastActivityAt.Time) {
		t.Fatal("lost concurrent acquisition or activity time went backward")
	}
	exec(`UPDATE users SET show_attendance_publicly=FALSE WHERE id=$1`, people[1])
	exec(`UPDATE tickets SET is_validated=TRUE WHERE user_id=$1`, people[2])
	exec(`UPDATE orders SET status='refunded' WHERE user_id=$1 AND event_id=$2`, people[3], event)
	if row := aggregate(event); row.FriendCount != 3 || row.ActivityVersion != 5 {
		t.Fatal("privacy, refund or entry changed the wrong state")
	}
	check(buy(people[6], event, tier, 1, now))
	exec(`INSERT INTO friendships(user_id,friend_id,status) VALUES($1,$2,'accepted')`, viewer, people[6])
	if row := aggregate(event); row.FriendCount != 4 || row.ActivityVersion != 5 {
		t.Fatal("an older purchase should appear silently after accepting friendship")
	}
	check(buy(people[2], secondEvent, secondTier, 1, now))
	gift, err := pool.Begin(ctx)
	check(err)
	defer gift.Rollback(ctx)
	var giftOrder, giftTicket, transfer pgtype.UUID
	check(gift.QueryRow(ctx, `INSERT INTO orders(user_id,event_id,email,status,total_amount) VALUES($1,$2,'gift@example.invalid','completed',10) RETURNING id`, people[3], secondEvent).Scan(&giftOrder))
	check(gift.QueryRow(ctx, `INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash)
		VALUES($1,$2,$3,replace(gen_random_uuid()::text,'-','')) RETURNING id`, giftOrder, secondTier, people[3]).Scan(&giftTicket))
	_, err = gift.Exec(ctx, `INSERT INTO outing_ticket_recipients(order_id,ordinal,decision_round,event_id,recipient_id,recipient_name,ticket_id)
		VALUES($1,0,1,$2,$3,'Recipient',$4)`, giftOrder, secondEvent, people[4], giftTicket)
	check(err)
	check(gift.QueryRow(ctx, `INSERT INTO ticket_transfers(ticket_id,sender_id,recipient_id,request_id,recipient_email,expires_at)
		VALUES($1,$2,$3,gen_random_uuid(),'gift@example.invalid',now()+interval '1 day') RETURNING id`, giftTicket, people[3], people[4]).Scan(&transfer))
	check(gift.Commit(ctx))
	if row := aggregate(secondEvent); row.FriendCount != 1 || row.ActivityVersion != 1 {
		t.Fatal("pending gift counted the buyer or recipient")
	}
	claim, err := pool.Begin(ctx)
	check(err)
	defer claim.Rollback(ctx)
	_, err = claim.Exec(ctx, `UPDATE tickets SET user_id=$2,validation_hash=replace(gen_random_uuid()::text,'-',''),validation_generation=validation_generation+1 WHERE id=$1`, giftTicket, people[4])
	check(err)
	_, err = claim.Exec(ctx, `UPDATE ticket_transfers SET status='accepted',responded_at=clock_timestamp() WHERE id=$1`, transfer)
	check(err)
	check(claim.Commit(ctx))
	if row := aggregate(secondEvent); row.FriendCount != 2 || row.ActivityVersion != 2 {
		t.Fatal("gift did not count the confirmed owner exactly once")
	}
	check(buy(viewer, secondEvent, secondTier, 1, now))
	check(buy(viewer, secondEvent, secondTier, 1, now))
	if aggregate(secondEvent).ID == next.ID {
		t.Fatal("two editions share an identity")
	}
	var purchases, socialPushes int
	for _, row := range list(viewer) {
		if row.EventID == secondEvent && row.Type == "ticket_purchased" {
			purchases++
		}
	}
	check(pool.QueryRow(ctx, `SELECT count(*) FROM notification_push_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.user_id=$1 AND n.type='friend_event_tickets'`, viewer).Scan(&socialPushes))
	if purchases != 2 || socialPushes != 0 {
		t.Fatalf("transactional confirmations %d, social pushes %d", purchases, socialPushes)
	}
	exec(`UPDATE events SET status='cancelled' WHERE id=$1`, event)
	for _, row := range list(viewer) {
		if row.EventID == event && row.Type == "friend_event_tickets" {
			t.Fatal("cancelled event remains visible")
		}
	}

	requester := people[1]
	exec(`DELETE FROM friendships WHERE user_id=$1 AND friend_id=$2`, viewer, requester)
	acceptances := func() []db.ListNotificationsRow {
		rows := []db.ListNotificationsRow{}
		for _, row := range list(requester) {
			if row.Type == "friend_accepted" && row.ActorID == viewer {
				rows = append(rows, row)
			}
		}
		return rows
	}
	request := func() db.ListNotificationsRow {
		t.Helper()
		_, err := q.CreateFriendRequest(ctx, db.CreateFriendRequestParams{UserID: requester, FriendID: viewer})
		check(err)
		var rows []db.ListNotificationsRow
		for _, row := range list(viewer) {
			if row.Type == "friend_request" && row.ActorID == requester {
				rows = append(rows, row)
			}
		}
		if len(rows) != 1 {
			t.Fatalf("want one request, got %d", len(rows))
		}
		return rows[0]
	}
	requestA := request()
	if again := request(); again.ID != requestA.ID {
		t.Fatal("replay created a request")
	}
	respond := db.RespondToCurrentFriendRequestParams{Response: "accepted", RequesterID: requester, RecipientID: viewer, NotificationID: requestA.ID}
	result, err := q.RespondToCurrentFriendRequest(ctx, respond)
	check(err)
	if !result.Changed {
		t.Fatal("request A could not be accepted")
	}
	acceptedA := acceptances()
	if len(acceptedA) != 1 || acceptedA[0].FriendshipRequestID != requestA.FriendshipRequestID {
		t.Fatal("the sender should see one acceptance for request A")
	}
	for _, row := range list(viewer) {
		if row.ID == requestA.ID {
			t.Fatal("accepted request visible as pending")
		}
	}
	_, err = q.RemoveFriend(ctx, db.RemoveFriendParams{UserID: viewer, FriendID: requester})
	check(err)
	if len(acceptances()) != 0 {
		t.Fatal("unfriend did not retire the old acceptance for the sender")
	}
	requestB := request()
	if requestB.ID == requestA.ID || requestB.FriendshipRequestID == requestA.FriendshipRequestID {
		t.Fatal("request cycle reused")
	}
	result, err = q.RespondToCurrentFriendRequest(ctx, respond)
	check(err)
	if result.Changed {
		t.Fatal("a response to request A changed request B")
	}
	if row := request(); row.ID != requestB.ID || row.ReadAt.Valid {
		t.Fatal("old notification affected the active request")
	}
	if len(acceptances()) != 0 {
		t.Fatal("sending request B made the acceptance for A visible again")
	}
	respond.NotificationID = requestB.ID
	result, err = q.RespondToCurrentFriendRequest(ctx, respond)
	check(err)
	if !result.Changed {
		t.Fatal("request B could not be accepted")
	}
	acceptedB := acceptances()
	if len(acceptedB) != 1 || acceptedB[0].ID == acceptedA[0].ID || acceptedB[0].FriendshipRequestID != requestB.FriendshipRequestID {
		t.Fatal("the sender should see only the acceptance for request B")
	}
	req := httptest.NewRequest("GET", "/notifications/"+requestA.ID.String(), nil)
	route := chi.NewRouteContext()
	route.URLParams.Add("id", requestA.ID.String())
	req = req.WithContext(context.WithValue(context.WithValue(req.Context(), auth.UserIDKey, viewer.String()), chi.RouteCtxKey, route))
	w := httptest.NewRecorder()
	(&PushService{Pool: pool}).HandleNotification(w, req)
	if w.Code != 404 {
		t.Fatalf("stale notification deep link returned %d", w.Code)
	}
}

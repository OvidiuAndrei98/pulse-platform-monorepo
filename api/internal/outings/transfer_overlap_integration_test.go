package outings

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	db "pulse-api/db/generated"
	"pulse-api/internal/notifications"
	"pulse-api/internal/tickets"
)

func validateOnline(f fixture) int {
	h := tickets.NewHandler(db.New(f.pool), f.pool, "https://test.invalid")
	r := request("POST", "/", map[string]string{"validationHash": f.initialHash}, f.users[2])
	route := chi.NewRouteContext()
	route.URLParams.Add("id", sid(f.event))
	r = r.WithContext(context.WithValue(r.Context(), chi.RouteCtxKey, route))
	w := httptest.NewRecorder()
	h.HandleValidateTicket(w, r)
	return w.Code
}

func TestOnlineScanRacesTransfer(t *testing.T) {
	f := seed(t)
	x := createInvitation(t, f)
	start := make(chan struct{})
	scan, transfer := make(chan int, 1), make(chan int, 1)
	go func() { <-start; scan <- validateOnline(f) }()
	go func() {
		<-start
		transfer <- f.call("POST", "/transfers/"+x.ID+"/respond", map[string]string{"status": "accepted"}, f.users[1]).Code
	}()
	close(start)
	scanned, moved := <-scan, <-transfer
	owner, hash, generation, used := storedTicket(t, f)
	switch {
	case scanned == 200 && moved == 409 && owner == f.users[0] && generation == 0 && hash == f.initialHash && used:
	case scanned == 404 && moved == 200 && owner == f.users[1] && generation == 1 && hash != f.initialHash && !used:
	default:
		t.Fatalf("scan=%d transfer=%d generation=%d used=%v", scanned, moved, generation, used)
	}
}

func TestOnlineScanWaitsForCommittedCancellationOrRefund(t *testing.T) {
	for _, change := range []string{"cancellation", "refund"} {
		t.Run(change, func(t *testing.T) {
			f := seed(t)
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			tx, err := f.pool.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(context.Background())
			if change == "cancellation" {
				_, err = tx.Exec(ctx, `UPDATE events SET status='cancelled' WHERE id=$1`, f.event)
			} else {
				_, err = tx.Exec(ctx, `UPDATE orders SET status='refunded' WHERE id=$1`, f.order)
			}
			if err != nil {
				t.Fatal(err)
			}
			result := make(chan int, 1)
			go func() { result <- validateOnline(f) }()
			for {
				select {
				case code := <-result:
					t.Fatalf("scan completed before %s committed: %d", change, code)
				default:
				}
				var blocked bool
				if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT FROM pg_locks WHERE NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid)))`).Scan(&blocked); err != nil {
					t.Fatal(err)
				}
				if blocked {
					break
				}
				time.Sleep(10 * time.Millisecond)
			}
			if err = tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			code := <-result
			_, hash, generation, used := storedTicket(t, f)
			if code != 404 || generation != 0 || hash != f.initialHash || used {
				t.Fatalf("invalid scan after %s: %d, generation=%d used=%v", change, code, generation, used)
			}
		})
	}
}

func TestRoutineCompletionDoesNotNotifyTicketHolders(t *testing.T) {
	f := seed(t)
	mustExec(t, f.pool, "UPDATE events SET status='completed' WHERE id=$1", f.event)
	var total int
	if err := f.pool.QueryRow(t.Context(), `SELECT count(*) FROM notifications WHERE user_id=$1
		AND type IN ('ticket_program_changed','order_program_changed')`, f.users[0]).Scan(&total); err != nil || total != 0 {
		t.Fatalf("routine completion created %d ticket alerts: %v", total, err)
	}
}

func TestProgramNoticeCapturesEditAndStopsLinkingAfterCancellation(t *testing.T) {
	f := seed(t)
	var oldTime, newTime string
	if err := f.pool.QueryRow(t.Context(), `UPDATE events SET start_time=start_time+interval '30 minutes',
		location_name='Club X' WHERE id=$1 RETURNING
		to_char((start_time-interval '30 minutes') AT TIME ZONE 'Europe/Bucharest','HH24:MI'),
		to_char(start_time AT TIME ZONE 'Europe/Bucharest','HH24:MI')`, f.event).Scan(&oldTime, &newTime); err != nil {
		t.Fatal(err)
	}
	inbox := notifications.NewHandler(db.New(f.pool))
	list := func() []notifications.NotificationResponse {
		w := httptest.NewRecorder()
		inbox.HandleList(w, request("GET", "/", nil, f.users[0]))
		want(t, w, 200)
		var result notifications.ListResponse
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result.Items
	}
	items := list()
	if len(items) != 1 {
		t.Fatalf("got %d notifications for one edit", len(items))
	}
	first := items[0]
	if first.EventID != sid(f.event) || first.EventTitle != "Outing test" || first.EventChange == nil {
		t.Fatalf("missing edit: %+v", first)
	}
	for _, body := range []string{first.EventChange.RO, first.EventChange.EN} {
		for _, value := range []string{oldTime, newTime, "Venue, Bucuresti", "Club X, Bucuresti"} {
			if !strings.Contains(body, value) {
				t.Fatalf("missing %q in %q", value, body)
			}
		}
	}
	mustExec(t, f.pool, `UPDATE events SET title='Renamed',location_name='Club Y' WHERE id=$1`, f.event)
	mustExec(t, f.pool, `UPDATE events SET status='cancelled' WHERE id=$1`, f.event)
	latest := list()
	if len(latest) != 3 || latest[0].EventID != "" || latest[0].EventTitle != "Renamed" ||
		latest[0].EventChange == nil || !strings.Contains(latest[0].EventChange.EN, "cancelled") {
		t.Fatalf("unexpected cancellation: %+v", latest)
	}
	push := &notifications.PushService{Pool: f.pool}
	r := chi.NewRouter()
	r.Get("/{id}", push.HandleNotification)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, request("GET", "/"+first.ID, nil, f.users[0]))
	want(t, w, 200)
	var detail notifications.NotificationResponse
	if err := json.Unmarshal(w.Body.Bytes(), &detail); err != nil || detail.EventID != "" ||
		detail.EventTitle != first.EventTitle || detail.EventChange == nil || *detail.EventChange != *first.EventChange {
		t.Fatalf("original edit was lost: %+v, %v", detail, err)
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, request("GET", "/"+first.ID, nil, f.users[1]))
	want(t, w, 404)
}

func TestProgramNoticeOnCancellationApprovalBeforeRefundsFinish(t *testing.T) {
	for _, booking := range []string{"paid", "free"} {
		t.Run(booking, func(t *testing.T) {
			f := seed(t)
			mustExec(t, f.pool, "UPDATE events SET status='cancel_pending' WHERE id=$1", f.event)
			if booking == "free" {
				mustExec(t, f.pool, `UPDATE orders SET status='refunded',total_amount=0,refund_origin='event_cancellation' WHERE id=$1`, f.order)
			}
			mustExec(t, f.pool, "UPDATE events SET status='refunding' WHERE id=$1", f.event)
			mustExec(t, f.pool, "UPDATE events SET status='cancelled' WHERE id=$1", f.event)
			var pending, approved, total int
			err := f.pool.QueryRow(t.Context(), `SELECT count(*) FILTER(WHERE program_change->>'status'='cancel_pending'),
				count(*) FILTER(WHERE program_change->>'status'='refunding'), count(*)
				FROM notification_details WHERE user_id=$1 AND type='ticket_program_changed' AND target_event_id IS NULL`,
				f.users[0]).Scan(&pending, &approved, &total)
			if err != nil || pending != 1 || approved != 1 || total != 2 {
				t.Fatalf("pending=%d approved=%d total=%d err=%v", pending, approved, total, err)
			}
		})
	}
}

func TestProgramNoticeNamesChangedSessions(t *testing.T) {
	f := seed(t)
	mustExec(t, f.pool, `UPDATE events SET start_time='2032-11-01T18:00:00Z', end_time='2032-11-03T03:00:00Z',
		program=jsonb_build_object('mode','daily','sessions',jsonb_build_array(
		jsonb_build_object('id',gen_random_uuid(),'date','2032-11-01','startTime','2032-11-01T20:00:00Z','endTime','2032-11-02T03:00:00Z'),
		jsonb_build_object('id',gen_random_uuid(),'date','2032-11-02','startTime','2032-11-02T20:00:00Z','endTime','2032-11-03T03:00:00Z')))
		WHERE id=$1`, f.event)
	mustExec(t, f.pool, `UPDATE events SET program=jsonb_set(jsonb_set(program,'{sessions,0,startTime}',
		'"2032-11-01T21:00:00Z"'),'{sessions,1,cancelled}','true') WHERE id=$1`, f.event)
	w := httptest.NewRecorder()
	notifications.NewHandler(db.New(f.pool)).HandleList(w, request("GET", "/", nil, f.users[0]))
	want(t, w, 200)
	var inbox notifications.ListResponse
	if err := json.Unmarshal(w.Body.Bytes(), &inbox); err != nil || len(inbox.Items) != 2 || inbox.Items[0].EventChange == nil {
		t.Fatalf("expected one notice per edit: %v, %v", inbox.Items, err)
	}
	summary := inbox.Items[0].EventChange
	if !strings.Contains(summary.EN, "1 November, the session starts at 23:00 instead of 22:00") || !strings.Contains(summary.RO, "S-a anulat sesiunea din 2 noiembrie, ora 22:00") {
		t.Fatalf("missing session details: %+v", summary)
	}
}

func TestTicketProgramChangeNotifiesBuyerAndHolder(t *testing.T) {
	f := seed(t)
	x := createInvitation(t, f)
	want(t, f.call("POST", "/transfers/"+x.ID+"/respond", map[string]string{"status": "accepted"}, f.users[1]), 200)
	// Two tickets on one order do not create two alerts to either party.
	mustExec(t, f.pool, `INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash)
 VALUES($1,$2,$3,encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'))`, f.order, f.tier, f.users[1])
	mustExec(t, f.pool, `UPDATE events SET start_time=start_time+interval '10 minutes' WHERE id=$1`, f.event)
	mustExec(t, f.pool, `UPDATE events SET start_time=start_time WHERE id=$1`, f.event)
	var buyer, holder, total int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FILTER(WHERE user_id=$2 AND type='order_program_changed'),
 count(*) FILTER(WHERE user_id=$3 AND type='ticket_program_changed'), count(*) FROM notification_inbox
 WHERE event_id=$1 AND type IN ('order_program_changed','ticket_program_changed') AND friend_group_id IS NULL`,
		f.event, f.users[0], f.users[1]).Scan(&buyer, &holder, &total); err != nil || buyer != 1 || holder != 1 || total != 2 {
		t.Fatalf("program notices buyer=%d holder=%d total=%d err=%v", buyer, holder, total, err)
	}
}

func TestSessionRestrictedTicketCannotProduceOfflinePack(t *testing.T) {
	f := seed(t)
	session := key(t, f)
	mustExec(t, f.pool, `UPDATE events SET program=jsonb_build_object('mode','daily','sessions',jsonb_build_array(
 jsonb_build_object('id',$2::uuid,'date',(start_time AT TIME ZONE 'Europe/Bucharest')::date,
 'startTime',start_time,'endTime',end_time))) WHERE id=$1`, f.event, session)
	mustExec(t, f.pool, `UPDATE ticket_types SET session_ids=ARRAY[$2::uuid] WHERE id=$1`, f.tier, session)
	w := snapshot(t, f)
	if w.Code != 409 || !bytes.Contains(w.Body.Bytes(), []byte("SESSION_REQUIRES_ONLINE_VALIDATION")) {
		t.Fatalf("expected online only, got %d", w.Code)
	}
	var exposed bool
	if err := f.pool.QueryRow(context.Background(), `SELECT t.offline_credential_exposed OR e.ticket_transfers_locked
 FROM tickets t,events e WHERE e.id=$1 AND t.id=$2`, f.event, f.ticket).Scan(&exposed); err != nil || exposed {
		t.Fatalf("unexpected offline side effect %v", err)
	}
}

func TestTransferCannotDuplicateAnExistingAdmission(t *testing.T) {
	f := seed(t)
	offer := createInvitation(t, f)
	// Keep sender responses indistinguishable regardless of the account behind the email.
	second := rowID(t, f.pool, `INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash)
 VALUES($1,$2,$3,encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex')) RETURNING id`, f.order, f.tier, f.users[1])
	want(t, f.call("POST", "/transfers/"+offer.ID+"/respond", map[string]string{"status": "accepted"}, f.users[1]), 409)
	owner, hash, generation, _ := storedTicket(t, f)
	if owner != f.users[0] || hash != f.initialHash || generation != 0 {
		t.Fatal("duplicate ownership rotated the sender credential")
	}
	var count int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM tickets WHERE id=$1 AND user_id=$2`, second, f.users[1]).Scan(&count); err != nil || count != 1 {
		t.Fatalf("existing admission changed: %v", err)
	}
	want(t, f.call("POST", "/transfers/"+offer.ID+"/respond", map[string]string{"status": "declined"}, f.users[1]), 200)
}

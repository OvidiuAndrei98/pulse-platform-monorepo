package adminops

import (
	"context"
	"encoding/base32"
	"github.com/jackc/pgx/v5"
	"pulse-api/internal/email"
	"testing"
	"time"
)

func TestControls(t *testing.T) {
	ctx := context.Background()
	h := isolated(t)
	user := testUser(t, h)
	event, kind := fixture(t, h, user)
	other, _ := fixture(t, h, user)
	a := Actor{ID: user, Role: "owner", Fresh: true}
	run(t, h, "insert into admin_members(user_id,role)values($1,'owner')", user)
	run(t, h, "insert into admin_recipients(user_id,inbox)values($1,true)", user)
	pending := order(t, h, event, kind, 1)
	run(t, h, "update orders set status='pending',completed_at=null where id=$1", pending)
	zone := scalar(t, h, "insert into wardrobe_zones(event_id,name,prefix,kind,capacity)values($1,'Main','A','any',1) returning id::text", event)
	t.Cleanup(func() {
		run(t, h, "delete from wardrobe_deposits where event_id=$1", event)
		run(t, h, "delete from wardrobe_zones where event_id=$1", event)
		run(t, h, "delete from admin_control_notices where recipient=$1", user)
		run(t, h, "delete from admin_controls where actor=$1", user)
		run(t, h, "delete from admin_previews where actor=$1", user)
	})
	run(t, h, `with slot as(insert into wardrobe_slots(zone_id,number)values($1,1) returning id)
 insert into wardrobe_deposits(zone_id,slot_id,event_id,request_id,request_hash,status,items,remaining)
 select $1,id,$2,gen_random_uuid(),'test','stored','[]','[]' from slot`, zone, event)
	run(t, h, "insert into studio_gate_rejections(event_id,gate_id,bucket,refusals)values($1,'A',now(),21)", event)
	monitor(t, h)
	if scalar(t, h, "select count(*)::text from admin_cases where event_id=$1 and rule in ('storage','access')", event) != "2" {
		t.Fatal("gate and capacity")
	}
	req := Transition{ID: zero, Action: "preview", Until: stamp(time.Now().Add(time.Hour)), Options: map[string]string{"decision": "configure", "mode": "emergency", "audience": "events", "module": "all", "subject": event, "message_ro": "Pauză temporară", "message_en": "Temporarily paused", "starts_at": stamp(time.Now().Add(-1 * time.Minute))}, Reason: "Pilot check"}
	do := func(a Actor, req Transition) (*Dataset, error) {
		d := newData()
		err := pgx.BeginFunc(ctx, h.Pool, func(tx pgx.Tx) error { _, err := h.apply(ctx, tx, a, req, d); return err })
		return d, err
	}
	if _, err := do(Actor{Role: "technical", Fresh: true}, req); err != forbidden {
		t.Fatal(err)
	}
	execute := func(r Transition) {
		d, err := do(a, r)
		if err != nil {
			t.Fatal(err)
		}
		r.Action = "activate"
		r.Value = d.Rows[0].Target
		changed := r
		changed.Reason = "Different reason"
		if _, err = do(a, changed); err != conflict {
			t.Fatal("tampered preview", err)
		}
		if _, err = do(a, r); err != nil {
			t.Fatal(err)
		}
		if _, err = do(a, r); err != conflict {
			t.Fatal("double tap", err)
		}
	}
	execute(req)
	req.Revision = 1
	req.Options["starts_at"] = stamp(time.Now().Add(10 * time.Minute))
	if _, err := do(a, req); err != conflict {
		t.Fatal("future replacement released active stop", err)
	}
	req.Options["starts_at"] = stamp(time.Now().Add(-1 * time.Minute))
	blocked := func(env, ev, op string) bool {
		return scalar(t, h, "select coalesce(spottr_pause($1,$2,id,organizer_id,null),'') from events where id=$3", env, op, ev) != ""
	}
	for _, op := range []string{"sales", "promotion", "invites", "groupBooking"} {
		if !blocked("test", event, op) || blocked("test", other, op) || blocked("live", event, op) {
			t.Fatal("scope", op)
		}
	}
	run(t, h, "update orders set status='completed',completed_at=now() where id=$1", pending)
	issue(t, h, pending, kind, 1)
	run(t, h, "update tickets set is_validated=true,validated_at=now() where order_id=$1", pending)
	run(t, h, "update wardrobe_deposits set status='returned',returned_at=now() where event_id=$1", event)
	d := newData()
	if err := h.controls(ctx, a, Filter{}, d); err != nil || len(d.Rows) != 2 {
		t.Fatal(err)
	}
	execute(Transition{ID: d.Rows[1].ID, Revision: 1, Action: "preview", Reason: "Review passed", Options: map[string]string{"decision": "resume"}})
	if blocked("test", event, "sales") {
		t.Fatal("resume")
	}
	req.Revision = 2
	req.Options["mode"] = "feature"
	req.Options["module"] = "groupBooking"
	req.Options["percentage"] = "0"
	execute(req)
	if !blocked("test", event, "groupBooking") || blocked("test", event, "sales") {
		t.Fatal("flag scope")
	}
	execute(Transition{ID: scalar(t, h, "select id::text from admin_controls where actor=$1 and revision=3", user), Revision: 3, Action: "preview", Reason: "Rollback pilot", Options: map[string]string{"decision": "rollback"}})
	if blocked("test", event, "groupBooking") {
		t.Fatal("rollback")
	}
}
func TestDeliveryUnavailable(t *testing.T) {
	h := isolated(t)
	user := testUser(t, h)
	event, kind := fixture(t, h, user)
	ctx := context.Background()
	h.keys[user] = base32.StdEncoding.EncodeToString([]byte("12345678901234567890"))
	run(t, h, "insert into admin_members(user_id,role)values($1,'owner')", user)
	run(t, h, "insert into admin_recipients(user_id,inbox,email,quiet_from,quiet_to)values($1,true,true,0,0)", user)
	id := order(t, h, event, kind, 1)
	calls := 0
	h.Mail = func(ctx context.Context, to, path string) error { calls++; return email.ErrDeliveryUncertain }
	monitor(t, h)
	h.dispatch(ctx)
	monitor(t, h)
	h.dispatch(ctx)
	if calls != 1 || scalar(t, h, "select state from admin_deliveries where recipient=$1 and channel='email'", user) != "uncertain" {
		t.Fatal("ambiguous SMTP", calls)
	}
	issue(t, h, id, kind, 1)
	monitor(t, h)
	var cid string
	var rev int
	if err := h.Pool.QueryRow(ctx, "select id::text,revision from admin_cases where event_id=$1", event).Scan(&cid, &rev); err != nil {
		t.Fatal(err)
	}
	err := pgx.BeginFunc(ctx, h.Pool, func(tx pgx.Tx) error {
		_, err := h.caseAction(ctx, tx, Actor{ID: user, Role: "owner"}, Transition{ID: cid, Revision: rev, Action: "claim"})
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	rev++
	err = pgx.BeginFunc(ctx, h.Pool, func(tx pgx.Tx) error {
		_, err := h.caseAction(ctx, tx, Actor{ID: user, Role: "owner"}, Transition{ID: cid, Revision: rev, Action: "snooze", Until: stamp(time.Now().Add(time.Hour))})
		return err
	})
	if err != conflict {
		t.Fatal("snoozed cleared case", err)
	}
	run(t, h, "update orders set user_id=$1,email=(select email from users where id=$1),ticket_email_sent_at=now() where id=$2", user, id)
	run(t, h, "update tickets set user_id=$1 where order_id=$2", user, id)
	eligible := func() string {
		return scalar(t, h, "select count(*)::text from orders o join users u on u.id=o.user_id join events e on e.id=o.event_id where o.id=$1 and "+canResend, id, false)
	}
	if eligible() != "1" {
		t.Fatal("resend baseline")
	}
	run(t, h, "update orders set stripe_refund_status='pending' where id=$1", id)
	if eligible() != "0" {
		t.Fatal("refund pending")
	}
}

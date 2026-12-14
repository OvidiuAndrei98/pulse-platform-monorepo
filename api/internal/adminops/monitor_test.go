package adminops

import (
	"context"
	"github.com/jackc/pgx/v5"
	"strings"
	"sync"
	"testing"
)

func scalar(t *testing.T, h *Handler, sql string, args ...any) string {
	t.Helper()
	var x string
	if err := h.Pool.QueryRow(context.Background(), sql, args...).Scan(&x); err != nil {
		t.Fatal(err)
	}
	return x
}
func fixture(t *testing.T, h *Handler, user string) (string, string) {
	event := scalar(t, h, `insert into events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,status) values($1,'Local test','techno','Test','Bucuresti','indoor',44,25,now()-interval '10 minutes',now()+interval '1 hour','published') returning id::text`, user)
	t.Cleanup(func() {
		for _, sql := range []string{"delete from admin_deliveries where case_id in(select id from admin_cases where event_id=$1)", "delete from admin_case_history where case_id in(select id from admin_cases where event_id=$1)", "delete from admin_cases where event_id=$1", "delete from invitation_tickets where event_id=$1", "delete from tickets where order_id in (select id from orders where event_id=$1)", "delete from order_items where order_id in (select id from orders where event_id=$1)", "delete from orders where event_id=$1", "delete from ticket_types where event_id=$1", "delete from events where id=$1"} {
			run(t, h, sql, event)
		}
	})
	kind := scalar(t, h, `insert into ticket_types(event_id,name,price_ron,capacity,start_sales,end_sales)values($1,'General',10,2000,now()-interval '1 day',now()+interval '1 hour') returning id::text`, event)
	return event, kind
}
func order(t *testing.T, h *Handler, event, kind string, q int) string {
	id := scalar(t, h, `insert into orders(event_id,email,total_amount,status,completed_at,stripe_livemode)values($1,'test@example.invalid',$2,'completed',now()-interval '3 minutes',false) returning id::text`, event, q*10)
	run(t, h, `insert into order_items(order_id,ticket_type_id,quantity,unit_price_ron) values($1,$2,$3,10)`, id, kind, q)
	return id
}
func issue(t *testing.T, h *Handler, id, kind string, q int) {
	run(t, h, `insert into tickets(order_id,ticket_type_id,validation_hash)select $1,$2,gen_random_uuid()::text from generate_series(1,$3::int)`, id, kind, q)
}
func monitor(t *testing.T, h *Handler) {
	t.Helper()
	if err := h.tick(context.Background()); err != nil {
		t.Fatal(err)
	}
}
func TestCases(t *testing.T) {
	h := isolated(t)
	ctx := context.Background()
	user := testUser(t, h)
	event, kind := fixture(t, h, user)
	run(t, h, "insert into admin_members(user_id,role)values($1,'owner')", user)
	run(t, h, "insert into admin_recipients(user_id)values($1)", user)
	id := order(t, h, event, kind, 2)
	issue(t, h, id, kind, 1)
	monitor(t, h)
	rule := func() string {
		return scalar(t, h, "select coalesce(string_agg(severity||'/'||impact,','),'') from admin_cases where event_id=$1 and cleared_at is null", event)
	}
	if rule() != "urgent/1" {
		t.Fatal(rule())
	}
	second, third := order(t, h, event, kind, 23), order(t, h, event, kind, 25)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := h.tick(ctx); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	monitor(t, h)
	if rule() != "critical/49" {
		t.Fatal(rule())
	}
	if scalar(t, h, "select count(*)::text from admin_deliveries where recipient=$1", user) != "2" {
		t.Fatal("delivery dedup")
	}
	a := Actor{ID: user, Role: "owner", Fresh: true}
	for _, f := range []Filter{{View: "search", Term: id}, {View: "orders", ID: id}, {View: "overview"}, {View: "alerts"}, {View: "orders"}} {
		d := newData()
		if err := h.read(ctx, a, f, d); err != nil || len(d.Rows) == 0 {
			t.Fatal(f.View, err)
		}
	}
	if err := h.lookup(ctx, a, Filter{Term: strings.Repeat("a", 64)}, newData()); err == nil {
		t.Fatal("raw credential accepted")
	}
	incident := scalar(t, h, "select id::text from admin_cases where event_id=$1", event)
	if err := h.read(ctx, a, Filter{View: "alerts", ID: incident}, newData()); err != nil {
		t.Fatal(err)
	}
	ch := make(chan error, 2)
	for i := 0; i < 2; i++ {
		go func() {
			ch <- pgx.BeginFunc(ctx, h.Pool, func(tx pgx.Tx) error {
				_, err := h.caseAction(ctx, tx, a, Transition{Action: "claim", ID: incident, Revision: 2})
				return err
			})
		}()
	}
	if (<-ch == nil) == (<-ch == nil) {
		t.Fatal("exactly one claimant required")
	}
	issue(t, h, id, kind, 1)
	issue(t, h, second, kind, 23)
	issue(t, h, third, kind, 25)
	invite := func(q int) {
		run(t, h, `insert into invitation_tickets(event_id,ticket_type_id,created_by,label,validation_hash)select $1,$2,$3,'Test',gen_random_uuid()::text from generate_series(1,$4::int)`, event, kind, user, q)
	}
	invite(110)
	monitor(t, h)
	details := newData()
	if err := h.read(ctx, a, Filter{View: "alerts", ID: incident}, details); err != nil {
		t.Fatal(err)
	}
	linked := 0
	for _, r := range details.Rows {
		if r.Kind == "order" {
			linked++
		}
	}
	if linked != 3 {
		t.Fatal("order history lost after resolution", linked)
	}
	if rule() != "" {
		t.Fatal(rule())
	}
	invite(1)
	monitor(t, h)
	if rule() != "warning/111" {
		t.Fatal(rule())
	}
	invite(389)
	monitor(t, h)
	if rule() != "warning/500" {
		t.Fatal(rule())
	}
	run(t, h, "update orders set stripe_refund_needs_attention=true where id=$1", id)
	monitor(t, h)
	if !strings.Contains(rule(), "urgent/1") {
		t.Fatal("refund")
	}
	h.Env = "live"
	monitor(t, h)
	if scalar(t, h, `select count(*)::text from admin_cases where event_id=$1 and environment='live'`, event) != "0" {
		t.Fatal("test data crossed into live")
	}
}

func TestOperations(t *testing.T) {
	h := isolated(t)
	ctx := context.Background()
	user := testUser(t, h)
	event, kind := fixture(t, h, user)
	run(t, h, "insert into admin_members(user_id,role)values($1,'owner')", user)
	id := order(t, h, event, kind, 2)
	monitor(t, h)
	a := Actor{ID: user, Role: "owner", Fresh: true}
	for _, f := range []Filter{{View: "events", ID: event}, {View: "users", ID: user}, {View: "rules"}, {View: "health"}, {View: "orders", ID: id}, {View: "promotions"}} {
		if err := h.read(ctx, a, f, newData()); err != nil {
			t.Errorf("%s %v", f.View, err)
		}
	}
	run(t, h, "update admin_cases set state='claimed',assignee=$1 where event_id=$2", user, event)
	run(t, h, "update admin_members set role='support' where user_id=$1", user)
	if scalar(t, h, "select state from admin_cases where event_id=$1", event) != "open" {
		t.Fatal("blocked case")
	}
}

func TestDelayedMailScope(t *testing.T) {
	h := isolated(t)
	user := testUser(t, h)
	event, kind := fixture(t, h, user)
	delayed := order(t, h, event, kind, 1)
	recent := order(t, h, event, kind, 1)
	refund := order(t, h, event, kind, 1)
	for _, id := range []string{delayed, recent, refund} {
		issue(t, h, id, kind, 1)
	}
	run(t, h, "update orders set ticket_email_attempts=3,completed_at=now()-interval '12 minutes' where event_id=$1", event)
	run(t, h, "update orders set completed_at=now() where id=$1", recent)
	run(t, h, "update orders set stripe_refund_status='pending' where id=$1", refund)
	monitor(t, h)
	cid := scalar(t, h, "select id::text from admin_cases where event_id=$1 and rule='delivery' and impact=1", event)
	d := newData()
	if err := h.alerts(context.Background(), Actor{ID: user, Role: "support"}, Filter{View: "alerts", ID: cid}, d); err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, r := range d.Rows {
		if r.Kind == "order" {
			n++
			if r.ID != delayed {
				t.Fatal("out of scope")
			}
		}
	}
	if n != 1 {
		t.Fatal("delayed mail count", n)
	}
}

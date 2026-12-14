package adminops

import (
	"context"
	"encoding/base32"
	"strings"
	"testing"
	"time"
)

func TestReportPeriods(t *testing.T) {
	for day, want := range map[string]int{"2026-03-29": 23, "2026-10-25": 25} {
		from, to, err := period(Filter{Start: day})
		if err != nil || int(to.Sub(*from).Hours()) != want {
			t.Fatal(day, err)
		}
	}
	for _, cell := range []string{"-7", " +1", "\r@SUM", "=formula"} {
		if safeCell(cell)[0] != '\'' {
			t.Fatal(cell)
		}
	}
}
func TestReportsAndEditions(t *testing.T) {
	h := isolated(t)
	ctx := context.Background()
	user := testUser(t, h)
	event, kind := fixture(t, h, user)
	a := Actor{ID: user, Role: "finance", Fresh: true}
	h.keys[user] = base32.StdEncoding.EncodeToString([]byte("12345678901234567890"))
	run(t, h, "insert into admin_members(user_id,role)values($1,'finance')", user)
	run(t, h, "insert into admin_recipients(user_id,inbox)values($1,true)", user)
	run(t, h, "insert into admin_daily_settings(recipient,channel,domain)values($1,'inbox','all')", user)
	t.Cleanup(func() { run(t, h, "delete from admin_editions where recipient=$1", user) })
	id := order(t, h, event, kind, 3)
	issue(t, h, id, kind, 3)
	live := order(t, h, event, kind, 1)
	run(t, h, "update orders set stripe_livemode=true where id=$1", live)
	run(t, h, "update orders set platform_fee_bani=437,customer_ticketing_fee_bani=437,stripe_amount_refunded_bani=700 where id=$1", id)
	f := Filter{View: "reports", Event: event, Start: localMidnight(time.Now()).AddDate(0, 0, -1).Format(time.DateOnly), Scope: "week"}
	report := func() *Dataset {
		d := newData()
		if err := h.read(ctx, a, f, d); err != nil {
			t.Fatal(err)
		}
		return d
	}
	if len(report().Rows) != 4 {
		t.Fatal("environment separation")
	}
	f.Environment = "test"
	check := func(expected map[string]string) {
		d := report()
		if len(d.Rows) != 2 || d.Rows[1].ID != id {
			t.Fatal("drill down")
		}
		for _, v := range d.Rows[0].Facts {
			if w, ok := expected[v.Key]; ok {
				if w != v.Value {
					t.Fatal(v.Key, w, v.Value)
				}
				delete(expected, v.Key)
			}
		}
		if len(expected) != 0 {
			t.Fatal(expected)
		}
	}
	check(map[string]string{"ticketsBani": "3000", "paidBani": "3437", "feeBani": "437", "returnedBani": "700", "processingBani": "", "contributionBani": ""})
	run(t, h, "update orders set stripe_amount_refunded_bani=3437,status='refunded' where id=$1", id)
	check(map[string]string{"returnedBani": "3437"})
	f.Domain = "export"
	if !strings.Contains(report().CSV, id) {
		t.Fatal("CSV")
	}
	if h.read(ctx, Actor{Role: "support"}, f, newData()) != forbidden {
		t.Fatal("permissions")
	}
	f.Domain = ""
	f.Currency = "EUR"
	if len(report().Unavailable) != 1 || len(report().Rows) != 0 {
		t.Fatal("currency")
	}
	if err := h.summary(ctx, a, Filter{Scope: "preview"}, newData()); err != nil {
		t.Fatal(err)
	}
	when := localMidnight(time.Now()).AddDate(0, 0, 1).Add(12 * time.Hour)
	for i := 0; i < 2; i++ {
		if err := h.daily(ctx, when); err != nil {
			t.Fatal(err)
		}
	}
	run(t, h, "update admin_members set role='revoked' where user_id=$1", user)
	if err := h.daily(ctx, when.AddDate(0, 0, 1)); err != nil {
		t.Fatal(err)
	}
	if scalar(t, h, "select count(*)::text from admin_editions where recipient=$1", user) != "1" {
		t.Fatal("duplicate or revoked delivery")
	}
}

func TestLargeOrderList(t *testing.T) {
	h := isolated(t)
	ctx := context.Background()
	user := testUser(t, h)
	event, _ := fixture(t, h, user)
	run(t, h, "insert into orders(event_id,email,total_amount,status,completed_at,stripe_livemode) select $1,'test@example.invalid',10,'completed',now(),false from generate_series(1,2001)", event)
	seen := map[string]bool{}
	for _, page := range []int32{0, 1, 39, 40} {
		d := newData()
		start := time.Now()
		if err := h.orders(ctx, Actor{ID: user, Role: "finance"}, Filter{View: "orders", Event: event, Page: page}, d); err != nil {
			t.Fatal(err)
		}
		t.Logf("page %d took %s", page, time.Since(start))
		if d.More != (page < 40) || len(d.Rows) > 50 || page == 40 && len(d.Rows) != 1 || page < 40 && len(d.Rows) != 50 {
			t.Fatal("pagination", page)
		}
		for _, r := range d.Rows {
			if seen[r.ID] {
				t.Fatal("duplicate across pages")
			}
			seen[r.ID] = true
		}
	}
}

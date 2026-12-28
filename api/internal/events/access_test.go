package events

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	db "pulse-api/db/generated"
)

func TestAdmissionWindow(t *testing.T) {
	start := time.Date(2027, 12, 11, 21, 0, 0, 0, time.UTC)
	end, doors, last := start.Add(6*time.Hour), start.Add(-time.Hour), start.Add(4*time.Hour)
	open, close, ok := admissionWindow(nil, nil, start, end, nil, nil)
	if !ok || !open.Time.Equal(start) || !close.Time.Equal(end) {
		t.Fatal("missing creation defaults")
	}
	open, close, ok = admissionWindow(nil, nil, start, end, &db.Events{}, nil)
	if !ok || open.Valid || close.Valid {
		t.Fatal("changed a legacy window")
	}
	open, close, ok = admissionWindow(&doors, &last, start, end, nil, nil)
	if !ok || !open.Time.Equal(doors) || !close.Time.Equal(last) {
		t.Fatal("early doors rejected")
	}
	saved := &db.Events{AccessStartsAt: open, AccessEndsAt: close}
	if a, b, ok := admissionWindow(nil, nil, start, end, saved, nil); !ok || a != open || b != close {
		t.Fatal("omission lost saved schedule")
	}
	late := end.Add(time.Minute)
	for _, invalid := range [][2]*time.Time{{nil, &last}, {&doors, nil}, {&doors, &doors}, {&last, &doors}, {&doors, &late}} {
		if _, _, ok := admissionWindow(invalid[0], invalid[1], start, end, nil, nil); ok {
			t.Error("accepted invalid bounds")
		}
	}
	program := &EventProgram{Mode: "daily", Sessions: []EventSession{{StartTime: last, EndTime: end}}}
	if _, _, ok := admissionWindow(&doors, &last, start, end, nil, program); ok {
		t.Error("empty intersection")
	}
	program.Sessions[0].Cancelled = true
	if _, _, ok := admissionWindow(&doors, &last, start, end, nil, program); !ok {
		t.Error("cancelled session blocked edit")
	}
}

func TestAdmissionWindowIntegration(t *testing.T) {
	dsn := os.Getenv("TICKET_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires isolated migrated spottr_ticket_test")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || cfg.ConnConfig.Host != "127.0.0.1" || cfg.ConnConfig.Database != "spottr_ticket_test" {
		t.Fatal("refusing non-isolated test database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	f := seedOwnershipFixture(t, pool)
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	run := func(query string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	check := func(at string, want bool) {
		t.Helper()
		var got bool
		err := tx.QueryRow(ctx, "SELECT ticket_session_open($1,$2,$3::text::timestamptz)", f.eventID, f.ticketID, at).Scan(&got)
		if err != nil || got != want {
			t.Fatalf("at %s got %t, want %t (%v)", at, got, want, err)
		}
	}
	run(`UPDATE events SET status='published',start_time='2030-12-11 23:00+02',end_time='2030-12-12 05:00+02' WHERE id=$1`, f.eventID)
	check("2030-12-11 21:59+02", true)
	run(`INSERT INTO offline_validation_snapshots(event_id,created_by_user_id,ticket_count,expires_at,format_version)
	    VALUES($1,$2,0,now()+interval '1 day',2)`, f.eventID, f.ownerID)
	q := db.New(tx)
	before, err := q.GetEventWithStats(ctx, f.eventID)
	if err != nil || before.PreparedPackCount != 1 {
		t.Fatalf("pack missing %v", err)
	}
	run(`UPDATE events SET access_starts_at='2030-12-11 22:00+02',access_ends_at='2030-12-12 03:00+02' WHERE id=$1`, f.eventID)
	after, err := q.GetEventWithStats(ctx, f.eventID)
	if err != nil || after.PreparedPackCount != 0 || MapFromDBGetEventWithStats(after).AccessStartsAt == nil {
		t.Fatalf("stale pack or schedule %v", err)
	}
	check("2030-12-11 21:59:59.999999+02", false)
	check("2030-12-11 22:00+02", true)
	check("2030-12-12 02:59:59.999999+02", true)
	check("2030-12-12 03:00+02", false)
	run(`UPDATE events SET program='{"mode":"daily","sessions":[{"id":"aaf7d11c-8a46-432c-8612-6992efa2d099","date":"2030-12-11",
	  "startTime":"2030-12-11T23:00:00+02:00","endTime":"2030-12-12T05:00:00+02:00","lastEntryAt":"2030-12-12T01:00:00+02:00"}]}' WHERE id=$1`, f.eventID)
	run(`UPDATE ticket_types SET session_ids=ARRAY['aaf7d11c-8a46-432c-8612-6992efa2d099']::uuid[] WHERE id=$1`, f.ticketID)
	check("2030-12-11 22:59+02", false)
	check("2030-12-11 23:00+02", true)
	check("2030-12-12 01:00+02", false)
	run(`UPDATE events SET program=jsonb_set(program,'{sessions,0,cancelled}','true') WHERE id=$1`, f.eventID)
	check("2030-12-11 23:00+02", false)
}

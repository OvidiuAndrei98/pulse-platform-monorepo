package events

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"

	db "pulse-api/db/generated"

	"github.com/jackc/pgx/v5"
)

// Keep the generated operations query intact except for its snapshot clock.
type studioClock struct {
	pgx.Tx
	at time.Time
}

func (c studioClock) QueryRow(ctx context.Context, query string, args ...any) pgx.Row {
	clock := fmt.Sprintf("$%d::timestamptz", len(args)+1)
	return c.Tx.QueryRow(ctx, strings.ReplaceAll(query, "statement_timestamp()", clock), append(args, c.at)...)
}

func TestStudioClockMinutes(t *testing.T) {
	pool := isolationTestPool(t)
	f := seedOwnershipFixture(t, pool)
	ctx := context.Background()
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
	anchor := time.Date(2035, 1, 1, 1, 35, 0, 0, time.UTC)
	run(`UPDATE events SET status='published',start_time=now()-interval '1 hour',end_time=now()+interval '1 hour' WHERE id=$1`, f.eventID)
	run(`WITH sale AS (INSERT INTO orders(event_id,user_id,status,total_amount,email)
		VALUES($1,$2,'completed',500,'test@example.invalid') RETURNING id)
		INSERT INTO tickets(order_id,ticket_type_id,validation_hash,is_validated,validated_at)
		SELECT sale.id,$3,md5(gen_random_uuid()::text),true,$4::timestamptz - sec * interval '1 second'
		FROM sale, unnest(ARRAY[630,630,630,581,569,569,569,506]) sec`,
		f.eventID, f.otherOwnerID, f.ticketID, anchor)
	read := func(seconds int) []int {
		t.Helper()
		q := db.New(studioClock{tx, anchor.Add(time.Duration(seconds) * time.Second)})
		raw, err := q.GetStudioOperations(ctx, db.GetStudioOperationsParams{EventID: f.eventID, ActorID: f.ownerID})
		if err != nil {
			t.Fatal(err)
		}
		var got struct {
			Scans struct{ ClockMinutes, Hour []int }
		}
		if err := json.Unmarshal(raw, &got); err != nil {
			t.Fatal(err)
		}
		t.Logf("t+%ds legacy rolling hour: %v", seconds, got.Scans.Hour)
		return got.Scans.ClockMinutes
	}
	first, second, third := read(12), read(27), read(42)
	want := make([]int, 60)
	want[48], want[49], want[50] = 3, 4, 1
	for _, got := range [][]int{first, second, third} {
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("fixed minute counts changed or missing: %v", got)
		}
	}
	// A late ticket and invitation belong to the time of scanning. A rejected
	// replay cannot add a second entry or move a successful one.
	run(`WITH snapshot AS (INSERT INTO offline_validation_snapshots(event_id,created_by_user_id,ticket_count,expires_at,format_version)
	    VALUES($1,$2,2,$3::timestamptz+interval '1 hour',2) RETURNING id),
	    invite AS (INSERT INTO invitation_tickets(event_id,created_by,label,validation_hash,validated_at)
	    VALUES($1,$2,'Guest','invite',$3) RETURNING validation_hash),
	    sale AS (INSERT INTO orders(event_id,user_id,status,total_amount,email)
	    VALUES($1,$4,'completed',100,'test@example.invalid') RETURNING id),
	    ticket AS (INSERT INTO tickets(order_id,ticket_type_id,validation_hash,is_validated,validated_at)
	    SELECT sale.id,$5,'offline',true,$3 FROM sale RETURNING id,validation_hash)
	    INSERT INTO offline_ticket_validations(event_id,snapshot_id,validated_by_user_id,device_id,client_scan_id,validation_hash,ticket_id,scanned_at,synced_at,created_at,result)
	    SELECT $1,snapshot.id,$2,'test',gen_random_uuid(),s.hash,s.id,$3::timestamptz-interval '10 minutes',$3,$3,s.result
	    FROM snapshot, (SELECT id,validation_hash,'accepted' FROM ticket
	      UNION ALL SELECT NULL,validation_hash,'accepted' FROM invite
	      UNION ALL SELECT id,validation_hash,'already_validated' FROM ticket) s(id,hash,result)`,
		f.eventID, f.ownerID, anchor, f.otherOwnerID, f.ticketID)
	want[49] += 2
	if got := read(42); !reflect.DeepEqual(got, want) {
		t.Fatalf("offline attribution: %v", got)
	}
	if got := read(300); !reflect.DeepEqual(got, append(want[5:], make([]int, 5)...)) {
		t.Fatalf("five-minute rollover: %v", got)
	}
}

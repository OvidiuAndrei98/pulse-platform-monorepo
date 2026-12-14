package adminops

import (
	"context"
	"github.com/jackc/pgx/v5/pgtype"
	db "pulse-api/db/generated"
	"testing"
)

func TestTwoPersonApproval(t *testing.T) {
	h := isolated(t)
	actor := testUser(t, h)
	second := testUser(t, h)
	event, kind := fixture(t, h, actor)
	run(t, h, "insert into admin_members(user_id,role)values($1,'owner'),($2,'finance')", actor, second)
	order(t, h, event, kind, 1)
	order(t, h, event, kind, 2)
	run(t, h, "update orders set stripe_livemode=true where event_id=$1", event)
	id := scalar(t, h, "insert into event_cancellation_requests(event_id,organizer_id,previous_event_status,reason)values($1,$2,'published','test') returning id::text", event, actor)
	t.Cleanup(func() {
		run(t, h, "delete from order_refund_operations where cancellation_request_id=$1", id)
		run(t, h, "delete from event_cancellation_requests where id=$1", id)
	})
	vote := func(user string) error {
		p := db.ApproveEventCancellationParams{IsLive: true, FeePolicy: pgtype.Text{String: "refund", Valid: true}}
		if p.ReviewedBy.Scan(user) != nil || p.ID.Scan(id) != nil {
			t.Fatal("id")
		}
		return Approve(context.Background(), h.Pool, p)
	}
	for i := 0; i < 2; i++ {
		if err := vote(actor); err != PendingApproval {
			t.Fatal(err)
		}
	}
	jobs := func() string {
		return scalar(t, h, "select count(*)::text from order_refund_operations where cancellation_request_id=$1", id)
	}
	if jobs() != "0" {
		t.Fatal("premature refund")
	}
	if err := vote(second); err != nil {
		t.Fatal(err)
	}
	if jobs() != "2" {
		t.Fatal("missing jobs")
	}
	if err := vote(second); err == nil || jobs() != "2" {
		t.Fatal("replay")
	}
}

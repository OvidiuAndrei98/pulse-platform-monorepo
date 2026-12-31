package users

import (
	"context"
	"net/http"
	"os"
	"strings"
	"testing"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

// The smaller fault-injection schema does not establish compatibility with all
// ticket-transfer FKs/triggers. Exercise the endpoint on the migrated schema too.
func TestDeleteAccountOnMigratedSchemaKeepsFiscalHistoryAndOtherTickets(t *testing.T) {
	dsn := os.Getenv("ISOLATION_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires a migrated local spottr_security_test database")
	}
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil || config.ConnConfig.Host != "127.0.0.1" || config.ConnConfig.Database != "spottr_security_test" {
		t.Fatal("refusing non-isolated database")
	}
	ctx := context.Background()
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	newID := func(sql string, args ...any) string {
		t.Helper()
		var id string
		if err := pool.QueryRow(ctx, sql, args...).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	owner, buyer, sender, recreated := randomTestID(t), randomTestID(t), randomTestID(t), randomTestID(t)
	buyerEmail := "delete-" + buyer + "@example.invalid"
	password, err := auth.HashPassword("test-delete-password")
	if err != nil {
		t.Fatal(err)
	}
	for _, user := range []struct{ id, role string }{{owner, "organizer"}, {buyer, "user"}, {sender, "user"}} {
		email := "audit-" + user.id + "@example.invalid"
		if user.id == buyer {
			email = buyerEmail
		}
		exec(`INSERT INTO users(id,username,email,role,is_active,password_hash) VALUES($1,$2,$3,$4,TRUE,$5)`, user.id, "audit-"+user.id[:8], email, user.role, password)
	}
	defer func() {
		_, _ = pool.Exec(ctx, `DELETE FROM events WHERE organizer_id=$1`, owner)
		_, _ = pool.Exec(ctx, `DELETE FROM users WHERE id=ANY($1::uuid[])`, []string{owner, buyer, sender, recreated})
	}()
	event := newID(`INSERT INTO events(organizer_id,title,category,location_name,city,vibe,latitude,longitude,start_time,end_time,status)
VALUES($1,'Account deletion audit','house','QA venue','Bucuresti','social',44,26,now()+interval '1 day',now()+interval '2 days','published') RETURNING id::text`, owner)
	tier := newID(`INSERT INTO ticket_types(event_id,name,price_ron,capacity,tickets_sold,start_sales,end_sales)
VALUES($1,'General',50,10,2,now()-interval '1 day',now()+interval '1 day') RETURNING id::text`, event)
	order := newID(`INSERT INTO orders(event_id,user_id,email,status,total_amount,completed_at) VALUES($1,$2,$3,'completed',50,now()) RETURNING id::text`, event, buyer, buyerEmail)
	senderOrder := newID(`INSERT INTO orders(event_id,user_id,email,status,total_amount,completed_at) VALUES($1,$2,'sender@example.invalid','completed',50,now()) RETURNING id::text`, event, sender)
	exec(`INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash) VALUES($1,$2,$3,$4)`, order, tier, buyer, strings.Repeat(strings.ReplaceAll(buyer, "-", ""), 2))
	senderTicket := newID(`INSERT INTO tickets(order_id,ticket_type_id,user_id,validation_hash) VALUES($1,$2,$3,$4) RETURNING id::text`, senderOrder, tier, sender, strings.Repeat(strings.ReplaceAll(sender, "-", ""), 2))
	exec(`INSERT INTO ticket_transfers(ticket_id,sender_id,recipient_email,request_id,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')`, senderTicket, sender, buyerEmail, randomTestID(t))

	club := newID(`INSERT INTO venues(status,profile,candidate) VALUES('unclaimed','{"name":"QA","latitude":44,"longitude":26}',$1) RETURNING id::text`, owner)
	defer func() {
		exec("UPDATE venues SET status='archived' WHERE id=$1", club)
		exec("DELETE FROM venue_invitations WHERE venue_id=$1", club)
		exec("DELETE FROM venue_memberships WHERE venue_id=$1", club)
		exec("DELETE FROM venues WHERE id=$1", club)
	}()
	exec("INSERT INTO venue_memberships(venue_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'designer')", club, owner, buyer)
	exec("UPDATE venues SET status='active' WHERE id=$1", club)
	exec("INSERT INTO venue_invitations(venue_id,sender,recipient,role,kind) VALUES($1,$2,$3,'owner','transfer')", club, owner, buyer)
	handler := NewHandler(db.New(pool), pool)
	w := performDeleteAccountRequest(handler.HandleDeleteMe, buyer, `{"confirmation":"`+buyerEmail+`","currentPassword":"test-delete-password"}`)
	if w.Code != http.StatusNoContent {
		t.Fatalf("migrated delete: status=%d body=%s", w.Code, w.Body.String())
	}
	if got := newID(`SELECT (EXISTS(SELECT FROM venue_memberships WHERE venue_id=$1 AND role='owner' AND user_id=$2)
 AND NOT EXISTS(SELECT FROM venue_memberships WHERE venue_id=$1 AND user_id=$3)
 AND NOT EXISTS(SELECT FROM venue_invitations WHERE venue_id=$1 AND recipient=$3))::text`, club, owner, buyer); got != "true" {
		t.Fatal("club access survived account deletion or owner changed")
	}
	var users, tickets, transfers int
	var detached, retained bool
	if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM users WHERE id=$1),
 (SELECT count(*) FROM tickets WHERE user_id=$1),
 (SELECT count(*) FROM ticket_transfers WHERE recipient_email=$2),
 (SELECT user_id IS NULL AND account_owner_deleted_at IS NOT NULL FROM orders WHERE id=$3),
 EXISTS(SELECT 1 FROM tickets WHERE id=$4 AND user_id=$5)`, buyer, buyerEmail, order, senderTicket, sender).Scan(&users, &tickets, &transfers, &detached, &retained); err != nil {
		t.Fatal(err)
	}
	if users != 0 || tickets != 0 || transfers != 0 || !detached || !retained {
		t.Fatalf("deletion invariants: users=%d tickets=%d invitations=%d fiscalDetached=%t senderTicketRetained=%t", users, tickets, transfers, detached, retained)
	}
	exec(`INSERT INTO users(id,username,email,role,is_active) VALUES($1,$2,$3,'user',TRUE)`, recreated, "audit-"+recreated[:8], buyerEmail)
	var newBuyer pgtype.UUID
	if err := newBuyer.Scan(recreated); err != nil {
		t.Fatal(err)
	}
	if err := db.New(pool).AssignGuestOrdersToUser(ctx, newBuyer); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT user_id IS NULL FROM orders WHERE id=$1`, order).Scan(&detached); err != nil || !detached {
		t.Fatal("recreated email reclaimed deleted account's retained order", err)
	}
}

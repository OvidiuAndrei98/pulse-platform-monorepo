package outings

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestFriendsSummaryScopesRanksAndKeepsCancelledDestinationContext(t *testing.T) {
	f := seed(t)
	ctx := context.Background()
	g := makeGroup(t, f, false)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	// Invitations do not reveal either the outing or the accepted member list.
	w := f.call("GET", "/friends-summary", nil, f.users[1])
	want(t, w, 200)
	if !strings.Contains(w.Body.String(), `"items":[]`) {
		t.Fatal("pending membership exposed a private outing")
	}
	want(t, f.call("POST", "/groups/"+g.ID+"/actions", map[string]string{"action": "accept"}, f.users[1]), 200)
	w = f.call("GET", "/friends-summary", nil, f.users[1])
	want(t, w, 200)
	var page friendsOutingPage
	if err := json.Unmarshal(w.Body.Bytes(), &page); err != nil || len(page.Items) != 1 ||
		page.Items[0].OutingID != p.ID || page.Items[0].GroupID != g.ID || page.Items[0].Stage != "upcoming" || len(page.Items[0].Members) != 2 {
		t.Fatalf("missing future outing for accepted member without an RSVP or ticket: %s (%v)", w.Body.String(), err)
	}

	start, _, err := nightBounds(p.OutingDate)
	if err != nil {
		t.Fatal(err)
	}
	now := start.Add(20 * time.Hour) // 02:00 next calendar day in the booked night (fixture is not a DST night).
	mustExec(t, f.pool, `UPDATE events SET start_time=$2,end_time=$3 WHERE id=$1`, f.event, now.Add(-3*time.Hour), now.Add(time.Hour))
	mustExec(t, f.pool, `UPDATE outing_plans SET expires_at=$2 WHERE id=$1`, p.ID, now.Add(time.Hour))
	future := createOuting(t, f, g, f.users[0], map[string]any{"date": start.AddDate(0, 0, 1).Format("2006-01-02"), "city": "Bucuresti"})
	get := func() []friendsOutingSummary {
		t.Helper()
		result, err := readFriendsOutings(ctx, f.pool, f.users[1], now, 0)
		if err != nil {
			t.Fatal(err)
		}
		return result.Items
	}
	if rows := get(); len(rows) != 2 || rows[0].OutingID != p.ID || rows[0].Stage != "ongoing" || rows[1].OutingID != future.ID || rows[1].Stage != "choosing" {
		t.Fatalf("expected ongoing after midnight and dated option next: %+v", rows)
	}
	attendanceAs(t, f, readAs(t, f, p.ID, f.users[1]), f.users[1], "no")
	if rows := get(); len(rows) != 1 || rows[0].OutingID != future.ID {
		t.Fatalf("explicit no not respected: %+v", rows)
	}
	mustExec(t, f.pool, `DELETE FROM outing_attendance WHERE plan_id=$1`, p.ID)
	mustExec(t, f.pool, `UPDATE events SET status='cancelled' WHERE id=$1`, f.event)
	if rows := get(); len(rows) != 2 || rows[0].OutingID != p.ID || rows[0].Stage != "replace_destination" || rows[0].Destination != nil {
		t.Fatalf("cancelled destination did not retain the exact plan without its poster: %+v", rows)
	}
	mustExec(t, f.pool, `UPDATE outing_plans SET expires_at=$2 WHERE id=$1`, p.ID, now.Add(-time.Minute))
	if rows := get(); len(rows) != 1 || rows[0].OutingID != future.ID {
		t.Fatalf("expired outing returned: %+v", rows)
	}
	want(t, f.call("POST", "/groups/"+g.ID+"/actions", map[string]string{"action": "leave"}, f.users[1]), 200)
	if rows := get(); len(rows) != 0 {
		t.Fatalf("revoked group returned: %+v", rows)
	}
	want(t, f.call("GET", "/friends-summary?offset=-1", nil, f.users[0]), 400)
}

func TestFriendsSummaryIncludesGroupsOutsideInboxPage(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	tag := "friends-summary-" + p.ID
	t.Cleanup(func() {
		mustExec(t, f.pool, `DELETE FROM friend_group_members WHERE group_id IN(SELECT id FROM friend_groups WHERE request_fingerprint=$1)`, tag)
		mustExec(t, f.pool, `DELETE FROM friend_groups WHERE request_fingerprint=$1`, tag)
	})
	mustExec(t, f.pool, `WITH others AS(
		INSERT INTO friend_groups(owner_id,created_by,name,request_id,request_fingerprint,created_at)
		SELECT $1,$1,'Newer conversation',gen_random_uuid(),$2,now()+interval '1 minute'
		FROM generate_series(1,101) RETURNING id
	) INSERT INTO friend_group_members(group_id,user_id,status,joined_at)
	SELECT id,$1,'accepted',now()+interval '1 minute' FROM others`, f.users[0], tag)
	w := f.call("GET", "/groups", nil, f.users[0])
	want(t, w, 200)
	if strings.Contains(w.Body.String(), g.ID) {
		t.Fatal("fixture outing's group should not be in the first inbox page")
	}
	w = f.call("GET", "/groups?matchMembers="+sid(f.users[1]), nil, f.users[0])
	want(t, w, 200)
	if !strings.Contains(w.Body.String(), g.ID) || strings.Contains(w.Body.String(), "Newer conversation") {
		t.Fatal("group matching did not filter before pagination")
	}
	w = f.call("GET", "/friends-summary", nil, f.users[0])
	want(t, w, 200)
	if !strings.Contains(w.Body.String(), fmt.Sprintf(`"outingId":"%s"`, p.ID)) {
		t.Fatal("eligible outing was lost to inbox pagination")
	}
}

package outings

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"pulse-api/internal/events"
)

// This deliberately keeps the nearest plan outside the 20 most recent rows.
func TestSummaryPrimaryOutsideHistoryPage(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	today := time.Now().In(planningZone)
	older := createOuting(t, f, g, f.users[0], map[string]any{"city": "Bucuresti", "date": today.AddDate(0, 0, 1).Format("2006-01-02")})
	mustExec(t, f.pool, `WITH archived AS (
  INSERT INTO outing_plans(group_id,owner_id,request_id,title,expires_at)
  SELECT $1,$2,gen_random_uuid(),'Archive',now()-interval '2 days' FROM generate_series(1,19)
  RETURNING id
 ) INSERT INTO outing_plan_members(plan_id,user_id,status) SELECT id,$2,'accepted' FROM archived`, g.ID, f.users[0])
	createOuting(t, f, g, f.users[0], map[string]any{"city": "Bucuresti", "date": today.AddDate(0, 0, 8).Format("2006-01-02")})
	w := f.call("GET", "/groups/"+g.ID, nil, f.users[0])
	want(t, w, 200)
	var detail struct {
		PrimaryOuting     *plan     `json:"primaryOuting"`
		ActiveOutingCount int       `json:"activeOutingCount"`
		NextOutingDate    string    `json:"nextOutingDate"`
		Outings           []plan    `json:"outings"`
		ServerNow         time.Time `json:"serverNow"`
		NextTransitionAt  time.Time `json:"nextTransitionAt"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &detail); err != nil {
		t.Fatal(err)
	}
	if detail.PrimaryOuting == nil || detail.PrimaryOuting.ID != older.ID || detail.NextOutingDate != older.OutingDate || detail.ActiveOutingCount != 2 || len(detail.Outings) != 20 {
		t.Fatalf("group projection must supply the actual primary independently of the page, count=%d, primary present=%v", detail.ActiveOutingCount, detail.PrimaryOuting != nil)
	}
	if detail.ServerNow.IsZero() || !detail.NextTransitionAt.After(detail.ServerNow) {
		t.Fatal("missing server clock or transition")
	}
	if detail.PrimaryOuting.ServerNow == nil || !detail.PrimaryOuting.ServerNow.Equal(detail.ServerNow) {
		t.Fatal("primary projection drifted from group clock")
	}
}

func TestSummaryPersonalConflictsAndDeclinedGroupPin(t *testing.T) {
	f := seed(t)
	a, b, same := makeGroup(t, f, true), makeGroup(t, f, true), makeGroup(t, f, true)
	one := createOuting(t, f, a, f.users[0], map[string]any{"eventId": sid(f.event)})
	two := createOuting(t, f, b, f.users[0], map[string]any{"eventId": sid(f.otherEvent)})
	three := createOuting(t, f, same, f.users[0], map[string]any{"eventId": sid(f.event)})
	attendanceAs(t, f, one, f.users[0], "yes")
	if !readAs(t, f, two.ID, f.users[0]).HasConflict || readAs(t, f, two.ID, f.users[1]).HasConflict || readAs(t, f, three.ID, f.users[0]).HasConflict {
		t.Fatal("conflicts must be private and compare occurrences instead of plans")
	}
	attendanceAs(t, f, two, f.users[0], "no")
	g := groupAs(t, f, b, f.users[0])
	if g.PrimaryOuting == nil || g.PrimaryOuting.ID != two.ID || g.PrimaryOuting.ViewerResponse != "no" {
		t.Fatal("declining personally changed group pin")
	}
	page, err := readFriendsOutings(context.Background(), f.pool, f.users[0], time.Now(), 0)
	if err != nil || len(page.Items) != 2 {
		t.Fatal("personal list must retain both copies of same occurrence", err)
	}
	for _, item := range page.Items {
		if item.OutingID == two.ID || item.ConfirmedCount != len(item.ConfirmedMembers) || item.OutingID == one.ID && item.ConfirmedCount != 1 {
			t.Fatal("invalid attendance or identities")
		}
	}
}

func TestSummaryOffsetVersionAndDateExpiry(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	now := time.Now().UTC()
	mustExec(t, f.pool, `WITH future AS (
		INSERT INTO outing_plans(group_id,owner_id,request_id,title,city,outing_date,expires_at)
		SELECT $1,$2,gen_random_uuid(),'Test','Bucuresti',d,((d+1)+time '06:00') AT TIME ZONE 'Europe/Bucharest'
		FROM (SELECT (now() AT TIME ZONE 'Europe/Bucharest')::date + i d FROM generate_series(1,25) i) days
		RETURNING id
	) INSERT INTO outing_plan_members(plan_id,user_id,status) SELECT id,$2,'accepted' FROM future`, g.ID, f.users[0])
	read := func(at time.Time, offset int32) friendsOutingPage {
		t.Helper()
		p, err := readFriendsOutings(context.Background(), f.pool, f.users[0], at, offset)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	first, second := read(now, 0), read(now.Add(time.Second), 24)
	if first.SnapshotVersion == "" || first.SnapshotVersion != second.SnapshotVersion || !first.HasMore || second.HasMore || len(first.Items) != 24 || len(second.Items) != 1 || first.Items[23].OutingDate >= second.Items[0].OutingDate {
		t.Fatal("unclear page boundary")
	}
	next := read(first.Items[0].EndsAt, 0)
	if next.SnapshotVersion == first.SnapshotVersion || next.HasMore || len(next.Items) != 24 || next.Items[23].OutingID != second.Items[0].OutingID {
		t.Fatal("clock transition did not invalidate offset")
	}
}

func TestSummaryExplicitDawnSessionAndDST(t *testing.T) {
	f := seed(t)
	cleanupCatalogEvents(t, f)
	for _, tc := range []struct {
		day   string
		hours int
	}{{"2027-03-27", 23}, {"2027-10-30", 25}, {"2027-12-31", 24}} {
		a, b, err := nightBounds(tc.day)
		if err != nil || b.Sub(a) != time.Duration(tc.hours)*time.Hour {
			t.Fatal("wrong local night", tc.day)
		}
	}
	day := time.Now().In(planningZone).AddDate(0, 0, 4).Format(time.DateOnly)
	boundary, _, _ := nightBounds(day)
	start, end := boundary.Add(-30*time.Minute), boundary.Add(90*time.Minute)
	event := catalogEvent(t, f, "dawn-"+key(t, f), "Bucuresti", start, end)
	session := key(t, f)
	program, err := json.Marshal(events.EventProgram{Mode: "daily", Sessions: []events.EventSession{{ID: session, Date: day, StartTime: start, EndTime: end}}})
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, f.pool, `UPDATE events SET program=$2 WHERE id=$1`, event, program)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(event), "sessionId": session, "date": day})
	for _, at := range []time.Time{start, boundary, end.Add(-time.Millisecond)} {
		page, err := readFriendsOutings(context.Background(), f.pool, f.users[0], at, 0)
		if err != nil || len(page.Items) != 1 || page.Items[0].OutingID != p.ID || page.Items[0].Stage != "ongoing" || page.Items[0].SessionID != session || page.Items[0].OutingDate != day {
			t.Fatal("explicit session lost at boundary", at, err)
		}
	}
	page, err := readFriendsOutings(context.Background(), f.pool, f.users[0], end, 0)
	if err != nil || len(page.Items) != 0 {
		t.Fatal("expired session still visible", err)
	}
}

func TestSummaryConfirmedBeforeSameNightDiscussion(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	chosen := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	second := makeGroup(t, f, true)
	createOuting(t, f, second, f.users[0], map[string]any{"city": "Bucuresti", "date": chosen.OutingDate})
	page, err := readFriendsOutings(context.Background(), f.pool, f.users[0], time.Now(), 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(page.Items) != 2 || page.Items[0].OutingID != chosen.ID {
		t.Fatal("discussion ranked before confirmed destination")
	}
}

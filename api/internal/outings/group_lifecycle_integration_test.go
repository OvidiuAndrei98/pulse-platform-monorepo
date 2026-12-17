package outings

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

func TestGroupCancelledReadDoesNotReportAnOutage(t *testing.T) {
	f := seed(t)
	for _, path := range []string{"/groups/" + key(t, f), "/plans/" + key(t, f), "/transfers"} {
		r := request("GET", path, nil, f.users[0])
		ctx, cancel := context.WithCancel(r.Context())
		cancel()
		w := httptest.NewRecorder()
		f.handler.Routes().ServeHTTP(w, r.WithContext(ctx))
		if w.Body.Len() > 0 {
			t.Errorf("disconnected reader on %s received HTTP %d", path, w.Code)
		}
	}
	// A cancelled dependency on a live request still requires error handling.
	w := httptest.NewRecorder()
	f.handler.endpoint("group", false, func(http.ResponseWriter, *http.Request, pgtype.UUID) error {
		return context.Canceled
	})(w, request("GET", "/groups", nil, f.users[0]))
	want(t, w, http.StatusServiceUnavailable)
}

func TestGroupInvitationCycleClosesDeepLinks(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, false)
	path := "/groups/" + g.ID + "/actions"
	active := func() []string {
		t.Helper()
		var ids []string
		if err := f.pool.QueryRow(context.Background(), `SELECT array_agg(id::text) FROM notification_inbox WHERE user_id=$1 AND friend_group_id=$2 AND type='friend_group_invite'`, f.users[1], g.ID).Scan(&ids); err != nil {
			t.Fatal(err)
		}
		return ids
	}
	first := active()
	if len(first) != 1 {
		t.Fatal("missing invitation")
	}
	want(t, f.call("POST", path, map[string]string{"action": "decline"}, f.users[1]), 200)
	for range 2 {
		want(t, f.call("POST", path, map[string]string{"action": "invite", "userId": sid(f.users[1])}, f.users[0]), 200)
	}
	if second := active(); len(second) != 1 || second[0] == first[0] {
		t.Fatalf("invalid current invitations: %v", second)
	}
	want(t, f.call("POST", path, map[string]string{"action": "accept", "membershipId": groupAs(t, f, g, f.users[1]).MembershipID}, f.users[1]), 200)
	if len(active()) != 0 {
		t.Fatal("accepted invite remains actionable")
	}
}

func TestGroupReopenRetainsOnlyCurrentMembershipSupport(t *testing.T) {
	f := seed(t)
	f.event = f.otherEvent // destination with no issued rights
	g := makeGroup(t, f, true)
	var day string
	if err := f.pool.QueryRow(context.Background(), `SELECT ((start_time AT TIME ZONE 'Europe/Bucharest')-interval '6 hours')::date::text FROM events WHERE id=$1`, f.event).Scan(&day); err != nil {
		t.Fatal(err)
	}
	p := createOuting(t, f, g, f.users[0], map[string]any{"city": "Bucuresti", "date": day})
	path := "/plans/" + p.ID
	payload := map[string]string{"eventId": sid(f.event)}
	want(t, f.call("POST", path+"/proposals", payload, f.users[1]), 200)
	for _, actor := range f.users[:2] {
		want(t, f.call("POST", path+"/vote", payload, actor), 200)
	}
	want(t, f.call("POST", path+"/choose", payload, f.users[0]), 200)
	action := "/groups/" + g.ID + "/actions"
	for _, op := range []string{"remove", "invite"} {
		want(t, f.call("POST", action, map[string]string{"action": op, "userId": sid(f.users[1])}, f.users[0]), 200)
	}
	want(t, f.call("POST", action, map[string]string{"action": "accept", "membershipId": groupAs(t, f, g, f.users[1]).MembershipID}, f.users[1]), 200)
	p = readAs(t, f, p.ID, f.users[0])
	if len(p.Options[0].Reactions) != 1 || member(p, f.users[1]).VoteEventID != "" {
		t.Error("old vote returned on rejoin")
	}
	for range 2 {
		want(t, f.call("POST", path+"/reopen", map[string]any{"revision": p.Revision, "reason": "other"}, f.users[0]), 200)
	}
	after := readAs(t, f, p.ID, f.users[0])
	_, end, _ := nightBounds(day)
	if !after.ExpiresAt.Equal(end) || after.DecisionRound != p.DecisionRound+1 || after.ChosenEventID != "" {
		t.Error("reopen did not restore local night bounds or decision round")
	}
	if len(after.Options[0].Reactions) != 1 || after.Options[0].Reactions[0].UserID != sid(f.users[0]) {
		t.Error("wrong reactions on reopen")
	}
	var cleared bool
	if err := f.pool.QueryRow(context.Background(), `SELECT destination_start_time IS NULL AND destination_location IS NULL FROM outing_plans WHERE id=$1`, p.ID).Scan(&cleared); err != nil || !cleared {
		t.Fatal("stale destination", err)
	}
}

func TestGroupOrganizerMoveDoesNotSilentlyMoveOuting(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	attendanceAs(t, f, p, f.users[1], "yes")
	mustExec(t, f.pool, `UPDATE events SET city='Iasi' WHERE id=$1`, f.event)
	after := readAs(t, f, p.ID, f.users[0])
	if after.DecisionRound == p.DecisionRound || after.ConfirmedCount != 0 || after.Options[0].Available {
		t.Error("city move retained confirmation")
	}
	want(t, f.call("POST", "/plans/"+p.ID+"/attendance", map[string]any{"answer": "yes", "decisionRound": after.DecisionRound}, f.users[1]), 409)
	page, err := readFriendsOutings(context.Background(), f.pool, f.users[0], time.Now(), 0)
	if err != nil || len(page.Items) != 1 || page.Items[0].Stage != "replace_destination" {
		t.Fatal("moved event still appears as confirmed outing", err)
	}
}

func TestGroupEventRefusesMismatchedDate(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	date := time.Now().In(planningZone).AddDate(0, 0, 9).Format("2006-01-02")
	want(t, f.call("POST", "/groups/"+g.ID+"/outings", map[string]any{"eventId": sid(f.event), "date": date, "requestId": key(t, f)}, f.users[0]), 400)
	if len(groupAs(t, f, g, f.users[0]).Outings) != 0 {
		t.Fatal("invalid date created an outing")
	}
}

func TestGroupMembershipRejectsStaleAndRepeatedRequests(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[1], map[string]any{"eventId": sid(f.event)})
	path := "/plans/" + p.ID + "/attendance"
	action := "/groups/" + g.ID + "/actions"
	req := map[string]any{"answer": "yes", "decisionRound": p.DecisionRound, "membershipId": p.MembershipID, "requestId": key(t, f)}
	want(t, f.call("POST", path, req, f.users[1]), 200)
	attendanceAs(t, f, p, f.users[1], "no")
	want(t, f.call("POST", path, req, f.users[1]), 200)
	if member(readAs(t, f, p.ID, f.users[1]), f.users[1]).Attendance != "no" {
		t.Fatal("late retry overwrote later answer")
	}
	req["answer"] = "unanswered"
	want(t, f.call("POST", path, req, f.users[1]), 409)
	want(t, f.call("POST", action, map[string]string{"action": "remove", "userId": sid(f.users[1]), "membershipId": p.MembershipID}, f.users[0]), 200)
	want(t, f.call("POST", action, map[string]string{"action": "invite", "userId": sid(f.users[1])}, f.users[0]), 200)
	want(t, f.call("POST", action, map[string]string{"action": "accept", "membershipId": p.MembershipID}, f.users[1]), 409)
	current := groupAs(t, f, g, f.users[1])
	if current.MembershipID == "" || p.MembershipID == current.MembershipID {
		t.Fatal("reused old membership")
	}
	want(t, f.call("POST", action, map[string]string{"action": "accept", "membershipId": current.MembershipID}, f.users[1]), 200)
	req["requestId"] = key(t, f)
	want(t, f.call("POST", path, req, f.users[1]), 409)
	req["answer"] = "no"
	req["membershipId"] = current.MembershipID
	want(t, f.call("POST", path, req, f.users[1]), 200)
	if member(readAs(t, f, p.ID, f.users[0]), f.users[1]).Attendance != "no" {
		t.Fatal("rejoin lost repeated no")
	}
}

func TestGroupOrganizerSnapshotIsPrivateAndPrioritizesCancellation(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	attendanceAs(t, f, p, f.users[0], "yes")
	attendanceAs(t, f, p, f.users[1], "no")
	mustExec(t, f.pool, `UPDATE events SET location_name=' Venue  ',title='New title' WHERE id=$1`, f.event)
	if got := readAs(t, f, p.ID, f.users[0]); got.DecisionRound != p.DecisionRound || got.ConfirmedCount != 1 {
		t.Fatal("cosmetic change reset attendance")
	}
	want(t, f.call("POST", "/groups/"+g.ID+"/actions", map[string]any{"action": "mute", "muted": true}, f.users[1]), 200)
	mustExec(t, f.pool, `UPDATE events SET location_name='Another venue',start_time=start_time+interval '10 minutes' WHERE id=$1`, f.event)
	for i, user := range f.users[:2] {
		got := readAs(t, f, p.ID, user)
		c := got.DestinationChange
		if c == nil || c.Change != "location" || c.Source != "organizer" || c.ChangeID == "" || c.PreviousStartTime == nil || !c.PreviousStartTime.Equal(p.Options[0].StartTime) || c.StartTime == nil || !c.StartTime.Equal(p.Options[0].StartTime.Add(10*time.Minute)) || c.Location != "Another venue" || c.Reconfirm != (i == 0) || got.ConfirmedCount != 0 {
			t.Fatalf("incorrect private effect %+v", c)
		}
		if (got.MyOrderID == sid(f.order)) != (i == 0) {
			t.Fatal("order not scoped to buyer")
		}
		msgs, _ := messagesAs(t, f, g, user, "")
		if len(msgs) != 2 || msgs[0].OutingContext.ChangeID != c.ChangeID || msgs[0].OutingContext.Reconfirm != (i == 0) || msgs[0].Username != "" {
			t.Fatal("organizer change misattributed")
		}
		if preview := groupAs(t, f, g, user).PreviewContext; preview == nil || preview.ChangeID != c.ChangeID {
			t.Fatal("missing change preview")
		}
	}
	var count int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM notifications WHERE friend_group_id=$1 AND type='friend_group_changed'`, g.ID).Scan(&count); err != nil || count != 1 {
		t.Fatal("muted change notification", err)
	}
	current := readAs(t, f, p.ID, f.users[0])
	attendanceAs(t, f, current, f.users[0], "yes")
	if readAs(t, f, p.ID, f.users[0]).DestinationChange.Reconfirm {
		t.Fatal("reconfirmation survived current answer")
	}
	mustExec(t, f.pool, `UPDATE events SET status='cancelled',start_time=start_time+interval '12 minutes' WHERE id=$1`, f.event)
	after := readAs(t, f, p.ID, f.users[0])
	if !after.DestinationInvalid || after.Lifecycle != "cancelled" || after.DestinationChange == nil || after.DestinationChange.Change != "cancelled" || after.DestinationChange.Reconfirm || after.MyOrderID != sid(f.order) {
		t.Fatal("cancellation lost priority")
	}
	want(t, f.call("POST", "/plans/"+p.ID+"/attendance", map[string]any{"answer": "yes", "decisionRound": after.DecisionRound}, f.users[1]), 409)
}

func TestGroupDraftEventDoesNotExposeEditorialChanges(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	mustExec(t, f.pool, `UPDATE events SET status='draft',title='Unannounced show',location_name='Private venue',
	  start_time=start_time+interval '14 minutes' WHERE id=$1`, f.event)
	got := readAs(t, f, p.ID, f.users[1])
	if !got.DestinationInvalid || got.Options[0].Title != "" || got.Options[0].Location != "" || got.Options[0].Available ||
		got.Options[0].PriceRon != nil || !got.Options[0].StartTime.Equal(p.Options[0].StartTime) {
		t.Fatal("draft event exposed through option")
	}
	messages, _ := messagesAs(t, f, g, f.users[1], "")
	if len(messages) != 2 || messages[0].Event != nil {
		t.Fatal("expected unavailable event announcement")
	}
	for _, c := range []*groupOutingMessageContext{got.DestinationChange, messages[0].OutingContext, groupAs(t, f, g, f.users[1]).PreviewContext} {
		if c == nil || c.Change == "" || c.EventTitle != "" || c.Location != "" || c.StartTime != nil {
			t.Fatalf("draft details escaped redaction: %+v", c)
		}
	}
	mustExec(t, f.pool, `UPDATE events SET location_name='Private correction' WHERE id=$1`, f.event)
	mustExec(t, f.pool, `UPDATE events SET status='published',title='Public title',location_name='Public venue' WHERE id=$1`, f.event)
	messages, _ = messagesAs(t, f, g, f.users[1], "")
	history, err := json.Marshal(messages)
	if err != nil || len(messages) != 3 || strings.Contains(string(history), "Private") || strings.Contains(string(history), "Unannounced") {
		t.Fatal("republishing exposed draft edits in message history")
	}
}

func TestGroupContextFreesAllEightSlotsAndCoordination(t *testing.T) {
	f := seed(t)
	cleanupCatalogEvents(t, f)
	g := makeGroup(t, f, true)
	day := time.Now().In(planningZone).AddDate(0, 0, 4).Format("2006-01-02")
	start, end, _ := nightBounds(day)
	p := createOuting(t, f, g, f.users[0], map[string]any{"date": day, "city": "Iasi"})
	path := "/plans/" + p.ID
	for i := range 8 {
		ev := catalogEvent(t, f, "Idea", "Iasi", start.Add(time.Duration(i)*time.Hour), end)
		want(t, f.call("POST", path+"/proposals", map[string]any{"eventId": sid(ev)}, f.users[1]), 200)
	}
	mustExec(t, f.pool, `UPDATE outing_plans SET meeting_point='Gate',meeting_at=$2 WHERE id=$1`, p.ID, start)
	mustExec(t, f.pool, `UPDATE outing_plan_members SET arrival_status='on_way',arrival_updated_at=now(),needs_ticket=true WHERE plan_id=$1`, p.ID)
	p = readAs(t, f, p.ID, f.users[0])
	next := end.Format("2006-01-02")
	body := map[string]any{"date": next, "city": "Iasi", "revision": p.Revision}
	w := f.call("POST", path+"/context", body, f.users[0])
	want(t, w, 409)
	if !strings.Contains(w.Body.String(), `"proposalsIncompatible":8`) || readAs(t, f, p.ID, f.users[0]).Revision != p.Revision {
		t.Fatal("preview not accurate or changed state")
	}
	body["confirmImpact"] = true
	after := contextCall(t, f, p, body, 0, 200)
	if len(after.Options) != 0 {
		t.Fatal("active options not released")
	}
	var reset bool
	if err := f.pool.QueryRow(context.Background(), `SELECT meeting_point IS NULL AND meeting_at IS NULL
 AND NOT EXISTS(SELECT FROM outing_plan_members WHERE plan_id=p.id AND (arrival_status<>'not_set' OR arrival_updated_at IS NOT NULL OR needs_ticket))
 AND EXISTS (SELECT FROM outing_plan_context_history WHERE plan_id=p.id AND jsonb_array_length(snapshot->'proposals')=8) FROM outing_plans p WHERE p.id=$1`, p.ID).Scan(&reset); err != nil || !reset {
		t.Fatal("lost history or stale coordination", err)
	}
	ev := catalogEvent(t, f, "Next night", "Iasi", end, end.Add(time.Hour))
	want(t, f.call("POST", path+"/proposals", map[string]any{"eventId": sid(ev), "revision": after.Revision}, f.users[1]), 200)
}

func TestGroupPreviousTicketMatchesOnlyTheOwnedEvent(t *testing.T) {
	f := seed(t)
	mustExec(t, f.pool, `UPDATE tickets SET user_id=$1 WHERE id=$2`, f.users[2], f.ticket)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	path := "/plans/" + p.ID
	reopen := func() {
		p = readAs(t, f, p.ID, f.users[0])
		want(t, f.call("POST", path+"/reopen", map[string]any{"revision": p.Revision, "reason": "other"}, f.users[0]), 200)
	}
	reopen()
	for _, action := range []string{"proposals", "choose"} {
		p = readAs(t, f, p.ID, f.users[0])
		want(t, f.call("POST", path+"/"+action, map[string]any{"eventId": sid(f.otherEvent), "revision": p.Revision}, f.users[0]), 200)
	}
	reopen()
	// A ticket obtained after reopening must still match only its prior event.
	mustExec(t, f.pool, `UPDATE tickets SET user_id=$1 WHERE id=$2`, f.users[0], f.ticket)
	for i, user := range f.users[:2] {
		current := readAs(t, f, p.ID, user)
		previous := current.PreviousEvents
		if len(previous) != 2 || previous[0].EventID != sid(f.otherEvent) || previous[0].HasTicket || previous[1].EventID != sid(f.event) || previous[1].HasTicket != (i == 0) {
			t.Fatal("wrong prior event received viewer wallet status")
		}
		if member(current, f.users[0]).HasPreviousTicket != (i == 0) || member(current, f.users[1]).HasPreviousTicket {
			t.Fatal("previous ticket ownership visible to another member")
		}
	}
}

func TestGroupAmbiguousSessionAndScopedChange(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	day := time.Now().In(planningZone).AddDate(0, 0, 3).Format("2006-01-02")
	start, end, _ := nightBounds(day)
	session := func(at time.Time) map[string]any {
		return map[string]any{"id": key(t, f), "date": day, "startTime": at, "endTime": at.Add(time.Hour)}
	}
	first, second := session(start), session(start.Add(2*time.Hour))
	save := func() {
		t.Helper()
		program, _ := json.Marshal(map[string]any{"mode": "daily", "sessions": []any{first, second}})
		mustExec(t, f.pool, `UPDATE events SET start_time=$2,end_time=$3,program=$4::jsonb WHERE id=$1`, f.event, start, end, program)
	}
	save()
	req := map[string]any{"date": day, "eventId": sid(f.event), "requestId": key(t, f)}
	w := f.call("POST", "/groups/"+g.ID+"/outings", req, f.users[0])
	want(t, w, 400)
	if !strings.Contains(w.Body.String(), "SESSION_REQUIRED") {
		t.Fatal("ambiguous session not handled")
	}
	req["sessionId"] = second["id"]
	p := createOuting(t, f, g, f.users[0], req)
	if p.SessionID != second["id"] || p.Options[0].SessionID != p.SessionID || !p.ExpiresAt.Equal(second["endTime"].(time.Time)) {
		t.Fatal("session not pinned")
	}
	first["cancelled"] = true
	save()
	if readAs(t, f, p.ID, f.users[0]).DecisionRound != p.DecisionRound {
		t.Fatal("unrelated session changed decision")
	}
	second["cancelled"] = true
	save()
	after := readAs(t, f, p.ID, f.users[0])
	if !after.DestinationInvalid || after.Lifecycle != "cancelled" || after.DestinationChange.Change != "cancelled" {
		t.Fatal("session cancellation ignored")
	}
	if len(after.PreviousEvents) != 1 || after.PreviousEvents[0].SessionID != p.SessionID || after.PreviousEvents[0].HasTicket {
		t.Fatal("a ticket for another session must not grant access to this prior decision")
	}
}

func TestGroupTileCountsRespectHistoryAndMembership(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, false)
	path := "/groups/" + g.ID
	mustExec(t, f.pool, `UPDATE events SET banner_url='hidden.jpg' WHERE id=$1`, f.event)
	mustExec(t, f.pool, `UPDATE events SET banner_url='visible.jpg' WHERE id=$1`, f.otherEvent)
	share := func(event string) {
		t.Helper()
		want(t, f.call("POST", path+"/messages", map[string]string{"eventId": event, "requestId": key(t, f)}, f.users[0]), 201)
	}
	share(sid(f.event))
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	if pending := groupAs(t, f, g, f.users[1]); pending.ActiveOutingCount != nil || pending.SharedEventCount != nil || len(pending.SharedEventPosters) != 0 {
		t.Fatal("pending membership leaked tile counts")
	}
	want(t, f.call("POST", path+"/actions", map[string]string{"action": "accept"}, f.users[1]), 200)
	share(sid(f.otherEvent))
	share(sid(f.otherEvent))
	detail := groupAs(t, f, g, f.users[1])
	if detail.ActiveOutingCount == nil || *detail.ActiveOutingCount != 1 || detail.NextOutingDate != p.OutingDate {
		t.Fatal("active plan missing from group tiles")
	}
	if detail.SharedEventCount == nil || *detail.SharedEventCount != 2 || len(detail.SharedEventPosters) != 1 || detail.SharedEventPosters[0] != "visible.jpg" {
		t.Fatal("posters not scoped to visible history")
	}
	attendanceAs(t, f, p, f.users[1], "yes")
	for i, user := range f.users[:2] {
		items, err := readFriendsOutings(context.Background(), f.pool, user, time.Now(), 0)
		if err != nil || len(items.Items) != 1 || items.Items[0].City != "Bucuresti" || items.Items[0].Location != "Venue" || items.Items[0].ConfirmedCount != 1 || (items.Items[0].MyTicketState == "valid") != (i == 0) {
			t.Fatal("incorrect private summary", err)
		}
	}
}

func TestGroupPendingWithdrawalRaceAndLastAdmin(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, false)
	path := "/groups/" + g.ID + "/actions"
	target := groupAs(t, f, g, f.users[1])
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i, op := range []string{"remove", "accept"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			w := f.call("POST", path, map[string]string{"action": op, "userId": sid(f.users[1]), "membershipId": target.MembershipID}, f.users[i])
			if w.Code != 200 && !(op == "accept" && w.Code == 404) {
				t.Errorf("%s unexpected status %d", op, w.Code)
			}
		}()
	}
	close(start)
	wg.Wait()
	want(t, f.call("GET", "/groups/"+g.ID+"/messages", nil, f.users[1]), 404)
	want(t, f.call("POST", path, map[string]string{"action": "invite", "userId": sid(f.users[1])}, f.users[0]), 200)
	want(t, f.call("POST", path, map[string]string{"action": "leave"}, f.users[0]), 200)
	want(t, f.call("GET", "/groups/"+g.ID, nil, f.users[1]), 404)
	want(t, f.call("POST", path, map[string]string{"action": "accept"}, f.users[1]), 404)
}

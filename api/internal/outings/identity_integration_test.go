package outings

import (
	"context"
	"encoding/json"
	"testing"
	"time"
)

func TestDecisionCannotBeReopenedWithExistingTicket(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	want(t, f.call("POST", "/plans/"+p.ID+"/reopen", map[string]any{"revision": p.Revision, "reason": "cancelled"}, f.users[0]), 409)
}

func TestOrganizerChangesRetainPersonalReconfirmation(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	attendanceAs(t, f, p, f.users[0], "yes")
	mustExec(t, f.pool, `UPDATE events SET start_time=start_time+interval '20 minutes' WHERE id=$1`, f.event)
	mustExec(t, f.pool, `UPDATE events SET location_name='New venue' WHERE id=$1`, f.event)
	for i, yes := range []bool{true, false} {
		var answer bool
		if err := f.pool.QueryRow(context.Background(), `SELECT COALESCE(( (`+viewerOutingContext+`)->>'reconfirm')::boolean,false)
    FROM friend_group_messages msg JOIN friend_group_members member ON member.group_id=msg.group_id JOIN events e ON e.id=msg.event_id
   WHERE msg.outing_id=$1 AND member.user_id=$2 ORDER BY msg.seq DESC LIMIT 1`, p.ID, f.users[i]).Scan(&answer); err != nil || answer != yes {
			t.Errorf("wrong confirmation for member %d: %v, %v", i, answer, err)
		}
	}
	current := readAs(t, f, p.ID, f.users[0])
	if !current.NeedsReconfirmation || current.DecisionRound != p.DecisionRound+2 || current.DestinationChange == nil || current.DestinationChange.PreviousEndTime == nil {
		t.Fatal("missing change context")
	}
	attendanceAs(t, f, current, f.users[0], "no")
	if readAs(t, f, p.ID, f.users[0]).NeedsReconfirmation {
		t.Fatal("negative response re-prompted")
	}
	var notices int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM notifications WHERE event_id=$1 AND type='friend_group_changed'`, f.event).Scan(&notices); err != nil || notices != 2 {
		t.Fatal("social notices were not consolidated", notices, err)
	}
}

func TestExpiredOutingDoesNotBlockAnotherOnSameNight(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	attendanceAs(t, f, p, f.users[1], "yes")
	mustExec(t, f.pool, `UPDATE outing_plans SET expires_at=clock_timestamp() WHERE id=$1`, p.ID)
	beforeWorker := readAs(t, f, p.ID, f.users[0])
	if beforeWorker.History == nil || beforeWorker.History.ConfirmedCount == nil || *beforeWorker.History.ConfirmedCount != 1 {
		t.Fatal("late cleanup lost authoritative closure counts")
	}
	after := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.otherEvent)})
	if after.ID == p.ID {
		t.Fatal("expired plan reused")
	}
	want(t, f.call("POST", "/groups/"+g.ID+"/actions", map[string]string{"action": "remove", "userId": sid(f.users[1])}, f.users[0]), 200)
	history := readAs(t, f, p.ID, f.users[0])
	if history.ClosedAt == nil || history.History == nil || history.History.ConfirmedCount == nil || *history.History.ConfirmedCount != 1 || history.CanRespond || history.CanBuy {
		t.Fatal("closed plan totals changed after departure")
	}
}

func TestLastEntryClosesCoordinationAndPreservesArrival(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	start := time.Now().UTC().Add(-30 * time.Minute).Truncate(time.Second)
	end := start.Add(2 * time.Hour)
	day := start.In(planningZone).Add(-6 * time.Hour).Format("2006-01-02")
	slot := map[string]any{"id": key(t, f), "startTime": start, "endTime": end, "date": day}
	save := func() {
		t.Helper()
		program, err := json.Marshal(map[string]any{"mode": "daily", "sessions": []any{slot}})
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, f.pool, `UPDATE events SET start_time=$2,end_time=$3,program=$4::jsonb WHERE id=$1`, f.otherEvent, start, end, program)
	}
	save()
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.otherEvent), "sessionId": slot["id"]})
	path := "/plans/" + p.ID
	attendanceAs(t, f, p, f.users[0], "yes")
	want(t, f.call("POST", path+"/arrival", map[string]any{"status": "arrived", "membershipId": p.MembershipID, "decisionRound": p.DecisionRound}, f.users[0]), 200)
	slot["lastEntryAt"] = start.Add(20 * time.Minute)
	save()
	current := readAs(t, f, p.ID, f.users[0])
	if current.CanRespond || current.CanBuy || current.CanGift || current.DestinationChange == nil || current.DestinationChange.LastEntryAt == nil {
		t.Fatal("entry cutoff was ignored")
	}
	for action, payload := range map[string]map[string]any{"attendance": {"answer": "yes"}, "arrival": {"status": "on_way"}, "meeting": {"place": "Entrance"}} {
		payload["membershipId"] = current.MembershipID
		payload["decisionRound"] = current.DecisionRound
		want(t, f.call("POST", path+"/"+action, payload, f.users[0]), 409)
	}
	var status string
	if err := f.pool.QueryRow(context.Background(), `SELECT arrival_status FROM outing_plan_members WHERE plan_id=$1 AND user_id=$2`, p.ID, f.users[0]).Scan(&status); err != nil || status != "arrived" {
		t.Fatal("actual arrival lost after an earlier cutoff", err)
	}
}

func TestOldDecisionsRespectJoinBoundary(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, false)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	mustExec(t, f.pool, `UPDATE events SET location_name='New venue' WHERE id=$1`, f.event)
	want(t, f.call("POST", "/groups/"+g.ID+"/actions", map[string]string{"action": "accept"}, f.users[1]), 200)
	w := f.call("GET", "/plans/"+p.ID, nil, f.users[1])
	want(t, w, 200)
	var result plan
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil || len(result.PreviousEvents) > 0 {
		t.Fatal("previous decision leaked", err)
	}
}

func TestDeclaredTicketIsPrivateAndWithdrawable(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.otherEvent)})
	path := "/plans/" + p.ID
	status := map[string]any{"membershipId": member(p, f.users[1]).MembershipID, "decisionRound": p.DecisionRound, "declaredTicket": true}
	want(t, f.call("POST", path+"/ticket-status", status, f.users[1]), 200)
	owner := readAs(t, f, p.ID, f.users[0])
	author := readAs(t, f, p.ID, f.users[1])
	if !author.DeclaredTicket || owner.DeclaredTicket || !owner.Locked || !author.Locked || member(author, f.users[1]).TicketState == "valid" {
		t.Fatal("personal declaration leaked or granted admission")
	}
	want(t, f.call("POST", path+"/reopen", map[string]any{"reason": "cancelled", "revision": owner.Revision}, f.users[0]), 409)
	status["declaredTicket"] = false
	want(t, f.call("POST", path+"/ticket-status", status, f.users[0]), 409)
	want(t, f.call("POST", path+"/ticket-status", status, f.users[1]), 200)
	if readAs(t, f, p.ID, f.users[0]).Locked {
		t.Fatal("manual declaration permanently latched")
	}
}

func TestIssuedProtectionPersistsAfterDepartureTransferAndRefund(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	mustExec(t, f.pool, `UPDATE tickets SET user_id=$1 WHERE id=$2`, f.users[1], f.ticket)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	want(t, f.call("POST", "/groups/"+g.ID+"/actions", map[string]any{"action": "remove", "userId": sid(f.users[1])}, f.users[0]), 200)
	mustExec(t, f.pool, `UPDATE tickets SET user_id=$1 WHERE id=$2`, f.users[2], f.ticket)
	mustExec(t, f.pool, `UPDATE orders SET status='refunded' WHERE id=$1`, f.order)
	p = readAs(t, f, p.ID, f.users[0])
	if !p.Locked || p.LockReason != "protected" {
		t.Fatal("member removal cleared issued right")
	}
	want(t, f.call("POST", "/plans/"+p.ID+"/reopen", map[string]any{"reason": "other", "revision": p.Revision}, f.users[0]), 409)
}

func TestSameNightSuccessorRaceAndCollision(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event)})
	path := "/groups/" + g.ID + "/outings"
	payload := func() map[string]any {
		return map[string]any{"requestId": key(t, f), "predecessorId": p.ID, "predecessorRevision": p.Revision, "date": p.OutingDate, "city": p.City, "membershipId": p.MembershipID}
	}
	other := payload()
	other["membershipId"] = member(p, f.users[1]).MembershipID
	want(t, f.call("POST", path, other, f.users[1]), 403)
	linked := payload()
	linked["date"] = time.Now().In(planningZone).AddDate(0, 0, 6).Format("2006-01-02")
	separate := createOuting(t, f, g, f.users[0], linked)
	if separate.PredecessorID != p.ID || readAs(t, f, p.ID, f.users[0]).ClosedAt != nil {
		t.Fatal("new day closed original")
	}
	linked["requestId"] = key(t, f)
	want(t, f.call("POST", path, linked, f.users[0]), 409)
	start := make(chan struct{})
	done := make(chan int, 2)
	for range 2 {
		req := payload()
		go func() { <-start; done <- f.call("POST", path, req, f.users[0]).Code }()
	}
	close(start)
	a, b := <-done, <-done
	if !(a == 201 && b == 409 || a == 409 && b == 201) {
		t.Fatalf("concurrent successors returned %d and %d", a, b)
	}
	var total int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM outing_plans WHERE group_id=$1 AND outing_date=$2::date AND closed_at IS NULL`, g.ID, p.OutingDate).Scan(&total); err != nil || total != 1 {
		t.Fatal("unexpected active count", total, err)
	}
	old := readAs(t, f, p.ID, f.users[0])
	if old.History == nil || old.History.StartTime == nil || old.History.EndTime == nil || old.History.DestinationStatus != "valid" || old.SuccessorID == separate.ID {
		t.Fatal("missing same-night historical window")
	}
}

func TestSessionReplacementAndOfficialChanges(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	day := time.Now().In(planningZone).AddDate(0, 0, 3).Format("2006-01-02")
	start, end, _ := nightBounds(day)
	first, second := key(t, f), key(t, f)
	slots := []map[string]any{
		{"id": first, "date": day, "startTime": start, "endTime": start.Add(time.Hour)},
		{"id": second, "date": day, "startTime": start.Add(2 * time.Hour), "endTime": start.Add(3 * time.Hour)},
	}
	save := func() {
		t.Helper()
		program, err := json.Marshal(map[string]any{"mode": "daily", "sessions": slots})
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, f.pool, `UPDATE events SET start_time=$2,end_time=$3,program=$4::jsonb WHERE id=$1`, f.event, start, end, program)
	}
	save()
	p := createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event), "sessionId": first, "proposalOnly": true})
	if p.ChosenEventID != "" || p.Locked {
		t.Fatal("proposal incorrectly chosen")
	}
	duplicate := map[string]any{"eventId": sid(f.event), "sessionId": second, "proposalOnly": true, "requestId": key(t, f)}
	want(t, f.call("POST", "/groups/"+g.ID+"/outings", duplicate, f.users[0]), 409)
	path := "/plans/" + p.ID
	vote := map[string]any{"eventId": sid(f.event), "sessionId": first, "answer": "yes"}
	want(t, f.call("POST", path+"/vote", vote, f.users[1]), 200)
	p = readAs(t, f, p.ID, f.users[0])
	replacement := map[string]any{"eventId": sid(f.event), "sessionId": second, "revision": p.Revision, "membershipId": p.MembershipID}
	want(t, f.call("POST", path+"/proposals", replacement, f.users[0]), 409)
	replacement["replaceSession"] = true
	want(t, f.call("POST", path+"/proposals", replacement, f.users[0]), 200)
	p = readAs(t, f, p.ID, f.users[0])
	if len(p.Options) != 1 || p.Options[0].SessionID != second || len(p.Options[0].Reactions) != 0 {
		t.Fatal("session replacement copied support")
	}
	want(t, f.call("POST", path+"/vote", vote, f.users[1]), 409)
	vote["sessionId"] = second
	want(t, f.call("POST", path+"/vote", vote, f.users[1]), 200)
	mustExec(t, f.pool, `UPDATE events SET latitude=latitude+0.00001 WHERE id=$1`, f.event)
	if len(readAs(t, f, p.ID, f.users[0]).Options[0].Reactions) != 1 {
		t.Fatal("cosmetic pin correction reset support")
	}
	mustExec(t, f.pool, `UPDATE events SET location_address='Another street' WHERE id=$1`, f.event)
	if len(readAs(t, f, p.ID, f.users[0]).Options[0].Reactions) != 0 {
		t.Fatal("real address change kept support")
	}
	want(t, f.call("POST", path+"/choose", map[string]string{"eventId": sid(f.event), "sessionId": second}, f.users[0]), 200)
	chosen := readAs(t, f, p.ID, f.users[0])
	slots = slots[:1]
	save()
	moved := readAs(t, f, p.ID, f.users[0])
	if !moved.DestinationInvalid || moved.CanRespond || !moved.Options[0].StartTime.Equal(chosen.Options[0].StartTime) || moved.Options[0].Available {
		t.Fatal("removed session fell back to the full edition")
	}
}

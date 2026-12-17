package outings

import "testing"

func TestSharedEventCollectionIncludesOnlyVisibleHumanSourcesOnRequest(t *testing.T) {
	f := seed(t)
	g := makeGroup(t, f, true)
	for i, text := range []string{"First share", "Second share"} {
		want(t, f.call("POST", "/groups/"+g.ID+"/messages", map[string]any{
			"requestId": key(t, f), "eventId": sid(f.event), "content": text,
		}, f.users[i]), 201)
	}
	shares, _ := messagesAs(t, f, g, f.users[0], "")
	createOuting(t, f, g, f.users[0], map[string]any{"eventId": sid(f.event), "sourceMessageId": shares[1].ID})
	want(t, f.call("POST", "/groups/"+g.ID+"/outings", map[string]any{
		"requestId": key(t, f), "eventId": sid(f.event), "sourceMessageId": shares[0].ID,
	}, f.users[0]), 200)
	legacy, _ := messagesAs(t, f, g, f.users[0], "?collection=events")
	if len(legacy) != 1 {
		t.Fatal("older clients still expect only the canonical source")
	}
	const query = "?collection=events&includeShares=true"
	all, _ := messagesAs(t, f, g, f.users[1], query)
	if len(all) != 2 || all[0].ID != shares[0].ID || all[1].ID != shares[1].ID || all[0].ReferenceMessageID != all[1].ReferenceMessageID {
		t.Fatalf("missing one of two original shares: %+v", all)
	}
	mustExec(t, f.pool, `UPDATE friend_group_members SET visible_after_seq=$3 WHERE group_id=$1 AND user_id=$2`, g.ID, f.users[1], shares[1].Seq)
	limited, _ := messagesAs(t, f, g, f.users[1], query)
	if len(limited) != 1 || limited[0].ID != shares[0].ID || limited[0].ReferenceMessageID != shares[0].ID {
		t.Fatal("collection crossed the viewer's history boundary")
	}
}

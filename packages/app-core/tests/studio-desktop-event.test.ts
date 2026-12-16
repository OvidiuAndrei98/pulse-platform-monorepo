import assert from "node:assert/strict";
import test from "node:test";
import { availableSections, compactTicketId, directoryPresence, teamDirectory, teamMemberAccess, teamPeople, teamPresence, toggleTeamRole, type Assignment } from "../src/studio/desktopEvent";
import { mobileEventActions, mobileTabs, studioWorkspace, workspacePages } from "../src/studio/workspace";

test("short ticket IDs stay intact and UUID references preserve both ends", () => {
  assert.equal(compactTicketId("QR-123"), "QR-123");
  assert.equal(compactTicketId("12345678-9abc-4def-89ab-cdef00000055"), "123456…00000055");
});

test("the event workspace exposes only tools relevant to the edition", () => {
  assert.deepEqual(availableSections({ internal: true, draft: false }), [
    "summary",
    "tickets",
    "guests",
    "lineup",
    "updates",
    "social",
  ]);
  assert.deepEqual(availableSections({ internal: false, draft: false }), [
    "summary",
    "lineup",
    "updates",
    "social",
  ]);
  assert.deepEqual(availableSections({ internal: true, draft: true }), ["summary", "guests", "lineup"]);
});

test("crew is grouped by account id across roles, preserving separate people with equal names", () => {
  const members: Assignment[] = [
    { id: "a", name: "Ștefan", role: "entry" },
    { id: "b", name: "Ștefan", role: "desk" },
    { id: "a", name: "Ștefan A.", role: "desk", supervisor: true },
  ];
  const all = teamPeople(members, "all", "");
  assert.equal(all.length, 2);
  assert.deepEqual(all[0].assignments, [members[0], members[2]]);
  assert.deepEqual(teamPeople(members, "both", "sTEFan"), [all[0]]);
  assert.deepEqual(teamPeople(members, "desk", "Stefan A."), [all[0]]);
  assert.deepEqual(teamPeople(members, "entry", ""), [all[0]]);
  assert.deepEqual(teamPeople(members, "both", "unknown"), []);
});

test("member details scope confirmation to one current grant, independent of presence", () => {
  const entry: Assignment = { id: "a", name: "Alex Popescu", role: "entry" };
  const desk: Assignment = { ...entry, role: "desk", supervisor: true };
  const other: Assignment = { ...desk, id: "b" };
  const rows = [entry, desk, other];
  const view = teamMemberAccess(rows, "a", { ...desk, online: false });
  assert.equal(view?.initials, "AP");
  assert.deepEqual(view?.roles.map(role => role.subtitle), ["entryRole", "deskLead"]);
  assert.equal(view?.pending?.item, desk);
  assert.equal(teamMemberAccess(rows, "a", other)?.pending, undefined);
  assert.equal(teamMemberAccess([entry, other], "a", desk)?.pending, undefined);
  assert.equal(teamMemberAccess([{ ...desk, supervisor: false }], "a", desk)?.pending, undefined);
  assert.equal(teamMemberAccess([other], "a", desk), undefined);
});

test("studio respects the route, remembers the event across sections and handles a stale selection", () => {
  const now = Date.parse("2026-12-01T10:00:00Z");
  const live = { id: "live", status: "published", title: "Show", startTime: "2026-12-01T09:00:00Z", endTime: "2026-12-01T11:00:00Z" };
  const draft = { ...live, id: "draft", status: "draft", startTime: "2026-12-02T09:00:00Z", endTime: "2026-12-02T11:00:00Z" };
  const other = { ...live, id: "external", externalTicketUrl: "https://example.test/t" };
  const events = [draft, live, other];
  assert.equal(studioWorkspace(events, "external", "draft", live, now).current, other);
  assert.equal(studioWorkspace(events, undefined, "draft", live, now).current, draft);
  assert.equal(studioWorkspace(events, null, "gone", live, now).current, live);
  assert.equal(studioWorkspace(events, "gone", "draft", live, now).current, undefined);
  assert.equal(studioWorkspace([], null, "draft", live, now).current, undefined);
  const { destination } = studioWorkspace(events, "live", undefined, live, now);
  assert.equal(destination("external", "team"), "team");
  assert.equal(destination("external", "scans"), "summary");
  assert.equal(destination("external", "tickets"), "summary");
  assert.equal(destination("draft", "wardrobe"), "summary");
  assert.equal(destination("gone", "guests"), undefined);
  assert.deepEqual(workspacePages(live, now), ["summary", "tickets", "guests", "team", "scans", "wardrobe"]);
  assert.deepEqual(workspacePages(live, Date.parse(live.endTime) + 1), ["summary", "tickets", "guests"]);
});

test("phone shortcuts keep operational tools under more and skip unavailable sections", () => {
  assert.deepEqual(mobileTabs(["summary", "team", "wardrobe"]).map(tab => tab.value), ["summary", "more"]);
  assert.deepEqual(mobileTabs(["summary", "tickets", "guests", "scans"]).map(tab => tab.value),
    ["summary", "tickets", "guests", "more"]);
});

test("More keeps the prototype order and respects the edition's available tools", () => {
  const pages = ["summary", "tickets", "guests", "team", "scans", "wardrobe"] as const;
  assert.deepEqual(mobileEventActions(pages, true).map(a => a.value), ["team", "scans", "history", "wardrobe", "edit"]);
  assert.deepEqual(mobileEventActions(["summary", "team", "wardrobe"], true).map(a => a.value), ["team", "wardrobe", "edit"]);
  assert.deepEqual(mobileEventActions(pages, false).map(a => a.value), ["team", "scans", "history", "wardrobe"]);
  assert.deepEqual(mobileEventActions(["summary"], true).map(a => a.value), ["edit"]);
  assert.deepEqual(mobileEventActions(["summary"], false), []);
  assert.deepEqual(mobileTabs(["summary", "tickets"], false).map(tab => tab.value), ["summary", "tickets"]);
});

test("team directory filters both grants before paging and keeps unknown presence distinct", () => {
  const people: Assignment[] = Array.from({length: 6}, (_, i) =>
    ({id:String(i), name:"Crew " + i, role:"entry", online:false}));
  people.push({id:"5", name:"Crew 5", role:"desk", online:true});
  const second = teamDirectory(people, [], false, "", "", 1, 0);
  assert.equal(second.total, 6);
  assert.deepEqual(second.items.map(row => row.id), ["5"]);
  const both = teamDirectory(people, [], false, "crew", "both", 1, 0);
  assert.equal(both.index, 0);
  assert.deepEqual(both.items.map(row => row.id), ["5"]);
  assert.equal(directoryPresence(people.slice(5)).state, "active");
  assert.equal(directoryPresence(people.slice(0, 5)).state, "offline");
  assert.equal(directoryPresence([{id:"6",name:"Guest",role:"desk"}]).state, "unknown");
});

test("link search and status filtering follow revocation and expiry without including members", () => {
  const link = {id:"1",label:"Intrarea Est",startsAt:new Date(100).toISOString(),endsAt:new Date(300).toISOString()};
  const links = [link, {...link,id:"2",revokedAt:new Date(200).toISOString()}];
  assert.deepEqual(teamDirectory([],links,true,"est","gateActive",0,250).items,[link]);
  assert.equal(teamDirectory([],links,true,"est","gateActive",0,300).total,0);
  assert.equal(teamDirectory([],links,true,"est","gateRevoked",0,300).total,1);
});

test("permissions can be combined and missing presence does not imply offline", () => {
  const both = toggleTeamRole(["desk"], "entry");
  assert.deepEqual(both, ["desk", "entry"]);
  assert.deepEqual(toggleTeamRole(both, "desk"), ["entry"]);
  const entry = { id: "1", name: "One", role: "entry" as const, online: false };
  const desk = { ...entry, role: "desk" as const, online: undefined };
  assert.equal(teamPresence([entry, desk]), undefined);
  assert.equal(teamPresence([entry]), false);
  assert.equal(teamPresence([entry, { ...desk, online: true }]), true);
});

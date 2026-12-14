import assert from "node:assert/strict";
import test from "node:test";
import { availableSections, compactTicketId, teamMemberAccess, teamPeople, type Assignment } from "../src/studio/desktopEvent";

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

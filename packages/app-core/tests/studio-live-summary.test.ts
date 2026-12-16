import test from "node:test";
import assert from "node:assert/strict";
import { latestAdmissions, liveSummary, liveTeam, mobileSummary, mobileSummaryPhase } from "../src/studio/liveSummary";
import { entryFrame } from "../src/studio/entryChart";
import { loadTeamPreview, summaryModel, teamPreviewKey } from "../src/studio/summary";
import type { StudioOperations } from "../src/studio/operations";

const event = {
  id: "live", status: "published", title: "Test", ticketTypes: [{ capacity: 100 }],
  startTime: "2035-02-01T21:00:00Z", endTime: "2035-02-02T03:00:00Z",
};
const snapshot: StudioOperations = {
  eventId: event.id, asOf: "2035-02-01T22:04:00Z", totalTicketsSold: 75, totalRevenueBani: 123450,
  scans: { totalTickets: 81, totalScanned: 15, invitations: { used: 2, issued: 6 },
    minutes: [...Array(14).fill(0), 2], hour: [...Array(23).fill(0), 12],
    staff: 2, links: 1, duplicates: 0, refusals: 0 },
  cloakroom: { capacity: 200, occupied: 100, reserved: 3, storedItems: 162, staff: 1, zones: 2 },
  social: { attributedTickets: 0, confirmations: 0, groups: 0, shares: 0, attributedRevenueBani: 0 },
};
const model = summaryModel(event, Date.parse(snapshot.asOf), "en", snapshot);

test("admissions include invitations, sales do not, and the interval never substitutes for the total", () => {
  const minutes = [10, ...Array(58).fill(0), 2];
  const frame = entryFrame({ asOf: snapshot.asOf, minutes, hour: false });
  const view = liveSummary(model, snapshot, frame);
  assert.deepEqual(model.metrics.map(m => [m.value, m.unit]), [
    ["15", "/ 81"], ["75", "/ 100"], ["1,234.5", "RON"], ["2", "/ 6"],
  ]);
  assert.equal(view.invites, "2 of 6 used");
  assert.equal(view.percent, "75%");
  assert.equal(frame.values.length, 15);
  assert.equal(frame.values.filter(Boolean).length, 1);
  assert.equal(view.activity, "2 in 15 min");
  assert.deepEqual(frame.times, ["23:50", "23:55", "00:00", "00:04"]);
  const hour = entryFrame({ asOf: snapshot.asOf, minutes, hour: true });
  assert.equal(hour.count, 12);
  assert.equal(hour.values.length, 12);
  assert.deepEqual(hour.times, ["23:05", "23:25", "23:45", "00:00"]);
  assert.equal(view.segments, 50);
  assert.equal(view.filled, 25);
  assert.equal(view.free, "97 free");
});

test("unknown capacity, missing hourly data, empty and quiet periods stay distinct", () => {
  const quiet = { ...snapshot, scans: { ...snapshot.scans, minutes: Array(15).fill(0), hour: undefined, invitations: undefined } };
  const frame = entryFrame({ asOf: quiet.asOf, minutes: Array(60).fill(0), hour: false });
  const view = liveSummary({ ...model, capacity: undefined }, quiet, frame);
  assert.equal(view.progress, undefined);
  const legacy = entryFrame({ asOf: quiet.asOf, hour: true });
  assert.equal(liveSummary(model, quiet, legacy).waiting, "Fixed intervals are unavailable.");
  assert.equal(view.waiting, undefined);
  assert.equal(view.invites, "—");
  assert.equal(view.activity, "No entries in this interval");
  assert.ok(frame.values.every(value => value === 0));
  const empty = liveSummary(model, { ...quiet, scans: { ...quiet.scans, totalScanned: 0, invitations: { issued: 0, used: 0 } },
    cloakroom: { ...quiet.cloakroom, zones: 0, capacity: 0 } }, frame);
  assert.equal(empty.waiting, "Waiting for first guest");
  assert.equal(empty.invites, "None sent");
  assert.equal(empty.configured, false);
  assert.equal(empty.segments, 0);
});

test("join at most three confirmed admissions by ID, never by order or scanner name", async () => {
  const scans = [1, 4, 3, 3, 2].map(n => ({
    ticketId: String(n), ticketType: "General", validatedAt: new Date(n * 1000).toISOString(),
    scannedBy: { kind: "user", name: "Operator" },
  }));
  const items = await latestAdmissions(scans, async query => {
    assert.equal(query.status, "checked_in");
    assert.equal(query.from, new Date(2000).toISOString());
    assert.equal(query.until, new Date(4001).toISOString());
    assert.equal(query.limit, 5);
    return { tickets: [
      { ...scans[4]!, holder: "Test I." },
      { ...scans[2]!, holder: "private@example.test" },
      { ...scans[1]!, holder: "Wrong", validatedAt: new Date(0).toISOString() },
    ] };
  });
  assert.deepEqual(items.map(row => [row.id, row.name]), [["4", undefined], ["3", undefined], ["2", "Test I."]]);
  assert.doesNotMatch(JSON.stringify(items), /Operator|@example|Wrong/);
  const anonymous = await latestAdmissions(scans, async () => { throw Error("forbidden"); });
  assert.ok(anonymous.every(row => !row.name));
  assert.deepEqual(await latestAdmissions([], async () => assert.fail()), []);
});

test("registry holder timestamps omit fractions while history records microseconds", async () => {
  const scan = { ticketId: "id", ticketType: "General", validatedAt: "2026-12-16T00:31:27.936421Z" };
  const read = async (validatedAt: string, ticketId = scan.ticketId) => {
    const [entry] = await latestAdmissions([scan], async () => ({
      tickets: [{ ...scan, validatedAt, ticketId, holder: "Alex I." }],
    }));
    return entry?.name;
  };
  assert.equal(await read("2026-12-16T00:31:27Z"), "Alex I.");
  assert.equal(await read("2026-12-16T00:31:27Z", "other"), undefined);
  assert.equal(await read("2026-12-16T00:31:28Z"), undefined);
  assert.equal(await read("2026-12-16T00:31:27.123Z"), undefined);
});

test("shared team members count once and expired or unavailable presence falls back to members", async () => {
  const source = {
    entry: async () => [{ id: "a", username: "A", email: "", online: false }, { id: "b", username: "B", email: "", online: false }],
    desk: async () => ({ eventId: event.id, canManage: true, staff: [{ id: "a", name: "A", online: true }] }),
    links: async () => [],
  };
  const preview = await loadTeamPreview(snapshot, "owner", true, source);
  assert.equal(liveTeam(snapshot, preview, preview.fetchedAt, model).people, "1 of 2 online");
  const expired = liveTeam(snapshot, preview, preview.fetchedAt + 75000, model);
  assert.equal(expired.people, "2 members");
  assert.ok(expired.avatars.every(row => row.online === undefined));
  const missing = await loadTeamPreview(snapshot, "owner", true, { ...source,
    desk: async () => ({ eventId: event.id, canManage: true, staff: [{ id: "a", name: "A" }] }) });
  assert.equal(liveTeam(snapshot, missing, missing.fetchedAt, model).people, "2 members");
  const later = { ...snapshot, asOf: "2035-02-01T22:05:00Z" };
  assert.notEqual(teamPreviewKey(snapshot, "owner", true, true), teamPreviewKey(later, "owner", true, true));
  assert.equal(teamPreviewKey(snapshot, "owner", true), teamPreviewKey(later, "owner", true));
});

const before = Date.parse(event.startTime) - 1;
const after = Date.parse(event.endTime);
const noActivity = {
  ...snapshot, totalTicketsSold: 0, totalRevenueBani: 0, members: 0,
  scans: { ...snapshot.scans, totalScanned: 0, totalTickets: 0, invitations: { used: 0, issued: 0 }, staff: 0 },
  cloakroom: { ...snapshot.cloakroom, zones: 0, capacity: 0, occupied: 0, storedItems: 0, staff: 0 },
};

test("the edition clock selects the layout independently of attendance, including midnight", () => {
  const phaseAt = (at: number, status = event.status) =>
    mobileSummaryPhase(summaryModel({ ...event, status }, at, "ro", noActivity).state);
  assert.equal(phaseAt(before), "upcoming");
  assert.equal(phaseAt(before + 1), "live");
  assert.equal(phaseAt(after - 1), "live");
  assert.equal(phaseAt(after), "completed");
  assert.equal(phaseAt(before, "completed"), "completed");
  for (const status of ["cancelled", "draft", "cancel_pending", "refunding"]) assert.equal(phaseAt(after, status), undefined);
});

test("preparation tracks actual steps on this device and keeps early scans separate", () => {
  const empty = summaryModel(event, before, "en", noActivity, false);
  const a = mobileSummary(empty, noActivity, "upcoming", false);
  assert.equal(a.ready, "2 of 5 ready");
  assert.equal(a.percent, "0%");
  assert.equal(a.invites, "None sent");
  assert.equal(a.teamAction, "Add teammate");
  assert.equal(a.teamTarget, "addMember");
  assert.equal(mobileSummary(empty, noActivity, "upcoming", true).teamTarget, "team");
  assert.equal(a.showAttendance, false);
  assert.equal(a.configured, false);
  assert.equal(a.canInvite, true);
  assert.deepEqual(a.review.map(item => item.target), ["editDetails", "editTickets", "team", "wardrobe", "offline"]);
  assert.deepEqual(a.rows.map(item => item.to), ["promotions", "tickets"]);
  assert.equal(mobileSummary(empty, noActivity, "upcoming", false, 1).showAttendance, true);
  const ready = summaryModel(event, before, "en", snapshot, true);
  const b = mobileSummary(ready, snapshot, "upcoming", false);
  assert.equal(b.ready, "5 of 5 ready");
  assert.equal(b.showAttendance, true);
  assert.equal(b.places, "200 places");
  const locked = mobileSummary(ready, snapshot, "upcoming", true);
  assert.equal(locked.canInvite, false);
  assert.ok(!locked.review.some(item => item.to === "edit"));
  assert.ok(!locked.rows.some(item => item.to === "promotions"));
});

test("completed attendance uses accepted validations and the archive counts items, not places", () => {
  const archive = summaryModel(event, after, "en", snapshot);
  const a = mobileSummary(archive, snapshot, "completed", true);
  assert.equal(a.showAttendance, true);
  assert.equal(a.canInvite, false);
  assert.equal(a.invites, "2 of 6 used");
  assert.equal(a.attendanceValue, "15");
  assert.equal(a.notice, undefined);
  assert.deepEqual(a.rows.map(item => item.to), ["wardrobe", "tickets", "details"]);
  assert.equal(a.rows[0].note, "162");
  assert.equal(a.review.length, 0);
  const zero = summaryModel(event, after, "en", noActivity);
  assert.equal(mobileSummary(zero, noActivity, "completed", true).notice, "No entries recorded");
  const syncing = mobileSummary(zero, noActivity, "completed", true, 3);
  assert.equal(syncing.attendanceValue, "—");
  assert.equal(syncing.notice, "Scans pending sync · 3");
});

test("external ticketing does not expose internal orders, invitations or entry preparation", () => {
  for (const at of [before, after]) {
    const m = summaryModel({ ...event, externalTicketUrl: "https://example.test/" }, at, "ro", snapshot);
    const a = mobileSummary(m, snapshot, mobileSummaryPhase(m.state)!, !m.state.editable);
    assert.equal(a.canInvite || a.showAttendance, false);
    assert.ok(![...a.rows, ...a.review].some(item => item.to === "tickets" || item.to === "offline"));
  }
});

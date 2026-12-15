import assert from "node:assert/strict";
import test from "node:test";
import { studioEdition, studioHome, studioFlowTabs, studioUpNext, studioDateParts, studioOverview } from "../src/studio/flow";
import { studioSegments } from "../src/studio/operations";
import { entryCurve, loadTeamPreview, summaryCopy, summaryModel, teamPreview, teamPreviewKey } from "../src/studio/summary";
import { operationsQuery, operationsSnapshot } from "../src/studio/scanReport";
import { studioWardrobeCriteria, studioWardrobeFilterGroups } from "../src/studio/filters";
import { registryFilters } from "../src/studio/registry";
import { isOrganizerWorkspacePath } from "../src/navigation/organizerWorkspace";

const now = Date.parse("2035-02-01T22:00:00Z");
test("inventory and audit keep their own filters and cursors, including after closure", () => {
  const all = {
    zoneId: "A",
    item: "bag",
    minutes: "15",
    status: "stored",
    outcome: "completed",
    activity: "pickup",
  };
  const active = studioWardrobeCriteria("stored", "query", all, "before");
  assert.equal(active.before, "before");
  assert.equal(active.item, "bag");
  assert.equal(active.minutes, 15);
  assert.equal(active.outcome, undefined);
  const log = studioWardrobeCriteria("history", "query", all, "after");
  assert.equal(log.activity, "pickup");
  assert.equal(log.auditBefore, "after");
  assert.equal(log.before, undefined);
  assert.equal(log.zoneId, undefined);
  const archive = studioWardrobeCriteria("unclaimed", "", all);
  assert.equal(archive.status, undefined);
  assert.equal(archive.minutes, undefined);
  assert.equal(archive.unclaimed, true);
  assert.deepEqual(
    studioWardrobeFilterGroups("unclaimed", "ro", []).map((g) => g.key),
    ["zoneId", "item"],
  );
});
test("scan and occupancy bars use whole physical pixels with equal gaps", () => {
  for (const density of [1, 1.25, 2, 2.625, 3]) {
    for (const width of [115, 143.5, 192, 341.25, 392]) {
      for (const count of [1, 15, 22]) {
        const layout = studioSegments(width, count, count === 15 ? 6 : 2, density, 15.75)!;
        const { inset, size, gap } = layout;
        assert.ok(size > 0 && gap > 0);
        for (const n of [size, gap, 15.75 + inset]) {
          assert.ok(Math.abs(n * density - Math.round(n * density)) < 1e-6);
        }
        assert.ok(Math.abs(inset * 2 + size * count + gap * (count - 1) - width) * density < 2);
      }
    }
  }
  assert.equal(studioSegments(0, 15, 4, 2), undefined);
  assert.equal(studioSegments(120, 0, 2, 2), undefined);
});
test("registry filters do not include hidden criteria or change user scope", () => {
  assert.deepEqual(registryFilters({}, "all"), {});
  assert.deepEqual(registryFilters({ kind: "invitation", source: "offline", scope: "all" }, "unused"), {
    status: "unused",
    kind: "invitation",
  });
  assert.deepEqual(registryFilters({ kind: "ticket", source: "online", ticketTypeId: "vip" }, "checked_in"), {
    status: "checked_in",
    kind: "ticket",
    source: "online",
    ticketTypeId: "vip",
  });
});
const edition = (id: string, from: number, to: number, status = "published") => ({
  id,
  status,
  title: "Same title",
  startTime: new Date(now + from).toISOString(),
  endTime: new Date(now + to).toISOString(),
});

test("separate Studio workspace, without a prefix match on unrelated pages", () => {
  assert.deepEqual(studioFlowTabs, ["home", "events", "studio"]);
  for (const p of ["/studio", "/studio/events", "/dashboard", "/dashboard/flow"])
    assert.equal(isOrganizerWorkspacePath(p), true);
  assert.equal(isOrganizerWorkspacePath("/studios"), false);
});

test("Home keeps the chosen live id across reorder and forgets it on expiry or replacement", () => {
  const first = edition("1", -1, 200);
  const second = edition("2", 0, 100);
  const list = Object.freeze([second, first]);
  assert.equal(studioHome(list, undefined, now).featured, first);
  assert.equal(studioHome([first, second], "2", now).featured, second);
  assert.equal(studioHome(list, "2", now + 100).featured, first);
  assert.equal(studioHome([first], "2", now).featured, first);
  assert.equal(studioHome(list, "2", now + 200).past.length, 2);
});

test("next published before drafts, cancelled and past are never eligible", () => {
  const draft = edition("d", 1, 2, "draft");
  const next = edition("up", 100, 200);
  const others = [edition("a", -100, 0), edition("c", 1, 3, "cancelled"), edition("z", 2, 3, "refunding")];
  const home = studioHome([...others, draft, edition("s", 1, 2, "scheduled"), next], "a", now);
  assert.equal(home.mode, "upcoming");
  assert.equal(home.featured, next);
  assert.equal(studioHome([...others, draft], undefined, now).mode, "draft");
  assert.equal(studioHome(others, undefined, now).featured, undefined);
  assert.equal(studioHome([], undefined, now).mode, "empty");
});

test("up next keeps different editions, removes repeats and excludes the featured edition", () => {
  const events = ["a","b","a","c","b","d","e","f"].map(id => ({ id, title: "After Dark" }));
  assert.deepEqual(studioUpNext(events, "a").map(row => row.id), ["b","c","d","e"]);
  assert.deepEqual(studioUpNext([], "a"), []);
});

test("Studio day, month and clock refer to the same Bucharest instant", () => {
  for (const [iso, day, month] of [
    ["2026-03-31T21:15:00Z", "1", "Apr"], ["2026-05-10T21:15:00Z", "11", "May"],
    ["2026-11-19T22:15:00Z", "20", "Nov"], ["2026-12-30T22:15:00Z", "31", "Dec"],
  ] as const) {
    assert.deepEqual(studioDateParts(iso, "en"), { day, month, time: "00:15" });
    assert.equal(studioDateParts(iso, "ro-RO").day, day);
  }
  assert.equal(studioDateParts("invalid", "ro").time, "");
});

test("Studio keeps sold, admitted, social and reserved totals separate", () => {
  const event = { ticketTypes: [{capacity: 50}], stats: { totalTicketsSold: 42, totalRevenueRon: 500 } };
  const ops = {
    asOf: "2026-12-12T23:00:00Z", eventId: "a", totalTicketsSold: 1, totalRevenueBani: 5000,
    scans: { totalTickets: 1, totalScanned: 0, duplicates: 0, refusals: 0, staff: 0, minutes: Array(15).fill(0) },
    cloakroom: { capacity: 22, occupied: 2, reserved: 3, staff: 0, storedItems: 5, zones: 1 },
    social: { attributedTickets: 0, confirmations: 8, groups: 3, shares: 3, attributedRevenueBani: 0 },
  };
  assert.deepEqual(studioOverview(event, ops), {sold: 1, capacity: 50, scanned: 0, eligible: 1, revenue: 50, free: 17});
  assert.equal(studioOverview(event, {...ops, totalRevenueBani: undefined}).revenue, undefined);
  assert.equal(studioOverview(event).revenue, 500);
});

test("Studio shows unavailable counts on old snapshots and preserves explicit zeroes", () => {
  const event = {
    id: "show", title: "Test", status: "published", ticketTypes: [{capacity: 30}],
    startTime: "2035-02-01T21:00:00Z", endTime: "2035-02-02T03:00:00Z",
  };
  const data = {
    eventId: event.id, asOf: new Date(now).toISOString(), totalTicketsSold: 20, totalRevenueBani: 55025,
    scans: { totalTickets: 25, totalScanned: 4, minutes: Array(15).fill(0), duplicates: 0, refusals: 0, staff: 3 },
    cloakroom: { capacity: 100, occupied: 10, reserved: 2, storedItems: 10, staff: 0, zones: 2 },
    social: { attributedTickets: 0, confirmations: 0, groups: 0, shares: 0, attributedRevenueBani: 0 },
  };
  const legacy = summaryModel(event, now, "en", data);
  assert.equal(legacy.metrics[3]?.value, "—");
  assert.equal(legacy.links, "—");
  assert.equal(legacy.members, undefined);
  assert.equal(entryCurve(data, true).full, false);
  const current = { ...data, members: 0, scans: { ...data.scans, links: 0,
    invitations: { issued: 5, used: 0 }, hour: Array(24).fill(0) } };
  const model = summaryModel(event, now, "ro", current);
  assert.deepEqual(model.metrics.map(m => m.value), ["4", "20", "550,25", "0"]);
  assert.equal(model.members, 0);
  const beforeOpening = Date.parse(event.startTime) - 86400000;
  const assigned = (snapshot: typeof data) =>
    summaryModel(event, beforeOpening, "en", snapshot).checks.find(item => item.to === "team")?.done;
  assert.equal(assigned(data), true);
  assert.equal(assigned(current), false);
  assert.equal(model.links, "0");
  assert.equal(model.free, "88");
  assert.equal(entryCurve(current, true).full, true);
  assert.doesNotMatch(entryCurve(current, true).path, /NaN|Infinity/);
  current.scans.hour[0] = -1;
  assert.equal(entryCurve(current, true).hasHour, false);
  const external = summaryModel({ ...event, externalTicketUrl: "https://example.test/tickets" }, now, "ro");
  assert.ok(!external.actions.some(action => action.to === "scanner"));
});

test("Live summary switches between minute counts and a full hour without relabelling a filtered report", () => {
  const minutes = [2, ...Array(14).fill(0)];
  const report = { gates: [], total: 10, minutes: [8, ...Array(13).fill(0), 2], duplicates: 0, refusals: 0 };
  const data = {
    eventId: "event", asOf: "2035-02-01T22:00:00Z", totalTicketsSold: 20, totalRevenueBani: 500,
    scans: { totalTickets: 20, totalScanned: 10, minutes, report, duplicates: 0, refusals: 0, staff: 0 },
    cloakroom: { capacity: 0, occupied: 0, reserved: 0, storedItems: 0, staff: 0, zones: 0 },
    social: { attributedTickets: 0, confirmations: 0, groups: 0, shares: 0, attributedRevenueBani: 0 },
  };
  assert.deepEqual(operationsQuery("summary"), { entryMinutes: 60 });
  const legacy = operationsSnapshot(data, "summary");
  assert.equal(legacy.chart.total, 2);
  const hour = entryCurve(legacy, true);
  assert.equal(hour.full, true);
  assert.equal(hour.bucketMinutes, 4);
  assert.deepEqual(hour.times, ["23:00", "23:15", "23:30", "23:45", "00:00"]);
  assert.deepEqual(hour.values, report.minutes);
  assert.match(summaryCopy("ro").series(hour.bucketMinutes), /4 minute/);
  const quarter = entryCurve(legacy, false);
  assert.deepEqual(quarter.values, minutes);
  assert.equal(quarter.bucketMinutes, 1);
  assert.equal(quarter.hasHour, true);
  const precise = entryCurve({ ...legacy, scans: { ...data.scans, hour: Array(24).fill(0) } }, true);
  assert.equal(precise.bucketMinutes, 2.5);
  assert.match(summaryCopy("en").series(precise.bucketMinutes), /2\.5 minutes/);
  assert.equal(precise.values.length, 24);
  const filtered = operationsSnapshot(data, { entryMinutes: 60, result: "refusals" });
  assert.equal(entryCurve(filtered, true).hasHour, false);
  for (const summaryHour of [undefined, [1, 2], [...Array(14).fill(0), -1]]) {
    const invalid = entryCurve({ ...legacy, summaryHour }, true);
    assert.equal(invalid.full, false);
    assert.deepEqual(invalid.values, minutes);
  }
});

test("Live team preview keeps only confirmed distinct initials and counts on old and current APIs", async () => {
  const data = {
    eventId: "event", asOf: new Date(now).toISOString(), totalTicketsSold: 1, totalRevenueBani: 500,
    scans: { totalTickets: 1, totalScanned: 0, minutes: Array(15).fill(0), duplicates: 0, refusals: 0, staff: 6 },
    cloakroom: { capacity: 10, occupied: 0, reserved: 0, storedItems: 0, staff: 1, zones: 1 },
    social: { attributedTickets: 0, confirmations: 0, groups: 0, shares: 0, attributedRevenueBani: 0 },
  };
  const staff = Array.from({ length: 6 }, (_, index) => ({
    id: String(index), username: "Alex Ion", email: index + "@example.test",
  }));
  const desk = { eventId: data.eventId, canManage: true, staff: [{id:"0",name:"Alex Ion"}] };
  const source = {
    entry: async () => [...staff, { ...staff[0]!, id: "owner" }],
    desk: async () => desk,
    links: async () => [{ id: "gate", label: "Gate", startsAt: data.asOf, endsAt: new Date(now + 1000).toISOString() }],
  };
  const preview = await loadTeamPreview(data, "owner", true, source);
  assert.equal(preview.avatars.length, 5);
  assert.equal(preview.avatars[0]?.initials, "AI");
  assert.equal(preview.members, 6);
  assert.doesNotMatch(JSON.stringify(preview), /@example|Alex Ion|Gate/);
  assert.equal(teamPreview(data, preview, now).links, 1);
  assert.equal(teamPreview(data, preview, now + 1000).links, 0);
  assert.notEqual(teamPreviewKey(data, "owner", true), teamPreviewKey(data, "other", true));
  assert.notEqual(teamPreviewKey(data, "owner", true), teamPreviewKey({...data,eventId:"other"}, "owner", true));
  for (const invalid of [{...desk,canManage:false}, {...desk,eventId:"other"}]) {
    const denied = await loadTeamPreview(data, "owner", true, {...source, desk:async () => invalid});
    assert.equal(denied.members, undefined);
    assert.deepEqual(denied.avatars, []);
  }
  const inactive = { ...data, scans: {...data.scans, staff: 5}, cloakroom: {...data.cloakroom, staff: 0} };
  const mixed = await loadTeamPreview(inactive, "owner", true, source);
  assert.deepEqual(mixed.avatars, []);
  assert.equal(teamPreview(inactive, mixed, now).members, 5);
  const empty = { ...inactive, members: 0, scans: {...data.scans, staff: 0, links: 0} };
  let requests = 0;
  const unexpected = async (): Promise<never> => { requests++; throw new Error("unexpected request"); };
  const zero = await loadTeamPreview(empty, "owner", true, {entry:unexpected,desk:unexpected,links:unexpected});
  assert.deepEqual(teamPreview(empty, zero, now), {avatars: [], members: 0, links: 0});
  assert.equal(requests, 0);
});

test("Studio uses a single set of event actions across phone, tablet and desktop", () => {
  const event = {
    id: "evening", status: "published",
    startTime: new Date(now - 60_000).toISOString(),
    endTime: new Date(now + 60_000).toISOString(),
  };
  const live = studioEdition(event, now);
  assert.ok(live.canScan && live.canInspectTickets && live.promote);
  assert.equal(live.canPrepare, false);
  const external = studioEdition({ ...event, externalTicketUrl: "https://example.test/tickets" }, now);
  assert.ok(!external.canScan && !external.canInspectTickets && !external.showSales);
  const upcoming = studioEdition(event, now - 120_000);
  assert.ok(upcoming.canPrepare && upcoming.editable && !upcoming.canScan);
  const draft = studioEdition({ ...event, status: "draft" }, now - 120_000);
  assert.ok(draft.editable && !draft.promote && !draft.showSales);
  for (const archive of [studioEdition(event, now + 120_000), studioEdition({ ...event, status: "cancelled" }, now - 120_000)]) {
    assert.ok(archive.archive && archive.canUseTemplate && archive.canInspectTickets);
    assert.ok(!archive.canScan && !archive.editable && !archive.promote);
  }
  const pending = studioEdition({ ...event, status: "cancel_pending" }, now);
  assert.ok(!pending.editable && !pending.canScan && !pending.canUseTemplate);
});

import assert from "node:assert/strict";
import test from "node:test";
import { studioEdition, studioHome, studioFlowTabs, studioUpNext, studioDateParts, studioOverview } from "../src/studio/flow";
import { studioSegments } from "../src/studio/operations";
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

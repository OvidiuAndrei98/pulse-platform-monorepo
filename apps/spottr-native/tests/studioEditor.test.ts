import { strict as assert } from "node:assert";
import test from "node:test";
import type { DashboardEvent } from "../src/dashboard/data";
import { editorDraft, editionPayload, orderedIssues, orderedPerformers, restoreDraft, validateEdition, venueTime, wallTime } from "../src/studio/editorDraft";

const source = {
  id: "original", title: "Test show", status: "published", description: "An original description", organizerId: "owner",
  startTime: "2027-01-21T21:00:00Z", endTime: "2027-01-22T04:00:00Z", updatedAt: "2026-11-13T21:25:00.123456Z",
  latitude: 44, longitude: 26, googlePlaceId: "venue", city: "București", locationName: "Hall", category: "House",
  vibe: "Energetic", vatPercentage: 21, bannerUrl: "https://example.test/cover", organizerAbsorbsServiceFee: true,
  ticketTypesRevision: "revision", stats: { totalTicketsSold: 324 },
  ticketTypes: [{ id: "tier", name: "General", priceRon: 80, capacity: 400, ticketsSold: 324,
    startSales: "2026-12-19T20:00:00Z", endSales: "2027-01-22T00:00:00Z" }],
  lineup: [{ id: "performer", name: "Artist", source: "MANUAL" as const, performanceTime: "01:00" }],
} as DashboardEvent;
const now = Date.parse("2026-12-15T12:00:00Z");

test("the first invalid field follows visible order, including each ticket's interval", () => {
  const keys = ["title", "category", "vibe", "description", "lineup.1", "startTime", "endTime", "city",
    "locationName", "ticketTypes.2.name", "ticketTypes.2.priceRon", "ticketTypes.2.startSales",
    "ticketTypes.2.description", "ticketTypes.10.capacity", "vatPercentage", "publishAt"];
  assert.deepEqual(orderedIssues(Object.fromEntries(keys.map(key => [key, "invalid"]).reverse())), keys);
});

test("venue time is independent of device offset and rejects missing or ambiguous wall times", () => {
  assert.equal(wallTime(source.startTime), "2027-01-21T23:00");
  assert.equal(venueTime("2026-07-12T03:30"), "2026-07-12T00:30:00.000Z");
  assert.equal(venueTime("2026-03-29T03:30"), "");
  assert.equal(venueTime("2026-10-25T03:30"), "");
  assert.equal(venueTime("2026-10-25T03:30", "2026-10-25T01:30:00Z"), "2026-10-25T01:30:00Z");
});

test("templates contain no inventory identity, sales dates, edition dates, stats, external link or artist IDs", () => {
  const draft = editorDraft({ ...source, externalTicketUrl: "https://example.test/tickets" }, true);
  assert.equal(draft.startTime, "");
  assert.equal(draft.ticketTypes?.[0]?.endSales, "");
  assert.equal(draft.ticketTypes?.[0]?.capacity, 400);
  assert.equal(draft.lineup?.[0]?.name, "Artist");
  assert.equal(draft.externalTicketUrl, "");
  assert.doesNotMatch(JSON.stringify(draft), /"id"|"stats"|ticketTypesRevision|ticketsSold|organizerId|updatedAt/);
  const lineup = orderedPerformers(["01:00", "23:00", "00:30"].map(performanceTime =>
    ({ name: "Act", source: "MANUAL", performanceTime })), "2027-01-21T23:00");
  assert.deepEqual(lineup.map(a => a.performanceTime), ["23:00", "00:30", "01:00"]);
});

test("editing preserves revision and occupied tier identity and guards the stock floor", () => {
  const draft = editorDraft(source);
  draft.ticketTypes![0]!.capacity = 420;
  const payload = editionPayload(draft, false, source, now);
  assert.equal(payload.expectedUpdatedAt, source.updatedAt);
  assert.equal(payload.ticketTypesRevision, "revision");
  assert.equal(payload.ticketTypes?.[0]?.id, "tier");
  assert.equal(payload.ticketTypes?.[0]?.capacity, 420);
  assert.equal(payload.startTime, "2027-01-21T21:00:00.000Z");
  assert.equal(editionPayload(draft, false, { ...source, updatedAt: undefined }, now).expectedUpdatedAt, null);
  draft.ticketTypes![0]!.capacity = 300;
  assert.equal(validateEdition(draft, false, source, now).errors["ticketTypes.0.capacity"], "ticketForm.stockFloor");
  assert.throws(() => editionPayload(draft, false, source, now));
  assert.throws(() => editionPayload({ ...draft, externalTicketUrl: "https://example.test" }, true, source, now));
});

test("external editions omit unsaved stock and scheduled publication precedes the end", () => {
  const draft = editorDraft(source, true);
  const scheduled = { ...draft, startTime: "2027-01-10T20:00", endTime: "2027-01-11T03:00",
    status: "scheduled", publishAt: "2026-12-29T23:00", externalTicketUrl: "https://example.test" };
  const payload = editionPayload(scheduled, true, undefined, now);
  assert.deepEqual(payload.ticketTypes, []);
  assert.equal(payload.publishAt, "2026-12-29T21:00:00.000Z");
  assert.equal(payload.vatPercentage, undefined);
  assert.ok(!("expectedUpdatedAt" in payload));
  assert.throws(() => editionPayload({ ...scheduled, publishAt: scheduled.endTime }, true, undefined, now));
  assert.throws(() => editionPayload({ ...scheduled, externalTicketUrl: "http://example.test" }, true, undefined, now));
});

test("restoring an incomplete draft never applies a stale edit to another revision", () => {
  const raw = JSON.stringify({ draft: editorDraft(source), updatedAt: source.updatedAt, external: false });
  assert.equal(restoreDraft(raw, source)?.draft.title, source.title);
  assert.equal(restoreDraft(raw, { ...source, ticketTypesRevision: "other" }), undefined);
  assert.equal(restoreDraft(raw, { ...source, updatedAt: "changed" }), undefined);
  assert.equal(restoreDraft(raw), undefined);
  assert.equal(restoreDraft("invalid"), undefined);
});

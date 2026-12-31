import { strict as assert } from "node:assert";
import test from "node:test";
import type { DashboardEvent } from "../src/dashboard/data";
import {
  artistCount, editorDraft, editorKeyboard, editionPayload, eventDuration, orderedIssues, orderedPerformers,
  restoreDraft, templateSources, validateEdition, venueTime, wallTime,
} from "../src/studio/editorDraft";
import { productCopy } from "../src/copy";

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

test("unchanged locations retain server identity, while changed addresses and revisions are explicit", () => {
  const saved: DashboardEvent = { ...source, locationAddress: "Gate A", locationSelection: { kind: "google", googlePlaceId: "venue" } };
  const draft = editorDraft(saved);
  assert.equal(editionPayload({ ...draft, title: "Test show 2" }, false, saved, now).locationSelection, undefined);
  const changed = editionPayload({ ...draft, locationAddress: "Gate B" }, false, saved, now);
  assert.deepEqual(changed.locationSelection, saved.locationSelection);
  assert.equal(changed.locationAddress, "Gate B");
  const club: DashboardEvent = { ...saved, googlePlaceId: "", locationSelection: { kind: "venue", venueId: "one", expectedLocationRevision: 4 } };
  assert.deepEqual(editorDraft(club, true).locationSelection, club.locationSelection);
  assert.equal(editionPayload(editorDraft(club), false, club, now).locationSelection, undefined);
  const selection = { kind:"venue", venueId:"one", expectedLocationRevision:5 } as const;
  assert.deepEqual(editionPayload({ ...editorDraft(club), locationSelection:selection }, false, club, now).locationSelection, selection);
});

test("the keyboard only displaces the visible form, with one measured action bar and one safe inset", () => {
  for (const [height, top, safe, bar, keyboard] of [[844, 146, 44, 55, 345], [568, 111, 20, 75, 265], [834, 148, 48, 96, 330]] as const) {
    const formHeight = height - top - safe - bar;
    const { bottomOffset, opened, extraKeyboardSpace } = editorKeyboard(safe, bar);
    const bottom = height - safe - bar - keyboard + opened;
    assert.equal(formHeight - keyboard - extraKeyboardSpace, bottom - top);
    assert.equal(height - keyboard - bottomOffset, bottom - 14);
    for (const progress of [0, .4, .9, .45, 1, .6, .2, 0]) {
      const gap = progress * (keyboard + extraKeyboardSpace);
      assert.equal(Math.round(top + formHeight - gap), Math.round(height - safe - bar + progress * (opened - keyboard)));
    }
  }
});

test("editor duration formats whole elapsed days without rounding or shifting either endpoint", () => {
  assert.equal(eventDuration(960 * 3600000, "en"), "40 days");
  assert.equal(eventDuration(960 * 3600000, "ro"), "40 de zile");
  assert.equal(eventDuration(24 * 3600000, "ro"), "1 zi");
  assert.equal(eventDuration(5 * 3600000 + 30 * 60000, "en"), "5 hours 30 min");
  assert.equal(eventDuration(23 * 3600000, "ro"), "23 de ore");
});

test("creation choices are limited to eligible editions owned by this organizer", () => {
  const past = { ...source, status: "completed" };
  const foreign = { ...past, organizerId: "other", id: "foreign" };
  const draft = { ...source, status: "draft", id: "draft", endTime: "2025-01-21T21:00:00Z" };
  const pending = { ...draft, status: "cancel_pending" };
  assert.deepEqual(templateSources([source, foreign, draft, pending, past], "owner", now), [past]);
  assert.deepEqual(templateSources([source, foreign], "owner", now), []);
});

test("Studio lineup and active update counts use their Romanian and English forms", () => {
  assert.deepEqual([0, 1, 3, 19, 20, 100, 103].map(count => artistCount("ro", count)),
    ["0 artiști", "1 artist", "3 artiști", "19 artiști", "20 de artiști", "100 de artiști", "103 artiști"]);
  assert.deepEqual([0, 1, 3].map(count => artistCount("en", count)), ["0 artists", "1 artist", "3 artists"]);
  assert.equal(productCopy("ro", "invitations.statusCount.active", { count: 1 }), "1 activă");
  assert.equal(productCopy("ro", "invitations.statusCount.active", { count: 2 }), "2 active");
  assert.equal(productCopy("en", "invitations.statusCount.active", { count: 1 }), "1 active");
});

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

test("doors can open before showtime and close the next day without silently changing old editions", () => {
  const legacy = editorDraft(source);
  assert.equal(editionPayload(legacy, false, source, now).accessStartsAt, undefined);
  const draft = { ...legacy, accessStartsAt: "2027-01-21T22:00", accessEndsAt: "2027-01-22T03:00" };
  const payload = editionPayload(draft, false, source, now);
  assert.equal(payload.accessStartsAt, "2027-01-21T20:00:00.000Z");
  assert.equal(payload.accessEndsAt, "2027-01-22T01:00:00.000Z");
  assert.equal(payload.startTime, "2027-01-21T21:00:00.000Z");
  for (const accessEndsAt of ["2027-01-21T22:00", "2027-01-22T06:01", "2027-01-21T21:59"]) {
    assert.ok(validateEdition({ ...draft, accessEndsAt }, false, source, now).errors.accessEndsAt);
  }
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

import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  changeStudioFilter,
  filterStudioEvents,
  normalizeStudioSearch,
  parseStudioEventFilter,
  studioEventFilterGroups,
  studioFilterSelection,
} from "../src/studio/filters";

const now = Date.parse("2026-03-28T22:30:00Z");
const event = {
  id: "b", title: "Muzică   în oraș", locationName: "Sala", city: "București",
  status: "published", startTime: "2026-03-28T22:00:00Z", endTime: "2026-03-29T04:00:00Z",
};
const upcoming = {
  ...event, id: "c", title: "Room 02", status: "scheduled",
  startTime: "2026-03-29T21:00:00Z", endTime: "2026-03-30T04:00:00Z",
};
const events = [upcoming, event, { ...event, id: "a" }];
const ids = (rows: { id: string }[]) => rows.map(row => row.id);

test("live and scheduled dates intersect publication and search before rendering, with stable IDs", () => {
  assert.deepEqual(ids(filterStudioEvents(events, "active", "Muzica in oraș", { when: "live" }, now)), ["a", "b"]);
  assert.deepEqual(filterStudioEvents(events, "active", "", { when: "live", publication: "scheduled" }, now), []);
  assert.deepEqual(ids(filterStudioEvents(events, "active", " Room02 ", { when: "upcoming" }, now)), ["c"]);
  assert.deepEqual(ids(filterStudioEvents(events, "active", "bucuresti", { publication: "scheduled" }, now)), ["c"]);
  assert.deepEqual(ids(events), ["c", "b", "a"]);
});

test("Bucharest week ends at local Monday midnight even across the spring DST transition", () => {
  const sunday = { ...upcoming, id: "d", startTime: "2026-03-29T20:59:59Z" };
  assert.deepEqual(ids(filterStudioEvents([...events, sunday], "active", "", { date: "week" }, now)), ["a", "b", "d"]);
  assert.deepEqual(ids(filterStudioEvents(events, "active", "", { date: "month" }, now)), ["a", "b", "c"]);
});

test("missing edit dates are not inferred from creation or event dates and old drafts are still drafts", () => {
  const draft = { ...event, status: "draft", createdAt: event.startTime, endTime: event.startTime };
  const drafts = [draft, { ...draft, id: "d", updatedAt: event.startTime, locationName: " " }];
  assert.deepEqual(studioEventFilterGroups("drafts", "en", [draft]).map(group => group.key), ["venue"]);
  assert.deepEqual(studioEventFilterGroups("drafts", "ro", drafts).map(group => group.key), ["edited", "venue"]);
  assert.deepEqual(ids(filterStudioEvents(drafts, "drafts", "", { edited: "week", venue: "missing" }, now)), ["d"]);
  assert.deepEqual(ids(filterStudioEvents(drafts, "drafts", "", { venue: "added" }, now)), ["b"]);
  assert.deepEqual(filterStudioEvents(drafts, "past", "", {}, now), []);
});

test("closed events do not appear in active and last month crosses the year boundary", () => {
  const january = Date.parse("2027-01-03T00:00:00Z");
  const past = [
    { ...event, id: "dec", endTime: "2026-12-31T21:59:59Z" },
    { ...event, id: "jan", status: "completed", endTime: "2026-12-31T22:00:00Z" },
    { ...event, id: "void", status: "cancelled", endTime: "2027-01-05T05:30:00Z" },
    { ...event, id: "review", status: "refunding" },
  ];
  assert.deepEqual(ids(filterStudioEvents(past, "past", "", { status: "completed", ended: "lastMonth" }, january)), ["dec"]);
  assert.deepEqual(ids(filterStudioEvents(past, "past", "", { status: "completed", ended: "month" }, january)), ["jan"]);
  assert.deepEqual(ids(filterStudioEvents(past, "past", "", { status: "cancelled" }, january)), ["void"]);
  assert.deepEqual(filterStudioEvents(past, "active", "", {}, january), []);
});

test("legacy links and draft changes keep applied values and unrelated fields intact", () => {
  assert.equal(parseStudioEventFilter("completed").tab, "past");
  assert.equal(parseStudioEventFilter("draft").tab, "drafts");
  assert.deepEqual(parseStudioEventFilter("invalid"), { tab: "active", values: {} });
  const applied = parseStudioEventFilter("published").values;
  const draft = changeStudioFilter(applied, "when", "live");
  assert.deepEqual(applied, { publication: "published" });
  assert.deepEqual(changeStudioFilter(draft, "publication", ""), { when: "live" });
  assert.deepEqual(studioFilterSelection(studioEventFilterGroups("active", "en"), { ...draft, edited: "week" })
    .map(option => option.label), ["Live now", "Published"]);
});

test("search preserves leading zeroes, normalizes whitespace and does not truncate long terms", () => {
  assert.equal(normalizeStudioSearch("  sp    0042 "), normalizeStudioSearch("SP0042"));
  assert.notEqual(normalizeStudioSearch("SP 0042"), normalizeStudioSearch("SP 42"));
  assert.deepEqual(filterStudioEvents(events, "active", "ș".repeat(200), {}, now), []);
});

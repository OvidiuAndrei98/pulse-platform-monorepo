import assert from "node:assert/strict";
import test from "node:test";
import { translate, type Copy } from "../src/i18n/translate";
import { editionSummary, isEditionSection } from "../src/studio/editionSummary";

const now = Date.parse("2035-12-11T21:00:00Z");
const tier = {
  id: "general", name: "General Access", capacity: 300, ticketsSold: 260, priceRon: 80,
  startSales: "2035-12-01T08:00:00Z", endSales: "2035-12-12T01:00:00Z",
};
const event: Parameters<typeof editionSummary>[0] = {
  startTime: "2035-12-11T21:00:00Z", endTime: "2035-12-12T03:00:00Z", status: "published",
  locationName: "Room A", category: "Techno", vibe: "Energetic", city: "Bucharest", description: "Test show",
  stats: { totalCheckIns: 14, goingCount: 186, ticketHolderCount: 150, interestedCount: 247,
    totalTicketsScanned: 184, totalTicketsSold: 324 },
  lineup: ["23:00", "00:30", "02:00"].map((performanceTime, index) => ({
    id: String(index), name: "Artist " + index, stage: "Main", performanceTime,
    imageUrl: "", source: "MANUAL", isHeadliner: false,
  })),
  ticketTypes: [tier, { ...tier, id: "vip", name: "VIP", priceRon: 150, capacity: 100, ticketsSold: 64 }],
};
const en: Copy = (key, values) => translate("en", "studioFlow." + key, values);
const ro: Copy = (key, values) => translate("ro", "studioFlow." + key, values);

test("event details count people and validated tickets independently from sales and social check-ins", () => {
  const view = editionSummary(event, "overview", "en", en, now);
  assert.deepEqual(view.metrics, [["Going", "186"], ["Interested", "247"], ["Checked in", "184"]]);
  assert.match(view.poster!, /Room A.*11 Dec.*23:00/);
  assert.equal(view.description, event.description);
  const incomplete = { ...event, stats: { totalCheckIns: 7, interestedCount: 0 } };
  assert.deepEqual(editionSummary(incomplete, "overview", "en", en, now).metrics?.map(row => row[1]), ["—", "0", "—"]);
});

test("running order stays in the organizer's sequence across midnight and preserves the empty state", () => {
  const lineup = editionSummary(event, "lineup", "en", en, now);
  assert.deepEqual(lineup.rows?.map(row => row.value), ["23:00", "00:30", "02:00"]);
  assert.equal(lineup.rows?.[1]?.caption, "Main");
  assert.equal(editionSummary({ ...event, lineup: [] }, "lineup", "ro", ro, now).note, "Nu ai adăugat artiști.");
  assert.equal(isEditionSection("lineup"), true);
  assert.equal(isEditionSection("admin"), false);
});

test("ticket totals and common or staggered sales windows use Bucharest time", () => {
  const view = editionSummary(event, "tickets", "en", en, now);
  assert.deepEqual(view.metrics, [["Sold", "324"], ["Remaining", "76"], ["Capacity", "400"]]);
  assert.equal(view.heading, "On sale");
  assert.equal(view.rows?.[0]?.caption, "260 of 300 sold");
  assert.equal(view.rows?.[1]?.value, "150 RON");
  assert.equal(view.sales, "1 Dec, 10:00 – 12 Dec, 03:00. Times are local to the venue.");
  const staggered = { ...event, ticketTypes: [tier, { ...event.ticketTypes[1]!, startSales: "2035-12-11T22:30:00Z" }] };
  const upcoming = editionSummary(staggered, "tickets", "en", en, now);
  assert.equal(upcoming.heading, "All types");
  assert.match(upcoming.sales!, /General Access.*1 Dec, 10:00/);
  assert.match(upcoming.sales!, /VIP.*12 Dec, 00:30/);
});

test("unpaid reservations reduce inventory without raising issued sales, absent data stays unavailable", () => {
  const reserved = { ...event, stats: { ...event.stats, totalTicketsSold: 320 } };
  const view = editionSummary(reserved, "tickets", "en", en, now);
  assert.deepEqual(view.metrics?.map(row => row[1]), ["320", "76", "400"]);
  assert.equal(view.rows?.[0]?.caption, "260 of 300 sold or reserved");
  const unavailable = { ...event, ticketTypes: [{ ...tier, ticketsSold: undefined }, event.ticketTypes[1]!] };
  assert.equal(editionSummary(unavailable, "tickets", "en", en, now).metrics?.[1]?.[1], "—");
  const external = { ...event, externalTicketUrl: "https://example.test/tickets" };
  assert.equal(editionSummary(external, "tickets", "en", en, now).metrics, undefined);
  assert.equal(editionSummary(external, "overview", "en", en, now).metrics?.[2]?.[1], "—");
  assert.equal(editionSummary({ ...event, ticketTypes: [] }, "tickets", "en", en, now).note, "No ticket types added yet.");
});

import test from "node:test";
import assert from "node:assert/strict";
import { dashboardEventCapabilities, dashboardEventStatus, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { offlineEntrySummary, scannerGroups, scannerLabels, scannerOutcome } from "@packages/app-core/tickets/scanner";

const now = Date.parse("2035-09-10T18:00Z");
const base = {
  id: "first", title: "Lumină", locationName: "București", status: "published",
  startTime: "2035-09-10T17:00:00Z", endTime: "2035-09-10T22:00:00Z",
};

test("The scanner picker keeps separate editions of the same event, including previous editions", () => {
  const other = { ...base, id: "second" };
  const future = { ...base, id: "third", startTime: "2035-10-10T17:00Z", endTime: "2035-10-10T19:00Z" };
  const past = { ...base, id: "past", status:"completed", startTime:"2034-08-08T17:00Z", endTime:"2034-08-08T19:00Z" };
  const assigned = [future, other, base];
  const archive = [past, { ...past, id:"draft", status:"draft" }, { ...base, id:"private" }];
  const groups = scannerGroups(assigned, archive, "bucuresti", "ro", now);
  assert.deepEqual(groups.live, [base, other]);
  assert.deepEqual(groups.upcoming, [future]);
  assert.deepEqual(groups.previous, [past]);
  assert.deepEqual(scannerGroups(assigned, archive, "2035-10-10", "en", now).upcoming, [future]);
  assert.deepEqual(scannerGroups([past], archive, "lumina", "ro", now).previous, [past]);
  assert.deepEqual(scannerGroups([], archive, "", "en", now).live, []);
});

test("Gate results distinguish final acceptance, used, invalid and provisional scans", () => {
  assert.equal(scannerOutcome("valid", true).title, "Acces permis");
  assert.equal(scannerOutcome("already_validated", true).title, "Deja validat");
  assert.equal(scannerOutcome("invalid", true).icon, "error");
  assert.equal(scannerOutcome("revoked", false).icon, "error");
  for (const status of ["offline_valid", "accepted", "unprepared", "uncertain", "unknown", "duplicate"]) {
    assert.notEqual(scannerOutcome(status, false).icon, "check");
  }
});

test("Studio shows only confirmed sales, without converting pending reservations or absent counts into sales", () => {
  const ticketTypes = [{ capacity:100,ticketsSold:12 },{ capacity:50,ticketsSold:5 }];
  const unknown = studioEventMetrics({ticketTypes});
  assert.equal(unknown.sold, undefined);
  assert.equal(unknown.capacity, 150);
  assert.equal(unknown.revenue, undefined);
  const event = {ticketTypes,stats:{totalTicketsSold:13,totalTicketsScanned:0,totalRevenueRon:0}};
  const paid = studioEventMetrics(event);
  assert.equal(paid.sold,13);
  assert.equal(paid.scanned,0);
  assert.equal(paid.revenue,0);
  assert.equal(studioEventMetrics({...event,externalTicketUrl:"https://example.test/"}).sold, undefined);
  assert.equal(studioEventMetrics({ticketTypes:[...ticketTypes,{}]}).capacity,undefined);
});

test("Offline entries stay provisional until the server confirms the scan", () => {
  const labels = scannerLabels(true);
  const known = offlineEntrySummary(labels, { totalScanned: 92, totalTickets: 136 }, 1, true);
  assert.deepEqual(known, [[labels.synced, "92 / 136"], [labels.locallySaved, "1"], [labels.package, labels.ready]]);
  const missing = offlineEntrySummary(labels, undefined, 0, false);
  assert.equal(missing[0][1], "–");
  assert.equal(missing[2][1], labels.unavailable);
  assert.equal(offlineEntrySummary(labels, { totalScanned: 0, totalTickets: 5 }, 0, true)[0][1], "0 / 5");
});

test("An event being refunded cannot be edited or reused", () => {
  assert.equal(dashboardEventStatus(base,now),"dashboard.liveEvent");
  const unavailable = dashboardEventCapabilities({...base,status:"refunding"}, now);
  assert.equal(unavailable.editable,false);
  assert.equal(unavailable.canUseTemplate,false);
  assert.equal(dashboardEventCapabilities({...base,status:"completed"},now).canUseTemplate,true);
});

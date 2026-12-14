import assert from "node:assert/strict";
import test from "node:test";
import { operationEventOptions, showOperationEventPicker } from "../src/studio/operationEvents";

test("scan reports keep a single authorized event selectable without offering an empty picker", () => {
  for (const area of ["scans", "team", "wardrobe"] as const) {
    assert.equal(showOperationEventPicker(area, 0), false);
    assert.equal(showOperationEventPicker(area, 1), area === "scans");
    assert.equal(showOperationEventPicker(area, 2), true);
  }
});

const now = Date.parse("2030-01-10T12:00Z");
const event = {
  id: "current", organizerId: "owner", title: "Winter", locationName: "Studio",
  startTime: "2030-01-10T10:00Z", endTime: "2030-01-10T20:00Z", status: "published",
};

test("team and scans use owned ongoing and upcoming events, with internal ticketing for scans", () => {
  const events = [
    event, { ...event, id: "next", status: "scheduled" },
    { ...event, id: "other", organizerId: "other" },
    { ...event, id: "draft", status: "draft" },
    { ...event, id: "past", endTime: new Date(now).toISOString() },
    { ...event, id: "external", externalTicketUrl: "https://example.test/tickets" },
  ];
  const options = (area: "team" | "scans", current = event.id) =>
    operationEventOptions({ area, ownerId: "owner", events }, current, true, now).map(row => row.value);
  assert.deepEqual(options("scans"), ["current", "next"]);
  assert.deepEqual(options("team"), ["current", "next", "external"]);
  assert.deepEqual(options("scans", "past"), ["current", "next", "past"]);
  assert.deepEqual(options("scans", "other"), []);
});

test("cloakroom cannot switch into staff assignments or past events", () => {
  const desk = { id: "desk", title: "Winter", location: "Hall", canManage: true };
  const events = [desk, { ...desk, id: "staff", canManage: false }, { ...desk, id: "closed", status: "completed" },
    { ...desk, id: "past", endTime: new Date(now - 1).toISOString() }, { ...desk, id: "next", status: "scheduled" }];
  const options = (id: string) => operationEventOptions({ area: "wardrobe", events }, id, false, now);
  assert.deepEqual(options("desk").map(row => row.value), ["desk", "next"]);
  assert.equal(options("desk")[0]?.subtitle, "Hall");
  assert.deepEqual(options("staff"), []);
  assert.deepEqual(options("missing"), []);
});

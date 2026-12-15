import assert from "node:assert/strict";
import test from "node:test";
import { profileShiftLinks, stationSchedule, studioOperatorStations } from "../src/studio/operators";

const now = Date.parse("2030-10-27T01:00:00Z");
const event = {
  id: "one", title: "Same event name", startTime: "2030-10-27T02:00:00Z",
  endTime: "2030-10-27T06:00:00Z", status: "published", canManage: false,
};
const gate = { ...event, locationName: "Gate A" };
const desk = { ...event, location: "Desk B", configured: false };

test("operator access derives from the two authorized lists and disappears on revocation", () => {
  const [solo] = studioOperatorStations([gate], [], now);
  assert.ok(solo.scan && !solo.desk);
  const [wardrobe] = studioOperatorStations([], [desk], now);
  assert.ok(!wardrobe.scan && wardrobe.desk);
  assert.equal(wardrobe.locationName, desk.location);
  const [dual] = studioOperatorStations([gate, gate], [desk, desk], now);
  assert.ok(dual.scan && dual.desk);
  assert.equal(dual.locationName, gate.locationName);
  assert.ok(!("canManage" in dual));
  assert.deepEqual(studioOperatorStations([], [desk], now), [wardrobe]);
  assert.deepEqual(studioOperatorStations([], [], now), []);
});

test("different editions that happen to have the same title never share privileges", () => {
  const stations = studioOperatorStations([gate], [{ ...desk, id: "two", canManage: true }], now);
  assert.deepEqual(stations.map(s => [s.id, s.scan, s.desk]), [["one", true, false], ["two", false, true]]);
});

test("respect publication, exclusive closing time, early access and remaining property", () => {
  assert.equal(studioOperatorStations([gate], [desk], now).length, 1);
  for (const invalid of [{ status: "draft" }, { status: "cancelled" }, { status: "scheduled" },
    { endTime: "2030-10-27T03:00:00+02:00" }, { endTime: "bad" }, { id: "" }]) {
    assert.deepEqual(studioOperatorStations([{ ...gate, ...invalid }], [{ ...desk, ...invalid }], now), []);
  }
  const closed = { ...desk, status: "completed", storedItems: 2 };
  const [station] = studioOperatorStations([{ ...gate, status: "completed" }], [closed], now);
  assert.ok(station.desk && !station.scan);
  assert.deepEqual(studioOperatorStations([], [{ ...closed, storedItems: 0 }], now), []);
});

test("profile separates personal access and a single shift link, including for dual-role staff", () => {
  const personal = { deposits: [], staffAccess: false };
  const assigned = { ...personal, staffAccess: true };
  assert.equal(profileShiftLinks(false, personal).shiftHint, undefined);
  assert.equal(profileShiftLinks(true).shiftHint, "studioFlow.scan");
  assert.equal(profileShiftLinks(false, assigned).shiftHint, "studioFlow.wardrobe");
  const dual = profileShiftLinks(true, assigned);
  assert.equal(dual.shiftHint, "studioFlow.stationOptions");
  assert.equal(dual.showBelongings, true);
  assert.equal(dual.depositHint, undefined);
});

test("station hours use Bucharest time and the live badge stops at the closing time", () => {
  const [station] = studioOperatorStations([gate], [desk], now);
  const start = Date.parse(gate.startTime);
  assert.equal(stationSchedule(station, "ro", now).live, false);
  assert.equal(stationSchedule(station, "ro", start).live, true);
  assert.match(stationSchedule(station, "en", start).date, /04:00/);
  assert.equal(stationSchedule(station, "en", Date.parse(gate.endTime)).live, false);
});

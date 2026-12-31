import assert from "node:assert/strict";
import test from "node:test";
import { sameEditorLocation, sameEditorValues } from "../src/events/editorSections";

test("location identity includes the organizer's public address and ignores provider field order", () => {
  const saved = { locationSelection: { kind: "google", googlePlaceId: "test" }, locationAddress: "Gate A" };
  assert.equal(sameEditorLocation(saved, { ...saved, locationSelection: { googlePlaceId: "test", kind: "google" } }), true);
  assert.equal(sameEditorLocation(saved, { ...saved, locationAddress: "Gate B" }), false);
});

const original = {
  title: "After Dark",
  startTime: "2035-12-11T21:00",
  locationName: "Hala Laminor",
  lineup: [{ name: "Alice" }, { name: "Daniel" }],
  ticketTypes: [{ id: "a", priceRon: 50, capacity: 200, description: undefined }],
  organizerAbsorbsServiceFee: false,
};

test("restoring only some edits still counts as a change", () => {
  const draft = structuredClone(original);
  draft.title += " ";
  draft.ticketTypes[0]!.capacity += 1;
  assert.equal(sameEditorValues(original, draft), false);
  draft.ticketTypes[0]!.capacity -= 1;
  assert.equal(sameEditorValues(original, draft), false);
  draft.title = original.title;
  assert.equal(sameEditorValues(original, draft), true);
});

test("resuming a draft tolerates omitted undefined fields and key order only", () => {
  const restored = JSON.parse(JSON.stringify(original));
  assert.equal(sameEditorValues(original, restored), true);
  assert.equal(sameEditorValues(restored, original), true);
  assert.equal(sameEditorValues(original, { lineup: original.lineup, ...restored }), true);
  for (const change of [
    { startTime: "2035-12-11T21:01" },
    { locationName: original.locationName.toLowerCase() },
    { lineup: original.lineup.slice().reverse() },
    { lineup: original.lineup.slice(0, 1) },
    { ticketTypes: [{ ...original.ticketTypes[0], priceRon: "50" }] },
    { ticketTypes: [{ ...original.ticketTypes[0], id: "b" }] },
    { organizerAbsorbsServiceFee: true },
    { externalTicketUrl: "https://example.test/tickets" },
  ]) {
    assert.equal(sameEditorValues(original, { ...restored, ...change }), false);
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { CameraAdmissionGate, formatEntryCode } from "../src/tickets/scanner";

test("the frame following a confirmed entry must be fresh and different", () => {
  let time = 0;
  const gate = new CameraAdmissionGate(() => time);
  assert.ok(gate.begin("a", "camera"));
  assert.equal(gate.begin("b", "camera"), false);
  gate.finish(true);
  time += 549;
  assert.equal(gate.begin("b", "camera"), false);
  time++;
  assert.ok(gate.begin("b", "camera"));
  gate.finish(true);
  time += 10000;
  assert.equal(gate.begin(" B ", "camera"), false);
  gate.resume(true);
  assert.ok(gate.begin("b", "camera"));
});

test("a refusal remains blocked until acknowledgement, manual double submit cannot race", () => {
  const gate = new CameraAdmissionGate();
  assert.ok(gate.begin("abc", "manual"));
  gate.resume(true);
  assert.equal(gate.begin("abc", "manual"), false);
  gate.finish(false);
  assert.equal(gate.begin("xyz", "camera"), false);
  gate.resume();
  assert.ok(gate.begin("xyz", "camera"));
  assert.equal(formatEntryCode("0123-4567-abcd"), "0123 4567 ABCD");
  assert.equal(formatEntryCode("a".repeat(64)), "a".repeat(64));
  assert.equal(formatEntryCode("1+2"), "1+2");
});

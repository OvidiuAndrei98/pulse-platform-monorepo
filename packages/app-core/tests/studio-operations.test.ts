import assert from "node:assert/strict";
import test from "node:test";
import { studioOperationsPath, studioScanChart, watchStudioStation } from "../src/studio/operations";

test("staff presence never overlaps requests, stops when hidden and respects lost access", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const signals: AbortSignal[] = [];
  const leaveTransient = watchStudioStation(async signal => { signals.push(signal); });
  leaveTransient();
  const stop = watchStudioStation(signal => {
    signals.push(signal);
    return pending;
  });
  t.mock.timers.tick(349);
  assert.equal(signals.length, 0);
  t.mock.timers.tick(60_000);
  assert.equal(signals.length, 1);
  release();
  await pending;
  t.mock.timers.tick(29_999);
  assert.equal(signals.length, 1);
  t.mock.timers.tick(1);
  assert.equal(signals.length, 2);
  stop();
  await pending;
  assert.ok(signals.every(signal => signal.aborted));
  t.mock.timers.tick(90_000);
  assert.equal(signals.length, 2);

  let rejected = 0;
  const leave = watchStudioStation(async () => {
    rejected++;
    throw { status: 403 };
  });
  t.mock.timers.tick(350);
  await Promise.resolve();
  t.mock.timers.tick(90_000);
  assert.equal(rejected, 1);
  leave();
});

const asOf = "2030-10-27T01:05:28.250Z";
const scans = {
  totalTickets: 324, totalScanned: 184,
  minutes: [1, 2, 4, 2, 3, 1, 2, 5, 3, 2, 1, 4, 6, 3, 3],
  staff: 3, duplicates: 2, refusals: 1,
};

test("Studio maps the 15 confirmed admission windows to elapsed time, preserving ties and zeroes", () => {
  const chart = studioScanChart({ asOf, scans });
  assert.deepEqual(chart.bars.map(({ count }) => count), scans.minutes);
  assert.equal(chart.total, 42);
  assert.equal(chart.peak, 6);
  assert.equal(chart.last, 3);
  assert.equal(chart.bars[0].at, Date.parse(asOf) - 900_000);
  assert.equal(chart.bars[14].at, Date.parse(asOf) - 60_000);
  const quiet = studioScanChart({ asOf, scans: { ...scans, minutes: Array(15).fill(0) } });
  assert.equal(quiet.total, 0);
  assert.equal(quiet.peak, 0);
  assert.equal(quiet.last, 0);
});

test("Studio does not turn a malformed or partial window into a quiet minute", () => {
  for (const minutes of [[], [1], [...scans.minutes, 2], [...scans.minutes.slice(1), -1]]) {
    assert.throws(() => studioScanChart({ asOf, scans: { ...scans, minutes } }));
  }
  assert.throws(() => studioScanChart({ asOf: "", scans }));
  assert.equal(studioOperationsPath("id/path?x"), "/dashboard/events/id%2Fpath%3Fx/operations");
});

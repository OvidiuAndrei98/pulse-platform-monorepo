import test from "node:test";
import assert from "node:assert/strict";
import { entryFrame, entryLimit, entryLabel, entryPlot, followEntries } from "../src/studio/entryChart";

const start = Date.parse("2035-01-01T01:35:00+02:00");
const at = (seconds: number, values: number[], hour = false, previous?: ReturnType<typeof entryFrame>) =>
  entryFrame({ asOf: new Date(start + seconds * 1000).toISOString(),
    minutes: [...Array(60 - values.length).fill(0), ...values], hour }, previous);

test("the same eight admissions stay in 01:20 and 01:25 until the clock advances", () => {
  const minutes = Array(60).fill(0);
  minutes[48] = 3;
  minutes[49] = 4;
  minutes[50] = 1;
  const a = at(12, minutes, true);
  assert.deepEqual(a.values, [0,0,0,0,0,0,0,0,3,5,0,0]);
  assert.equal(entryLabel(a, 9, false), "01:25–01:30 · 5 entries");
  assert.deepEqual(at(27, minutes, true, a).values, a.values);
  const b = at(42, minutes, true, a);
  assert.deepEqual(b.values, a.values);
  assert.equal(b.slide, false);
  const c = at(300, [...minutes.slice(5), 0,0,0,0,0], true, b);
  assert.deepEqual(c.values, [...a.values.slice(1),0]);
  assert.equal(c.slide, false); // returning after a long pause
  assert.equal(at(300, [], true, at(295, [], true)).slide, true);
  assert.equal(at(300, [1], true, at(295, [], true)).count, 1);
});

test("hold for a full interval after 20 leaves, then resize after the slide", () => {
  const values = [20,1,3,2,2,4,1,0,3,1,2,0,4,2,1];
  const a = at(45, values);
  const b = at(60, [...values.slice(1),0], false, a);
  assert.equal(b.limit,20);
  assert.equal(b.leaving,20);
  assert.equal(b.slide,true);
  assert.equal(at(119, [4],false,b).limit,20);
  const c = at(120, [...values.slice(2),0,0],false,at(108,[4],false,b));
  assert.equal(c.limit,5);
  assert.equal(c.resize,true);
  assert.equal(c.slide,true);
  assert.equal(at(120,[4],false,at(90,[11],false,b)).limit,20);
  assert.equal(at(90,[14],false,b).limit,20);
  assert.equal(at(82,[21],false,b).limit,30);
  assert.equal(at(120,[10],false,at(105,[10],false,b)).limit,10);
  assert.equal(at(100,[1],true,b).limit,5);
  assert.deepEqual([0,1,5,6,12,18,21,36,45,51,101,171,1010].map(entryLimit),
    [5,5,5,10,15,20,30,40,50,100,150,200,1500]);
});

test("minute boundaries, late corrections and current bucket across midnight", () => {
  const a = at(12,[1]);
  assert.equal(a.limit,5);
  assert.equal(a.values.length,15);
  const b = at(27,[1,1],false,a);
  assert.equal(b.slide,false);
  assert.equal(b.count,2);
  assert.equal(entryLabel(b,14,true),"01:35–acum · 1 intrare");
  const c = at(42,[1,6],false,b);
  assert.equal(c.limit,10);
  assert.equal(c.resize,true);
  assert.equal(entryLabel(at(-5700,[],true),10,false),"23:55–00:00 · 0 entries");
  assert.equal(at(-5700,[],true).times.at(-1),"00:00");
  assert.equal(entryFrame({asOf:"bad",minutes:[],hour:true}).available,false);
  assert.equal(entryFrame({asOf:new Date().toISOString(),hour:false}).available,false);
});

test("hourly scale waits five minutes, not five polls, and a slide precedes resizing", () => {
  const minutes = Array(60).fill(0);
  minutes[4] = 20;
  minutes[59] = 4;
  let frame = at(290, minutes, true);
  for (let second = 300; second < 600; second += 15) {
    frame = at(second, [4], true, frame);
    assert.equal(frame.limit, 20);
    assert.equal(frame.lowSince, start + 300_000);
  }
  frame = at(600, [4, 0], true, frame);
  const plot = entryPlot(frame, false);
  assert.equal(frame.limit, 5);
  assert.equal(plot.delay, 300);
  assert.equal(plot.duration, 400);
  assert.equal(plot.slots.at(-2)?.height, 44.8);
  assert.equal(plot.slots.at(-1)?.height, 2);
  const next = entryPlot(at(615, [4, 1], true, frame), false);
  assert.equal(next.delay, 0);
  assert.equal(next.duration, 225);
});

test("boundary between polls, out-of-order refresh, pause and immediate resume", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let frame = at(44, [8]);
  const update = (fn: (last: typeof frame) => typeof frame) => { frame = fn(frame); };
  const snapshot = (seconds: number) => ({
    asOf: new Date(start + seconds * 1000).toISOString(),
    minutes: [...Array(59).fill(0), 8], hour: false,
  });
  const cancel = followEntries(snapshot(45), update, false);
  t.mock.timers.tick(14_999);
  assert.equal(frame.values.at(-1), 8);
  t.mock.timers.tick(1);
  assert.deepEqual(frame.values.slice(-2), [8, 0]);
  assert.equal(frame.slide, true);
  assert.equal(at(59, [8], false, frame), frame);
  cancel?.();
  const pause = followEntries(snapshot(105), update, false);
  pause?.();
  t.mock.timers.tick(15_000);
  assert.equal(frame.at, start + 105_000);
  followEntries(snapshot(125), update, true);
  assert.equal(frame.active, start + 120_000);
  assert.equal(frame.animate, false);
});

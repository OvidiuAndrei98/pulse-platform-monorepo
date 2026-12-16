import test from "node:test";
import assert from "node:assert/strict";
import { easeEventHeader, eventHeaderFrame, openEventHeader, scrollEventHeader } from "@packages/app-core/studio/eventHeader";

function scroll(...samples: number[]) {
  let state = openEventHeader;
  return samples.map(y => {
    state = scrollEventHeader(state, y, 600, 75, 44);
    return state.mode;
  });
}

test("a slow pull triggers a full transition without waiting for release", () => {
  const states = scroll(...Array.from({ length: 76 }, (_, y) => y), 75, 75, 75);
  assert.ok(states.slice(0, 75).every(mode => mode === "expanded"));
  assert.ok(states.slice(75).every(mode => mode === "collapsed"));
  assert.deepEqual(scroll(100, 160, 159, 151, 145, 144, 144, 145, 160),
    ["collapsed", "collapsed", "collapsed", "collapsed", "collapsed", "expanded", "expanded", "expanded", "collapsed"]);
});

test("bounce is clamped, shallow jitter is ignored and a real reversal can interrupt either direction", () => {
  assert.deepEqual(scroll(-72, 0, 600, 720, 600, 589, 593, 581, 577, 594, 560, 36, 0),
    ["expanded", "expanded", "collapsed", "collapsed", "collapsed", "collapsed", "collapsed",
      "collapsed", "expanded", "collapsed", "expanded", "expanded", "expanded"]);
  const deep = scrollEventHeader(openEventHeader, 500, 600, 59, 44);
  assert.deepEqual(scrollEventHeader(deep, 500, -120, 59, 44), openEventHeader);
  assert.equal(scrollEventHeader(openEventHeader, 60, 600, 59, 44).mode, "collapsed");
});

test("the proposal scales the left title independently from each action", () => {
  const start = eventHeaderFrame(0, 0, 56, false);
  assert.deepEqual([start.titleScale, start.titleOpacity, start.buttonScale, start.blurOpacity], [1, 1, 1, 0]);
  const middle = eventHeaderFrame(.5, 37.5, 56, false);
  assert.ok(Math.abs(middle.titleScale - .8) < .00001);
  assert.ok(Math.abs(middle.titleOpacity - .147814) < .00001);
  assert.ok(Math.abs(middle.blurOpacity - .344438) < .00001);
  assert.deepEqual([middle.buttonScale, middle.titleY, middle.buttonY], [.86, -9, -8]);
  const revealed = eventHeaderFrame(0, 480, 44, false);
  assert.deepEqual([revealed.titleScale, revealed.buttonScale, revealed.blurOpacity], [1, 1, 1]);
  const reduced = eventHeaderFrame(.5, 160, 44, true);
  assert.equal(reduced.titleScale, 1);
  assert.equal(reduced.buttonScale, 1);
  assert.equal(eventHeaderFrame(1, 100, 44, false).buttonOpacity, 0);
});

test("reveal reaches full size once at any depth and settles without overshoot", () => {
  assert.equal(easeEventHeader(0), 0);
  assert.equal(easeEventHeader(1), 1);
  assert.ok(easeEventHeader(.2) < 1 - .8 ** 3);
  let previous = 0;
  for (let i = 0; i <= 100; i++) {
    const closed = 1 - easeEventHeader(i / 100);
    const { titleScale } = eventHeaderFrame(closed, 500, 44, false);
    assert.ok(previous <= titleScale && titleScale <= 1);
    assert.equal(titleScale, eventHeaderFrame(closed, 0, 44, false).titleScale);
    previous = titleScale;
  }
});

test("search stays pinned and closing it starts with fresh scroll intent", () => {
  const state = scrollEventHeader(openEventHeader, 460, 600, 75, 44, true);
  assert.deepEqual(state, { y: 460, mode: "expanded", intent: 0 });
  assert.equal(scrollEventHeader(state, 463, 600, 75, 44).mode, "expanded");
  assert.equal(scrollEventHeader(state, 490, 600, 75, 44).mode, "collapsed");
});

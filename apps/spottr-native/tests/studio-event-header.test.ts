import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { easeEventHeader, eventHeaderFrame, openEventHeader, scrollEventHeader } from "@packages/app-core/studio/eventHeader";

function scroll(...samples: number[]) {
  let state = openEventHeader;
  return samples.map(y => {
    state = scrollEventHeader(state, y, 600, 75, 44);
    return state.mode;
  });
}

test("iOS shares one header across tabs and keeps each list's deeper offset without JS reads", () => {
  const { hooks, modules } = require("../../pulse-app/scripts/helpers/qaHarness.cjs");
  const h = hooks();
  const offsets: number[] = [];
  const list = { current: { scrollToOffset: ({ offset }: { offset: number }) => offsets.push(offset) } };
  let onUI = false;
  const runOnUI = (fn: Function) => (...args: unknown[]) => {
    onUI = true;
    try { return fn(...args); } finally { onUI = false; }
  };
  let readsOnJS = 0;
  const transitions: number[] = [];
  const { useCollapsibleHeader } = modules({
    react: { ...h.react, useLayoutEffect: h.react.useEffect },
    "react-native": { Platform: { OS: "ios" } },
    "react-native-reanimated": {
      runOnUI, useAnimatedScrollHandler: runOnUI, cancelAnimation() {},
      withTiming: (n: number) => { transitions.push(n); return n; },
      scrollTo: (_ref: unknown, _x: number, y: number) => offsets.push(y),
      useSharedValue: (state: unknown) => h.react.useRef({
        get value() { if (!onUI) readsOnJS++; return state; },
        set value(next: unknown) { state = next; },
      }).current,
    },
  }).load(path.resolve(__dirname, "../src/studio/useCollapsibleHeader.ts"));
  const options = { closed: { value: 0 }, mode: { value: "expanded" }, y: { value: 0 }, travel: 75, controlHeight: 44,
    tab: "active", presented: { value: "active" },
    active: true, searching: false, reduced: false, revision: 0, filters: {}, hasQuery: false };
  const render = () => h.render(() => useCollapsibleHeader(list, options));
  render()({ contentOffset: { y: 460 }, contentSize: { height: 1600 }, layoutMeasurement: { height: 800 } });
  options.active = false;
  render();
  // Another tab revealed the header without moving the Active list.
  options.closed.value = options.y.value = 0;
  options.mode.value = "expanded";
  options.presented.value = "drafts";
  transitions.length = 0;
  options.active = true;
  render();
  assert.deepEqual(transitions, [], "the backdrop must use the restored depth immediately");
  assert.equal(options.presented.value, "active");
  assert.deepEqual([options.closed.value, options.y.value], [0, 460]);
  assert.equal(readsOnJS, 0);
  assert.deepEqual(offsets, []);
  // Changing the search criteria still explicitly resets and restores the list.
  Object.assign(options, { revision: 1, searching: true, hasQuery: true });
  render();
  Object.assign(options, { revision: 2, searching: false, hasQuery: false });
  render();
  assert.deepEqual(offsets, [0, 460]);
  // In the other direction the header can still be mid-animation. Do not
  // sample its animated position or restart the transition when switching.
  render()({ contentOffset: { y: 0 }, contentSize: { height: 1600 }, layoutMeasurement: { height: 800 } });
  options.active = false;
  render();
  options.closed.value = .4;
  options.mode.value = "collapsed";
  options.active = true;
  const next = render();
  assert.equal(options.closed.value, .4);
  assert.equal(options.y.value, 75);
  assert.equal(offsets.at(-1), 75);
  next({ contentOffset: { y: 0 }, contentSize: { height: 875 }, layoutMeasurement: { height: 800 } });
  assert.equal(options.closed.value, 0);
  assert.equal(options.mode.value, "expanded");
});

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

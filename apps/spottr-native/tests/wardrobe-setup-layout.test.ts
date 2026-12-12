import assert from "node:assert/strict";
import test from "node:test";
import { setupFieldScrollDelta } from "../src/wardrobe/setupLayout";

const viewport = { top: 96, height: 666 };
const footer = { top: 762, height: 82 };

test("the entire active field, including its label and error, clears the keyboard and sticky footer", () => {
  const field = { top: 338, height: 104 };
  const keyboardTop = 470;
  assert.equal(setupFieldScrollDelta(viewport, footer, field, keyboardTop), 66);
  // The keyboard controller can have already translated the footer.
  const translated = { ...footer, top: keyboardTop - footer.height };
  assert.equal(setupFieldScrollDelta(viewport, translated, field, keyboardTop), 66);
  assert.equal(setupFieldScrollDelta(viewport, translated, { ...field, top: 272 }, keyboardTop), 0);
});

test("a resized window keeps newly appended rows and validation messages in view", () => {
  const reduced = { top: 74, height: 310 };
  const sticky = { top: 384, height: 72 };
  assert.equal(setupFieldScrollDelta(reduced, sticky, { top: 285, height: 80 }), 0);
  assert.equal(setupFieldScrollDelta(reduced, sticky, { top: 285, height: 110 }), 23);
  assert.equal(setupFieldScrollDelta(reduced, sticky, { top: 560, height: 80 }), 268);
});

test("a label clipped by the header scrolls back into view without drifting on further measurements", () => {
  assert.equal(setupFieldScrollDelta(viewport, footer, { top: 79, height: 104 }), -29);
  assert.equal(setupFieldScrollDelta(viewport, footer, { top: 108, height: 104 }), 0);
  assert.equal(setupFieldScrollDelta(viewport, footer, { top: 700, height: 0 }), 0);
});

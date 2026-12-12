import assert from "node:assert/strict";
import test from "node:test";
import { acceptsStudioSwipe, studioPath, studioReducer, type StudioPage } from "../src/dashboard/studioNavigation";

test("Studio tabs do not pop to another tab, Admin or the participant app", () => {
  for (const page of ["overview", "events", "scanner", "wardrobe", "studio"] as const) {
    const path = studioReducer(["studio","profile"], { type: "root", page, desktop: false });
    assert.deepEqual(path, [page]);
    assert.equal(studioReducer(path, { type: "back" }), path);
  }
  const queued = studioReducer(["overview"], { type: "root", page: "events", desktop: false });
  assert.deepEqual(studioReducer(queued, { type: "root", page: "overview", desktop: false }), ["overview"]);
});

test("back follows the actual caller one level at a time, including event operations", () => {
  for (const trail of [
    ["overview", "event", "edit", "new"], ["events", "event", "scanner"],
    ["overview", "events", "event", "wardrobe"], ["events", "event", "promotions"],
    ["overview", "new"], ["overview", "company", "agreement"],
    ["studio", "profile", "company"], ["studio", "finance", "stripe-info"],
  ] as StudioPage[][]) {
    let path = trail.slice(1).reduce((state, page) => studioReducer(state, { type: "push", page }), [trail[0]!]);
    for (let depth = trail.length; depth > 0; depth--) {
      assert.deepEqual(path, trail.slice(0, depth));
      path = studioReducer(path, { type: "back" });
    }
  }
  assert.deepEqual(studioPath("edit", false), ["events","edit"]);
  assert.deepEqual(studioPath("company", false), ["studio","profile","company"]);
  assert.deepEqual(studioReducer(["studio","finance","company","agreement"], {type:"push",page:"company"}), ["studio","finance","company"]);
});

test("back swipe ignores short, vertical and cancelled drags", () => {
  assert.ok(acceptsStudioSwipe(96, 7, 45));
  assert.ok(acceptsStudioSwipe(46, 3, 780));
  for (const [x,y,v] of [[15,0,700],[90,115,300],[90,0,-300],[-80,2,500]]) {
    assert.equal(acceptsStudioSwipe(x!,y!,v!), false);
  }
});

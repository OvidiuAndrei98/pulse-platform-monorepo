// Expo Web on 8083. All account and event data is provided by studio-fixture.
const assert = require("node:assert/strict");
const { withBrowser } = require("./browser-harness.cjs");
const { launchStudio } = require("./studio-fixture.cjs");

withBrowser(async browser => {
  const { evaluate, errors, capture } = browser;
  const { act, wait, back, el } = await launchStudio(browser);
  const id = "00000000-0000-4000-8000-000000000011";
  await act("flow-tab-events");
  await wait("flow-event-row-" + id);
  for (const scenario of ["proxy", "denied", "gone", "revoked", "foreign", "wrong", "missing", "normal"]) {
    await evaluate(`window.editionScenario = "${scenario}"; window.editionChecks = 0;`);
    await act("flow-event-row-" + id);
    const fallback = scenario === "proxy" || scenario === "missing";
    const allowed = fallback || scenario === "normal";
    await wait(allowed ? (fallback ? "flow-edition-retry" : "flow-edition-edit") : "flow-edition-denied");
    assert.equal(await evaluate("window.editionChecks"), ["denied", "normal"].includes(scenario) ? 0 : 1, scenario);
    assert.equal(await evaluate("!!" + el("flow-edition-edit")), allowed, scenario);
    if (fallback) assert.ok(await evaluate(el("flow-edition") + ".innerText.includes('Verified event')"));
    if (scenario === "proxy") await capture("studio-event-preview-proxy");
    await back();
    await wait("flow-event-row-" + id);
    console.log("PASS", scenario);
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

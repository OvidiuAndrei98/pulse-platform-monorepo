// Expo Web on 8083. All account and event data is provided by studio-fixture.
const assert = require("node:assert/strict");
const { withBrowser } = require("./browser-harness.cjs");
const { launchStudio } = require("./studio-fixture.cjs");

withBrowser(async browser => {
  const { evaluate, errors, capture, click } = browser;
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
    if (scenario === "normal") {
      await act("flow-edition-manageEvent");
      await wait("flow-manage-mEdit");
      await back();
      await wait("flow-edition-edit");
    }
    await back();
    await wait("flow-event-row-" + id);
    console.log("PASS", scenario);
  }
  const poster = "data:image/webp;base64," + require("node:fs").readFileSync(
    require("node:path").resolve(__dirname, "../assets/party-event.webp")).toString("base64");
  await launchStudio(browser, { count: 13, poster, capacity: 50 });
  for (const screen of ["home", "edition"]) {
    const sales = "flow-" + screen + "-sales";
    await wait(sales);
    await browser.until(el(sales) + ".innerText.includes('RON')");
    await browser.delay(350);
    await capture("studio-sales-" + screen);
    assert.ok(await evaluate(`{
      const sales = ${el(sales)}, photo = sales.parentElement.querySelector('[data-testid=event-artwork]').getBoundingClientRect();
      const figures = sales.querySelectorAll('[role=button]');
      const heading = sales.parentElement.nextElementSibling.querySelector('[role=heading], h1, h2');
      const title = heading.getBoundingClientRect(), date = heading.parentElement.nextElementSibling.getBoundingClientRect();
      const bar = sales.lastElementChild.getBoundingClientRect();
      sales.innerText.includes('50') && sales.innerText.includes('RON') && figures.length === 2 &&
        [...figures].every(n => n.getBoundingClientRect().top > photo.top && n.getBoundingClientRect().bottom < photo.bottom) &&
        title.top > photo.bottom && date.top > photo.bottom &&
        Math.abs(title.left - photo.left) < 1 && Math.abs(date.right - photo.right) < 1 &&
        [bar.left, figures[0].getBoundingClientRect().left].every(x => Math.abs(x - photo.left - 18) < 1) &&
        [bar.right, figures[1].getBoundingClientRect().right].every(x => Math.abs(photo.right - x - 18) < 1);
    }`), screen + " aligns the caption with the photo edges and keeps the sales inset");
    if (screen === "home") {
      await click("flow-social");
      await wait("flow-method");
      await back();
      await wait("flow-featured");
      await click("flow-featured");
    }
  }
  await click("flow-edition-sold");
  await wait("flow-roster");
  await back();
  await wait("flow-edition-sales");
  await back();
  await wait("flow-home-sales");
  console.log("PASS sales overlay, social report, event and ticket list");
  await act("flow-tab-events");
  await act("studio-tab-past");
  await act("flow-event-row-00000000-0000-4000-8000-000000000051");
  await act("flow-edition-manageEvent");
  await wait("flow-manage-mDetails");
  assert.equal(await evaluate("!!" + el("flow-manage-edition.overview")), false,
    "Manage event should not offer the previous screen as an action");
  assert.equal(await evaluate("!!" + el("flow-manage-mEdit")), false);
  await act("flow-manage-mDetails");
  await wait("flow-summary-overview");
  assert.equal(await evaluate("!!" + el("flow-summary-edit")), false);
  await back();
  await wait("flow-manage-mDetails");
  await back();
  await wait("flow-edition-archive");
  console.log("PASS read-only event details and consecutive Back actions");
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

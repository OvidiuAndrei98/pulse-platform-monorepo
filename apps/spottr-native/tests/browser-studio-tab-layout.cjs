const assert = require("node:assert/strict");
const { withBrowser } = require("./browser-harness.cjs");
const { launchStudio } = require("./studio-fixture.cjs");

withBrowser(async (browser) => {
  const { call, evaluate, until, delay, capture, errors } = browser;
  for (const [width, height] of [[360, 740], [390, 844], [430, 932]]) {
    await call("Emulation.setDeviceMetricsOverride", { width, height, mobile: true, deviceScaleFactor: 1 });
    const { el, act, back, wait } = await launchStudio(browser, {
      count: 4, capacity: 50, poster: "/party-event.webp", consumerHome: true,
    });
    async function measure(list, heading) {
      await until(el(list), 30000);
      if (heading) await until(el(heading));
      await until(el("tab-bar"));
      await delay(500);
      if (width === 390) await capture("tab-layout-" + list);
      return evaluate(`{
        const scroll = ${el(list)}, box = scroll.getBoundingClientRect();
        const content = scroll.firstElementChild, padding = getComputedStyle(content);
        const title = ${heading ? el(heading) : "content.firstElementChild"};
        const top = title.getBoundingClientRect().top + parseFloat(getComputedStyle(title).paddingTop);
        const nav = ${el("tab-bar")}.getBoundingClientRect();
        ({ height: box.height, y: box.top, top, bottom: parseFloat(padding.paddingBottom),
          barHeight: nav.height, barBottom: innerHeight - nav.bottom })
      }`);
    }
    const overview = await measure("flow-home-live", "flow-overview-header");
    await act("flow-tab-events");
    const events = await measure("flow-events-list", "flow-events-header");
    await act("flow-tab-studio");
    const studio = await measure("flow-hub");
    if (width === 390) {
      for (const [entry, page] of [
        ["finance", "flow-finance"], ["invoicing", "flow-invoicing"],
        ["promotions", "flow-adv-overview"], ["purchases", "flow-purchases"],
      ]) {
        await act("flow-hub-" + entry);
        await wait(page);
        await delay(350);
        const bounds = await evaluate(`{
          const box = ${el(page)}.getBoundingClientRect();
          ({ height: box.height, y: box.top, pageHeight: document.documentElement.scrollHeight })
        }`);
        assert.deepEqual(bounds, { height, y: 0, pageHeight: height }, entry);
        await back();
        await wait("flow-hub");
        await delay(300);
      }
    }
    await evaluate("localStorage.setItem('spottr.home.city.v1', 'Bucuresti')");
    await call("Page.navigate", { url: "http://127.0.0.1:8083/" });
    const home = await measure("home-list", "home-heading");
    assert.ok(!await evaluate(el("home-city-sheet")));
    console.log(width, { home, overview, events, studio });
    assert.deepEqual(home, { height, y: 0, top: 24, bottom: 106, barHeight: 62, barBottom: 20 });
    for (const page of [overview, events, studio]) assert.deepEqual(page, home);
    await act("tab-Profile");
    const profile = await measure("profile-list");
    // The existing consumer profile has a fixed end spacer after Log out.
    assert.deepEqual(profile, { ...home, bottom: 110 });
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(String(error).slice(0, 900)); process.exitCode = 1; });

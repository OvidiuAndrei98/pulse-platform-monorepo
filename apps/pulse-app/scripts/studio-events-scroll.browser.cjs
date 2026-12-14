// Next.js local preview on 8085. Only the API is replaced with an organizer fixture.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

withBrowser(async ({ call, evaluate, until, delay, click, capture, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source:
    "localStorage.setItem('pulse_token','studio-browser-test'); localStorage.setItem('i18nextLng','ro'); (" +
    install.toString() + ")({count:12,capacity:50,language:'ro',poster:'/party-event.webp'})" });
  const failures = [];
  const measure = () => evaluate(`{
    const header = document.querySelector('[data-testid=studio-catalog] > header');
    const top = selector => header.querySelector(selector).getBoundingClientRect().top;
    const card = document.querySelector('[data-testid^="poster-"]');
    ({ controls: [top("h1"), top("input"), top("[data-testid=catalog-active]"), top("[data-testid=studio-filters]")],
       y: scrollY, card: card.getBoundingClientRect().top, bottom: header.getBoundingClientRect().bottom,
       left: header.querySelector('h1').getBoundingClientRect().left,
       right: innerWidth - header.querySelector('[data-testid=studio-filters]').getBoundingClientRect().right,
       controlsBottom: header.querySelector('[data-testid=studio-filters]').getBoundingClientRect().bottom })
  }`);
  for (const [width, height] of [[440, 956], [375, 667], [844, 390], [1024, 768], [1440, 900]]) {
    const mobile = width < 760;
    await call("Emulation.setDeviceMetricsOverride", { width, height, mobile, deviceScaleFactor: 1 });
    await call("Page.navigate", { url: "http://127.0.0.1:8085/studio/events" });
    await until("document.querySelector('[data-testid^=poster-]')", 45000);
    await evaluate("document.fonts.ready.then(() => true)");
    await delay(450);
    const check = async (label, before) => {
      const after = await measure();
      assert.ok(after.y > 0 && Math.abs(before.card - after.card - after.y) < 1, "The catalogue must scroll");
      if (before.controls.some((y, index) => Math.abs(after.controls[index] - y) > 0.5)) {
        failures.push({ width, label, before: before.controls, after: after.controls });
      }
    };
    const start = await measure();
    assert.ok(start.card >= start.bottom && start.y === 0);
    if (mobile) {
      assert.ok(start.left >= 20 && start.right >= 20);
      assert.ok(start.bottom - start.controlsBottom >= 12, "Keep space below sticky filters");
      assert.ok(Math.abs(start.card - start.controlsBottom - 18) < 1, "Keep the original space before the first card " + JSON.stringify(start));
    }
    for (const distance of [16, 260, 74]) {
      await evaluate("window.scrollTo({top:" + distance + ",behavior:'instant'})");
      await delay(100);
      await check("scroll " + distance, start);
    }
    if (width === 440 || width === 844) await capture("events-header-scroll-" + width);
    if (mobile) {
      await click("studio-open-search");
      await until("document.activeElement?.type === 'search'");
      await delay(400);
      await evaluate("window.scrollTo({top:0,behavior:'instant'})");
      const search = await measure();
      await call("Emulation.setTouchEmulationEnabled", { enabled: true });
      const point = y => [{ x: Math.floor(width / 2), y }];
      await call("Input.dispatchTouchEvent", { type:"touchStart", touchPoints:point(height - 155) });
      for (let i = 1; i <= 8; i++) {
        await call("Input.dispatchTouchEvent", { type:"touchMove", touchPoints:point(height - 155 - i * 22) });
        await delay(30);
      }
      await delay(150);
      await call("Input.dispatchTouchEvent", { type:"touchEnd", touchPoints:[] });
      await delay(200);
      await check("search + swipe", search);
      await call("Emulation.setTouchEmulationEnabled", { enabled: false });
      await click("studio-close-search");
      await delay(400);
    }
    const savedY = await evaluate("scrollY");
    await click("studio-filters");
    await until("document.querySelector('dialog[open]')");
    await delay(250);
    await check("opening filters", start);
    if (width === 375 || width === 1024) await evaluate("history.back()");
    else await evaluate("document.querySelector('dialog[open] header button').click()");
    await until("!document.querySelector('dialog[open]')");
    await delay(350);
    assert.equal(await evaluate("scrollY"), savedY);
    await check("closing filters", start);
    if (mobile) {
      await click("catalog-drafts");
      await until("scrollY === 0 && document.querySelector('[data-testid=catalog-drafts][aria-pressed=true]')");
      await click("catalog-active");
      await until("document.querySelector('[data-testid^=poster-]')");
    }
    await evaluate("window.scrollTo({top:100,behavior:'instant'})");
    await click("studio-filters");
    await click("option-publication-published");
    await click("studio-filter-apply");
    await until("!document.querySelector('dialog[open]')");
    await delay(350);
    assert.equal(await evaluate("scrollY"), 0, "A new filter should start at the first matching event");
    console.log("Checked", width, height, start.controls);
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, []);
}).catch(error => { console.error(String(error).slice(0, 2000)); process.exitCode = 1; });

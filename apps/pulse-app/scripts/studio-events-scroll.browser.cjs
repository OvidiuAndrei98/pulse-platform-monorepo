// Next.js local preview on 8085. Only the API is replaced with an organizer fixture.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

withBrowser(async ({ call, evaluate, until, delay, click, capture, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  const setup = await call("Page.addScriptToEvaluateOnNewDocument", { source:
    "localStorage.setItem('pulse_token','studio-browser-test'); localStorage.setItem('i18nextLng','ro'); (" +
    install.toString() + ")({count:12,capacity:50,language:'ro',poster:'/party-event.webp'})" });
  const failures = [];
  const measure = () => evaluate(`{
    const header = document.querySelector('[data-testid=studio-catalog] > header');
    const top = selector => header.querySelector(selector).getBoundingClientRect().top;
    const card = document.querySelector('[data-testid^="poster-"]');
    const filters = header.querySelector('[data-testid=studio-filters]');
    const tabs = header.querySelector('[data-testid=catalog-active]').parentElement.getBoundingClientRect();
    const controls = filters?.getBoundingClientRect() ?? tabs;
    ({ controls: [top("h1"), top("input"), top("[data-testid=catalog-active]"), controls.top],
       filter: !!filters, tabEdges: [tabs.left, tabs.right], cardEdges: [card.getBoundingClientRect().left, card.getBoundingClientRect().right],
       y: scrollY, card: card.getBoundingClientRect().top, bottom: header.getBoundingClientRect().bottom,
       left: header.querySelector('h1').getBoundingClientRect().left,
       right: innerWidth - controls.right, controlsBottom: controls.bottom })
  }`);
  for (const [width, height] of [[440, 956], [375, 667], [844, 390], [1024, 768], [1440, 900]]) {
    const mobile = width < 760;
    await call("Emulation.setDeviceMetricsOverride", { width, height, mobile, deviceScaleFactor: 1 });
    await call("Page.navigate", { url: "http://127.0.0.1:8085/studio/events" });
    await until("document.querySelector('[data-testid^=poster-]')", 45000);
    await evaluate("document.fonts.ready.then(() => true)");
    await delay(450);
    const check = async (label, before, shift = 0) => {
      const after = await measure();
      assert.ok(after.y > 0 && Math.abs(before.card - after.card - after.y) < 1, "The catalogue must scroll");
      if (before.controls.some((y, index) => (!mobile || index >= 2) && Math.abs(after.controls[index] - y + shift) > 0.5)) {
        failures.push({ width, label, before: before.controls, after: after.controls });
      }
    };
    const start = await measure();
    assert.ok(start.card >= start.bottom && start.y === 0);
    const wide = width >= 760 && (height >= 540 || width > 960);
    assert.equal(start.filter, wide);
    if (mobile) {
      assert.deepEqual(start.tabEdges, start.cardEdges, "Mobile tabs span the card");
      assert.ok(start.left >= 20 && start.right >= 20);
      assert.ok(await evaluate("!getComputedStyle(document.querySelector('[data-testid=studio-create]')).transitionProperty.includes('transform')"));
      assert.ok(start.bottom - start.controlsBottom >= 12, "Keep space below sticky tabs");
      assert.ok(Math.abs(start.card - start.controlsBottom - 18) < 1, "Keep the original space before the first card " + JSON.stringify(start));
    }
    const travel = mobile ? start.controls[3] - 10 : 0;
    for (const [distance, shift] of [[16, 0], [260, travel], [252, travel], [220, 0], [20, 0]]) {
      await evaluate("window.scrollTo({top:" + distance + ",behavior:'instant'})");
      await delay(mobile ? 420 : 100);
      await check("scroll " + distance, start, shift);
      if (mobile && distance === 260) {
        await capture("events-pinned-" + width);
        assert.equal(await evaluate("getComputedStyle(document.querySelector('[data-testid=studio-open-search]')).visibility"), "hidden");
      }
      if (mobile && (distance === 220 || distance === 20)) {
        const title = await evaluate(`(() => {
          const el = document.querySelector('[data-testid=studio-catalog] h1');
          return { scale: new DOMMatrix(getComputedStyle(el).transform).a, left: el.getBoundingClientRect().left };
        })()`);
        assert.ok(Math.abs(title.left - start.left) < 1);
        assert.ok(Math.abs(title.scale - 1) < .01);
        if (distance === 220) await capture("events-next-revealed-" + width);
      }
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
      assert.ok(await evaluate("document.activeElement?.type !== 'search' && !!document.querySelector('[data-testid=studio-close-search]')"));
      await call("Emulation.setTouchEmulationEnabled", { enabled: false });
      const beforeQuery = await evaluate("scrollY");
      await evaluate("document.querySelector('[data-testid=studio-search]').focus()");
      await call("Input.insertText", {text:"After Dark"});
      await until("scrollY === 0 && document.querySelectorAll('[data-testid^=poster-]').length === 1");
      await click("studio-close-search");
      await delay(400);
      assert.equal(await evaluate("scrollY"), beforeQuery, "Close restores the catalogue");
      await check("close search", start);
      await evaluate("window.scrollTo({top:420,behavior:'instant'})");
      await delay(420);
    }
    const savedY = await evaluate("scrollY");
    if (wide) {
      await click("studio-filters");
      await until("document.querySelector('dialog[open]')");
      await delay(250);
      await check("opening filters", start, travel);
      if (width === 1024) await evaluate("history.back()");
      else await evaluate("document.querySelector('dialog[open] header button').click()");
      await until("!document.querySelector('dialog[open]')");
      await delay(350);
      assert.equal(await evaluate("scrollY"), savedY);
      await check("closing filters", start, travel);
    }
    if (mobile) {
      await click("catalog-drafts");
      await until("scrollY === 0 && document.querySelector('[data-testid=catalog-drafts][aria-pressed=true]')");
      assert.ok(!await evaluate("document.querySelector('[data-testid=studio-empty-create]')"));
      await delay(400);
      if (width === 440) await capture("events-next-empty-drafts");
      await click("catalog-past");
      await until("document.querySelector('[data-testid=catalog-past][aria-pressed=true]')");
      assert.ok(!await evaluate("document.querySelector('[data-testid=studio-empty-create]')"));
      await click("catalog-active");
      await until("document.querySelector('[data-testid^=poster-]')");
      await delay(420);
      assert.equal(await evaluate("scrollY"), savedY);
      await check("restored tab", start, travel);
      if (width === 440) {
        await evaluate("Array.from(document.querySelectorAll('[data-testid^=poster-]')).find(el => {const y=el.getBoundingClientRect().top;return y>70 && y<500;}).click()");
        await until("document.querySelector('[data-testid=studio-shortcut-summary]')", 45000);
        await delay(500);
        await evaluate("window.track = document.querySelector('[data-mobile-workspace] nav');window.depth = history.length");
        for (const section of ["tickets","guests","summary","tickets"]) {
          await click("studio-shortcut-" + section);
          await until("window.track?.isConnected && document.querySelector('[data-testid=studio-shortcut-" + section + "]').getAttribute('aria-pressed') === 'true'");
          assert.ok(await evaluate("history.length === window.depth && new URLSearchParams(location.search).get('section') === '" + section + "'"));
        }
        await until("document.querySelector('[data-testid=event-orders]')");
        await delay(300);
        await capture("events-tickets-tab");
        await click("studio-edition-manage");
        await until("document.querySelector('[data-testid=studio-more-close]')");
        await delay(400);
        await click("studio-more-close");
        await until("!document.querySelector('[data-testid=studio-more-close]')");
        assert.ok(await evaluate("window.track.isConnected && new URLSearchParams(location.search).get('section') === 'tickets'"));
        assert.ok(!await evaluate("document.querySelector('[data-testid=studio-events]')"), "Event detail has no bottom navigation");
        await click("studio-event-back");
        await until("document.querySelector('[data-testid^=poster-]')", 15000);
        await delay(450);
        assert.equal(await evaluate("scrollY"), savedY, "Back should restore the list");
        await check("return from detail", start, travel);
      }
    }
    if (wide) {
      await evaluate("window.scrollTo({top:100,behavior:'instant'})");
      await click("studio-filters");
      await click("option-publication-published");
      await click("studio-filter-apply");
      await until("!document.querySelector('dialog[open]')");
      await delay(350);
      assert.equal(await evaluate("scrollY"), 0, "A new filter should start at the first matching event");
    }
    console.log("Checked", width, height, start.controls);
  }
  await call("Page.removeScriptToEvaluateOnNewDocument", { identifier: setup.identifier });
  await call("Page.addScriptToEvaluateOnNewDocument", { source:
    "localStorage.setItem('pulse_token','studio-browser-test'); localStorage.setItem('i18nextLng','ro'); (" +
    install.toString() + ")({count:0,language:'ro'})" });
  await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, mobile:true, deviceScaleFactor:1 });
  await call("Page.navigate", { url: "http://127.0.0.1:8085/studio/events" });
  await until("document.querySelector('[data-testid=studio-empty-create]')", 30000);
  await delay(450);
  await capture("events-next-empty-active");
  await click("studio-open-search");
  await until("document.activeElement?.type === 'search'");
  assert.ok(!await evaluate("!!document.querySelector('[data-testid=studio-empty-create]')"));
  await click("studio-close-search");
  await click("studio-empty-create");
  await until("location.pathname === '/studio/editor'", 30000);
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, []);
}).catch(error => { console.error(String(error.stack ?? error).slice(0, 1200)); process.exitCode = 1; });

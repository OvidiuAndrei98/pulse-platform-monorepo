const assert = require("node:assert/strict");
const { withBrowser } = require("./browser-harness.cjs");
const { launchStudio } = require("./studio-fixture.cjs");

withBrowser(async browser => {
  const { call, evaluate, until, delay, errors, capture } = browser;
  for (const [width, height] of [[390, 844], [320, 568], [430, 932]]) {
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: width === 320 ? "reduce" : "no-preference" }] });
    const { el, act, wait, field, scroll } = await launchStudio(browser, {
      count: 17, capacity: 50, language: "ro", poster: "/party-event.webp",
    });
    await act("flow-tab-events");
    const list = "flow-events-list";
    await wait(list);
    await delay(450);
    const top = id => evaluate(el(id) + ".getBoundingClientRect().top");
    async function check(expected) {
      const actual = await top("studio-event-tabs");
      assert.ok(Math.abs(expected - actual) < 1, JSON.stringify({ width, expected, actual, y: await scroll(list) }));
      assert.ok(!await evaluate(el("studio-filters")));
    }
    await check(85);
    assert.ok(await evaluate(`(() => {
      const tabs = ${el("studio-event-tabs")}.getBoundingClientRect();
      const card = document.querySelector('[data-testid^="flow-event-row-"]').getBoundingClientRect();
      return Math.abs(tabs.left - card.left) < 1 && Math.abs(tabs.right - card.right) < 1;
    })()`), "Mobile segments should match the event card edges");
    await capture("events-expanded-" + width);
    const title = () => evaluate(`(() => {
      const el = ${el("studio-events-title")};
      const style = getComputedStyle(el);
      return { x: el.getBoundingClientRect().x, scale: new DOMMatrix(style.transform).a, opacity: Number(style.opacity) };
    })()`);
    const start = await title();
    assert.equal(start.scale, 1);
    if (width === 390) {
      await call("Emulation.setTouchEmulationEnabled", { enabled: true });
      const finger = async (type, y) => call("Input.dispatchTouchEvent", { type, touchPoints: y ? [{ x: 155, y }] : [] });
      await finger("touchStart", 640);
      await evaluate(`(() => {
        const track = ${el("studio-event-tabs")};
        const heading = ${el("studio-events-title")}, search = ${el("studio-search-bubble")}, plus = ${el("flow-create")};
        window.samples = [];
        function sample() {
          const r = n => n.getBoundingClientRect();
          window.samples.push({ top: r(track).top, width: r(track).width, x:r(heading).left, search:r(search).width, plus:r(plus).width });
          window.frame = requestAnimationFrame(sample);
        }
        sample(); return true;
      })()`);
      for (let i=1; i<=13; i++) {
        await finger("touchMove", 640 - i*9);
        await delay(32);
      }
      await delay(450);
      await check(10);
      const samples = await evaluate("cancelAnimationFrame(window.frame); window.samples");
      assert.ok(samples.some(f => f.top > 11 && f.top < 84 && f.search < 44 && f.search > 31));
      assert.ok(samples.every(f => Math.abs(f.width - samples[0].width) < 1 && Math.abs(f.x - start.x) < 1 && Math.abs(f.search-f.plus) < 1));
      const held = await scroll(list);
      await finger("touchEnd");
      await delay(450);
      assert.equal(await scroll(list), held, "Settling does not move the list");
      await finger("touchStart", 640);
      for (let i = 1; i <= 5; i++) await finger("touchMove", 640 - i * 46);
      const dragged = await scroll(list);
      await finger("touchEnd");
      await delay(400);
      assert.ok(await scroll(list) > dragged, "The catalogue continues to scroll with momentum");
      await check(10);
      // Interrupt any residual fling before starting the threshold samples.
      await finger("touchStart", 540);
      await finger("touchMove", 595);
      await delay(400);
      await check(85);
      await finger("touchCancel");
      await scroll(list, 0);
      await delay(420);
      await check(85);
      await call("Emulation.setTouchEmulationEnabled", { enabled: false });
    }
    for (const [y, expected] of [[130, 10], [126, 10], [128, 10], [122, 10], [111, 85], [600, 10]]) {
      await scroll(list, y);
      await delay(320);
      await check(expected);
    }
    await capture("events-collapsed-" + width);
    assert.equal((await title()).opacity, 0);
    assert.equal(await evaluate("getComputedStyle(" + el("studio-open-search") + ").visibility"), "hidden");
    await scroll(list, 530);
    await delay(450);
    await check(85);
    assert.deepEqual(await title(), start, "First reveal restores the full title even deep in the list");
    assert.ok(await evaluate("getComputedStyle(" + el("studio-header-backdrop") + ").backdropFilter.includes('blur(')"));
    await capture("events-revealed-" + width);
    if (width === 390) {
      await scroll(list, 710);
      await delay(110);
      await scroll(list, 480);
      await delay(400);
      await check(85);
      assert.deepEqual(await title(), start);
      for (const brightness of [8, .15]) {
        await evaluate(`document.querySelectorAll('[data-testid^="flow-event-row-"]').forEach(n => n.style.filter='brightness(${brightness})')`);
        await delay(120);
        await capture("events-backdrop-" + brightness);
      }
      await evaluate(`document.querySelectorAll('[data-testid^="flow-event-row-"]').forEach(n => n.style.filter='')`);
    }
    await scroll(list, 25);
    await delay(450);
    assert.equal((await title()).scale, 1);
    await scroll(list, 600);
    await delay(450);
    await check(10);
    for (const tab of ["drafts", "past", "active"]) {
      await act("studio-tab-" + tab);
      await delay(420);
      await check(10);
      assert.equal(await scroll(list), tab === "active" ? 600 : 75);
      if (tab !== "active") {
        assert.ok(!await evaluate(el("studio-empty-create")));
        if (width === 390) await capture("events-list-" + tab);
      }
    }
    // A short list must still let the user pull the title back. Switching
    // back to a scrolled tab must not collapse it again.
    await act("studio-tab-drafts");
    await delay(350);
    await check(10);
    await scroll(list, 0);
    await delay(400);
    await check(85);
    // Sample the frames where a restored poster is already behind the header.
    // Checking only the settled blur misses a brief flash at the top.
    await evaluate(`(() => {
      const backdrop = ${el("studio-header-backdrop")};
      window.depthSamples = [];
      function record() {
        const node = ${el(list)};
        if (node?.scrollTop === 600) window.depthSamples.push(Number(getComputedStyle(backdrop).opacity));
        window.depthFrame = requestAnimationFrame(record);
      }
      record();
    })()`);
    await act("studio-tab-active");
    await delay(350);
    const cover = await evaluate("cancelAnimationFrame(window.depthFrame); window.depthSamples");
    assert.ok(cover.length && cover.every(alpha => alpha === 1), "Restored posters must be covered from frame one: " + cover);
    await check(85);
    assert.equal(await scroll(list), 600);
    await scroll(list, 490);
    await delay(430);
    await check(85);
    await act("studio-open-search");
    await field("studio-search", "Sunrise");
    await scroll(list, 640);
    await delay(420);
    await check(85);
    assert.equal(await scroll(list), 640);
    await wait("studio-close-search");
    if (width === 390) await capture("events-search-pinned");
    await field("studio-search", "no such event");
    assert.equal(await scroll(list), 0);
    assert.ok(!await evaluate(el("studio-empty-create")));
    await act("studio-clear-search");
    await delay(400);
    assert.equal(await scroll(list), 490, "Clear restores the catalogue");
    await field("studio-search", "After Dark");
    await act("studio-close-search");
    await delay(420);
    await check(85);
    assert.equal(await scroll(list), 490, "Close restores the catalogue");
    await scroll(list, 9000);
    await wait("flow-event-row-00000000-0000-4000-8000-000000000026");
    await scroll(list, 225);
    await delay(300);
    await scroll(list, 350);
    await delay(440);
    await check(10);
    await act("flow-event-row-00000000-0000-4000-8000-000000000012");
    await wait("studio-event-sections");
    if (width === 390) {
      await scroll("flow-management", 300);
      assert.ok(await scroll("flow-management") > 0, "Scroll inside the event before returning");
      await scroll("flow-management", 0);
    }
    await evaluate("window.track = " + el("studio-event-sections") + ";true");
    const y = await top("studio-event-sections");
    if (width === 390) {
      const positions = await evaluate(`new Promise(resolve => {
        const pill = ${el("studio-event-sections-indicator")};
        const x = () => pill.getBoundingClientRect().left;
        const samples = [x()], start = performance.now();
        ${el("flow-shortcut-tickets")}.click();
        function frame() {
          samples.push(x());
          if (performance.now() - start < 700) requestAnimationFrame(frame);
          else resolve(samples);
        }
        requestAnimationFrame(frame);
      })`);
      assert.ok(positions.some(x => x > positions[0] + 1 && x < positions.at(-1) - 1), "Pill slides between sections");
      await act("flow-shortcut-summary");
      await delay(400);
    }
    for (const section of ["tickets", "guests", "summary", "tickets"]) {
      await act("flow-shortcut-" + section);
      await until(el("flow-shortcut-" + section) + "?.getAttribute('aria-selected') === 'true'");
      assert.ok(await evaluate("window.track === " + el("studio-event-sections")));
      assert.equal(await top("studio-event-sections"), y);
      if (section === "tickets") await wait("event-orders");
    }
    await capture("events-detail-tabs-" + width);
    await act("flow-edition-manageEvent");
    await act("studio-more-close");
    await delay(450);
    assert.ok(await evaluate(el("flow-shortcut-tickets") + "?.getAttribute('aria-selected') === 'true'"));
    assert.ok(!await evaluate(el("flow-tab-events")), "Event detail has no bottom navigation");
    await act("flow-back");
    await wait(list);
    await delay(400);
    await check(10);
    assert.equal(await scroll(list), 350);
    if (width === 390) {
      // Use hit testing, not element.click(): the header is translated over the posters.
      await call("Emulation.setTouchEmulationEnabled", { enabled: true });
      for (const [tab, row] of [["drafts", "50"], ["past", "51"], ["active", "12"]]) {
        const button = el("studio-tab-" + tab);
        const point = await evaluate(`(() => {
          const r = ${button}.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`);
        await call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
        await call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await until(button + "?.getAttribute('aria-selected') === 'true'");
        await wait("flow-event-row-00000000-0000-4000-8000-0000000000" + row);
        await delay(450);
        await check(10);
        assert.equal(await scroll(list), tab === "active" ? 350 : 75);
      }
      await call("Emulation.setTouchEmulationEnabled", { enabled: false });
    }
    console.log("Expo Web Studio Events", width, height);
  }
  await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:1, mobile:true });
  const empty = await launchStudio(browser, { count: 0, language: "ro" });
  await empty.act("flow-tab-events");
  await empty.wait("studio-empty-create");
  await delay(400);
  await capture("events-empty-active");
  for (const tab of ["drafts", "past"]) {
    await empty.act("studio-tab-" + tab);
    await empty.wait("studio-events-empty");
    await delay(360);
    assert.ok(!await evaluate(empty.el("studio-empty-create")));
    assert.equal(await empty.scroll("flow-events-list", 75), 0, "Empty catalog has no extra scroll range");
    await capture("events-empty-" + tab);
  }
  for (const [width, height] of [[1024, 768], [1440, 900]]) {
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    const { el, act, wait, scroll } = await launchStudio(browser, { count: 17, capacity: 50 });
    await act("flow-tab-events");
    await wait("studio-tab-active");
    const y = await evaluate(el("studio-tab-active") + ".getBoundingClientRect().top");
    assert.ok(!await evaluate(el("studio-event-tabs")));
    await act("studio-filters");
    await act("studio-choice-when-live");
    await act("studio-apply-filters");
    await wait("studio-remove-when");
    await act("studio-remove-when");
    await wait("flow-event-row-00000000-0000-4000-8000-000000000012");
    assert.ok(await scroll("flow-events-list", 200) > 0);
    await delay(250);
    assert.equal(await evaluate(el("studio-tab-active") + ".getBoundingClientRect().top"), y);
    await act("flow-event-row-00000000-0000-4000-8000-000000000012");
    await wait("flow-management");
    assert.ok(!await evaluate(el("studio-event-sections")));
    console.log("Expo Web Studio wide", width, height);
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

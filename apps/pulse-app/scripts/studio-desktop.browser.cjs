// Local regression test. Start Expo Web on 8083 and Next on 8085, then run
// node apps/pulse-app/scripts/studio-desktop.browser.cjs next expo
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const account = require("./studio-account-fixture.cjs");

function seed(account) {
  if (!["http://127.0.0.1:8083", "http://127.0.0.1:8085"].includes(location.origin)) return;
  sessionStorage.qaRole = "organizer";
  account();
  const api = window.fetch;
  const prefix = "00000000-0000-4000-8000-0000000000";
  const now = Date.now();
  const start = i => now + (i === 13 ? -1800000 : (1 + i) * 86400000);
  const events = Array.from({ length: 14 }, (_, i) => ({
    id: prefix + (10 + i), organizerId: prefix + "01", status: "published",
    title: (i ? "Series " : "Other ") + i, locationName: "Local venue",
    startTime: new Date(start(i)).toISOString(),
    endTime: new Date(start(i) + 7200000).toISOString(),
    ticketTypes: [{ id: prefix + "30", name: "Standard", capacity: 100, priceRon: 50, ticketsSold: 2 }],
  }));
  window.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname.split("/api/v1")[1];
    if (path === "/dashboard/events") return Response.json(events);
    if (path?.endsWith("/staff") || path?.endsWith("/quick-access")) return Response.json([]);
    if (path?.startsWith("/wardrobe/events/")) return Response.json({ eventId: path.split("/")[3], canManage: true, staff: [] });
    if (path?.endsWith("/cancellation-request")) return Response.json(null);
    if (path?.endsWith("/operations")) {
      return Response.json({
        eventId: path.split("/").at(-2), asOf: new Date().toISOString(),
        totalTicketsSold: 2, totalRevenueBani: 10000,
        scans: { totalTickets: 2, totalScanned: 0, minutes: Array(15).fill(0), staff: 0 },
        cloakroom: { zones: 1, staff: 0, capacity: 50, occupied: 0, storedItems: 0 },
        social: { attributedTickets: 0, attributedRevenueBani: 0, shares: 0, groups: 0, confirmations: 0 },
      });
    }
    if (path?.endsWith("/tickets/search")) {
      const { query } = JSON.parse(init?.body || "{}");
      const tickets = ["Test Guest", "Test User"].map((holder, i) => ({
        ticketId: prefix + (50 + i), holder, ticketType: "Standard", ticketTypeId: prefix + "30",
        kind: "ticket", source: "online",
      })).filter(row => !query || row.holder.toLowerCase().includes(query.toLowerCase()));
      return Response.json({ totalTickets: 2, totalScanned: 0, tickets, matchedTickets: tickets.length });
    }
    return api(input, init);
  };
}

async function check(client) {
  const expo = client === "expo";
  const url = "http://127.0.0.1:" + (expo ? 8083 : 8085) + "/studio";
  await withBrowser(async ({ call, delay, evaluate, until, click, errors, capture }) => {
    await call("Network.enable");
    await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
    await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + seed + ")(" + account + ")" });
    await call("Emulation.setDeviceMetricsOverride", { width: 1320, height: 766, deviceScaleFactor: 1, mobile: false });
    await call("Page.navigate", { url: url + "/events" });
    const text = label => "document.body?.innerText.includes(" + JSON.stringify(label) + ")";
    const visible = selector => "[...document.querySelectorAll(" + JSON.stringify(selector) + ")].find(e=>e.offsetWidth)";
    const search = visible(expo ? "[data-testid=flow-events-header] input" : "[data-testid=studio-catalog] input");
    const scroll = expo ? "document.querySelector('[data-testid=flow-events-list]').scrollTop" : "window.scrollY";
    const ticketSearch = visible("[data-testid=desktop-ticket-list] input");
    const row = (expo ? "flow-event-row-" : "poster-") + "00000000-0000-4000-8000-000000000018";
    const type = async (selector, value) => {
      await evaluate(selector + ".focus()");
      await call("Input.insertText", { text: value });
    };
    // Click through the actual hit target. A synthetic click on the cell would
    // also pass when a sibling hides the calendar and intercepts the pointer.
    const tap = async target => {
      const point = await evaluate("(()=>{const el=" + target + ";const r=el.getBoundingClientRect();" +
        "const x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y);" +
        "return {x,y,covered:!el.contains(hit),by:hit?.innerText?.slice(0,40)}})()");
      assert.ok(!point.covered, "Control hidden behind " + JSON.stringify(point));
      for (const type of ["mousePressed","mouseReleased"])
        await call("Input.dispatchMouseEvent", { type, x:point.x, y:point.y, button:"left", clickCount:1 });
    };
    const summary = async () => {
      await until(text("Summary"), 30000);
      for (const label of ["Lineup", "Guests & codes", "Social impact", "Promote"]) {
        await until(text(label));
        assert.equal(await evaluate("document.body.innerText.split(" + JSON.stringify(label) + ").length-1"), 1, label);
      }
    };
    await until(text("Other 0"), 160000);
    await type(search, "Series");
    await until("!" + text("Other 0"));
    await evaluate("document.querySelector('[data-testid=" + row + "]').scrollIntoView({block:'center'})");
    await delay(450);
    const offset = await evaluate(scroll);
    assert.ok(offset > 0, "exercise nonzero scroll");
    const before = await evaluate("history.length");
    await click(row);
    await summary();
    await click("event-tab-tickets");
    await until("location.search.includes('section=tickets') && " + text("Test Guest"));
    assert.equal(await evaluate("history.length"), before + 1);
    const trigger = visible("[data-testid=desktop-ticket-list] [data-testid=studio-filters]");
    await until(trigger);
    await evaluate(trigger + ".click()");
    const apply = expo ? "studio-apply-filters" : "studio-filter-apply";
    await until(visible("[data-testid=" + apply + "]"));
    if (!expo) {
      const gap = await evaluate("document.querySelector('[data-testid=studio-ticket-filters]').getBoundingClientRect().top - " + trigger + ".getBoundingClientRect().bottom");
      assert.ok(Math.abs(gap - 8) < 2, "anchored filter panel");
    }
    await click(apply);
    await until("!" + visible("[data-testid=" + apply + "]"));
    await type(ticketSearch, "Guest");
    await until("!" + text("Test User") + " && " + text("Test Guest"));
    await evaluate("[...document.querySelectorAll('button,[role=button]')].find(e=>e.offsetWidth&&e.innerText.includes('Test Guest')).click()");
    const ticket = text("00000000-0000-4000-8000-000000000050");
    await until(ticket);
    for (const type of ["keyDown", "keyUp"]) {
      await call("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    }
    await until("!" + ticket);
    await delay(250);
    assert.equal(await evaluate(ticketSearch + ".value"), "Guest");
    const restored = async () => {
      await until("location.pathname.endsWith('/events') && " + search);
      await delay(450);
      assert.equal(await evaluate(search + ".value"), "Series");
      assert.ok(Math.abs((await evaluate(scroll)) - offset) <= 2, "restore scroll to " + offset + ", got " + await evaluate(scroll));
    };
    await evaluate("history.back()");
    await restored();
    await evaluate("history.forward()");
    await until("location.search.includes('section=tickets') && " + ticketSearch);
    await click(expo ? "flow-edition-back" : "studio-edition-back");
    await restored();
    await click(row);
    await summary();
    await click("event-tab-tickets");
    await until("location.search.includes('section=tickets')");
    await call("Page.reload");
    await delay(550);
    await until(ticketSearch, 120000);
    assert.deepEqual(errors, []);
    console.log(client, "passed desktop event, search, ticket detail, Escape, Back, Forward, breadcrumb, reload");
    if (!expo) {
      await call("Page.navigate", { url: url + "/event?eventId=00000000-0000-4000-8000-000000000023" });
      await until(text("Series 13") + " && " + text("Scan tickets"), 30000);
      const more = visible('button[aria-haspopup=menu]');
      await until(more);
      await tap(more);
      const cancel = visible('[data-testid=studio-mCancel]');
      await until(cancel);
      await delay(250);
      await capture("studio-next-live-actions");
      assert.equal(await evaluate("document.querySelectorAll('[role=menu] [role=menuitem]').length"), 3);
      assert.equal(await evaluate(cancel + ".offsetHeight"), await evaluate("document.querySelector('[data-testid=studio-edition-details]').offsetHeight"), "Uniform menu rows");
      await call("Emulation.setDeviceMetricsOverride", { width:760, height:900, deviceScaleFactor:1, mobile:false });
      await delay(350);
      const bounds = await evaluate("(()=>{const r=" + cancel + ".parentElement.getBoundingClientRect();" +
        "return [r.left, r.right, " + more + ".getBoundingClientRect().right]})()");
      assert.ok(bounds[0] > 0 && bounds[1] <= 760 && Math.abs(bounds[1] - bounds[2]) < 1, "Anchor menu on tablet");
      await tap(visible("[data-testid=studio-edition-details]"));
      await until("!(" + cancel + ")");
      const details = visible("dialog[open][data-testid=studio-edition-sheet]");
      await until(details);
      for (const type of ["keyDown", "keyUp"])
        await call("Input.dispatchKeyEvent", { type, key:"Escape", code:"Escape", windowsVirtualKeyCode:27 });
      await until("!(" + details + ")");
      await delay(350);
      await tap(more);
      await until(cancel);
      await call("Input.dispatchKeyEvent", {type:"keyDown", key:"End", code:"End"});
      await until("document.activeElement === " + cancel);
      await call("Input.dispatchKeyEvent", {type:"keyDown", key:"Escape", code:"Escape"});
      await until("!(" + cancel + ") && document.activeElement === " + more);
      await call("Emulation.setDeviceMetricsOverride", { width:1320, height:766, deviceScaleFactor:1, mobile:false });
      console.log(client, "passed live event menu sizing, View details and keyboard navigation");
    }
    await call("Page.navigate", { url: url + "/team?eventId=00000000-0000-4000-8000-000000000010" });
    const gate = expo ? "flow-team-gate" : "studio-gate";
    await until(visible("[data-testid=team-links-tab]"), 60000);
    await click("team-links-tab");
    await until(visible("[data-testid=" + gate + "]"), 60000);
    await click(gate);
    const dateField = which => visible(expo ? '[role=button][aria-label="' + which + '"]' :
      '[data-testid=studio-when-gate' + which + '] button[aria-haspopup=dialog]');
    const picker = visible(expo ? "[data-testid=editor-date-popover]" : "dialog[open] [data-day]");
    await until(dateField("From"));
    await delay(450);
    for (const which of ["From", "Until"]) {
      const field = dateField(which);
      await tap(field);
      await until(picker);
      await delay(280);
      await capture("studio-" + client + "-gate-" + which);
      const day = visible(expo ? "[data-testid=editor-date-popover] [aria-label='15']" : "dialog[open] [data-day$='-15']");
      await until(day);
      await tap(day);
      if (expo) {
        const hour = visible("[data-testid=editor-date-popover] input") + ".value";
        const beforeHour = await evaluate(hour);
        await tap(visible("[data-testid=editor-date-popover] [aria-label=Increase]"));
        await until(hour + " !== " + JSON.stringify(beforeHour));
        await tap(visible("[data-testid=editor-date-done]"));
      }
      await until("!(" + picker + ")");
      await until(field + "?.innerText.includes('15')");
      await tap(field);
      await until(picker);
      for (const type of ["keyDown", "keyUp"])
        await call("Input.dispatchKeyEvent", { type, key:"Escape", code:"Escape", windowsVirtualKeyCode:27 });
      await until("!(" + picker + ")");
      await delay(350);
      assert.ok(await evaluate("!!(" + field + ")"), "Escape must leave the gate form open");
    }
    if (expo) {
      await tap(dateField("From"));
      await until(picker);
      await tap(dateField("Until"));
      await until(dateField("Until") + "?.getAttribute('aria-expanded') === 'true'");
      assert.equal(await evaluate("document.querySelectorAll('[data-testid=editor-date-popover]').length"), 1);
      for (const [width, height] of [[1920, 892], [820, 1024], [1024, 560]]) {
        await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor:1, mobile:false });
        await delay(350);
        await until(picker);
        const bounds = await evaluate("(()=>{const r=" + picker + ".getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]})()");
        assert.ok(bounds[0] >= 0 && bounds[1] >= 0 && bounds[2] <= width && bounds[3] <= height, String(bounds));
        await capture("studio-expo-gate-" + width);
      }
      const done = visible("[data-testid=editor-date-done]");
      await evaluate(done + ".scrollIntoView({block:'nearest'})");
      await delay(180);
      await tap(done);
      await until("!(" + picker + ")");
      await tap(dateField("From"));
      await until(picker);
      await tap(visible("[data-testid=flow-gate-name]"));
      await until("!(" + picker + ")");
    }
    assert.deepEqual(errors, []);
    console.log(client, "passed temporary access calendars, day selection and Escape");
  });
}

(async () => {
  for (const client of process.argv.length > 2 ? process.argv.slice(2) : ["next", "expo"]) await check(client);
})().catch(error => { console.error(error); process.exitCode = 1; });

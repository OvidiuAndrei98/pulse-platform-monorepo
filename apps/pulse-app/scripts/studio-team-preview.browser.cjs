// The live summary must also work against an API without members, links or scans.hour.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");
const account = require("./studio-account-fixture.cjs");

function preview(seed, events) {
  if (!["http://127.0.0.1:8083", "http://127.0.0.1:8085"].includes(location.origin)) return;
  seed("ro");
  events({ count: 2, language: "ro", capacity: 100, cloakroom: { staff: 2 } });
  const original = window.fetch;
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const person = (n, name) => ({ id: id(n), name, username: name, email: n + "@example.test", role: "operator" });
  const shared = person(31, "Ada Pop");
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const path = url.pathname;
    if (path.endsWith("/operations") && url.searchParams.get("entryMinutes") === "60") {
      const data = await (await original(input, init)).json();
      data.scans.report = { minutes: [8, ...Array(14).fill(0)], gates: [], total: 8, duplicates: 0, refusals: 0 };
      data.scans.totalScanned = 8;
      return Response.json(data);
    }
    if (path.endsWith("/cancellation-request")) {
      if (window.delayCancellation) {
        await new Promise(resolve => { window.finishCancellation = resolve; });
        return Response.json({ status: "pending" });
      }
      return Response.json(location.search.includes("locked=1") ? { status: "pending" } : null);
    }
    if (path.endsWith("/staff")) return Response.json([shared]);
    if (path.endsWith("/wardrobe/events")) {
      const catalog = await (await original(url.origin + "/api/v1/dashboard/events")).json();
      return Response.json(catalog.map(event => ({ ...event, location: event.locationName, configured: true })));
    }
    if (path.endsWith("/wardrobe/events/" + id(10))) {
      return Response.json({ eventId: id(10), title:"After Dark", canManage: true, staff: [shared, person(32, "Vlad Ionescu")],
        accepting: true, storedItems: 0, deposits: [], audit: [], zones: [
          { id: id(6), name: "Zone", prefix: "A", kind: "any", enabled: true, revision: 1, capacity: 18, occupied: 0 },
        ] });
    }
    if (path.endsWith("/quick-access")) return Response.json([0,1,2].map(n => ({
      id: id(50+n), label: "Gate", startsAt: new Date(Date.now()-120000).toISOString(),
      endsAt: new Date(Date.now()+(n === 1 ? -60000 : 60000)).toISOString(),
      revokedAt: n === 2 ? new Date().toISOString() : null,
    })));
    return original(input, init);
  };
}

withBrowser(async ({call, evaluate, until, delay, errors, click, capture}) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", {urls:["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"]});
  await call("Page.addScriptToEvaluateOnNewDocument", {source:"(" + preview + ")(" + account + "," + install + ")"});
  for (const port of [8085,8083]) for (const width of [1440,390]) {
    const url = "http://127.0.0.1:" + port + "/studio/event?eventId=00000000-0000-4000-8000-000000000010&section=summary&qaRole=organizer&w=" + width;
    await call("Emulation.setDeviceMetricsOverride", {width, height:844, mobile:width===390, deviceScaleFactor:1});
    await call("Page.navigate", {url});
    await until("location.href === '" + url + "' && document.body.innerText.includes('Vezi echipa')", 35000);
    await delay(700);
    const card = await evaluate("document.body.innerText.split('Vezi echipa').pop().split('Acțiuni rapide')[0].replace(/\\s+/g,' ')");
    assert.match(card, /AP\s*VI\s*2 membri.*Doar pentru scanare\s*1/, "Unexpected team preview: " + card.slice(0,120));
    const selectPeriod = label => evaluate(
      "Array.from(document.querySelectorAll('button,[role=tab],[role=button]')).find(el => el.innerText?.trim() === " +
      JSON.stringify(label) + ")?.click()"
    );
    assert.ok(await evaluate("document.body.innerText.includes('1 oră')"), "Missing live 60-minute option");
    await selectPeriod("15 min");
    await until("document.body.innerText.includes('Intrări pe minut')");
    await selectPeriod("1 oră");
    await until("document.body.innerText.includes('Intrări la 4 minute')");
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
    if (width === 390) {
      const more = port === 8083 ? "flow-edition-manageEvent" : "studio-edition-manage";
      const visible = id => `Array.from(document.querySelectorAll('[data-testid="${id}"]')).find(el => el.offsetWidth)`;
      // Navigation keeps earlier screens mounted but hidden in Expo Web.
      const openMore = async () => {
        await until(visible(more));
        await evaluate(visible(more) + ".click()");
        await until(visible("event-more-team"), 5000);
        await delay(550);
      };
      await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
      await click(more);
      await until(visible("event-more-edit"), 5000);
      await delay(550);
      const items = await evaluate(`Array.from(document.querySelectorAll('[data-testid^="event-more-"]'))
        .filter(el => el.offsetWidth).map(el => el.dataset.testid)`);
      assert.deepEqual(items, ["event-more-team", "event-more-scans", "event-more-history", "event-more-wardrobe", "event-more-edit"]);
      assert.ok(await evaluate(`document.querySelector('[data-testid="event-more-edit"]').getBoundingClientRect().bottom <= innerHeight`));
      assert.ok(await evaluate("!document.body.innerText.includes('Administrează evenimentul')"));
      assert.equal(await evaluate("location.href"), url);
      await capture(port === 8083 ? "studio-more-expo" : "studio-more-next");
      await click("studio-more-close");
      await until("!(" + visible("event-more-team") + ")");
      await delay(350);
      assert.equal(await evaluate("location.href"), url);
      await openMore();
      await click("event-more-team");
      await until(visible("team-member"));
      await delay(500);
      await until("!(" + visible("event-more-team") + ")");
      assert.ok(await evaluate("document.body.innerText.includes('After Dark')"));
      // Team reuses the event query. Don't offer editing from the previous successful response.
      await evaluate("window.delayCancellation = true");
      await openMore();
      assert.equal(await evaluate("typeof window.finishCancellation"), "function");
      assert.equal(await evaluate("!!" + visible("event-more-edit")), false);
      await evaluate("window.finishCancellation(); window.delayCancellation = false");
      await delay(350);
      assert.equal(await evaluate("!!" + visible("event-more-edit")), false);
      await click("event-more-team");
      await until("!(" + visible("event-more-team") + ") && " + visible("team-member"));
      await delay(550);
      const native = port === 8083;
      if (!native) {
        await evaluate("history.back()");
        await until("location.href === '" + url + "' && document.body.innerText.includes('Vezi echipa')");
        await delay(500);
        assert.ok(!await evaluate("!!" + visible("event-more-team")));
      }
      for (const [action, target] of [
        ["scans", visible(native ? "flow-report-scans" : "studio-scans")],
        ["wardrobe", visible(native ? "flow-desk" : "studio-desk")],
        ["edit", native ? visible("flow-editor") : "location.pathname === '/studio/editor'"],
      ]) {
        await openMore();
        await until(visible("event-more-" + action));
        await click("event-more-" + action);
        await until(target);
        await delay(600);
        await until("document.body.innerText.includes('After Dark') || Array.from(document.querySelectorAll('input')).some(el => el.value === 'After Dark')");
      }
      await call("Emulation.setDeviceMetricsOverride", { width:320, height:640, mobile:true, deviceScaleFactor:1 });
      await call("Page.navigate", { url: url + "&locked=1" });
      await until("location.search.includes('locked=1') && document.body.innerText.includes('Vezi echipa')");
      await openMore();
      assert.equal(await evaluate("!!" + visible("event-more-edit")), false);
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
      assert.ok(await evaluate(visible("event-more-wardrobe") + ".getBoundingClientRect().bottom <= innerHeight"));
      // Close the sheet before the next viewport change so its history entry unwinds here.
      await click("studio-more-close");
      await until("!(" + visible("event-more-team") + ")");
      await delay(350);
      console.log("More menu and navigation", port, "OK");
    }
    console.log("Team and live chart", port, width, "OK");
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(String(error.stack).slice(0,440)); process.exitCode = 1; });

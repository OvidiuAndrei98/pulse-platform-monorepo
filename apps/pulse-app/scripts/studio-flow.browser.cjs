// Isolated Studio browser regression with real camera component, local IndexedDB and synthetic responses.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const base = process.env.NAVIGATION_TEST_URL || "http://127.0.0.1:8085";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname)) throw Error("LOCAL_TEST_SERVER_REQUIRED");

function mock() {
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const event = { id: id(1), title: "Room 02", locationName: "Guesthouse", status: "published",
    canManage: false, startTime: "2020-12-18T21:00:00Z", endTime: "2099-12-19T02:00:00Z" };
  const qa = window.__qa = { offline: false, sent: 0, revoked: false };
  localStorage.setItem("pulse_token", "studio-browser-test");
  localStorage.setItem("i18nextLng", "en");
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => !qa.offline });
  if ("serviceWorker" in navigator) navigator.serviceWorker.getRegistration = async () => undefined;
  const original = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.pathname === "/health") return new Response("", { status: qa.offline ? 503 : 200 });
    if (!url.pathname.includes("/api/v1/")) {
      if (url.origin === location.origin) return original(input, init);
      throw new Error("External fetch blocked");
    }
    const route = url.pathname.split("/api/v1")[1];
    if (qa.offline) throw new TypeError("Network unavailable");
    if (route === "/users/me") return Response.json({ id: id(9), username: "Studio QA",
      role: location.pathname === "/studio" ? "organizer" : "user", preferredLanguage: "en" });
    if (route === "/dashboard/events") return Response.json([{ ...event, organizerId: id(9), ticketTypes: [{ id: id(2), capacity: 100 }] }]);
    if (route.endsWith("/operations")) return Response.json({ eventId: event.id, asOf: new Date().toISOString(),
      totalTicketsSold: 42, totalRevenueBani: 42000, scans: { totalTickets: 42, totalScanned: 15, minutes: Array(15).fill(1), staff: 0 },
      cloakroom: { zones: 1, staff: 0, capacity: 22, occupied: 14, reserved: 1, storedItems: 18 },
      social: { attributedTickets: 0, attributedRevenueBani: 0, shares: 0, groups: 0, confirmations: 0 } });
    if (route === "/dashboard/ticket-validation/events") return Response.json(qa.revoked ? [] : [event]);
    if (route.endsWith("/scans")) return Response.json({ totalScans: 15, scans: [] });
    if (route.endsWith("/tickets/search")) return Response.json({ totalTickets: 4, totalScanned: 0, tickets: [] });
    if (route.endsWith("/offline-snapshot")) {
      await new Promise(resolve => setTimeout(resolve, 1800));
      return Response.json({ snapshotId: id(10), eventId: event.id, eventTitle: event.title,
        generatedAt: new Date().toISOString(), expiresAt: event.endTime, ticketCount: 4,
        tickets: ["a","b","c","d"].map((key,i) => ({ ticketId: id(20+i), ticketType: "General", validationHash: key.repeat(64) })) });
    }
    if (route.endsWith("/offline-sync")) {
      const { scans } = JSON.parse(init.body);
      qa.sent += scans.length;
      return Response.json({ results: scans.map(({ clientScanId }, index) => index === 3 ?
        { clientScanId, status: "invalid", reason: "revoked" } : { clientScanId, status: "accepted" }) });
    }
    return Response.json([]);
  };
}

withBrowser(async ({ call, evaluate, until, delay, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + mock.toString() + ")()" });
  const start = base + "/studio/scan?eventId=00000000-0000-4000-8000-000000000001";
  const test = name => "document.querySelector('[data-testid=" + name + "]')";
  const press = name => evaluate(test(name) + ".click()");
  const capture = async name => {
    if (!process.env.SPOTTR_STUDIO_CAPTURE) return;
    await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
    for (const [width,height] of [[390,844],[1194,834],[1440,960]]) {
      await call("Emulation.setDeviceMetricsOverride", { width, height, mobile: width === 390, deviceScaleFactor: 1 });
      await delay(120);
      const screen = await call("Page.captureScreenshot", { format: "png" });
      require("node:fs").writeFileSync(require("node:path").resolve(__dirname, "../../../.dev/flow-next-pg-" + name + "-" + width + ".png"), Buffer.from(screen.data, "base64"));
      assert.ok(await evaluate("document.body.scrollWidth <= " + width));
    }
  };
  await call("Page.navigate", { url: base + "/studio" });
  await until(test("studio-minute-14"), 45000);
  for (const [width, deviceScaleFactor] of [[320,1],[375,2],[390,3],[393,2.625],[430,3],[768,1],[1194,2],[1440,1]]) {
    await call("Emulation.setDeviceMetricsOverride", { width, height: 844, mobile: width < 600, deviceScaleFactor });
    await delay(240);
    const sizes = await evaluate(`Array.from(document.querySelectorAll("[data-studio-segments]"), row => {
      if (!row.offsetWidth) return null;
      const children = Array.from(row.querySelectorAll("button > span, i"), n => n.getBoundingClientRect());
      const px = v => Math.round(v * devicePixelRatio);
      const widths = children.map(c => px(c.right) - px(c.left));
      const gaps = children.slice(1).map((c, i) => px(c.left) - px(children[i].right));
      return [children.length, [...new Set(widths)], [...new Set(gaps)]];
    }).filter(Boolean)`);
    assert.deepEqual(sizes.map(s => s[0]), width < 760 ? [15] : [15, 22]);
    for (const [, widths, gaps] of sizes) {
      assert.equal(widths.length, 1, "Different physical widths at " + width);
      assert.equal(gaps.length, 1, "Different physical gaps at " + width);
      assert.ok(widths[0] > 0 && gaps[0] > 0);
    }
  }
  await call("Page.navigate", { url: start + "&action=offline" });
  await until(test("studio-prepare"), 45000);
  await press("studio-prepare");
  await until("document.querySelector('[data-studio-busy=true]')");
  await capture("updating");
  await until(test("studio-offline") + "?.dataset.ready==='true'", 15000);
  await capture("ready");
  await call("Page.navigate", { url: start });
  await until(test("studio-entry"), 45000);
  await delay(500);
  await evaluate("__qa.offline=true;window.dispatchEvent(new Event('offline'))");
  const input = "document.querySelector('input[type=search]')";
  for (const key of ["a","a","b","c","d"]) {
    await evaluate(input + ".focus()");
    await call("Input.insertText", {text: key.repeat(64)});
    for (const key of ["Enter", "Escape"]) {
      await evaluate(input + ".focus()");
      await call("Input.dispatchKeyEvent", { type: "keyDown", key });
      await call("Input.dispatchKeyEvent", { type: "keyUp", key });
      assert.equal(await evaluate(input + "?.value.length===64 && document.activeElement!==" + input), true);
    }
    await evaluate("document.querySelector('form button').click()");
    await until(test("scanner-result"));
    await evaluate(test("scanner-result") + ".parentElement.querySelector('button').click()");
    await until(input);
  }
  await until("document.body.innerText.includes('4 pending')");
  await evaluate("document.querySelector('button[aria-label=\"Offline access\"]').click()");
  await until(test("studio-prepare"));
  await capture("pending");
  await evaluate("__qa.offline=false");
  await press("studio-prepare");
  await until("window.__qa.sent===4 && document.querySelector('[data-studio-busy=false]')");
  await capture("conflicts");
  await press("studio-prepare");
  await until("document.querySelector('main article')?.textContent.includes('General')");
  assert.equal(await evaluate("__qa.sent"), 4);
  await evaluate("__qa.revoked=true;window.dispatchEvent(new Event('online'))");
  await until("!document.querySelector('[data-testid=studio-entry], [data-testid=studio-offline]') && !!document.querySelector('main button')");
  assert.equal(errors.length, 0);
  console.log("Studio offline preparation, keyboard, journal, duplicate, conflict and permission checks passed");
}, { fakeCamera: true }).catch(error => {
  console.error(error.message.slice(0, 180));
  process.exitCode = 1;
});

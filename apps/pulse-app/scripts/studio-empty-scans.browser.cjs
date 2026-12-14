// Exercise the real Studio screens with isolated check-ins and no external API.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

withBrowser(async ({ call, evaluate, until, capture, delay, click, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: `
    const { state, language } = JSON.parse(decodeURIComponent(location.hash.slice(1)));
    localStorage.setItem("pulse_token", "studio-browser-test");
    localStorage.setItem("i18nextLng", language);
    (${install.toString()})({count: 1, capacity: 50, poster: "/party-event.webp", language, scans: state === "empty" ? 0 : 1});
    const fixture = window.fetch;
    window.scanRequests = 0;
    window.fetch = async (input, options) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const response = await fixture(input, options);
      const history = url.pathname.endsWith("/scans");
      if (history) window.scanRequests++;
      if (state !== "earlier" || !(history || url.pathname.endsWith("/operations"))) return response;
      const body = await response.json();
      if (history) body.scans[0].validatedAt = new Date(Date.now() - 23 * 60_000).toISOString();
      else body.scans.minutes.fill(0);
      return Response.json(body);
    };
  ` });
  const el = id => 'document.querySelector("[data-testid=' + id + ']")';
  for (const [client, port] of [["next", 8085], ["expo", 8083]]) {
    for (const [width, height, state, language] of [
      [1440, 800, "empty", "ro"], [1024, 810, "empty", "en"],
      [1366, 768, "earlier", "ro"], [1280, 800, "current", "en"],
    ]) {
      const empty = state === "empty";
      const native = client === "expo";
      const message = language === "ro" ? "Nicio intrare încă" : "No check-ins yet";
      await call("Emulation.setDeviceMetricsOverride", { width, height, mobile: false, deviceScaleFactor: 1 });
      const path = native ? "/studio?qa=" : "/studio/report?eventId=00000000-0000-4000-8000-000000000010&view=scans&qa=";
      const url = "http://127.0.0.1:" + port + path + width + "#" + encodeURIComponent(JSON.stringify({ state, language }));
      await evaluate("location.href=" + JSON.stringify(url));
      await delay(800);
      if (native) {
        await until("window.operations?.length && " + el("flow-home-live"), 120000);
        await delay(400);
        await click("flow-tab-scans");
      }
      await until(el(native ? "flow-report-scans" : "studio-scans"), 50000);
      await until(el(empty ? "studio-empty-entries" : "studio-entry-table"), 18000);
      await delay(450);
      const report = el(native ? "flow-report-scans" : "studio-scans");
      const text = await evaluate(report + ".innerText");
      const bars = native ? "[data-testid=flow-minute-bar]" : "[data-studio-segments=scans] button span";
      const heights = await evaluate("Array.from(" + report + ".querySelectorAll('" + bars + "'), b => b.getBoundingClientRect().height)");
      await capture("scan-" + client + "-" + state + "-" + width);
      assert.equal(text.split(message).length - 1, empty ? 1 : 0, text);
      assert.equal(heights.length, 15);
      assert.equal(Math.max(...heights) > 4, state === "current");
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
      if (empty) {
        assert.equal(await evaluate("window.scanRequests"), 0);
        const delta = await evaluate(`(() => {
          const content = ${el("studio-empty-entries")};
          const box = content.parentElement.getBoundingClientRect();
          const icon = content.firstElementChild.getBoundingClientRect();
          const hint = content.lastElementChild.getBoundingClientRect();
          return [icon.left + icon.width / 2 - box.left - box.width / 2,
            (icon.top + hint.bottom) / 2 - box.top - box.height / 2];
        })()`);
        assert.ok(Math.abs(delta[0]) <= 2 && Math.abs(delta[1]) <= 30, "empty content offset " + delta);
      } else {
        assert.ok(text.includes("General Admission"));
      }
      console.log(client, state, width, "OK");
    }
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

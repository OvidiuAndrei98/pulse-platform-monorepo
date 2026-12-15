// Run against Next and Expo Web with synthetic organizer data only.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const mock = require("./studio-account-fixture.cjs");

function fixture(seed) {
  seed("ro");
  localStorage.setItem("i18nextLng", "ro");
  sessionStorage.stripeScenario = "active";
  const request = window.fetch;
  window.billingWrites = 0;
  let enabled = false;
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.pathname.endsWith("/dashboard/invoicing/options")) {
      return Response.json({ series: [{ name: "QA" }], vatRates: [{ name: "", percentage: 0 }] });
    }
    if (url.pathname.endsWith("/dashboard/invoicing/settings")) {
      const method = init?.method ?? input.method ?? "GET";
      if (method !== "GET") window.billingWrites++;
      if (method === "PUT") {
        const body = JSON.parse(init?.body ?? await input.clone().text());
        enabled = body.provider === "oblio" && body.seriesName === "QA" && body.enabled;
      }
      return Response.json({
        connected: true, credentialsConfigured: true, provider: "oblio", enabled, sendEmail: true, sendToSpv: true,
        accountEmail: "studio@example.test", companyVatCode: "RO1234", seriesName: "QA", vatPercentage: 0,
      });
    }
    return request(input, init);
  };
}

withBrowser(async ({ call, evaluate, until, click, capture, delay, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://127.0.0.1:8080/*", "http://localhost:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + fixture + ")(" + mock + ")" });
  const el = id => "document.querySelector('[data-testid=" + id + "]')";
  for (const native of [false, true]) {
    const name = native ? "expo" : "next";
    if (process.argv[2] && name !== process.argv[2]) continue;
    const base = "http://127.0.0.1:" + (native ? 8083 : 8085) + "/studio/";
    const prefix = native ? "flow-profile-" : "studio-profile-";
    const billing = native ? "flow-billing-" : "billing-";
    for (const width of [390, 320, 1440]) {
      await call("Emulation.setDeviceMetricsOverride", {
        width, height: width === 320 ? 640 : width === 390 ? 844 : 960, deviceScaleFactor: 1, mobile: width < 760,
      });
      const snap = async page => {
        await delay(450);
        assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), page);
        await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
        await capture("studio-account-" + name + "-" + page + "-" + width);
      };
      await call("Page.navigate", { url: base + "account?qaRole=organizer" });
      await until(el(prefix + "company") + "?.offsetWidth > 0", 40000);
      for (const key of ["edit", "company", "agreement", "language", "devices", "actions", "close"]) {
        const element = el(prefix + key);
        assert.ok(await evaluate(`{const n=${element},r=n.getBoundingClientRect();
          r.left>=0 && r.right<=innerWidth+1 && r.height>=44 && n.scrollWidth<=n.clientWidth+1}`), name + " " + key + " " + width);
      }
      await snap("settings");
      await click(native ? "flow-hub-invoicing" : width < 760 ? "studio-account-invoicing" : "studio-hub-invoicing");
      await until(el(billing + "oblio") + "?.innerText.includes('QA')", 25000);
      assert.match(await evaluate(el(billing + "oblio") + ".innerText"), /În pauză|Paused/);
      await snap("billing");
      for (const key of ["smartbill", "oblio"]) {
        await click(billing + key);
        const form = native ? el("flow-billing-accountEmail") : "document.querySelector('input[type=email]')";
        await until(form + "?.offsetWidth > 0");
        await snap(key);
        const root = el(native ? "flow-invoicing" : "studio-invoicing");
        assert.equal(await evaluate(root + ".querySelector('input[type=password]')?.value"), "");
        const switches = await evaluate("Array.from(" + root + ".querySelectorAll('input[type=checkbox]'), input => input.checked)");
        assert.deepEqual(switches, key === "oblio" ? [false, true, true] : [true, true]);
        await click(native ? "flow-back" : "billing-back");
        await until(el(billing + "oblio") + "?.offsetWidth > 0");
        assert.equal(await evaluate("window.billingWrites"), 0);
      }
      if (width === 390) {
        await click(billing + "oblio");
        const root = el(native ? "flow-invoicing" : "studio-invoicing");
        await until(el(billing + "options") + "?.offsetWidth");
        await evaluate(root + ".querySelector('input[type=checkbox]').click()");
        await click(billing + "options");
        await until(el(billing + "save") + " && !" + el(billing + "save") + ".matches(':disabled,[aria-disabled=true]')");
        await delay(250);
        await click(billing + "save");
        await until(el(billing + "oblio") + "?.innerText.includes('Activă')");
        assert.equal(await evaluate("window.billingWrites"), 1);
        console.log("PASS", name, "verify and save, active status");
      }
      console.log("PASS", name, width, "settings, paused provider, switching and returning without writes");
    }
    await call("Page.navigate", { url: base + "finance?view=refunds&eventId=00000000-0000-4000-8000-000000000022&qaRole=organizer" });
    await until("/nu este disponibil în contul tău|unavailable in your account/.test(document.body.innerText)", 20000);
    assert.doesNotMatch(await evaluate("document.body.innerText"), /0[.,]00 RON/);
    console.log("PASS", name, "missing event");
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

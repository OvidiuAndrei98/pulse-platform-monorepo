// Stripe account settings and confirmation with synthetic data in both local clients. No provider requests.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const mock = require("./studio-account-fixture.cjs");

withBrowser(async ({ call, evaluate, until, click, capture, delay, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://127.0.0.1:8080/*", "http://localhost:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + mock.toString() + ")()" });
  const el = id => "document.querySelector('[data-testid=" + id + "]')";
  const viewport = async (width, height) => {
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await delay(500);
  };
  const widthChecks = [[320, 620], [390, 844], [1024, 832], [1440, 952]];
  for (const native of [true, false]) {
    const name = native ? "expo" : "next";
    const base = native ? "http://127.0.0.1:8083/dashboard/flow" : "http://127.0.0.1:8085/studio";
    const panel = el("stripe-account-panel");
    const go = async (mode, expected) => {
      await viewport(390, 844);
      await call("Page.navigate", { url: base + "?qaRole=organizer" });
      await until(el(native ? "flow-home-empty" : "studio-empty"), 35000);
      await evaluate("sessionStorage.stripeScenario=" + JSON.stringify(mode));
      await click(native ? "flow-tab-studio" : "studio-studio");
      await click(native ? "flow-hub-finance" : "studio-account-finance");
      await click(native ? "flow-finance-stripe" : "studio-finance-stripe");
      if (expected === "error") {
        await until("document.body.innerText.includes('The payment status could not be updated.')", 25000);
        assert.equal(await evaluate("!!" + el("stripe-company")), false);
      } else {
        await until(el("stripe-" + expected) + "?.offsetWidth > 0", 20000);
      }
      await delay(350);
      console.log("PASS", name, mode, expected);
    };
    await go("reconnect", "open");
    assert.ok(await evaluate(panel + ".innerText.includes('New sales require Stripe Express')"));
    assert.equal(await evaluate("!!" + el("stripe-resume")), false);
    await go("incomplete", "resume");
    assert.ok(await evaluate(el("stripe-history") + "?.offsetWidth > 0"));
    assert.ok(await evaluate(panel + ".innerText.includes('Disabled')"));
    await capture("studio-stripe-" + name + "-partial");
    await evaluate("sessionStorage.stripeScenario='active'");
    await click("stripe-refresh");
    await until(el("stripe-open"));
    for (const [width, height] of widthChecks) {
      await viewport(width, height);
      for (const key of ["open", "refresh", "info", "disconnect"]) {
        const element = el("stripe-" + key);
        assert.ok(await evaluate(`{const r=${element}.getBoundingClientRect(); r.left>=0 && r.width>=43 && r.height>=43 && r.right<=innerWidth+1;}`),
          name + " " + key + " " + width);
      }
      assert.ok(await evaluate(panel + ".scrollWidth <= " + panel + ".clientWidth + 1"));
      await capture("studio-stripe-" + name + "-" + width);
    }
    await viewport(390, 844);
    await click("stripe-disconnect");
    await until(el("stripe-confirm-disconnect"));
    await delay(450);
    await capture("studio-stripe-" + name + "-confirm");
    assert.equal(await evaluate("sessionStorage.stripeScenario"), "active");
    await click("stripe-confirm-disconnect");
    await until(el("stripe-connect") + "?.offsetWidth > 0");
    assert.equal(await evaluate("sessionStorage.stripeScenario"), "connect");
    await delay(500);
    if (native) await evaluate(el("flow-service-stripe") + ".querySelector('[data-testid=flow-back]').click()");
    else await click("studio-back-finance");
    await until(el(native ? "flow-finance-stripe" : "studio-finance-stripe") + "?.offsetWidth > 0");
    await until("!" + panel + "?.offsetWidth");
    console.log("PASS", name, "refresh, sizes, confirmation, disconnect, return to finance");
    for (const [mode, expected] of [["pending","company"],["rejected","company"],["missing","company"],["agreement","agreement"],["connect","connect"],["error","error"]]) {
      await go(mode, expected);
      assert.ok(!await evaluate(el("stripe-disconnect")));
      await capture("studio-stripe-" + name + "-" + mode);
    }
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

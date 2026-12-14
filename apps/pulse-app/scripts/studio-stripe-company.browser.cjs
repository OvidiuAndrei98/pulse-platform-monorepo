// Verify the existing company flow in both desktop Studio clients, without contacting Stripe.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const mock = require("./studio-account-fixture.cjs");

withBrowser(async ({ call, evaluate, until, click, capture, delay, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://127.0.0.1:8080/*", "http://localhost:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + mock.toString() + ")(); sessionStorage.stripeScenario = new URLSearchParams(location.search).get('scenario') || 'connect'" });
  const el = id => "document.querySelector('[data-testid=" + id + "]')";
  const dialog = el("stripe-company-dialog");
  const failures = [];
  for (const native of [true, false]) {
    const name = native ? "expo" : "next";
    const base = native ? "http://127.0.0.1:8083/dashboard/flow" : "http://127.0.0.1:8085/studio";
    const finance = native ? "flow-tab-finance" : "studio-nav-finance";
    const stripe = native ? "flow-finance-stripe" : "studio-finance-stripe";
    const selected = id => native
      ? "Array.from(document.querySelectorAll('[data-testid=" + id + "]')).some(n => n.offsetWidth && getComputedStyle(n)." +
        (id === finance ? "backgroundColor" : "borderBottomColor") + " !== 'rgba(0, 0, 0, 0)')"
      : el(id) + "?.getAttribute('aria-current') === 'page'";
    for (const [mode, width, trigger] of [["connect", 1440, "stripe-details"], ["missing", 1024, "stripe-company"]]) {
      await call("Emulation.setDeviceMetricsOverride", { width, height: 820, deviceScaleFactor: 1, mobile: false });
      await call("Page.navigate", { url: base + "?qaRole=organizer&scenario=" + mode });
      await until(el(finance) + "?.offsetWidth", 65000);
      await delay(350);
      await click(finance);
      await click(stripe);
      await until(el(trigger) + "?.offsetWidth", 20000);
      await delay(450);
      const url = await evaluate("location.href");
      await click(trigger);
      await delay(900);
      if (!await evaluate(dialog + "?.offsetWidth")) {
        failures.push([name, "Missing dialog", url, await evaluate("location.href"), await evaluate(selected(finance))]);
        break;
      }
      assert.equal(await evaluate("location.href"), url);
      assert.ok(await evaluate(selected(finance) + " && " + selected(stripe)));
      assert.ok(await evaluate(dialog + ".offsetWidth <= 540"));
      await until(dialog + (mode === "connect" ? "?.innerText.includes('RO1234')" : "?.querySelector('input')"));
      await capture("studio-company-" + name + "-" + mode);
      for (const type of ["keyDown", "keyUp"]) await call("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await until("!" + dialog + "?.offsetWidth");
      assert.ok(await evaluate(selected(finance) + " && " + selected(stripe)));
      assert.equal(await evaluate("location.href"), url);
      console.log("PASS", name, mode, width);
    }
  }
  assert.deepEqual(failures, []);
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

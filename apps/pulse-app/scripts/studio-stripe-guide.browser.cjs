// Stripe Connect guide in Studio and via the public URL, with local fixture responses only.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const mock = require("./studio-account-fixture.cjs");

withBrowser(async ({ call, evaluate, until, click, capture, delay, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://127.0.0.1:8080/*", "http://localhost:8080/*"] });
  function fixture(seed) {
    if (!["http://127.0.0.1:8083", "http://127.0.0.1:8085"].includes(location.origin)) return;
    if (new URLSearchParams(location.search).has("guest")) {
      localStorage.removeItem("spottr-native.session.v1");
      localStorage.removeItem("pulse_token");
      localStorage.setItem("spottr-native:preferences:v1", JSON.stringify({language:"ro"}));
      window.privateReads = [];
      const original = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        if (url.pathname.includes("/api/v1/dashboard/")) window.privateReads.push(url.pathname);
        if (url.pathname.includes("/api/v1/")) return Promise.resolve(Response.json([]));
        return original(input, init);
      };
      return;
    }
    seed(new URLSearchParams(location.search).get("qaLanguage") || "en");
    sessionStorage.stripeScenario = "active";
  }
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + fixture.toString() + ")(" + mock.toString() + ")" });
  const el = id => "document.querySelector('[data-testid=" + id + "]')";
  const viewport = async (width, height) => {
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 760 });
    await delay(500);
  };

  const guide = el("organizer-stripe-information");
  for (const native of [true, false]) {
    const name = native ? "expo" : "next";
    const base = native ? "http://127.0.0.1:8083" : "http://127.0.0.1:8085";
    await viewport(390, 844);
    await call("Page.navigate", { url: base + (native ? "/dashboard/flow" : "/studio") + "?qaRole=organizer" });
    await until(el(native ? "flow-home-empty" : "studio-empty"), 40000);
    await click(native ? "flow-tab-studio" : "studio-studio");
    await click(native ? "flow-hub-finance" : "studio-account-finance");
    await click(native ? "flow-finance-stripe" : "studio-finance-stripe");
    await until(el("stripe-open") + "?.offsetWidth > 0", 30000);
    await click("stripe-info");
    await until(guide + "?.innerText.includes('Set up payments')", 25000);
    if (!native) assert.equal(await evaluate("location.pathname"), "/studio/finance/stripe-connect");
    for (const [width, height] of [[390,844],[320,640],[1024,832],[1440,952]]) {
      await viewport(width, height);
      assert.ok(await evaluate(`{ const g = ${guide}, r = g.getBoundingClientRect(); r.left >= 0 && r.right <= innerWidth+1 && g.scrollWidth<=g.clientWidth+1 }`));
      await capture("stripe-guide-" + name + "-" + width);
    }
    await viewport(390, 844);
    await click("stripe-guide-fees");
    const fees = el("stripe-guide-answer-fees");
    await until(fees + (native ? "?.offsetHeight > 0" : "?.closest('details').open"));
    assert.ok(await evaluate(fees + ".innerText.includes('5.5%') && " + fees + ".innerText.includes('1.50 RON per paid order')"));
    await click("stripe-guide-responsibility");
    await until(el("stripe-guide-answer-responsibility") + (native ? "?.offsetHeight > 0" : "?.closest('details').open"));
    assert.ok(!await evaluate(fees + (native ? "?.offsetHeight" : "?.closest('details').open")));
    await delay(300);
    await capture("stripe-guide-" + name + "-expanded");
    if (native) await evaluate(el("flow-service-stripe-info") + ".querySelector('[data-testid=flow-back]').click()");
    else await click("stripe-guide-back");
    await until(el("stripe-open") + "?.offsetWidth > 0");
    await click("stripe-info");
    await until(el("stripe-guide-agreement") + "?.offsetWidth > 0");
    await click("stripe-guide-agreement");
    await until(native ? el("organizer-agreement") : "location.pathname==='/organizers/agreement'", 25000);
    console.log("PASS", name, "Studio guide, details, account return and agreement");
    await call("Page.navigate", { url: base + "/organizers/stripe-connect?guest=1" });
    await until(el("stripe-information-steps") + "?.offsetWidth > 0", 35000);
    await delay(600);
    await capture("stripe-guide-" + name + "-guest");
    assert.ok(await evaluate(guide + ".innerText.includes('" + (native ? "Bilet vândut" : "Ticket sold") + "')"));
    assert.deepEqual(await evaluate("window.privateReads"), []);
    console.log("PASS", name, "public guide without private requests");
    const direct = native ? "/organizers/stripe-connect" : "/studio/finance/stripe-connect";
    await call("Page.navigate", { url: base + direct + "?qaRole=organizer&qaLanguage=ro" });
    await until(guide + "?.innerText.includes('Activează plățile')", 25000);
    await delay(500);
    await capture("stripe-guide-" + name + "-ro");
    await viewport(320, 640);
    if (native) {
      // Stress the web implementation without claiming a native Dynamic Type test.
      await evaluate(`Array.from(${guide}.querySelectorAll('[dir=auto]')).forEach(node => {
        const font = getComputedStyle(node);
        const size = parseFloat(font.fontSize);
        node.style.fontSize = size * 1.4 + 'px';
        node.style.lineHeight = size * 1.85 + 'px';
      })`);
    } else await evaluate("document.documentElement.style.fontSize='140%'");
    await delay(350);
    await capture("stripe-guide-" + name + "-large");
    assert.ok(await evaluate(guide + ".scrollWidth <= " + guide + ".clientWidth + 1"));
    await click("stripe-guide-agreement");
    await until(native ? el("organizer-agreement") : "location.pathname==='/organizers/agreement'", 25000);
    console.log("PASS", name, "Romanian, direct entry and agreement at 320px with enlarged browser text");
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

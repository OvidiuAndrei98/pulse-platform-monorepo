// Both real Studio clients. Only the current page is synthesized. Never contact a provider.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const account = require("./studio-account-fixture.cjs");

function fixture(seed, lang) {
  seed(lang);
  localStorage.setItem("i18nextLng", lang);
  sessionStorage.stripeScenario = "active";
  const original = window.fetch;
  const eventId = "00000000-0000-4000-8000-000000000022";
  const titles = ["After Dark", "Neon Pulse", "Room 02", "Subsol Sessions", "Night Shift"];
  window.ledger = { requests: [], actions: [] };
  window.fetch = async (input, init) => {
    const route = new URL(input instanceof Request ? input.url : input, location.href).pathname.split("/api/v1/")[1];
    if (route === "dashboard/finance") return Response.json([{
      eventId, eventTitle: titles[0], startTime: "2026-12-24T20:00:00Z", ticketsSold: 20,
      platformFeeBani: 600, grossCollectedBani: 90000, refundedBani: 9000, refundsNeedingAttention: 1,
    }]);
    // The mobile Finance overview also loads a preview of recent documents.
    if (route === "dashboard/finance/documents/search" && (init?.method ?? input.method) === "POST") {
      return Response.json({ items: [], total: 0, unfilteredTotal: 0, providers: [] });
    }
    if (route === "dashboard/finance/payments/search") {
      const body = JSON.parse(init?.body ?? await input.clone().text());
      window.ledger.requests.push(body);
      if (window.ledger.fail) return Response.json({ error: "unavailable" }, { status: 503 });
      const offset = Number(body.cursor || 0);
      const total = body.query === "missing" ? 0 : body.state || body.query ? 1 : 100000;
      const items = Array.from({ length: body.countOnly ? 0 : Math.min(total - offset, body.limit) }, (_, i) => {
        const n = i + offset;
        const status = n === 0 ? "review" : n % 6 === 2 ? "refunded" : n % 8 === 5 ? "partial" : "paid";
        const date = new Date(Date.parse("2026-12-14T20:15:00Z") - n * 930000).toISOString();
        return { orderId: (3761485153 - n).toString(16) + "-0000-4000-8000-000000000044", eventId,
          eventTitle: titles[n % titles.length], status, purchasedAt: date, updatedAt: date, ticketCount: 2,
          customerTotalBani: 10650, platformFeeBani: 500, refundedAmountBani: status === "refunded" ? 10650 : status === "paid" ? 0 : 5000,
          stripeRefundStatus: status === "paid" ? "none" : status === "review" ? "failed" : "succeeded", stripeLivemode: false,
          ...(body.state === "attention" ? { operationStatus: "requested", stripeRefundStatus: "none", refundedAmountBani: 0 } : {}) };
      });
      return Response.json({ items, total: offset ? undefined : total,
        nextCursor: offset + items.length < total ? String(offset + items.length) : undefined });
    }
    if (route?.startsWith("dashboard/finance/orders/") && route.endsWith("/refund") && (init?.method ?? input.method ?? "GET") === "GET") {
      const orderId = route.split("/")[3];
      const eligible = orderId.startsWith((3761485153 - 1).toString(16));
      return Response.json({ orderId, eventTitle: "Neon Pulse", tickets: 2, eligible, revision:"qa",
        grossBani:10650, feeBani:500, refundedBani:0, customerReturnedBani:eligible ? 0 : 10650, targetBani:0, returnedBani:0,
        refundBani:eligible ? 10150 : 10650, refundKind:eligible ? "buyer" : "standard", responsibility:"organizer",
        source:eligible ? "studio" : "stripe_dashboard", reason:eligible ? "" : "external", customerStatus:eligible ? "none" : "succeeded",
        feeStatus:eligible ? "none" : "settled", history:[] });
    }
    if (route?.startsWith("dashboard/finance/")) {
      window.ledger.actions.push(route);
      return Response.json({ error: "unexpected" }, { status: 400 });
    }
    return original(input, init);
  };
}

withBrowser(async ({ call, evaluate, until, click, capture, delay }) => {
  const language = process.env.SPOTTR_TEST_LANGUAGE || "ro";
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://127.0.0.1:8080/*", "http://localhost:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + fixture + ")(" + account + "," + JSON.stringify(language) + ")" });
  const el = id => "document.querySelector('[data-testid=" + id + "]')";
  const size = async width => {
    await call("Emulation.setDeviceMetricsOverride", { width, height: width < 800 ? 844 : 820, deviceScaleFactor: 1, mobile: width < 600 });
    await delay(500);
  };
  const id = n => (3761485153 - n).toString(16) + "-0000-4000-8000-000000000044";
  for (const [client, port] of [["next", 8085], ["expo", 8083]]) {
    if (process.argv[2] && process.argv[2] !== client) continue;
    const native = client === "expo";
    const tab = (native ? "flow" : "studio") + "-finance-refunds";
    const row = n => (native ? "flow" : "studio") + "-refund-" + id(n);
    const shot = async name => {
      await delay(550);
      await capture("payments-" + client + "-" + name);
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth+1"), name + " overflow");
    };
    try {
      await size(1320);
      await evaluate("location.href='http://127.0.0.1:" + port + "/studio?qaRole=organizer'");
      const finance = native ? "flow-tab-finance" : "studio-nav-finance";
      await delay(850);
      await until(el(finance), 145000);
      // Wait for the Studio account to finish hydrating before the first navigation.
      await until("document.body.innerText.includes('Studio QA')");
      await delay(900);
      await click(finance);
      await until(el(tab), 50000);
      await click(tab);
      await until(el(row(0)), 30000);
      await shot("desktop");
      const equalWidth = () => evaluate("Math.abs(" + el("payments-all") + ".offsetWidth - " + el("payments-attention") + ".offsetWidth) <= 1");
      assert.ok(await equalWidth(), "even segments on desktop");
      assert.ok(await evaluate(el(row(24)) + " && !" + el(row(25))));
      await click("payments-next");
      await until(el(row(25)) + " && !" + el(row(0)));
      await click("payments-prev");
      await until(el(row(0)) + " && !" + el(row(25)));
      const closeDetails = async () => {
        for (const type of ["keyDown", "keyUp"]) await call("Input.dispatchKeyEvent", { type, key:"Escape", code:"Escape", windowsVirtualKeyCode:27 });
        await until("!" + el("payment-details"));
        await delay(500);
      };
      const checkEntry = async () => {
        await click(row(1));
        await until(el("payment-details"));
        await delay(450);
        assert.ok(await evaluate("!!" + el("payment-start-refund")), "paid order must offer an explicit refund action");
        await click("payment-start-refund");
        await until(el("payment-submit-refund"));
        assert.ok(await evaluate(el("payment-submit-refund") + ".disabled || " + el("payment-submit-refund") + ".getAttribute('aria-disabled') === 'true'"), "approval needs confirmation");
        assert.deepEqual(await evaluate("window.ledger.actions"), []);
        await shot("refund-" + await evaluate("innerWidth"));
        await closeDetails();
      };
      await checkEntry();
      await click(row(2));
      await until(el("payment-details"));
      await delay(450);
      assert.equal(await evaluate("!!" + el("payment-start-refund")), false);
      await click("payment-refund-details");
      await until("document.body.innerText.includes(" + JSON.stringify(language === "ro" ? "Comision Spottr reținut" : "Spottr fee retained") + ")");
      assert.equal(await evaluate("!!" + el("payment-submit-refund")), false);
      await closeDetails();
      await click(row(0));
      await until(el("payment-details"));
      const checkStripe = el(native ? "flow-check-refund" : "payment-check");
      assert.ok(await evaluate("!!" + checkStripe));
      await shot("details");
      for (const type of ["keyDown", "keyUp"]) await call("Input.dispatchKeyEvent", { type, key:"Escape", code:"Escape", windowsVirtualKeyCode:27 });
      await until("!" + el("payment-details"));
      await delay(500);
      await click("payments-attention");
      await until("window.ledger.requests.at(-1)?.state === 'attention' && !" + el(row(1)));
      await shot("review");
      await click(row(0));
      await until(el("payment-details"));
      await until("document.body.innerText.includes(" + JSON.stringify(language === "ro" ? "Cumpărătorul a cerut" : "The buyer requested") + ")");
      assert.ok(await evaluate("!!" + el("payment-start-refund")));
      assert.equal(await evaluate("!!" + checkStripe), false, "approval does not reconcile a refund");
      await shot("date-change");
      for (const type of ["keyDown", "keyUp"]) await call("Input.dispatchKeyEvent", { type, key:"Escape", code:"Escape", windowsVirtualKeyCode:27 });
      await until("!" + el("payment-details"));
      await delay(500);
      await click("payments-all");
      await until(el(row(1)));
      const search = native ? "studio-search" : "finance-search";
      const clear = native ? "studio-clear-search" : "finance-clear";
      const field = "Array.from(document.querySelectorAll('input[data-testid=" + search + "]')).find(node => node.offsetWidth)";
      const type = async text => {
        await until(field);
        const point = await evaluate("{const r=" + field + ".getBoundingClientRect(); ({x:r.left+r.width/2,y:r.top+r.height/2})}");
        for (const type of ["mousePressed","mouseReleased"]) {
          await call("Input.dispatchMouseEvent", { type, button:"left", clickCount:1, ...point });
        }
        await until("document.activeElement === " + field);
        await call("Input.insertText", { text });
        await until("window.ledger.requests.at(-1)?.query === " + JSON.stringify(text));
        await delay(350);
      };
      await type("After");
      assert.equal(await evaluate("!!" + el(row(1))), false);
      await click(row(0));
      await until(el("payment-details"));
      for (const type of ["keyDown", "keyUp"]) await call("Input.dispatchKeyEvent", { type, key:"Escape", code:"Escape", windowsVirtualKeyCode:27 });
      await until("!" + el("payment-details"));
      await delay(350);
      assert.equal(await evaluate(field + ".value"), "After");
      await click(clear);
      await until(el(row(1)));
      await type("missing");
      await until("!" + el(row(0)));
      await shot("empty");
      await evaluate("window.ledger.fail = true");
      await click(clear);
      await until("document.body.innerText.includes(" + JSON.stringify(language === "ro" ? "Nu am putut" : "Couldn’t load") + ")");
      await shot("error");
      await evaluate("window.ledger.fail = false");
      await click("payments-attention");
      await until(el(row(0)));
      await click("payments-all");
      await until(el(row(1)));
      console.log("PASS", client, "search retained after detail, no matches, error and recovery");
      const prefix = native ? "studio" : "finance";
      await evaluate("Array.from(document.querySelectorAll('[data-testid=" + prefix + "-filters]')).find(node => node.offsetWidth).click()");
      await until(el(prefix + "-choice-state-paid"));
      await delay(350);
      await click(prefix + "-choice-state-paid");
      await until("window.ledger.requests.at(-1)?.countOnly === true && window.ledger.requests.at(-1).state === 'paid'");
      await delay(300);
      await click(native ? "studio-apply-filters" : "finance-apply");
      await until("!window.ledger.requests.at(-1)?.countOnly && window.ledger.requests.at(-1)?.state === 'paid'");
      await delay(400);
      await click(prefix + "-remove-state");
      await until(el(row(1)));
      console.log("PASS", client, "filter preview, apply and reset status");
      await size(820);
      await shot("tablet");
      if (await evaluate(el(row(1)) + "?.offsetWidth")) await checkEntry();
      await size(390);
      if (!await evaluate(el(row(0)) + "?.offsetWidth")) {
        await until(el(tab));
        await click(tab);
      }
      await until(el(row(0)));
      await shot("mobile");
      await checkEntry();
      assert.ok(await equalWidth(), "even segments on mobile");
      await click(row(0));
      await until(el("payment-details"));
      await shot("mobile-details");
      assert.deepEqual(await evaluate("window.ledger.actions"), []);
      assert.ok(await evaluate("window.ledger.requests.every(q => q.limit === 25 || q.countOnly)"));
      console.log("PASS", client, "25/100000, next/previous, detail, Esc, attention, responsive, zero refund writes");
    } catch (e) {
      await capture("payments-" + client + "-failure");
      throw e;
    }
  }
}).catch(e => { console.error(String(e).slice(0, 900)); process.exitCode = 1; });

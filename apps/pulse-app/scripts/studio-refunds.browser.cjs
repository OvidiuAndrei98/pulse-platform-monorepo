// Both Studio clients with synthetic orders. No requests to Stripe or a shared API.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const seed = require("./studio-account-fixture.cjs");
const externalId = "00000000-0000-4000-8000-000000000022";
const paidId = "00000000-0000-4000-8000-000000000033";

function fixture(mock, externalId, paidId) {
  if (!["http://127.0.0.1:8083", "http://127.0.0.1:8085"].includes(location.origin)) return;
  mock("ro");
  localStorage.setItem("i18nextLng", "ro");
  sessionStorage.stripeScenario = "active";
  const original = window.fetch;
  const time = new Date().toISOString();
  const external = {
    orderId: externalId, eventId: "00000000-0000-4000-8000-000000000011", eventTitle: "Studio QA",
    buyerEmail: "buyer@example.test", customerTotalBani: 1205, refundedAmountBani: 1205,
    platformFeeBani: 205, ticketCount: 1, stripeLivemode: false, status: "review",
    stripeRefundStatus: "succeeded", platformFeeStatus: "needs_review", operationStatus: "needs_review",
    purchasedAt: time, updatedAt: time,
  };
  const paid = { ...external, orderId: paidId, eventTitle: "Neon Pulse", refundedAmountBani: 0,
    status: "paid", stripeRefundStatus: "none", platformFeeStatus: "earned", operationStatus: undefined };
  const quote = { tickets: 1, grossBani: 1205, feeBani: 205, shortfallBani: 0, returnedBani: 0,
    revision: "qa", history: [], eligible: false };
  window.refundWrites = [];
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const route = url.pathname.split("/api/v1/dashboard/finance/")[1];
    if (!route) return original(input, init);
    const method = init?.method || input.method || "GET";
    const body = async () => JSON.parse(init?.body ?? await input.clone().text());
    if (route === "payments/search" && method === "POST") {
      const { state } = await body();
      const items = [paid, external].filter(item => state !== "attention" || item.status === "review");
      return Response.json({ items, total: items.length });
    }
    if (method === "POST") window.refundWrites.push(route);
    if (route === "refunds-attention/" + externalId + "/reconcile" && method === "POST") {
      Object.assign(external, { status: "refunded", platformFeeStatus: "earned", operationStatus: "succeeded" });
      return Response.json({ requiresAttention: false, refundStatus: "succeeded", customerTotalBani: 1205, refundedAmountBani: 1205 });
    }
    if (route === "orders/" + externalId + "/refund" && method === "GET") {
      if (window.denyDetails) return Response.json({ error: "Forbidden" }, { status: 403 });
      const settled = external.status === "refunded";
      return Response.json({ ...quote, orderId: externalId, eventTitle: external.eventTitle, refundBani: 1205,
        refundKind: "standard", customerReturnedBani: 1205, responsibility: settled ? "organizer" : "review",
        source: "stripe_dashboard", reason: "external", customerStatus: "succeeded",
        feeStatus: settled ? "settled" : "review", targetBani: settled ? 0 : undefined,
        history: settled ? ["fee · settled · 0.00 RON · 14.12.2026 10:01", "fee · review · 0.00 RON · 14.12.2026 10:00"] : [] });
    }
    if (route === "orders/" + paidId + "/refund") {
      if (method === "POST") {
        window.refundDecision = await body();
        await new Promise(resolve => { window.completeRefundRequest = resolve; });
        Object.assign(paid, { status: "processing", operationStatus: "pending", stripeRefundStatus: "pending" });
      }
      const pending = paid.status === "processing";
      return Response.json({ ...quote, orderId: paidId, eventTitle: paid.eventTitle, refundBani: 1000,
        refundKind: "buyer", customerReturnedBani: 0, responsibility: "organizer", eligible: !pending && sessionStorage.qaRole === "organizer",
        source: "studio", reason: window.refundDecision?.reason || "", customerStatus: paid.stripeRefundStatus,
        feeStatus: pending ? "waiting_customer" : "none", targetBani: 0 });
    }
    throw Error("Unexpected finance request");
  };
}

withBrowser(async ({ call, evaluate, until, click, errors, delay, capture }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + fixture + ")(" + seed + "," + JSON.stringify(externalId) + "," + JSON.stringify(paidId) + ")" });
  const el = id => "document.querySelector('[data-testid=" + id + "]')";
  const details = el("payment-details");
  const submit = el("payment-submit-refund");
  const has = text => details + "?.innerText.includes(" + JSON.stringify(text) + ")";
  const close = async () => {
    for (const type of ["keyDown", "keyUp"]) await call("Input.dispatchKeyEvent", { type, key:"Escape", code:"Escape", windowsVirtualKeyCode:27 });
    await until("!" + details);
    await delay(450);
  };
  const open = async row => {
    await click(row);
    await until(details);
    await delay(450);
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"));
  };
  for (const [client, port] of [["next", 8085], ["expo", 8083]]) {
    if (process.argv[2] && process.argv[2] !== client) continue;
    const native = client === "expo";
    const prefix = native ? "flow" : "studio";
    const paid = prefix + "-refund-" + paidId;
    const external = prefix + "-refund-" + externalId;
    const reconcile = native ? "flow-check-refund" : "payment-check";
    const load = async (role, width) => {
      await call("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      await call("Page.navigate", { url: "http://127.0.0.1:" + port + "/studio?qaRole=" + role });
      const finance = native ? "flow-tab-finance" : "studio-nav-finance";
      await until("sessionStorage.qaRole === " + JSON.stringify(role) + " && " + el(finance), 120000);
      await until("document.body.innerText.includes('Studio QA')");
      await delay(900);
      await click(finance);
      await until(el(prefix + "-finance-refunds"), 45000);
      await click(prefix + "-finance-refunds");
      await until(el(paid));
      await delay(400);
    };
    const submitBuyerRefund = async () => {
      await open(paid);
      await click("payment-start-refund");
      await until(has("Rambursare client · 10,00 RON"));
      assert.ok(await evaluate(has("Comision Spottr reținut · 2,05 RON")));
      const disabled = "(" + submit + ".disabled || " + submit + ".getAttribute('aria-disabled') === 'true')";
      const reason = details + ".querySelector('input[maxlength=\"320\"]')";
      const checkbox = details + ".querySelector('input[type=checkbox], [role=checkbox]')";
      await evaluate(reason + ".focus()");
      await call("Input.insertText", { text: "Cerere test" });
      assert.ok(await evaluate(disabled));
      await evaluate(checkbox + ".click()");
      await until("!" + disabled);
      await click("payment-submit-refund");
      await until("window.completeRefundRequest");
      await evaluate(submit + ".click()");
      assert.deepEqual(await evaluate("window.refundDecision"), { revision: "qa", confirmed: true, reason: "Cerere test", expectedRefundBani: 1000 });
    };
    try {
      await load("organizer", 1320);
      await submitBuyerRefund();
      await close();
      await open(external);
      await evaluate("window.completeRefundRequest()");
      await until(el(paid) + "?.textContent.includes('În procesare')", 5500);
      assert.ok(await evaluate(has(externalId)), "late reply must preserve the open order");
      assert.deepEqual(await evaluate("window.refundWrites"), ["orders/" + paidId + "/refund"]);
      await close();
      await open(paid);
      assert.equal(await evaluate("!!" + el("payment-start-refund")), false);
      await close();
      console.log("PASS", client, "confirmation, single submission, delayed response and refreshed status");

      await load("organizer", 1320);
      await submitBuyerRefund();
      await evaluate("window.completeRefundRequest()");
      await until("!" + details + " && " + el(paid) + "?.textContent.includes('În procesare')");
      await until("document.body.innerText.includes('Cerere înregistrată')");
      assert.deepEqual(await evaluate("window.refundWrites"), ["orders/" + paidId + "/refund"]);
      console.log("PASS", client, "request accepted, no premature success status");

      await load("admin", 1320);
      await open(paid);
      await until(has("contul de administrator poate verifica plățile pentru propriile evenimente"));
      assert.equal(await evaluate("!!" + el("payment-start-refund")), false);
      await click("payment-refund-details");
      await until(has("Restituit clientului"));
      assert.equal(await evaluate("!!" + submit), false);
      assert.deepEqual(await evaluate("window.refundWrites"), []);
      await close();
      console.log("PASS", client, "admin can inspect but cannot issue a Studio refund");

      await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:1, mobile:true });
      await delay(550);
      if (!await evaluate(el(external) + "?.offsetWidth")) await click(prefix + "-finance-refunds");
      await click("payments-attention");
      await until("!" + el(paid) + " && " + el(external));
      await open(external);
      await click("payment-refund-details");
      await until(has("Restituit clientului · 12,05 RON"));
      assert.doesNotMatch(await evaluate(details + ".innerText"), /par(t|ț)ial/i);
      assert.equal(await evaluate("!!" + submit), false);
      await evaluate("window.denyDetails = true");
      await click("payment-refund-details");
      await until(has("nu are permisiunea"));
      assert.equal(await evaluate(has("Restituit clientului")), false);
      await evaluate("window.denyDetails = false");
      await click(reconcile);
      await until("!" + details + " && !" + el(external));
      await delay(550);
      await click("payments-all");
      await until(el(external));
      await open(external);
      await click("payment-refund-details");
      await until(has("Comision Spottr reținut · 2,05 RON"));
      assert.ok(await evaluate(has("Soldul organizatorului după rambursare · -2,05 RON")));
      assert.doesNotMatch(await evaluate(details + ".innerText"), /în verificare|par(t|ț)ial|comision restituit organizatorului/i);
      assert.ok(await evaluate(has("Comision păstrat de Spottr")));
      assert.equal(await evaluate("!!" + el(reconcile) + " || !!" + submit), false);
      assert.deepEqual(await evaluate("window.refundWrites"), ["refunds-attention/" + externalId + "/reconcile"]);
      await evaluate(el("payment-refund-details") + ".scrollIntoView({block:'start'})");
      await delay(350);
      await capture("payments-" + client + "-external-verified");
      console.log("PASS", client, "external refund, denied details, reconciliation and retained fee");
    } catch (error) {
      await capture("payments-" + client + "-action-failure");
      throw error;
    }
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

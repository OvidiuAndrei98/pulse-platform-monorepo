// Local Next Studio with a synthetic order and no external payment calls.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const seed = require("./studio-account-fixture.cjs");
const orderId = "00000000-0000-4000-8000-000000000022";

function fixture(mock, id) {
  if (location.origin !== "http://127.0.0.1:8085") return;
  mock("ro");
  localStorage.setItem("i18nextLng", "ro");
  const original = window.fetch;
  const time = new Date().toISOString();
  const item = {
    orderId: id, eventId: "00000000-0000-4000-8000-000000000011", eventTitle: "Studio QA",
    buyerEmail: "buyer@example.test", customerTotalBani: 1205, refundedAmountBani: 1205,
    remainingAmountBani: 0, platformFeeBani: 205, ticketCount: 1, stripeLivemode: false,
    stripeRefundStatus: "succeeded", platformFeeStatus: "needs_review", operationStatus: "needs_review",
    purchasedAt: time, updatedAt: time,
  };
  window.refundWrites = [];
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const route = url.pathname.split("/api/v1/dashboard/finance/")[1];
    if (!route) return original(input, init);
    const method = init?.method || input.method || "GET";
    if (method === "POST") window.refundWrites.push(route);
    if (route === "refunds-attention") return Response.json([item]);
    if (route === "refunds-attention/" + id + "/reconcile") {
      return Response.json({ requiresAttention: true, refundStatus: "succeeded", customerTotalBani: 1205, refundedAmountBani: 1205 });
    }
    if (route === "orders/" + id + "/refund" && method === "GET") {
      if (window.denyDetails) return Response.json({ error: "Forbidden" }, { status: 403 });
      return Response.json({
        orderId: id, eventTitle: item.eventTitle, tickets: 1, eligible: false, grossBani: 1205,
        feeBani: 205, customerReturnedBani: 1205, shortfallBani: 0, responsibility: "review",
        source: "stripe_dashboard", reason: "", customerStatus: "succeeded", feeStatus: "review", history: [],
      });
    }
    throw Error("Unexpected finance request");
  };
}

withBrowser(async ({ call, evaluate, until, click, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + fixture + ")(" + seed + "," + JSON.stringify(orderId) + ")" });
  const row = "studio-refund-" + orderId;
  const press = text => evaluate("[...document.querySelectorAll('button')].find(el => el.innerText.trim() === " + JSON.stringify(text) + ").click()");
  for (const width of [1440, 390]) {
    await call("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await call("Page.navigate", { url: "http://127.0.0.1:8085/studio/finance?qaRole=admin&view=refunds" });
    await until(`document.querySelector('[data-testid="${row}"]')`, 90000);
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('[data-testid="${row}"]')).display`), "flex");
    await click(row);
    await until("document.body.innerText.includes('Decontul comisionului')");
    await press("Detalii rambursare");
    await until("document.body.innerText.includes('Restituit clientului')");
    assert.equal(await evaluate("document.querySelectorAll('article input').length"), 0);
    await press("Verifica in Stripe");
    await until("document.body.innerText.split('Decontul comisionului').length >= 3");
    assert.doesNotMatch(await evaluate("document.body.innerText"), /par(t|ț)ial/i);
    await evaluate("window.denyDetails = true");
    await press("Detalii rambursare");
    await until("document.body.innerText.includes('nu are permisiunea')");
    assert.equal(await evaluate("document.body.innerText.includes('Restituit clientului')"), false);
    assert.deepEqual(await evaluate("window.refundWrites"), ["refunds-attention/" + orderId + "/reconcile"]);
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth + 1"));
    console.log("PASS Studio refund review", width);
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

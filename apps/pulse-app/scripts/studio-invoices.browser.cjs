// Same organizer and invoice history in both local clients. No provider requests.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const mock = require("./studio-account-fixture.cjs");

function fixture(seed) {
  seed();
  sessionStorage.stripeScenario = "active";
  const fetchFixture = window.fetch;
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.pathname.endsWith("/dashboard/invoicing/settings")) return Response.json({ connected: false });
    const response = await fetchFixture(input, init);
    if (!url.pathname.endsWith("/dashboard/finance/documents/search") || !response.ok) return response;
    if (window.holdDocuments) await new Promise(resolve => { window.releaseDocuments = resolve; });
    const page = await response.json();
    for (const item of page.items) {
      if (item.collection === "buyer") {
        item.orderId = "00000000-0000-4000-8000-000000000022";
        item.eventTitle = "Studio QA";
      } else item.documentUrl = "https://invoice.invalid/sample";
    }
    return Response.json(page);
  };
}

withBrowser(async ({ call, evaluate, until, click, capture, delay, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://127.0.0.1:8080/*", "http://localhost:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + fixture + ")(" + mock + ")" });
  const el = id => "document.querySelector('[data-testid=" + id + "]')";
  const viewport = async (width, height) => {
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await delay(500);
  };
  for (const native of [true, false]) {
    const name = native ? "expo" : "next";
    if (process.argv[2] && name !== process.argv[2]) continue;
    const studio = "http://127.0.0.1:" + (native ? "8083" : "8085") + "/studio/";
    await viewport(390, 844);
    await call("Page.navigate", { url: studio + "finance?qaRole=organizer" });
    const prefix = native ? "flow-finance-" : "studio-finance-";
    const list = native ? "flow-documents" : "finance-documents";
    const row = native ? "flow-document-" : "finance-document-";
    const search = native ? "flow-finance-search" : "finance-documents-all";
    const checkSettingsRow = async id => {
      const layout = await evaluate(`(() => {
        const row = ${el(id)};
        const tile = row.querySelector("svg").parentElement;
        const panel = ${native ? "row.parentElement.parentElement" : "row.parentElement"};
        const style = getComputedStyle(panel);
        return [tile.offsetWidth, style.borderRadius, style.backgroundColor, row.scrollWidth <= row.clientWidth + 1];
      })()`);
      assert.deepEqual(layout, [28, "26px", "rgb(28, 28, 30)", true], name + " " + id);
    };
    await until(el(prefix + "buyer"), 60000);
    await checkSettingsRow(prefix + "buyer");
    if (native) {
      const shown = id => "[...document.querySelectorAll('[data-testid=" + id + "]')].find(n => n.offsetWidth)";
      const back = async () => {
        await evaluate(shown("flow-back") + ".click()");
        await delay(430);
      };
      const preview = "flow-preview-00000000-0000-4000-8000-000000000010";
      await until(shown(preview));
      for (const target of ["refunds", "revenue", "stripe"]) {
        await click(prefix + target);
        await until("!(" + shown(prefix + "buyer") + ")");
        await until(shown("flow-back"));
        await evaluate("window.releaseDocuments = null; window.holdDocuments = true");
        await back();
        await until(shown(prefix + "buyer"));
        await until("!!window.releaseDocuments");
        assert.ok(await evaluate("!!(" + shown(preview) + ")"));
        assert.equal(await evaluate(shown("flow-finance") + ".querySelectorAll('[role=progressbar]').length"), 0,
          "Cached recent documents must stay visible during refresh after " + target);
        await evaluate("window.holdDocuments = false; window.releaseDocuments()");
        await delay(300);
      }
      await click(search);
      for (const kind of ["commission", "buyer", "promotion"]) {
        await until(shown("flow-documents-" + kind));
        await evaluate(shown("flow-documents-" + kind) + ".click()");
        await until("!(" + shown("flow-documents-" + kind) + ")");
        await back();
        await until(shown("flow-documents-" + kind));
      }
      await back();
      await until(shown(prefix + "buyer"));
      console.log("PASS", name, "finance children, all three document collections, quiet preview refresh");
      if (process.argv.includes("--navigation")) continue;
    }
    for (const [width, height] of [[390,844], [1024,832], [1440,952]]) {
      await viewport(width, height);
      for (const key of width >= 760 ? ["revenue","invoices","refunds","stripe"] : ["buyer","commission","promotion","refunds","invoicing","purchases","revenue","stripe"]) {
        const element = el(prefix + key);
        assert.ok(await evaluate(`{const n=${element},r=n.getBoundingClientRect(); r.left >= 0 && r.width>0 && r.right<=innerWidth+1 && n.scrollWidth<=n.clientWidth+1;}`), name + " " + key + " " + width);
      }
      await capture("studio-invoices-" + name + "-" + width);
    }
    await viewport(390, 844);
    const close = async (detail = false) => {
      if (native) await evaluate(el(detail ? "flow-document-detail" : list) + ".querySelector('[data-testid=flow-back]').click()");
      else if (detail) await evaluate("window.history.back()");
      else await click("studio-account-return");
      if (detail) await until(native ? el("flow-documents-list") + "?.offsetWidth > 0" : "!" + el("finance-document-detail"));
      else await until("!" + el(list));
      await delay(320);
    };
    for (const [index, kind] of ["buyer", "commission", "promotion", undefined].entries()) {
      await click(kind ? prefix + kind : search);
      const expected = row + "00000000-0000-4000-8000-00000000001" + (kind ? index : 0);
      await until(el(expected));
      await delay(400);
      const query = await evaluate("window.lastDocumentQuery");
      assert.equal(query.collection, kind);
      assert.ok(!query.from && !query.until && !query.state, "Default view includes older invoices");
      assert.equal(await evaluate(`document.querySelectorAll('[data-testid^=${row}]').length`), kind ? 1 : 3);
      assert.ok(await evaluate(el(expected) + ".innerText.includes('QA 100" + (kind ? index : 0) + "')"));
      await checkSettingsRow(expected);
      await capture("studio-invoices-" + name + "-" + (kind || "all"));
      await click(expected);
      const detail = native ? "flow-document-detail" : "finance-document-detail";
      await until(el(detail) + "?.innerText.includes('Invoice QA 100" + (kind ? index : 0) + "')");
      await delay(350);
      assert.ok(await evaluate("!" + el(detail) + ".closest('dialog')"), "Document opens as a page");
      const text = await evaluate(el(detail) + ".innerText");
      assert.doesNotMatch(text, /Refund details|Download unavailable/i);
      assert.equal(text.includes("Open document"), kind === "commission" || kind === "promotion");
      if (!native && kind === "commission") assert.equal(await evaluate(el(detail) + ".querySelector('a').href"), "https://invoice.invalid/sample");
      await close(true);
      await until(el(expected) + "?.offsetWidth > 0");
      console.log("PASS", name, kind || "all", "list, detail, return");
      await close();
    }
    await viewport(390, 844);
    for (const section of ["purchases", "invoicing"]) {
      await click(prefix + section);
      const id = (native ? "flow-" : "studio-") + section;
      await until(el(id) + "?.offsetWidth > 0", 25000);
      if (native) await evaluate(el(id) + ".querySelector('[data-testid=flow-back]').click()");
      else await click("studio-account-return");
      await until(el(prefix + "buyer") + "?.offsetWidth > 0");
      await delay(300);
      console.log("PASS", name, section, "returns to Finance");
    }
    await evaluate("window.documentFailure = true");
    await click(prefix + "buyer");
    await until(el(list) + "?.innerText.includes('Unable to load documents')");
    assert.ok(!await evaluate(el(list) + ".innerText.includes('No documents yet')"));
    console.log("PASS", name, "request failure is not an empty list");
    for (const [width, height] of [[390,844], [768,1024], [1440,900]]) {
      await viewport(width,height);
      await call("Page.navigate", { url: studio + "invoicing?qaRole=organizer" });
      const history = native ? "flow-billing-history" : "finance-documents-buyer";
      await until(el(history) + "?.offsetWidth > 0", 40000);
      await delay(450);
      if (width === 390) {
        await checkSettingsRow(history);
        await capture("studio-invoicing-" + name + "-390");
        for (const provider of ["oblio", "smartbill"]) {
          const choice = (native ? "flow-billing-" : "billing-") + provider;
          const options = el(native ? "flow-billing-options" : "billing-options");
          await click(choice);
          await until(options + "?.offsetWidth > 0", 12000);
          await delay(350);
          assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth+1"));
          await capture("studio-invoicing-" + name + "-" + provider);
          if (native) await evaluate(el("flow-invoicing") + ".querySelector('[data-testid=flow-back]').click()");
          else await click("billing-back");
          await until(el(history) + "?.offsetWidth > 0");
        }
      }
      assert.doesNotMatch(await evaluate("document.body.innerText"), /View buyer invoices/i);
      await click(history);
      const buyer = row + "00000000-0000-4000-8000-000000000010";
      await until(el(buyer) + "?.offsetWidth > 0");
      await delay(500);
      assert.equal(await evaluate("window.lastDocumentQuery.collection"), "buyer");
      assert.equal(await evaluate("!!" + el(list) + ".closest('dialog')"), false);
      if (!native && width === 390) assert.equal(await evaluate(el("studio-account-return") + ".innerText"), "Finance");
      if (!native || width >= 760) {
        assert.equal(await evaluate("location.pathname + location.search"), "/studio/finance?view=invoices&collection=buyer");
        if (width === 768) {
          await viewport(390,844);
          await until(el(buyer) + "?.offsetWidth > 0");
        }
        await evaluate("window.lastDocumentQuery = undefined");
        await call("Page.reload");
        await until("window.lastDocumentQuery?.collection==='buyer' && " + el(buyer) + "?.offsetWidth > 0", 35000);
        if (width === 768) {
          await viewport(width,height);
          await until(el(prefix + "buyer") + "?.offsetWidth > 0 && " + el(buyer) + "?.offsetWidth > 0");
        }
        await delay(450);
      }
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth+1"));
      await capture("studio-invoices-" + name + "-buyer-" + width);
      await click(buyer);
      const panel = el(native ? width >= 760 ? "dashboard-side-panel" : "flow-document-detail" : "finance-document-detail");
      await until(panel + "?.innerText.includes('QA 1000')");
      await delay(500);
      assert.match(await evaluate(panel + ".innerText"), /10 RON/);
      assert.equal(await evaluate("!!" + el("payment-refund-details")), false);
      await capture("studio-invoices-" + name + "-details-" + width);
      console.log("PASS", name, width, "invoicing shortcut, buyer collection and read-only details");
    }
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

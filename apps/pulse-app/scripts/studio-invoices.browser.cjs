// Same organizer and invoice history in both local clients. No provider requests.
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
  for (const native of [true, false]) {
    const name = native ? "expo" : "next";
    await viewport(390, 844);
    await call("Page.navigate", { url: (native ? "http://127.0.0.1:8083/studio" : "http://127.0.0.1:8085/studio") + "?qaRole=organizer" });
    await until(el(native ? "flow-home-empty" : "studio-empty"), 35000);
    await click(native ? "flow-tab-studio" : "studio-studio");
    await click(native ? "flow-hub-finance" : "studio-account-finance");
    const prefix = native ? "flow-finance-" : "studio-finance-";
    const list = native ? "flow-documents" : "finance-documents";
    const row = native ? "flow-document-" : "finance-document-";
    const search = native ? "flow-finance-search" : "finance-documents-all";
    await until(el(prefix + "buyer"), 25000);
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
      if (native) await evaluate(el(list) + ".querySelector('[data-testid=flow-back]').click()");
      else {
        await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      }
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
      await capture("studio-invoices-" + name + "-" + (kind || "all"));
      await click(expected);
      const detail = native ? list : "finance-document-detail";
      await until(el(detail) + "?.innerText.includes('Invoice QA 100" + (kind ? index : 0) + "')");
      await delay(350);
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
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

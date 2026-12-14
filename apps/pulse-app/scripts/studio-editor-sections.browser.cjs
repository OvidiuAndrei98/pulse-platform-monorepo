// Run against Next on 8085 and Expo Web on 8083. All account and event data are fixtures.
const { readFileSync } = require("node:fs");
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

async function checkEditor(client, port) {
  await withBrowser(async ({ call, evaluate, until, capture, delay, click, errors, onCDPEvent }) => {
    await call("Network.enable");
    await call("Network.setBlockedURLs", { urls: ["http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
    const poster = readFileSync(require.resolve("../public/party-event.webp"), "base64");
    onCDPEvent(({method, params}) => {
      if (method !== "Fetch.requestPaused") return;
      const {request, requestId} = params;
      if (request.url === "https://images.example.test/party-event.webp") {
        return call("Fetch.fulfillRequest", { requestId, responseCode: 200, body: poster,
          responseHeaders: [{name:"Content-Type", value:"image/webp"}, {name:"Access-Control-Allow-Origin", value:"*"}] });
      }
      return call("Fetch.failRequest", {requestId, errorReason:"BlockedByClient"});
    });
    await call("Fetch.enable", {patterns:[{urlPattern:"https://*"}]});
    await call("Page.addScriptToEvaluateOnNewDocument", { source: `
      localStorage.setItem("pulse_token", "studio-browser-test");
      localStorage.setItem("i18nextLng", "ro");
      (${install.toString()})({count: 1, capacity: 50, ticketSales: true, poster: "https://images.example.test/party-event.webp", language: "ro"});
    ` });
    const el = id => 'document.querySelector("[data-testid=' + id + ']")';
    const size = (width, height) => call("Emulation.setDeviceMetricsOverride",
      { width, height, mobile: false, deviceScaleFactor: 1 });
    async function checkGrid() {
      await until(el("studio-desktop-sections"));
      const bounds = await evaluate(`Array.from(${el("studio-desktop-sections")}.children, item => {
        const {x, y, right} = item.getBoundingClientRect();
        return {x, y, right, overflow: item.scrollWidth > item.clientWidth + 1 || right > innerWidth};
      })`);
      assert.equal(bounds.length, 4);
      assert.ok(bounds.every(rect => !rect.overflow));
      assert.equal(bounds[0].y, bounds[1].y);
      assert.ok(bounds[0].right < bounds[1].x);
      assert.equal(bounds[0].x, bounds[2].x);
      assert.ok(bounds[0].y < bounds[2].y);
    }
    const native = client === "expo";
    const path = native ? "/studio" : "/studio/editor?eventId=00000000-0000-4000-8000-000000000010&from=event";
    const menu = native ? "flow-edit-0" : "studio-edit-details";
    await size(1440, 900);
    await evaluate("location.href=" + JSON.stringify("http://127.0.0.1:" + port + path));
    await delay(800);
    if (native) {
      await until(el("flow-featured"), 100000);
      await delay(500);
      await click("flow-featured");
      const edit = `Array.from(document.querySelectorAll('[role=button]')).find(b => b.innerText === 'Editează evenimentul')`;
      await until(edit);
      await evaluate("(" + edit + ").click()");
    }
    await until(el(menu), 70000);
    await delay(500);
    await capture("editor-" + client + "-menu");
    await checkGrid();
    await size(820, 1080);
    await delay(550);
    await capture("editor-" + client + "-menu-tablet");
    await checkGrid();
    await size(1024, 768);
    await delay(500);
    await capture("editor-" + client + "-menu-landscape");
    await checkGrid();
    await size(390, 844);
    await delay(650);
    await capture("editor-" + client + "-menu-phone");
    assert.equal(await evaluate("!!" + el("studio-desktop-sections")), false);
    assert.ok(await evaluate("!!" + el(menu)));
    await size(1440, 900);
    await delay(400);
    await click(menu);
    await until(el(native ? "flow-edit-link-details" : "studio-editor-details"));
    await delay(450);
    await capture("editor-" + client + "-details");
    await size(820, 1080);
    await delay(550);
    await capture("editor-" + client + "-details-tablet");
    await size(1440, 900);
    await delay(400);
    for (const key of ["details", "date", "lineup", "tickets"]) {
      const row = native ? "flow-edit-link-" + (key === "tickets" ? "ticketsAccess" : key) : "studio-edit-" + key;
      if (key !== "details") await click(row);
      await delay(350);
      const style = await evaluate(`(() => {
        const button = ${el(row)};
        const svg = button.querySelector("svg");
        return { current: button.getAttribute("aria-current") || button.getAttribute("aria-pressed") || button.getAttribute("aria-selected"),
          width: svg.getBoundingClientRect().width, background: getComputedStyle(svg).backgroundColor };
      })()`);
      console.log(client, key, style);
      assert.ok(style.current === "page" || style.current === "true");
      assert.equal(style.background, "rgba(0, 0, 0, 0)", "Selected icon must remain transparent");
      assert.ok(style.width >= 18);
    }
    await click(native ? "flow-edit-link-details" : "studio-edit-details");
    await delay(550);
    const title = native ? el("flow-input-name") : 'document.querySelector("input[name=title]")';
    await until(title);
    await evaluate(`{const field = ${title}; field.focus(); field.select();}`);
    await call("Input.insertText", {text: "After Dark QA"});
    await delay(500);
    const advance = native ? "flow-advance" : "studio-editor-next";
    const target = await evaluate(`Array.from(document.querySelectorAll('[data-testid="${advance}"]'))
      .map(button => {
        const {x, y, width, height} = button.getBoundingClientRect();
        const point = {x:x+width/2, y:y+height/2};
        return button.contains(document.elementFromPoint(point.x,point.y)) ? point : undefined;
      }).find(Boolean)`);
    assert.ok(target, "Expected a visible action button");
    await call("Input.dispatchMouseEvent", { type:"mousePressed", ...target, button:"left", clickCount:1 });
    await call("Input.dispatchMouseEvent", { type:"mouseReleased", ...target, button:"left", clickCount:1 });
    await delay(650);
    await capture("editor-" + client + "-review");
    assert.ok(await evaluate(`Array.from(document.querySelectorAll('[data-testid="${menu}"]')).some(item =>
      item.getBoundingClientRect().width > 0 && item.innerText.includes("After Dark QA"))`), "Expected changed title in review");
    const save = native ? "flow-advance" : "studio-editor-save";
    assert.ok(await evaluate(`Array.from(document.querySelectorAll('[data-testid="${save}"]')).some(item =>
      item.getBoundingClientRect().width > 0 && item.innerText.includes("Salvează modificările"))`));
    assert.deepEqual(await evaluate('window.writes.filter(path => path.includes("/dashboard/events"))'), []);
    console.log(client, "desktop, portrait/landscape tablet, phone and review OK");
    assert.deepEqual(errors, []);
  });
}

async function run() {
  if (!process.argv[2] || process.argv[2] === "next") await checkEditor("next", 8085);
  if (!process.argv[2] || process.argv[2] === "expo") await checkEditor("expo", 8083);
}

run().catch(error => { console.error(error); process.exitCode = 1; });

// Run against Next on 8085 and Expo Web on 8083. All account and event data are fixtures.
const { readFileSync } = require("node:fs");
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const account = require("./studio-account-fixture.cjs");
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
      (${account.toString()})("ro");
      localStorage.setItem("i18nextLng", "ro");
      (${install.toString()})({count: 1, capacity: 50, ticketSales: true, poster: "https://images.example.test/party-event.webp", language: "ro"});
      const fixtureFetch = window.fetch;
      window.updates = [];
      const scheduled = new URLSearchParams(location.search).has("scheduled");
      window.fetch = async (input, options = {}) => {
        const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
        if (path.includes("/dashboard/events/") && options.method === "POST") {
          window.updates.push(JSON.parse(options.body));
        }
        const response = await fixtureFetch(input, options);
        if (!scheduled || !path.includes("/api/v1/dashboard/events")) return response;
        const at = day => new Date(Date.UTC(new Date().getUTCFullYear()+1, 2, day, 16, 0)).toISOString();
        const decorate = event => ({...event, status: "scheduled", startTime: at(17), endTime: at(20), publishAt: at(23),
          ticketTypes:event.ticketTypes.map(type => ({...type, startSales:at(12), endSales:at(17)}))});
        if (path.endsWith("/dashboard/events")) return Response.json((await response.json()).map(decorate));
        if (path.endsWith("/dashboard/events/00000000-0000-4000-8000-000000000010")) return Response.json(decorate(await response.json()));
        return response;
      };
    ` });
    const el = id => 'document.querySelector("[data-testid=' + id + ']")';
    const size = (width, height) => call("Emulation.setDeviceMetricsOverride",
      { width, height, mobile: false, deviceScaleFactor: 1 });
    const native = client === "expo";
    const id = "00000000-0000-4000-8000-000000000010";
    const title = native ? el("flow-input-name") : 'document.querySelector("input[name=title]")';
    const advance = native ? "flow-advance" : "studio-editor-next";
    const step = index => el(native ? "flow-step-" + index : "studio-step-" + ["details", "date", "tickets", "review"][index]);
    const lineup = native ? "flow-lineup" : "studio-open-lineup";
    await size(1440, 960);
    const url = "http://127.0.0.1:" + port + "/studio/event?eventId=" + id + "&section=summary&qaRole=organizer&qaLang=ro";
    await call("Page.navigate", { url });
    await until(el("studio-mEdit"), 70000);
    await click("studio-mEdit");
    await until(title, 40000);
    assert.equal(await evaluate(title + ".value"), "After Dark");
    assert.equal(await evaluate("!!" + el(native ? "flow-save-draft" : "studio-save-draft")), false);

    for (const [width, height] of [[1440,960], [1024,768], [820,1080], [390,844]]) {
      await size(width, height);
      await delay(700);
      assert.ok(await evaluate("document.body.scrollWidth <= innerWidth"), client + " overflow at " + width);
      assert.ok(await evaluate(el(lineup) + ".offsetWidth > 0"));
      if (width >= 1024) {
        const positions = await evaluate(`[${[0,1,2,3].map(step).join(",")}].map(node => {
          const {x,y,right} = node.getBoundingClientRect();
          return {x,y,right};
        })`);
        const fieldX = await evaluate(title + ".getBoundingClientRect().x");
        assert.ok(positions.every((p, i) => p.right <= fieldX && p.x === positions[0].x && (!i || p.y > positions[i-1].y)));
      }
      await capture("editor-" + client + "-" + width);
    }

    await size(1440,960);
    await delay(550);
    await click(lineup);
    await delay(600);
    assert.equal(await evaluate("!!" + title + "?.offsetWidth"), false);
    await click(advance);
    await delay(600);
    assert.ok(await evaluate(title + ".offsetWidth > 0"));
    await evaluate(`{const field = ${title}; field.focus(); field.select();}`);
    await call("Input.insertText", {text: "After Dark QA"});
    await until(el(native ? "flow-check-changes" : "studio-check-changes"));
    for (let index = 1; index < 4; index++) {
      await click(advance);
      await delay(500);
      assert.ok(await evaluate(`document.body.innerText.includes("Pasul ${index+1} din 4")`),
        client + " expected step " + (index+1) + " " + await evaluate("document.body.innerText.slice(-230)"));
    }
    await capture("editor-" + client + "-review");
    const save = native ? "flow-advance" : "studio-editor-save";
    assert.ok(await evaluate(el(save) + ".innerText.includes('Salvează modificările')"));
    assert.ok(await evaluate("document.body.innerText.includes('After Dark QA')"));
    assert.deepEqual(await evaluate('window.writes.filter(path => path.includes("/dashboard/events"))'), []);
    await click(save);
    await until("window.updates.length > 0");
    await delay(300);
    assert.deepEqual(await evaluate('window.writes.filter(path => path.includes("/dashboard/events"))'), ["/dashboard/events/" + id]);
    const [update] = await evaluate("window.updates");
    assert.equal(update.title, "After Dark QA");
    assert.equal(update.status, "published");
    assert.equal(update.ticketTypes[0].id, id.slice(0,-2) + "70");
    // A rescheduled event must let the organizer fix the publication time without changing status.
    await until(el("studio-mEdit") + "?.offsetWidth > 0");
    await size(390,844);
    await call("Page.navigate", { url: url + "&scheduled=1" });
    await until(el("studio-mEdit"));
    await click("studio-mEdit");
    await until(title);
    await evaluate(`{const field = ${title}; field.focus(); field.select();}`);
    await call("Input.insertText", {text: "Later edition"});
    await click(native ? "flow-check-changes" : "studio-check-changes");
    await until("document.body.innerText.includes('Data publicării')");
    if (native) await click(save);
    await until("document.body.innerText.includes('înainte de încheierea evenimentului')");
    assert.deepEqual(await evaluate("window.updates"), []);
    const trigger = native ? el("flow-publishAt") + ".querySelector('[role=button]')" :
      el("studio-when-publishAt") + ".querySelector('button')";
    await evaluate(trigger + ".click()");
    const day = native ? 'document.querySelector("[aria-label=\'10\'][role=button]")' :
      'Array.from(document.querySelectorAll("[data-day]")).find(button => button.innerText === "10")';
    await until(day);
    await evaluate(day + ".click()");
    if (native) await click("editor-date-done");
    await delay(450);
    await click(save);
    await until("window.updates.length > 0");
    const [corrected] = await evaluate("window.updates");
    assert.equal(corrected.status, "scheduled");
    assert.equal(new Date(corrected.publishAt).getUTCDate(), 10);
    console.log(client, "editor layout, lineup, navigation, review, update and schedule correction OK");
    assert.deepEqual(errors, []);
  });
}

async function run() {
  if (!process.argv[2] || process.argv[2] === "next") await checkEditor("next", 8085);
  if (!process.argv[2] || process.argv[2] === "expo") await checkEditor("expo", 8083);
}

run().catch(error => { console.error(error); process.exitCode = 1; });

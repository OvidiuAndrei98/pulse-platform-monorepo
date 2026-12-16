// Exercise the same organizer on local Expo Web (8083) and Next (8085).
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

withBrowser(async ({ call, evaluate, until, delay, capture, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source:
    "localStorage.setItem('pulse_token','studio-browser-test'); localStorage.setItem('i18nextLng','ro'); (" +
    install.toString() + ")({count:2,capacity:50,language:'ro'})" });
  const el = id => `[...document.querySelectorAll('[data-testid="${id}"]')].find(n => n.offsetWidth)`;
  const size = (width, height) => call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 760 });
  for (const expo of [true, false]) {
    const client = expo ? "expo" : "next";
    const prefix = expo ? "flow-profile-" : "studio-profile-";
    const hub = expo ? "flow-hub-" : "studio-account-";
    const logout = expo ? "flow-profile-signout" : "studio-signout";
    await size(390, 844);
    await call("Page.navigate", { url: expo ? "http://127.0.0.1:8083/dashboard/flow" : "http://127.0.0.1:8085/studio/account" });
    if (expo) {
      await until(el("flow-tab-studio"), 45000);
      await evaluate(el("flow-tab-studio") + ".click()");
    }
    await until(el(prefix + "edit"), 45000);
    for (const [width, height] of [[390,844],[320,568],[1024,768],[390,844]]) {
      await size(width, height);
      await delay(500);
      const phone = width < 760;
      const team = el(prefix + "team");
      assert.equal(await evaluate("!!" + team), phone);
      for (const key of ["edit", "company", "agreement", "language", "devices", "actions", "close"]) {
        assert.ok(await evaluate("!!" + el(prefix + key)), client + " " + key);
      }
      if (phone) {
        const heading = expo ? '[data-testid=flow-profile] [role=heading]' : '[data-testid=studio-account] h1';
        assert.equal(await evaluate(`getComputedStyle(document.querySelector('${heading}')).fontSize`), "32px");
        for (const key of ["promotions", "finance", "invoicing", "purchases"]) await until(el(hub + key));
        await until(el(prefix + "documents"));
        const layout = await evaluate(`(() => {
          const item = ${team};
          const tile = item.querySelector("svg").parentElement;
          return [item.offsetHeight, tile.offsetWidth, document.documentElement.scrollWidth];
        })()`);
        assert.deepEqual(layout, [50, 28, width]);
      }
      await capture("studio-profile-" + client + "-" + width);
    }
    const promotions = hub + "promotions";
    await evaluate(el(promotions) + ".click()");
    const campaign = el(expo ? "flow-adv-campaign" : "studio-campaign");
    const back = el(expo ? "flow-back" : "studio-promotion-back");
    await until(campaign, 30000);
    await until(back);
    for (const [width, height] of [[390,844],[320,568]]) {
      await size(width, height);
      await delay(450);
      const layout = await evaluate(`(() => {
        const row = ${campaign};
        const tile = row.querySelector("svg").parentElement;
        const panel = ${expo ? "row.parentElement.parentElement" : "row.parentElement"};
        const rect = ${back}.getBoundingClientRect();
        return [tile.offsetWidth, getComputedStyle(panel).borderRadius, row.scrollWidth <= row.clientWidth + 1,
          rect.width, rect.height, document.documentElement.scrollWidth];
      })()`);
      assert.deepEqual(layout, [28,"26px",true,44,44,width], client + " promotions " + width);
      await capture("studio-promotions-" + client + "-" + width);
    }
    await evaluate(back + ".click()");
    await until(el(promotions), 15000);
    await size(390,844);
    await delay(450);
    assert.ok(!await evaluate("!!" + campaign));
    console.log(client, "Settings → Promotions → Back, 390/320");
    await evaluate(el(logout) + ".scrollIntoView({block:'center'})");
    await delay(450);
    await capture("studio-profile-" + client + "-bottom");
    await evaluate(el(logout) + ".click()");
    await until(el(logout + "-confirm"));
    console.log(client, "phone profile options, tablet, sign-out confirmation");
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(String(error.stack ?? error).slice(0, 1100)); process.exitCode = 1; });

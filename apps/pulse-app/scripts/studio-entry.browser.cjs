// Exercise both local clients with the same isolated role fixtures, without any real credentials.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");

const mock = require("./studio-account-fixture.cjs");

withBrowser(async ({ call, evaluate, until, click, input, capture, delay, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://127.0.0.1:8080/*", "http://localhost:8080/*"] });
  function fixture(seed) {
    seed();
    const request = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (sessionStorage.qaRole === "admin" && url.pathname === "/api/v1/admin/access") {
        return Promise.resolve(Response.json({
          state: "verified", environment: "test", stagingSession: true, permissions: [],
          expires: new Date(Date.now() + 600000).toISOString(),
        }));
      }
      return request(input, init);
    };
  }
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + fixture + ")(" + mock + ")" });
  const test = name => "document.querySelector('[data-testid=" + name + "]')";
  for (const [client, port] of [["next", 8085], ["expo", 8083]]) {
    const open = async (path, role) => {
      const url = new URL(path, "http://127.0.0.1:" + port);
      url.searchParams.set("qaRole", role);
      await call("Page.navigate", { url: url.href });
      await until("location.href === " + JSON.stringify(url.href) + " || sessionStorage.qaRole === " + JSON.stringify(role));
    };
    const studio = client === "expo" ? test("flow-home-empty") : test("studio-empty");
    const signOut = client === "expo" ? "flow-profile-signout" : "studio-signout";
    const cancelSignOut = async () => {
      await click(signOut);
      await until(test(signOut + "-confirm") + "?.disabled === false");
      await delay(450);
      const dialog = client === "expo" ? test("app-modal-sheet") : "document.querySelector('dialog[open]')";
      await evaluate(dialog + ".querySelector('[aria-label=Close]').click()");
      await until("!" + test(signOut + "-confirm"));
      await until(test(signOut));
    };
    const checkSettings = async () => {
      const prefix = client === "expo" ? "flow-profile-" : "studio-profile-";
      for (const [width, height] of [[1194, 834], [320, 568], [390, 844]]) {
        await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
        await delay(350);
        assert.equal(await evaluate(test(prefix + "close") + ".textContent.trim()"), "Back to SPOTTR");
        assert.equal(await evaluate(test(signOut) + ".textContent.trim()"), "Log out");
        if (width < 760) {
          await until(test(client === "expo" ? "flow-hub-invoicing" : "studio-account-invoicing"));
          await until(test(client === "expo" ? "flow-tab-events" : "studio-events"));
          assert.equal(await evaluate(`!!document.querySelector('[data-testid="${prefix}events"],[data-testid="flow-hub-events"],[data-testid="studio-account-events"]')`), false);
        }
        for (const key of ["company", "agreement", "language", "devices", "actions"]) {
          const row = test(prefix + key);
          await until(row);
          const fits = await evaluate(`{const el=${row}, r=el.getBoundingClientRect();
            r.left >= 0 && r.right <= innerWidth + 1 && r.height >= 49 && el.scrollWidth <= el.clientWidth + 1;}`);
          assert.ok(fits, client + " " + key + " at " + width);
        }
        await capture("studio-settings-" + client + "-" + width);
      }
    };
    const studioEntry = "Array.from(document.querySelectorAll('[data-testid=admin-organizer-account]')).find(el => el.offsetWidth)";
    const adminMenu = async () => {
      const more = "Array.from(document.querySelectorAll('[role=button], .ops-tabs a')).find(el => el.innerText.trim() === 'More' && el.offsetWidth)";
      await until(studioEntry + "?.offsetWidth || " + more, 35000);
      if (!await evaluate(studioEntry + "?.offsetWidth")) await evaluate(more + ".click()");
      await until(studioEntry + "?.offsetWidth");
    };
    await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    if (process.argv.includes("--settings-heading")) {
      await open("/studio/account", "organizer");
      const heading = test("studio-settings-heading");
      const compact = test("studio-settings-compact");
      const scroll = client === "expo" ? test("flow-hub") : "window";
      await until(heading + "?.offsetHeight", 30000);
      await delay(450);
      const verify = async (position, collapsed) => {
        await evaluate(client === "expo" ? scroll + ".scrollTop=" + position : scroll + ".scrollTo(0," + position + ")");
        await delay(250);
        await until("getComputedStyle(" + compact + ").opacity === '" + (collapsed ? "1" : "0") + "'");
        assert.equal(await evaluate("getComputedStyle(" + heading + ").opacity"), collapsed ? "0" : "1");
        assert.equal(await evaluate(compact + ".getBoundingClientRect().top"), 0);
        assert.equal(await evaluate(heading + ".textContent"), "Settings");
        assert.equal(await evaluate(compact + ".textContent"), "Settings");
        assert.equal(await evaluate("getComputedStyle(" + compact + ").pointerEvents"), "none");
      };
      await verify(0, false);
      const card = test(client === "expo" ? "flow-profile-edit" : "studio-profile-edit");
      const [top, gap] = await evaluate("[" + heading + ".getBoundingClientRect().top, " + card + ".getBoundingClientRect().top - " + heading + ".getBoundingClientRect().bottom]");
      assert.ok(top <= 25 && Math.abs(gap - 12) < 2, JSON.stringify({top,gap}));
      await capture("studio-settings-" + client + "-top");
      await verify(130, true);
      await capture("studio-settings-" + client + "-scroll");
      await verify(250, true);
      await verify(0, false);
      await call("Emulation.setDeviceMetricsOverride", { width: 1194, height: 834, deviceScaleFactor: 1, mobile: true });
      await until("!(" + compact + ")");
      console.log("PASS", client, "mobile settings heading, scrolling, return and tablet");
      continue;
    }
    console.log(client, "Admin → Studio");
    await open("/admin", "admin");
    await adminMenu();
    await evaluate(studioEntry + ".click()");
    await until(studio + " || " + test("organizer-dashboard"), 30000);
    assert.ok(await evaluate("!!" + studio), client + " still opened the old dashboard");
    await delay(700);
    await capture("studio-entry-" + client);
    if (client === "expo") {
      await click("flow-tab-studio");
      await until(test("flow-hub"));
      await capture("studio-account-" + client);
      for (const page of ["profile", "finance", "purchases", "invoicing"]) {
        if (page !== "profile") await click("flow-hub-" + page);
        await until(test("flow-" + page));
        await delay(200);
        await capture("studio-entry-" + page);
        if (page === "profile") {
          await checkSettings();
          await click("flow-profile-company");
          await until(test("company-cui"));
          await delay(450);
          await input("company-cui", "123456");
          await input("company-name", "Studio QA");
          await capture("studio-entry-company");
          // A wrapped inline link may have a bounding-box center outside both lines.
          const point = await evaluate(`{const r=${test("company-read")}.getClientRects()[0]; ({ x:r.left+r.width/2, y:r.top+r.height/2 })}`);
          for (const type of ["mousePressed", "mouseReleased"])
            await call("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
          await until(test("organizer-agreement"));
          const close = "document.querySelector('[data-testid=app-modal-sheet] [aria-label=Close][role=button]')";
          await delay(450);
          await until(close);
          await evaluate(close + ".click()");
          await until(test("company-cui"));
          await delay(450);
          assert.equal(await evaluate(test("company-cui") + ".value"), "123456");
          assert.equal(await evaluate(test("company-name") + ".value"), "Studio QA");
          await evaluate(close + ".click()");
          await until("!" + test("app-modal-sheet"));
          continue;
        }
        await click("flow-back");
        await until("!" + test("studio-detail"));
      }
      await click("flow-profile-actions");
      await delay(450);
      await click("flow-profile-admin");
      await adminMenu();
    } else {
      await click("studio-studio");
      await until(test("studio-account"));
      await delay(500);
      await capture("studio-account-" + client);
      await checkSettings();
      await click("studio-profile-actions");
      await until("document.querySelector('a[href=\"/admin\"]')");
      await evaluate("document.querySelector('a[href=\"/admin\"]').click()");
      await adminMenu();
    }
    console.log(client, "organizer legacy link");
    await open("/dashboard", "organizer");
    await until(studio, 30000);
    if (client === "expo") {
      await click("flow-tab-studio");
      await until(test("flow-hub"));
      await click("flow-profile-actions");
      await until(test("flow-profile-reset"));
      assert.equal(await evaluate("!!" + test("flow-profile-admin")), false);
      await evaluate("document.querySelector('[data-testid=app-modal-sheet] [aria-label=Close][role=button]').click()");
      await until("!" + test("app-modal-sheet"));
      await cancelSignOut();
      await click("flow-profile-close");
      await until(test("home-list"));
      await delay(700);
      await click("tab-Profile");
      await until(test("profile-studio") + "?.offsetWidth");
      await delay(450);
      await click("profile-studio");
      await until("location.pathname.startsWith('/studio') && " + studio + "?.offsetWidth");
      await delay(450);
      console.log("Expo organizer → create → category → lineup");
      await click("flow-primary");
      await until(test("flow-editor"));
      await delay(350);
      await capture("studio-entry-create");
      await click("flow-input-category");
      await until(test("app-modal-sheet"));
      const option = await evaluate("document.querySelector('[data-testid^=flow-input-category-option-]').dataset.testid");
      await delay(400);
      await capture("studio-entry-category");
      await click(option);
      await until("!" + test("app-modal-sheet"));
      await click("flow-lineup");
      await until(test("editor-artist-mode-manual"));
      await capture("studio-entry-lineup");
      await click("editor-artist-mode-manual");
      await until(test("editor-artist-name"));
      await delay(400);
      await input("editor-artist-name", "Night Shift");
      await capture("studio-entry-artist");
      await click("editor-artist-add");
      await until(test("editor-artist-0"));
      await until("!" + test("app-modal-sheet"));
      await input("editor-artist-search", "Pilot");
      await click("flow-spotify-artist-qa");
      await delay(400);
      await click("editor-artist-add");
      await until(test("editor-artist-1"));
      await until("!" + test("app-modal-sheet"));
      await capture("studio-entry-artists");
      await click("editor-artist-0");
      await until(test("editor-artist-remove"));
      await delay(400);
      await input("editor-artist-name", "Night Shift Duo");
      await click("editor-artist-remove");
      await click("editor-artist-remove-cancel");
      await until(test("editor-artist-name"));
      assert.equal(await evaluate(test("editor-artist-name") + ".value"), "Night Shift Duo");
      await click("editor-artist-add");
      await until("!" + test("app-modal-sheet"));
      assert.ok(await evaluate(test("editor-artist-0") + ".innerText.includes('Night Shift Duo')"));
      await click("editor-artist-1");
      await until(test("editor-artist-remove"));
      await delay(450);
      await click("editor-artist-remove");
      await click("editor-artist-remove-confirm");
      await until("!" + test("editor-artist-1"));
      assert.ok(await evaluate(test("editor-artist-0") + ".innerText.includes('Night Shift Duo')"));
      await click("flow-advance");
      await until(test("flow-lineup"));
      await click("flow-back");
      await until(test("flow-discard"));
      await delay(450);
      await click("flow-discard");
      await until("!" + test("flow-editor") + " && " + studio);
      await open("/studio", "user");
      await until(test("flow-shift"));
      assert.equal(await evaluate("!!" + test("flow-tab-home")), false);
    } else {
      await click("studio-studio");
      await until(test("studio-account"));
      await click("studio-profile-actions");
      await until(test("studio-profile-panel"));
      assert.equal(await evaluate("!!document.querySelector('a[href=\"/admin\"]')"), false);
      await evaluate(test("studio-profile-panel") + ".querySelector('[aria-label=Close]').click()");
      await until("!" + test("studio-profile-panel"));
      await cancelSignOut();
      await click("studio-profile-close");
      await until("location.pathname === '/' && !" + test("studio-account"));
      assert.equal(await evaluate("localStorage.pulse_token"), "studio-browser-test");
    }
  }
  assert.deepEqual(errors, []);
  console.log("Studio entry OK");
}).catch(error => { console.error(error); process.exitCode = 1; });

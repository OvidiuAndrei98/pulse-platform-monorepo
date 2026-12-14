// Two local organizers' views (Next and Expo Web). The fixture intercepts all staff writes.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const account = require("./studio-account-fixture.cjs");

function install(seed, id, second) {
  if (!["http://127.0.0.1:8083", "http://127.0.0.1:8085"].includes(location.origin)) return;
  seed("ro");
  localStorage.setItem("i18nextLng", "ro");
  const original = window.fetch;
  const events = [id, second].map((eventId, index) => ({
    id: eventId, organizerId: id.slice(0, -2) + "01", title: index ? "After Hours" : "Morning Show",
    status: "published", locationName: "Studio", ticketTypes: [], city: "București",
    startTime: new Date(Date.now() + 86400000 * (1 + index)).toISOString(),
    endTime: new Date(Date.now() + 86400000 * (2 + index)).toISOString(),
  }));
  window.writes = [];
  window.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname.split("/api/v1")[1];
    if (path === "/dashboard/events") return Response.json(events);
    const method = init?.method ?? input.method ?? "GET";
    const person = { id: id.slice(0, -2) + "31", name: "Team One", username: "Team One", email: "one@example.test", online: true, role: "operator" };
    if (path?.endsWith("/staff") || path?.endsWith("/commands")) {
      if (method === "POST") {
        const body = JSON.parse(init?.body ?? await input.clone().text());
        window.writes.push({ path, body });
        if (path.endsWith("/commands") && window.failDesk) return Response.json({}, {status: 400});
      }
      return Response.json([person, ...Array.from({ length: 9 }, (_, i) => ({
        ...person, id: id.slice(0, -2) + (40 + i), name: "Zone " + i, username: "Zone " + i,
        email: "zone" + i + "@example.test",
      }))]);
    }
    if (path?.startsWith("/wardrobe/events/")) return Response.json({eventId: path.split("/").at(-1), canManage: true, staff: [person]});
    if (path?.endsWith("/quick-access")) return Response.json(["North","South"].map((label,i) => ({
      id: id.slice(0, -2) + (70 + i), label, startsAt:new Date(Date.now() - 60000).toISOString(),
      endsAt:new Date(Date.now() + 3600000).toISOString(), revokedAt:i ? new Date().toISOString() : null,
    })));
    return original(input, init);
  };
}

withBrowser(async ({call, evaluate, until, input, click, capture, delay, errors}) => {
  const first = "00000000-0000-4000-8000-000000000010";
  const second = first.slice(0,-2) + "11";
  await call("Network.enable");
  await call("Network.setBlockedURLs", {urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"]});
  await call("Page.addScriptToEvaluateOnNewDocument", {source: "(" + install + ")(" + account + ",'" + first + "','" + second + "')"});
  // React Navigation keeps the preceding screen mounted but hidden.
  const el = key => "Array.from(document.querySelectorAll('[data-testid=" + key + "]')).find(el => el.offsetWidth)";
  const press = async key => {
    await until(el(key));
    const point = await evaluate("((el) => {el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})(" + el(key) + ")");
    for (const type of ["mousePressed","mouseReleased"]) {
      await call("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
    }
  };
  for (const expo of [false, true]) for (const width of [1440,768,390]) {
    const mobile = width === 390;
    const prefix = expo ? "flow-" : "studio-";
    const name = "workspace-" + (expo ? "expo-" : "next-") + width;
    console.log("Checking", name);
    await call("Emulation.setDeviceMetricsOverride", {width, height: 850, mobile, deviceScaleFactor: 1});
    const base = "http://127.0.0.1:" + (expo ? 8083 : 8085);
    await call("Page.navigate", {url:base + "/studio/team?eventId=" + first + "&qaRole=organizer&w=" + width});
    await until("location.origin === '" + base + "' && location.search.includes('w=" + width + "') && " +
      el(mobile ? "studio-open-search" : "team-member"), 45000);
    await delay(550);
    if (!mobile) {
      const rail = prefix + (expo ? "tab-" : "nav-");
      await press(prefix + "workspace-event");
      const option = "document.querySelector('[role=option][data-value=\"" + second + "\"]')";
      await until(option);
      await evaluate(option + ".click()");
      await until("location.search.includes('" + second + "') && " + el("team-member"));
      await press(rail + "events");
      await until("location.pathname.endsWith('/events')");
      await press(rail + "team");
      await until("location.search.includes('" + second + "') && " + el("team-member"));
    } else {
      await press("studio-open-search");
      await until(el("studio-close-search") + " && " + el(expo ? "studio-search-bubble" : "studio-search") + "?.getBoundingClientRect().width > 160");
      await evaluate(el("studio-search") + ".focus()");
      await call("Input.insertText", {text: "Zone 8"});
      await until("!document.body.innerText.includes('Team One') && document.body.innerText.includes('Zone 8')");
      await press("studio-close-search");
      await until("document.body.innerText.includes('Team One')");
      await delay(550);
      const closed = await evaluate("((button) => {const r=button.getBoundingClientRect();return [r.width,innerWidth-r.right,button.parentElement.parentElement.scrollLeft]})(" + el("studio-open-search") + ")");
      assert.ok(Math.abs(closed[0]-44) < 2 && closed[1] > 65 && closed[1] < 80 && closed[2] === 0, "Closed search should return to its original target " + closed);
    }
    assert.equal(await evaluate("document.body.innerText.split('Team One').length - 1"), 1);
    await press("team-members-next");
    await until("!document.body.innerText.includes('Team One') && document.body.innerText.includes('Zone 8')");
    await press("team-members-prev");
    await until("document.body.innerText.includes('Team One')");
    await capture(name);
    if (!mobile) {
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth && " + el("team-member") +
        ".getBoundingClientRect().right <= innerWidth"));
      const createLink = el(expo ? "flow-team-gate" : "studio-gate");
      const add = el(expo ? "flow-team-addTeammate" : "studio-addTeammate");
      assert.ok(await evaluate("!(" + el("team-event-picker") + ") && !(" + createLink + ") && !!" + add));
      await until(el("team-links-tab") + "?.innerText.includes('2')");
      await press("team-filter");
      await until(el("studio-choice-access-both"));
      await delay(350);
      await press("studio-choice-access-both");
      await press("studio-apply-filters");
      await until("document.body.innerText.includes('Team One') && !document.body.innerText.includes('Zone 0')");
      await delay(350);
      await press("team-links-tab");
      await until(el("gate-history") + "?.innerText.includes('North') && " + el("gate-history") + "?.innerText.includes('South')");
      assert.ok(await evaluate("!!" + createLink + " && !(" + add + ")"));
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
      await capture(name + "-links");
      await press("team-members-tab");
      await until(el("team-member"));
    }
    await press(expo ? "flow-team-addTeammate" : "studio-addTeammate");
    await until(el("team-grant"));
    await delay(420);
    await input("flow-member-email", "new@example.test");
    await click(prefix + "role-entry");
    await click(prefix + "role-desk");
    await delay(300);
    await capture(name + "-roles");
    if (mobile && !expo) assert.ok(await evaluate("document.querySelector('dialog[open]').getBoundingClientRect().bottom >= innerHeight-10"));
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
    await evaluate("window.failDesk = " + mobile);
    await click("team-grant");
    await until("window.writes.length === 2");
    if (mobile) {
      await until(el("team-grant") + " && !(" + el("team-grant") + ".disabled || " + el("team-grant") + ".getAttribute('aria-disabled') === 'true')");
      await evaluate("window.failDesk = false");
      await click("team-grant");
      await until("window.writes.length === 3");
    }
    await until("!" + el("team-grant"));
    const writes = await evaluate("window.writes");
    assert.equal(writes.filter(w => w.path.endsWith("/staff")).length, 1);
    assert.ok(writes.every(w => w.path.includes(mobile ? first : second) && w.body.email === "new@example.test"));
    assert.deepEqual(writes.at(-1).body, {action:"staff", email:"new@example.test", role:"operator"});
    if (mobile) {
      await press(prefix + "mobile-event");
      if (expo) {
        await delay(400);
        await press(prefix + "mobile-event-option-" + second);
      } else {
        const option = "document.querySelector('dialog[open] [data-value=\"" + second + "\"]')";
        await until(option);
        await evaluate(option + ".click()");
      }
      await until("document.body.innerText.includes('After Hours') && document.body.innerText.includes('Team One')");
      await press(prefix + "shortcut-tickets");
      await until("document.body.innerText.includes('After Hours') && !" + el("studio-open-search"));
      await delay(450);
      await capture(name + "-tickets");
    }
    console.log("PASS",name);
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(String(error.stack).slice(0,440)); process.exitCode = 1; });

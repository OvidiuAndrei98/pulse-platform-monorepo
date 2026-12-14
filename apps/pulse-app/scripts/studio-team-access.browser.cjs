// Local organizer session only. Run against Next on 8085 and Expo Web on 8083.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const account = require("./studio-account-fixture.cjs");

function install(seed, lang, id) {
  if (!["http://127.0.0.1:8083", "http://127.0.0.1:8085"].includes(location.origin)) return;
  seed(lang);
  localStorage.setItem("i18nextLng", lang);
  const original = window.fetch;
  const event = {
    id, title: "After Dark", organizerId: id.slice(0, -2) + "01", status: "published",
    locationName: "Studio", startTime: new Date(Date.now() + 86400000).toISOString(),
    endTime: new Date(Date.now() + 172800000).toISOString(), ticketTypes: [],
  };
  const member = id.slice(0, -2) + "30", name = "Alex Popescu";
  let scanners = [{ id: member, username: name, email: "alex@example.test", online: true }];
  let staff = [{ id: member, name, role: "supervisor", online: true },
    { id: id.slice(0, -2) + "31", name: "test.longusername.without.spaces.for.layout@example.test", role: "operator" }];
  const entry = "/dashboard/ticket-validation/events/" + id + "/staff";
  const desk = "/wardrobe/events/" + id;
  window.writes = [];
  window.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname.split("/api/v1")[1];
    if (path === "/dashboard/events") return Response.json([event]);
    if (path === entry) return Response.json(scanners);
    if (path === desk) return Response.json({ eventId: id, canManage: true, staff });
    if (path === desk + "/commands" || path?.startsWith(entry + "/")) {
      const body = path === desk + "/commands" ? JSON.parse(init?.body ?? await input.clone().text()) : null;
      window.writes.push({ path, method: init?.method ?? input.method, body });
      if (window.rejectWrite) return Response.json({error: "unavailable"}, {status: 400});
      if (body) staff = staff.filter(person => person.id !== body.userId);
      else scanners = scanners.filter(person => !path.endsWith("/" + person.id));
      return body ? Response.json({eventId: id, canManage: true, staff}) : new Response(null, {status: 204});
    }
    return original(input, init);
  };
}

withBrowser(async ({ call, evaluate, until, capture, delay, errors, click }) => {
  const lang = process.env.SPOTTR_TEST_LANGUAGE === "en" ? "en" : "ro";
  const id = "00000000-0000-4000-8000-000000000010";
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + install + ")(" + account + ",'" + lang + "','" + id + "')" });
  const el = (key, index = 0) => "[...document.querySelectorAll('[data-testid=" + key +
    "]')].filter(n => n.offsetWidth).at(" + index + ")";
  const body = el("team-access");
  const desk = "team-revoke-desk", entry = "team-revoke-entry";
  const member = id.slice(0, -2) + "30";
  const cancelled = async () => {
    await until("!(" + body + ")");
    await delay(350);
    assert.equal(await evaluate("window.writes.length"), 0);
  };
  for (const app of ["next", "expo"]) {
    if (process.argv[2] && process.argv[2] !== app) continue;
    const expo = app === "expo";
    const route = "http://127.0.0.1:" + (expo ? 8083 : 8085) + "/studio/team?eventId=" + id + "&qaRole=organizer";
    const confirm = expo ? "flow-team-memberRemove" : "studio-memberRemove";
    for (const [width, height] of [[1366,800],[768,1024],[390,844],[320,680]]) {
      const captureStep = async step => {
        await delay(480);
        await capture("team-" + app + "-" + step + "-" + width + "-" + lang);
        assert.ok(await evaluate(body + ".scrollWidth <= " + body + ".clientWidth + 1"), "No horizontal overflow");
        const bounds = await evaluate(body + ".getBoundingClientRect().toJSON()");
        assert.ok(bounds.left >= 0 && bounds.right <= width + 1 && bounds.bottom <= height + 1 && bounds.top >= 0,
          JSON.stringify(bounds));
      };
      await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
      await call("Page.navigate", { url: route + "&width=" + width });
      const first = el("team-member") + " || " + el(expo ? "flow-person-entry" : "studio-member-entry");
      await until("location.port === '" + (expo ? 8083 : 8085) + "' && location.search.includes('width=" +
        width + "') && (" + first + ")", 45000);
      await delay(500);
      const open = async () => {
        await evaluate("(" + first + ").click()");
        await until(el(desk) + " && " + el(entry));
      };
      await open();
      await captureStep("roles");
      const details = await evaluate(body + ".innerText");
      assert.match(details, /Alex Popescu/);
      assert.match(details, /After Dark/);
      assert.match(details, /Supervizor|Supervisor/);
      assert.doesNotMatch(details, /Operator/);
      await click(entry);
      await until(el(confirm));
      assert.doesNotMatch(await evaluate(body + ".innerText"), /Supervizor|Supervisor/);
      await delay(350);
      await click("team-access-cancel");
      await cancelled();
      if (width === 320 || width === 1366) {
        const second = el("team-member", -1) + " || " + el(expo ? "flow-person-desk" : "studio-member-desk", -1);
        await evaluate("(" + second + ").click()");
        await until(el(desk));
        await captureStep("operator");
        assert.match(await evaluate(body + ".innerText"), /Operator/);
        assert.ok(!await evaluate("!!" + el(entry)));
        if (width === 1366 && !expo) {
          for (const type of ["keyDown", "keyUp"]) {
            await call("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
          }
        } else {
          await click(desk);
          await until(el(confirm));
          await delay(350);
          await click("team-access-cancel");
        }
        await cancelled();
      }
      await open();
      await delay(460);
      const revokeEntry = width === 768;
      await click(revokeEntry ? entry : desk);
      await until(el(confirm));
      await captureStep("confirm");
      assert.equal(await evaluate("window.writes.length"), 0);
      assert.equal(/Supervizor|Supervisor/.test(await evaluate(body + ".innerText")), !revokeEntry);
      if (width === 390) {
        await evaluate("window.rejectWrite = true");
        await click(confirm);
        await until("/Verifică acest cont|Check the account/.test(" + body + ".innerText)");
        await captureStep("error");
        await evaluate("window.rejectWrite = false");
      }
      await click(confirm);
      await until("!(" + body + ")");
      const writes = await evaluate("window.writes");
      assert.equal(writes.length, width === 390 ? 2 : 1);
      for (const write of writes) assert.deepEqual(write, revokeEntry
        ? { path: "/dashboard/ticket-validation/events/" + id + "/staff/" + member, method: "DELETE", body: null }
        : { path: "/wardrobe/events/" + id + "/commands", method: "POST", body: { action: "remove-staff", userId: member } });
      const remaining = el("team-member") + " || " + el((expo ? "flow-person-" : "studio-member-") + (revokeEntry ? "desk" : "entry"));
      await until(remaining);
      await delay(480);
      await evaluate("(" + remaining + ").click()");
      await until(el(revokeEntry ? desk : entry));
      assert.ok(!await evaluate("!!" + el(revokeEntry ? entry : desk)));
      await delay(420);
      await click(revokeEntry ? desk : entry);
      await until(el(confirm));
      await delay(300);
      await click("team-access-cancel");
      await until("!(" + body + ")");
      await delay(350);
      console.log(app, lang, width, "passed role details, cancel and scoped removal");
    }
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

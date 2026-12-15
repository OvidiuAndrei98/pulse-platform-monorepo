// Local Next and Expo Web, organizer session and simulated event/catalog responses.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const seed = require("./studio-account-fixture.cjs");

function install(mock, lang) {
  if (window !== window.top || location.hostname !== "127.0.0.1") return;
  mock(lang);
  localStorage.setItem("i18nextLng", lang);
  const original = window.fetch;
  const dates = days => new Date(Date.now() + days * 86400000).toISOString();
  const events = ["Lost Night", "Pool Party", "Roof Top", "Neon Garden", "Midnight Sessions", "After Dark",
    "Night Shift", "House of Rhythm", "Main Stage", "Disco Classics", "Private"].map((title, index) => ({
    title, id: "00000000-0000-4000-8000-" + (100000000000 + index),
    organizerId: "00000000-0000-4000-8000-000000000001", status: index === 10 ? "draft" : "published",
    city: index === 2 ? "Cluj-Napoca" : "București",
    locationName: ["Club Control", "Piața Unirii", "Belvedere", "Grădina Urbană"][index % 4],
    startTime: dates(index === 0 ? -1 : index + 3), endTime: dates(index + 5), ticketTypes: [],
    bannerUrl: index === 3 ? undefined : index % 3 === 0 ? location.origin + "/party-event.webp" :
      "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180">' +
        '<rect width="300" height="180" fill="hsl(' + index * 36 + ',60%,24%)"/><circle cx="142" cy="106" r="85" fill="hsl(' +
        (index * 36 + 30) + ',66%,55%)"/><path d="M0 54L300 156V180H0" fill="#14141b"/></svg>'),
  }));
  window.checkouts = 0;
  window.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
    if (path.endsWith("/dashboard/events")) return Response.json(events);
    if (path.endsWith("/dashboard/promotions/plans")) return Response.json(["home_banner", "feed"].flatMap(placement =>
      [1, 7].map(days => ({ placement, id: days === 1 ? "one_day" : "full_week", days,
        amountRon: (placement === "feed" ? 50 : 100) * days, acceptsExpectedTotal: true }))));
    if (path.endsWith("/dashboard/promotions/checkout")) window.checkouts++;
    return original(input, init);
  };
}

withBrowser(async ({ call, evaluate, until, click, capture, delay, errors }) => {
  const lang = process.env.SPOTTR_TEST_LANGUAGE === "en" ? "en" : "ro";
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + install + ")(" + seed + ",'" + lang + "')" });
  for (const native of [false, true]) {
    const name = native ? "expo" : "next";
    if (process.argv[2] && process.argv[2] !== name) continue;
    const page = native ? "flow-adv-" : "studio-";
    const visible = selector => "[...document.querySelectorAll('" + selector + "')].filter(n => n.offsetWidth)";
    const el = id => visible("[data-testid=" + id + "]") + "[0]";
    const rows = visible(native ? "[data-testid^=flow-adv-edition-]" : "[data-testid=studio-promotion-event]");
    const field = el("studio-search");
    const back = el(native ? "flow-back" : "studio-promotion-back");
    const tap = async expression => {
      await until(expression);
      await delay(350);
      await evaluate(expression + ".click()");
    };
    const search = async text => {
      await evaluate(field + ".focus(); " + field + ".select()");
      await call("Input.insertText", { text });
    };
    for (const [width, height] of [[1440,900], [768,1024], [390,844], [320,680]]) {
      const shot = async step => {
        await delay(430);
        assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth+1"), name + " " + step + " " + width);
        await capture("promotion-" + name + "-" + step + "-" + width + "-" + lang);
      };
      await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
      await call("Page.navigate", { url: "http://127.0.0.1:" + (native ? 8083 : 8085) + "/studio/promotions?qaRole=organizer" });
      const create = native ? "flow-adv-action" : "studio-adv-action";
      await until(el(create), 45000);
      await delay(450);
      await click(create);
      await until(rows + ".length === 10", 30000);
      await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
      await shot("picker");
      const heading = async () => evaluate(`(() => {
        const button = ${back};
        const title = ${native ? el("flow-adv-title") : "button.closest('header').querySelector('h1')"};
        const {x, y, width, height, right} = button.getBoundingClientRect();
        return [x, y, width, height, title.getBoundingClientRect().left - right].map(Math.round);
      })()`);
      const start = await heading();
      assert.deepEqual(start.slice(2), [44, 44, 12], name + " back control and title gap at " + width);
      assert.equal(start[1], 24, name + " top inset at " + width);
      if (width < 760) assert.equal(start[0], 20, name + " gutter at " + width);
      assert.equal(await evaluate(rows + "[0].innerText.includes('Lost Night')"), true);
      assert.ok(await evaluate(rows + ".every(n=>n.getBoundingClientRect().height < 150 && n.scrollWidth <= n.clientWidth + 1)"));
      assert.ok(!await evaluate("/Înapoi la promovări|Back to promotions/.test(document.body.innerText)"));
      await evaluate(rows + ".at(-1).scrollIntoView({block:'end'})");
      await delay(250);
      assert.ok(await evaluate("{const n=" + rows + ".at(-1), r=n.getBoundingClientRect(); n.contains(document.elementFromPoint(r.left+r.width/2,r.bottom-12))}"));
      await search("missing");
      await until(rows + ".length === 0 && /Niciun eveniment|No events match/.test(document.body.innerText)");
      await search("piata unirii");
      await until(rows + ".length === 3");
      if (width === 1440) {
        await delay(350);
        await evaluate(rows + "[0].focus()");
        await until(rows + "[0] === document.activeElement");
        for (const type of ["keyDown", "keyUp"]) {
          // A native HTML button needs Enter's keypress as well as keydown.
          await call("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13,
            text: type === "keyDown" ? "\r" : "" });
          await delay(100);
        }
      } else await tap(rows + "[0]");
      const feed = el(page + (native ? "feed" : "placement-feed"));
      await until(feed);
      await shot("placement");
      assert.deepEqual(await heading(), start, name + " placement header");
      await tap(feed);
      await tap(el(native ? "flow-format-continue" : "studio-format-continue"));
      await until(el(page + "plan-one_day"));
      await shot("period");
      assert.deepEqual(await heading(), start, name + " period header");
      assert.ok(await evaluate(el(page + "plan-full_week") + ".getAttribute('aria-disabled') === 'true'"));
      const placement = value => el(page + "switch-" + value);
      await tap(placement("home_banner"));
      await until(el(page + "plan-one_day") + ".innerText.includes('100 RON')");
      await tap(placement("feed"));
      await until(el(page + "plan-one_day") + ".innerText.includes('50 RON')");
      await evaluate("window.__studioPlanPage = true");
      await tap(el(page + "plan-one_day"));
      await until(el(native ? "dashboard-promotions" : "studio-promotion-checkout"), 30000);
      assert.equal(await evaluate("window.__studioPlanPage"), true, "selecting a period keeps the same document");
      if (!native) assert.equal(await evaluate("location.pathname"), "/studio/promotions");
      await until("document.body.innerText.includes(" + JSON.stringify(lang === "ro" ? "Confirmare" : "Review") + ")");
      await shot("billing");
      assert.deepEqual(await heading(), start, name + " billing header at " + width);
      await until(el(native ? "dashboard-promotions" : "studio-promotion-checkout") + ".innerText.includes('50 RON')");
      if (native) await tap(back);
      else if (width > 760) await evaluate("history.back()");
      else await tap(back);
      await until(el(page + "plan-one_day"));
      assert.ok(await evaluate(el(page + "plan-one_day") + ".innerText.includes('50 RON')"));
      await tap(back);
      await until(feed);
      await tap(back);
      await until(field + "?.value === 'piata unirii' && " + rows + ".length === 3");
      await tap(back);
      await until(el(create));
      assert.equal(await evaluate("window.checkouts"), 0);
      console.log("PASS", name, width, "aligned headers through billing, search, unavailable week, back and no payment");
    }
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });

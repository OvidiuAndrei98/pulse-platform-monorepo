// Use the same event, permissions and local API fixture on both Studio clients.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

function fixture() {
  const api = window.fetch;
  window.submissions = [];
  window.fetch = (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (/\/dashboard\/events\/[^/]+\/(invitations|promo-codes)$/.test(url.pathname) && init.method === "POST") {
      window.submissions.push({ path: url.pathname, data: JSON.parse(init.body) });
      return Response.json(url.pathname.endsWith("invitations") ? [] : {});
    }
    return api(input, init);
  };
}

withBrowser(async ({ call, evaluate, until, delay, capture, input, errors }) => {
  const id = "00000000-0000-4000-8000-000000000010";
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source:
    "localStorage.setItem('pulse_token','studio-browser-test'); localStorage.setItem('i18nextLng','ro'); (" +
    install.toString() + ")({count:5,capacity:50,language:'ro',poster:'/party-event.webp'}); ("+fixture.toString()+")()" });
  const el = (id, index = 0) => "[...document.querySelectorAll('[data-testid=\""+id+"\"]')].filter(n=>n.offsetWidth)["+index+"]";
  const tap = async (id, index) => {
    const node = el(id, index);
    await until(node);
    await evaluate("((n) => (n.querySelector('input[type=checkbox]') || n).click())(" + node + ")");
    await delay(410);
  };
  const missing = [];
  for (const native of [false,true]) for (const width of [1440,390]) for (const promo of [false,true]) {
    const name = "guests-" + (native?"expo":"next") + "-" + width + (promo?"-promo":"-invite");
    const phone = width < 700;
    await call("Emulation.setDeviceMetricsOverride", { width, height:phone?844:840, mobile:phone, deviceScaleFactor:1 });
    await call("Page.navigate", { url:native?"http://127.0.0.1:8083/dashboard/flow":"http://127.0.0.1:8085/studio" });
    const nav = native?"flow-tab-events":phone?"studio-events":"studio-nav-events";
    await until(el(nav),50000);
    await delay(510);
    await tap(nav);
    await tap((native?"flow-event-row-":"poster-")+id);
    if (phone) {
      await tap(native?"flow-edition-manageEvent":"studio-edition-manage");
      await tap((native?"flow-manage-":"studio-")+(promo?"mPromo":"mTickets"));
    } else await tap("event-tab-guests");
    await tap(native?"flow-guests-add":"studio-guest-create",!phone && promo ? 1 : 0);
    const field = native ? promo ? "flow-code" : "flow-guest-name" : "studio-guest-name";
    await until(el(field));
    await delay(450);
    await capture(name);
    console.log(name);
    const extra = promo ? "guest-schedule" : "guest-increment";
    if (!await evaluate("!!"+el(extra))) { missing.push(name); continue; }
    await input(field, promo?"vip20":"Lista VIP");
    const submit = !native && !phone ? "document.querySelector('dialog [data-testid=studio-guest-create]')" :
      el(native?"flow-guests-save":"studio-guest-create");
    if (promo) {
      await input(native?"flow-percent":"guest-discount","20");
      await input("guest-limit","25");
      const disabled = "(" + submit + ".disabled || " + submit + ".getAttribute('aria-disabled') === 'true')";
      await until(submit + " && !" + disabled);
      await tap(extra);
      assert.ok(await evaluate(disabled), name + " requires both dates");
      await capture(name+"-period");
      await tap(extra);
    } else await tap(extra);
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
    await until(submit);
    await evaluate(submit + ".click()");
    await until("window.submissions.length");
    const [submission] = await evaluate("window.submissions");
    assert.equal(await evaluate("window.submissions.length"),1);
    assert.ok(submission.path.endsWith("/"+id+(promo?"/promo-codes":"/invitations")));
    if (promo) assert.deepEqual(submission.data,{code:"VIP20",discountPercent:20,maxRedemptions:25});
    else {
      assert.ok(submission.data.ticketTypeId);
      assert.equal(submission.data.quantity,2);
      assert.equal(submission.data.label,"Lista VIP");
    }
  }
  assert.deepEqual(missing, []);
  assert.deepEqual(errors, []);
}).catch(error => { console.error(String(error).slice(0,1000)); process.exitCode = 1; });

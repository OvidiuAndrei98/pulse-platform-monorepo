// Use the same event, permissions and local API fixture on both Studio clients.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

function fixture() {
  const api = window.fetch;
  const width = new URLSearchParams(location.search).get("w");
  window.guestCount = width === "1280" ? 0 : width === "1680" ? 2 : undefined;
  window.submissions = [];
  window.revoked = [];
  window.fetch = (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (init.method === "DELETE" && /\/dashboard\/events\/[^/]+\/invitations\//.test(url.pathname)) {
      window.revoked.push(url.pathname.split("/").pop());
      return new Response(null, {status:204});
    }
    if (/\/dashboard\/events\/[^/]+\/(invitations|promo-codes)$/.test(url.pathname) && init.method === "POST") {
      window.submissions.push({ path: url.pathname, data: JSON.parse(init.body) });
      return Response.json(url.pathname.endsWith("invitations") ? [] : {});
    }
    if (/\/dashboard\/events\/[^/]+\/invitations$/.test(url.pathname)) {
      const names = ["Parteneri", "Prieteni", "Invitați speciali", "Presă", "Echipă", "Artiste și artiști", "Acreditări", "Colaboratori"];
      return Response.json(Array.from({ length: window.guestCount ?? 19 }, (_, i) =>
        Array.from({ length: window.guestCount === 2 ? 1 : i === 0 ? 100 : i + 1 }, (_, j) => ({
          id: "ticket-" + i + "-" + j, batchId: "batch-" + i, batchIndex: j + 1,
          label: names[i] || (i === 8 ? "Listă".repeat(24) : "Lot " + (i + 1)),
          ticketType: i % 2 ? "General" : "VIP", status: j % 3 || window.guestCount === 2 ? "active" : "used",
          validationHash: "fixture-" + i + "-" + j,
        }))
      ).flat());
    }
    if (/\/dashboard\/events\/[^/]+\/promo-codes$/.test(url.pathname)) {
      const codes = ["EARLY15", "AFTER10", "CREW", "WELCOME20", "STUDENT", "FRIENDS", "WEEKEND", "VIPGUEST"];
      return Response.json(Array.from({ length: window.guestCount === 2 ? 1 : window.guestCount ?? 19 }, (_, i) => ({
        id: "promo-" + i, code: codes[i] || (i === 8 ? "LONG".repeat(10) : "PROMO" + (i + 1)),
        active: i % 3 !== 2, discountPercent: [15,10,5,20][i % 4],
        redemptionsCount: i * 2, maxRedemptions: i % 2 ? 80 : undefined,
        createdAt: "2026-01-01T10:00:00Z", startsAt: i === 1 ? "2099-01-01T10:00:00Z" : undefined,
      })));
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
  const targets = process.argv.slice(2);
  for (const native of [false,true]) for (const width of [1680,1280,1440,1024,390]) for (const promo of [false,true]) {
    if (targets.length && !targets.includes(native ? "expo" : "next")) continue;
    if (width !== 1440 && width !== 390 && promo) continue;
    const name = "guests-" + (native?"expo":"next") + "-" + width + (promo?"-promo":"-invite");
    const phone = width < 700;
    await call("Emulation.setDeviceMetricsOverride", { width, height:width === 1024 ? 610 : 740, mobile:phone, deviceScaleFactor:1 });
    const base = native ? "http://127.0.0.1:8083" : "http://127.0.0.1:8085";
    await call("Page.navigate", { url:base+"/studio/event?eventId="+id+"&section=guests&qaRole=organizer&qaLang=ro&w="+width });
    await until(el("guest-batches"), 50000);
    if (promo) await tap("studio-tab-codes");
    const list = promo ? "guest-codes" : "guest-batches";
    const row = native ? promo ? "flow-code-row" : "flow-guest-batch" : "studio-guest-row";
    const rows = el(list) + ".querySelectorAll('[data-testid=" + row + "]')";
    if (width === 1280 || width === 1680) {
      await until(el(list));
      if (width === 1280) {
        await until(el(list)+".innerText.includes('Nu exista invitatii')");
        await tap("studio-tab-codes");
        await until(el("guest-codes")+".innerText.includes('Nu exista coduri')");
        await tap("studio-tab-invites");
        await until(el(list));
        assert.ok(await evaluate("!!"+el(native?"flow-guests-add":"studio-guest-create")));
      } else {
        await until(rows+".length === 2");
        await capture(name+"-list");
        await tap(native ? "flow-guest-filter" : "studio-guest-filter");
        if (native) {
          await tap("studio-choice-tier-VIP");
          await tap("studio-apply-filters");
        } else {
          await evaluate("[...document.querySelectorAll('dialog fieldset button')].find(b=>b.innerText==='VIP').click()");
          await evaluate("document.querySelector('dialog footer button').click()");
        }
        await until(rows+".length === 1 && "+rows+"[0].innerText.includes('Parteneri')");
      }
      assert.equal(await evaluate("!!"+el(list+"-next")),false);
      console.log(name + " small/empty");
      continue;
    }
    await until(el(list)+" && "+rows+".length === 8");
    if (!phone) await until(el(list + "-search"));
    await delay(250);
    await capture(name + "-list");
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
    if (width === 1440) {
      assert.ok(!await evaluate("!!" + el(promo ? "guest-batches" : "guest-codes")), "only the selected list is mounted");
    }
    assert.ok(await evaluate(rows + "[0].offsetHeight <= 66"), "compact row");
    const first = promo ? "EARLY15" : "Parteneri";
    await tap(list+"-next");
    await until(rows+"[1].innerText.includes('"+(promo?"PROMO10":"Lot 10")+"')");
    assert.ok(await evaluate(el(list)+".scrollWidth <= "+el(list)+".clientWidth"), "long labels fit");
    await input(list+"-search",promo?"promo19":"Lot 19");
    await until(rows+".length === 1 && "+rows+"[0].innerText.includes('"+(promo?"PROMO19":"Lot 19")+"')");
    await input(list+"-search","missing");
    await until(el(list)+".innerText.includes('Niciun rezultat')");
    await input(list+"-search",promo?"early15":"Parteneri");
    await until(rows+".length === 1 && "+rows+"[0].innerText.includes('"+first+"')");
    await evaluate(rows+"[0].click()");
    if (!promo) {
      await until(el("guest-view-invitations"));
      assert.ok(!await evaluate("!!"+el("guest-ticket-list")), "expanding the lot only shows its summary");
      await capture(name+"-overview");
      await tap("guest-view-invitations");
      const tickets = el("guest-ticket-list");
      const footer = el("guest-batch-footer");
      const close = native ? el(phone?"guest-batch-close":"dashboard-menu-close") : "document.querySelector('[data-testid=guest-batch-panel] header button')";
      await until(footer + " && " + tickets + " && " + close);
      await delay(500);
      const positions = () => evaluate(`[${close}, ${tickets}, ${footer}].map(n=>{const r=n.getBoundingClientRect();return [Math.round(r.top),Math.round(r.bottom)]})`);
      if (native && phone) await until(footer + ".getBoundingClientRect().bottom <= innerHeight + 0.5");
      const before = await positions();
      assert.ok(before[0][0] >= 0 && before[0][1] <= before[1][0] && before[1][1] <= before[2][0] && before[2][1] <= await evaluate("innerHeight"), name+" bounds "+JSON.stringify(before));
      await evaluate(tickets+".scrollTop = 10000");
      await delay(200);
      assert.ok(await evaluate(tickets+".scrollTop > 0"),name+" invitation list scrolls");
      assert.deepEqual(await positions(),before,name+" header and footer stay fixed");
      assert.ok(await evaluate(tickets+".innerText.includes('66')"), "bulk actions span all pages");
      await capture(name+"-scrolled");
      if (phone) {
        const offset = await evaluate(tickets+".scrollTop");
        await tap(native ? "flow-guests-batch" : "studio-guest-revoke");
        if (native) {
          await tap("flow-guests-cancel");
          await until("!"+el("flow-guests-cancel"));
        }
        else await evaluate("document.querySelector('[data-testid=studio-guest-confirm]').closest('dialog').querySelector('header button').click()");
        await until(tickets+" && Math.abs("+tickets+".scrollTop-"+offset+") < 2");
        assert.deepEqual(await evaluate("window.revoked"), [], "cancel does not revoke invitations");
      }
      await tap("guest-tickets-next");
      await until(tickets+".innerText.includes('Invitația 9') && !"+tickets+".innerText.includes('Invitația 1\\n')");
      assert.equal(await evaluate(tickets+".scrollTop"),0,"new page starts at the first invitation");
    } else await until(el(list)+".innerText.includes('Dezactiveaz')");
    await capture(name+"-expanded");
    if (width === 1440 && !promo) {
      await tap(native ? "flow-guests-batch" : "studio-guest-revoke");
      assert.deepEqual(await evaluate("window.revoked"), [], "confirmation required");
      await tap(native ? "flow-guests-confirm" : "studio-guest-confirm");
      await until("window.revoked.length >= 66");
      const expected = Array.from({length:100}, (_, i) => i).filter(i => i % 3).map(i => "ticket-0-" + i);
      assert.deepEqual(await evaluate("window.revoked.slice().sort()"), expected.sort());
    } else if (promo) await evaluate(rows+"[0].click()");
    else {
      if (native) await tap(phone ? "guest-batch-close" : "dashboard-menu-close");
      else await evaluate("document.querySelector('[data-testid=guest-batch-panel] header button').click()");
      await until("!"+el("guest-batch-footer"));
      await until(el("guest-view-invitations"));
    }
    await tap(native?"flow-guests-add":"studio-guest-create",0);
    const field = native ? promo ? "flow-code" : "flow-guest-name" : "studio-guest-name";
    await until(el(field));
    await delay(450);
    await capture(name);
    console.log(name);
    const extra = promo ? "guest-schedule" : "guest-increment";
    if (!await evaluate("!!"+el(extra))) { missing.push(name); continue; }
    await input(field, promo?"vip20":"Lista VIP");
    const submit = !native ? "document.querySelector('dialog [data-testid=studio-guest-create]')" :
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
    await until(submit + " && !" + submit + ".disabled && " + submit + ".getAttribute('aria-disabled') !== 'true'");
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

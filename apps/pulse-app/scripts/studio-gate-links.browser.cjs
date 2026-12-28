// Local simulated organizer and staff journeys. Next.js on 8085, Expo Web on 8083.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const account = require("./studio-account-fixture.cjs");

function install(seed, lang, id) {
  if (!["http://127.0.0.1:8083", "http://127.0.0.1:8085"].includes(location.origin)) return;
  seed(lang);
  localStorage.setItem("i18nextLng", lang);
  const original = window.fetch;
  const time = hours => new Date(Date.now() + hours * 3600000).toISOString();
  const event = { id, title: "After Dark", organizerId: id.slice(0,-2) + "01", status: "published",
    locationName: "Piața Unirii", startTime: time(-4), endTime: time(12), ticketTypes: [] };
  const path = "/dashboard/ticket-validation/events/" + id + "/quick-access";
  const gate = (key, label, from, until) => ({
    id: id.slice(0,-2) + key, label, startsAt: time(from), endsAt: time(until), createdAt: time(-5),
  });
  const gates = [gate(30, "Intrare VIP", -1, 4), gate(31, "Terasă", 2, 8),
    gate(32, "Personal", -4, -2), {...gate(33, "Invitați", -2, 6), revokedAt: time(-1)}];
  window.qa = { creates: [], deletes: [], validations: [], copies: 0 };
  const sessionToken = "temporary-fixture-session";
  const url = location.origin + "/scan#token=" + "a".repeat(64);
  Object.defineProperty(navigator, "clipboard", {value: {writeText: async value => {
    if (value !== url || window.qa.deny) throw Error("Clipboard unavailable");
    window.qa.copies++;
  }}});
  window.fetch = async (input, init) => {
    const route = new URL(input instanceof Request ? input.url : input, location.href).pathname.split("/api/v1")[1];
    const method = init?.method || input.method || "GET";
    const body = async () => JSON.parse(init?.body ?? await input.clone().text());
    if (route === "/dashboard/events") return Response.json([event]);
    if (route === "/wardrobe/events/" + id) return Response.json({eventId:id,canManage:true,staff:[]});
    if (route === path && method === "GET") return Response.json(gates);
    if (route === path && method === "POST") {
      const row = await body();
      window.qa.creates.push(row);
      await new Promise(resolve => setTimeout(resolve, 260));
      gates.unshift({...gate(34, "", 0, 0), ...row});
      return Response.json({...gates[0],url}, {status:201});
    }
    if (route?.startsWith(path + "/") && method === "DELETE") {
      const row = gates.find(item => route === path + "/" + item.id);
      row.revokedAt = time(0);
      window.qa.deletes.push(row.label);
      return new Response(null,{status:204});
    }
    if (route === "/ticket-validation/quick-access/session") {
      if ((await body()).token !== "a".repeat(64)) return Response.json({}, {status:403});
      return Response.json({ sessionToken, label:"Intrare VIP", eventTitle:event.title, locationName:event.locationName, expiresAt:time(5) });
    }
    if (route === "/ticket-validation/quick-access/validate") {
      const auth = new Headers(init?.headers || input.headers).get("authorization");
      window.qa.validations.push(auth === "Bearer " + sessionToken && (await body()).validationHash === "b".repeat(64));
      if (window.qa.revoke) return Response.json({}, {status:403});
      return Response.json({status:window.qa.validations.length === 1 ? "valid" : "already_validated",
        ticketId:id,ticketType:"VIP",eventTitle:event.title,validatedAt:time(0)});
    }
    return original(input,init);
  };
}

withBrowser(async ({call, evaluate, until, capture, delay, errors, click, input}) => {
  const id = "00000000-0000-4000-8000-000000000010";
  const lang = process.env.SPOTTR_TEST_LANGUAGE || "ro";
  await call("Network.enable");
  await call("Network.setBlockedURLs", {urls:["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"]});
  await call("Page.addScriptToEvaluateOnNewDocument", {source:"("+install+")("+account+",'"+lang+"','"+id+"')"});
  const el = key => "document.querySelector('[data-testid="+key+"]')";
  for (const app of ["next","expo"]) {
    if (process.argv[2] && process.argv[2] !== app) continue;
    const expo = app === "expo", base = "http://127.0.0.1:" + (expo ? 8083 : 8085);
    const prefix = expo ? "flow-team-" : "studio-";
    for (const [width,height] of [[1366,820],[820,1000],[390,844],[320,680]]) {
      const check = async step => {
        await delay(320);
        await capture(["gate",app,step,width,lang].join("-"));
        assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth+1"), "horizontal overflow");
      };
      await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:width<600});
      await call("Page.navigate",{url:base+"/studio/team?eventId="+id+"&qaRole=organizer&tab=links&width="+width});
      const open = expo && width<760 ? "flow-gate-link" : prefix+"gate";
      await until("location.search.includes('width="+width+"') && "+el(open),45000);
      await delay(460);
      await click(open);
      await until("document.body.innerText.includes('Intrare VIP')");
      await delay(380);
      await input(expo?"flow-gate-name":"studio-gate-title","Nord");
      for (const type of ["keyDown","keyUp"])
        await call("Input.dispatchKeyEvent",{type,key:"Enter",code:"Enter",windowsVirtualKeyCode:13});
      await check("form");
      assert.equal(await evaluate("qa.creates.length"),0);
      const make = prefix+"gateMake";
      await click(make);
      await until("qa.creates.length>0",3000);
      await evaluate(el(make)+"?.click()");
      assert.equal(await evaluate("qa.creates.length"),1,"One press should create a link");
      await until(el(prefix+"gateCopy"));
      await check("created");
      assert.ok(!await evaluate("document.body.innerText.includes('token=')"));
      if(!expo){
        await click("studio-gateQR");
        await until(el("studio-gateQR")+".getAttribute('aria-expanded')==='true'");
        await check("temporary-qr");
        await click("studio-gateQR");
      }
      assert.equal(await evaluate("qa.creates[0].label"),"Nord");
      assert.equal(await evaluate("qa.creates.length"),1);
      if (width === 390) {
        await evaluate("qa.deny=true");
        await click(prefix+"gateCopy");
        await until("document.body.innerText.includes('clipboard')");
        assert.ok(!await evaluate("!!"+el(prefix+"gateCopied")));
        await evaluate("qa.deny=false");
      }
      await click(prefix+"gateCopy");
      await until("qa.copies===1");
      await until(el(prefix+"gateCopied"));
      await click("gate-new");
      await until(el(make));
      if(!expo) {
        await delay(350);
        for(const type of ["keyDown","keyUp"]) await call("Input.dispatchKeyEvent",{type,key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
        await until("!"+el(make));
      }
      await until(el("gate-history"));
      assert.ok(await evaluate(el("gate-history")+".scrollWidth <= "+el("gate-history")+".clientWidth+1"));
      await evaluate(el("gate-history")+".scrollIntoView({block:'center'})");
      await check("history");
      const revoke = expo ? "flow-access" : "studio-access";
      assert.equal(await evaluate("document.querySelectorAll('[data-testid="+revoke+"]').length"),3);
      await click(revoke);
      await until(el(prefix+"memberRemove"));
      await delay(380);
      assert.equal(await evaluate("qa.deletes.length"),0);
      await click(prefix+"memberRemove");
      await until("document.querySelectorAll('[data-testid="+revoke+"]').length===2");
      assert.deepEqual(await evaluate("qa.deletes"),["Nord"]);
      await call("Page.navigate",{url:base+(expo?"/scan?token=":"/scan#token=")+"a".repeat(64)});
      await until("location.pathname==='/scan' && document.body.innerText.includes('Intrare VIP') && "+el("scanner-manual-toggle"),45000);
      await check("staff");
      assert.ok(!await evaluate("(location.search+location.hash).includes('token=')"));
      if (!expo && width === 820) {
        await until("document.querySelector('main video')?.readyState >= 2",20000);
        await check("camera");

        assert.deepEqual(await evaluate("qa.validations"),[]);
      }
      const validate = async () => {
        if (!expo && await evaluate("!!"+el("scanner-next"))) await click("scanner-next");
        await click("scanner-manual-toggle");
        await delay(400);
        await input("scanner-code-input","b".repeat(64));
        await click("scanner-validate");
      };
      await validate();
      await until(el("scanner-result"));
      await check("admitted");
      assert.deepEqual(await evaluate("qa.validations"),[true]);
      if (width === 390) {
        await delay(1600);
        await validate();
        await until("/Deja validat|Already scanned|Deja folosit|Already used/.test("+el("scanner-result")+"?.innerText)");
        await evaluate("qa.revoke=true");
        await delay(1600);
        await validate();
        await until("qa.validations.length===3 && !"+el("scanner-manual-toggle"));
        assert.ok(!await evaluate("!!"+el("scanner-result")));
        await check("revoked");
      }
      console.log("PASS",app,width,"create, copy, revoke, temporary scan");
    }
  }
  assert.deepEqual(errors,[]);
}, {fakeCamera:true}).catch(error=>{console.error(error);process.exitCode=1;});

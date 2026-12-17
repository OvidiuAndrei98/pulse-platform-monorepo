// Next on 8084 and a local Expo Web export via SPOTTR_WEB_DIST. No external API.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

function fixture(language) {
  localStorage.setItem("i18nextLng",language);
  localStorage.setItem("pulse_token","studio-browser-test");
  localStorage.setItem("spottr.home.city.v1","Bucuresti");
  sessionStorage.setItem("spottr:home-location-requested","1");
  const load = window.fetch;
  const id = "00000000-0000-4000-8000-000000000010";
  window.updates = [];
  window.fetch = async (input, options={}) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname.split("/api/v1")[1];
    if (path === "/dashboard/events/"+id && options.method === "POST") window.updates.push(JSON.parse(options.body));
    const response = await load(input, options);
    if (path !== "/dashboard/events" && path !== "/dashboard/events/"+id) return response;
    const year = new Date().getUTCFullYear()+1;
    const decorate = event => ({...event, startTime:year+"-12-20T18:00:00Z",endTime:year+"-12-22T03:00:00Z",
      ticketTypesRevision:"fixture", ticketTypes:event.ticketTypes.map(t => ({...t,ticketsSold:0})),
      stats:{...event.stats,totalTicketsSold:0,totalRevenueRon:0}});
    const result = await response.json();
    return Response.json(Array.isArray(result) ? result.map(decorate) : decorate(result));
  };
}

async function check(client, language) {
  await withBrowser(async ({base, call, evaluate, until, capture, delay, click, errors})=>{
    const expo = client==="expo";
    const origin = expo ? base : "http://127.0.0.1:8084";
    const find = id => 'document.querySelector("[data-testid='+id+']")';
    // The Expo stack keeps the underlying editor mounted under a ticket detail.
    const press = async id => {
      await until(find(id));
      await delay(250);
      if (id === "flow-advance") await evaluate("Array.from(document.querySelectorAll('[data-testid=flow-advance]')).at(-1).click()");
      else await click(id);
      await delay(500);
    };
    const advance = expo ? "flow-advance" : "studio-editor-next";
    const size = (width,height) => call("Emulation.setDeviceMetricsOverride",{width,height,mobile:false,deviceScaleFactor:1});
    await call("Network.enable");
    await call("Network.setBlockedURLs", {urls:["https://*","http://localhost:8080/*","http://127.0.0.1:8080/*"]});
    await call("Page.addScriptToEvaluateOnNewDocument",{source:`
      (${install.toString()})({count:1, capacity:50, ticketSales:true, language:"${language}"});
      (${fixture.toString()})("${language}");
    `});
    await size(1440,960);
    await call("Page.navigate",{url:origin+"/studio/event?eventId=00000000-0000-4000-8000-000000000010&section=summary&qaRole=organizer&qaLang="+language});
    await until(find("studio-mEdit"),80000);
    await click("studio-mEdit");
    await until(find(advance),40000);
    await click(advance);
    await until(find("studio-program"));
    await click("studio-program");
    const choice = 'Array.from(document.querySelectorAll("[role=option]")).find(x=>x.innerText.includes("'+(language==="ro"?"Program continuu":"Continuous program")+'"))';
    await until(choice);
    await evaluate(choice+".click()");
    await until(find("studio-session-1"));
    assert.equal(await evaluate("!!"+find("studio-session-2")),false);
    const preview = await evaluate(find("studio-program-preview")+".innerText");
    assert.match(preview,/20.*21/);
    await press("studio-session-1");
    await press("studio-cutoff-1");
    await press("studio-duplicate-1");
    await press("studio-remove-session-2");
    await press("studio-session-1");
    for (const [width,height] of [[320,680],[390,844],[430,930],[820,1080],[1440,960]]) {
      await size(width,height);
      await delay(450);
      await evaluate(find("studio-session-1")+'.scrollIntoView({block:"center"})');
      await delay(180);
      assert.equal(await evaluate("document.body.scrollWidth <= innerWidth"),true,client+" overflow "+width);
      await capture("program-"+client+"-"+language+"-"+width);
    }
    await press(advance);
    await press(expo?"flow-tier-0":"studio-tier-0");
    await press(advance);
    await until("document.body.innerText.includes("+JSON.stringify(language==="ro"?"Alege cel puțin o sesiune":"Choose at least one session")+")");
    await press("studio-tier-session-1");
    await press(advance);
    await press(advance);
    await delay(450);
    await press(expo?"flow-advance":"studio-editor-save");
    await until("window.updates.length");
    const [saved] = await evaluate("window.updates");
    assert.equal(saved.program.mode,"continuous");
    assert.equal(saved.program.sessions.length,2);
    const second = saved.program.sessions[1];
    assert.deepEqual(saved.ticketTypes[0].sessionIds,[second.id]);
    assert.ok(second.date.endsWith("-12-21"));
    assert.equal(second.startTime.slice(11,16),"04:00");
    assert.equal(second.lastEntryAt,second.endTime);
    assert.deepEqual(errors,[]);
    console.log(client,language,"two confirmed nights, duplication, cutoff, tier validation and save passed");
  });
}

(async()=>{
  for (const client of process.argv[2] ? [process.argv[2]] : ["next","expo"])
    for (const language of process.argv[3] ? [process.argv[3]] : ["ro","en"]) await check(client,language);
})().catch(error=>{console.error(error);process.exitCode=1;});

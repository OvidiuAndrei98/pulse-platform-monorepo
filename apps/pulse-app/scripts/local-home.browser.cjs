const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { localHomeFixture, localHomePosters } = require("./helpers/localHomeFixture.cjs");
const origin = process.env.NAVIGATION_TEST_URL || "http://127.0.0.1:8084";
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname)) throw Error("A local fixture server is required");
const output = path.join(__dirname, "../../../.dev/local-home-web");

function bootstrap(fixture, makePosters) {
  const mode = new URLSearchParams(location.search).get("qa") || "organic";
  localStorage.setItem("i18nextLng", "en");
  if (mode === "account" || mode === "operator") localStorage.setItem("pulse_token", "synthetic-home-qa");
  else localStorage.removeItem("pulse_token");
  const denied = mode === "unknown" || mode === "operator";
  if (denied) { localStorage.removeItem("spottr:home-city"); sessionStorage.removeItem("spottr:home-location-requested"); }
  Object.defineProperty(navigator.permissions, "query", {value: async () => ({state: denied ? "denied" : "granted"})});
  Object.defineProperty(navigator.geolocation, "getCurrentPosition", {value: ok => ok({coords: {latitude:44.4268, longitude:26.1025, accuracy:10}})});
  const {events, premium, standard} = fixture(Date.now());
  const posters = makePosters();
  document.addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style"); style.textContent = "nextjs-portal{display:none!important}";
    document.head.append(style);
  });
  const account = {id: "local-home-account", username: "Alex", role: mode === "operator" ? "organizer" : "user", preferredLanguage: "en", email:"alex@example.test"};
  window.homeQA = {mode, requests: [], metrics: [], failSave: false};
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.origin);
    if (!url.pathname.includes("/api/v1/")) return realFetch(input,init);
    const qa = window.homeQA, route = url.pathname.split("/api/v1")[1], city = url.searchParams.get("homeCity");
    const page = Number(url.searchParams.get("page") || 1), method = init?.method || "GET";
    const headers = {"Content-Type": "application/json"};
    if (city && qa.mode !== "old-api") headers["X-Spottr-Home-City"] = city;
    const respond = (data, status=200) => new Response(JSON.stringify(data), {status, headers});
    qa.requests.push({route, page, city});
    if (route === "/users/me") return respond(account);
    if (route.startsWith("/profiles/")) return respond({id:events[0].organizerId, username:"Night Sessions", role:"organizer", relationship:"none"});
    if (route.includes("/organizer")) return respond({companyName:"Night Sessions",isVerified:true, verificationStatus:"approved"});
    if (route === "/notifications") return respond({items:[],unreadCount:0});
    if (route === "/wardrobe/mine") return respond({deposits:[],staffAccess:false});
    if (route === "/users/me/home-genres") {
      if (method === "PUT") {
        if (qa.failSave) return respond({},503);
        sessionStorage.setItem("qa-account-genres",init.body);
      }
      return respond(JSON.parse(sessionStorage.getItem("qa-account-genres") || '{"genres":[]}'));
    }
    const images = await posters;
    events.forEach((event,index) => { event.bannerUrl = images[index % images.length]; });
    const rows = qa.mode === "empty" || city && city !== "Bucuresti" ? [] : qa.mode === "small" ? [events[0],events[3]] : events;
    if (route === "/events") {
      if (city === "Bucuresti" && qa.holdCatalog) await new Promise(resolve => { qa.releaseCatalog = resolve; });
      return respond(rows.slice((page-1)*20,page*20));
    }
    if (route === "/promotions/active") {
      if (qa.mode === "failure") return respond({},503);
      return respond(qa.mode === "premium" ? [premium,standard] : qa.mode === "small" || !rows.length ? [] : [standard]);
    }
    if (route.startsWith("/promotions/") && route.endsWith("/track")) { qa.metrics.push({route,...JSON.parse(init.body)}); return respond({}); }
    if (route.endsWith("/favorite")) { const event = events.find(e => route.includes(e.id)); if(event) event.stats.isFavorited = method === "POST"; return respond({}); }
    if (route.endsWith("/social")) return respond({friends:[],goingCount:0,interestedCount:0});
    if (route.startsWith("/events/")) return respond(events.find(event => route === "/events/" + event.id) || []);
    return respond([]);
  };
}

withBrowser(async ({call, evaluate, until, delay, errors}) => {
  fs.mkdirSync(output, {recursive:true});
  await call("Page.addScriptToEvaluateOnNewDocument", {source: "(" + bootstrap.toString() + ")(" + localHomeFixture.toString() + "," + localHomePosters.toString() + ")"});
  const go = async mode => { await call("Page.navigate", {url: origin + "/?qa=" + mode}); await until("window.homeQA && document.querySelector('[data-home-section=music]')", 45_000); };
  const shot = async name => {
    await delay(350);
    const result = await call("Page.captureScreenshot", {format:"png"});
    fs.writeFileSync(path.join(output, name + ".png"), Buffer.from(result.data, "base64"));
  };
  const hero = "document.querySelector('[data-home-hero]')";
  const title = "document.querySelector('[data-home-hero] h3')?.textContent";
  const editor = "document.querySelector('[role=dialog]')";
  const music = "document.querySelector('[data-home-section=music]')";
  const edit = async () => {
    await evaluate(music + ".querySelector('button').click()");
    await until(editor + "?.textContent.includes('Your genres') && " + hero + ".disabled");
  };
  const resize = (width,height) => call("Emulation.setDeviceMetricsOverride", {width,height,deviceScaleFactor:1,mobile: width < 600});
  await resize(375,812);
  await go("premium"); await until(hero + "?.dataset.homeHero === 'premium:52000000-0000-4000-8000-980000000001'");
  assert.equal(await evaluate("document.querySelectorAll('[data-home-section=music] a').length"),4);
  assert.equal(await evaluate("document.querySelector('button[aria-label=Notifications]')"),null);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('[data-home-section]')).map(section => [section.dataset.homeSection, section.querySelectorAll('[data-home-event]').length])"),
    [["music",0],["live",3],["tonight",8],["nearby",4],["upcoming",4]]);
  assert.ok(await evaluate("homeQA.requests.some(r => r.route === '/events' && r.city === 'Bucuresti' && r.page === 2)"));
  assert.equal(await evaluate("document.querySelector('button[aria-label*=rotation]')"),null);
  await shot("01-premium-mobile");
  await go("organic"); await until(hero + "?.dataset.homeHero.startsWith('organic:')");
  await until(hero + " && " + title + " === 'Chromatic Frequencies'");
  await until(title + " !== 'Chromatic Frequencies'",7_500);
  const second = await evaluate(title);
  await evaluate("document.querySelector('button[aria-label*=rotation]').click()");
  await delay(5150);
  assert.equal(await evaluate(title),second,"Manual pause survives a full interval");
  await evaluate("document.querySelector('button[aria-label*=rotation]').click()");
  const beforeSwipe = await evaluate(title);
  const point = await evaluate("(() => {const r=" + hero + ".getBoundingClientRect();return {x:r.x+r.width*.7,y:r.y+r.height*.54}})()");
  await call("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
  await call("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[point]});
  await call("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:point.x-90,y:point.y+2}]});
  await call("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await until(title + " !== " + JSON.stringify(beforeSwipe));
  assert.equal(await evaluate("location.search.includes('eventId=')"), false, "A swipe changes the slide without opening its detail");
  await shot("02-organic-mobile");
  await edit(); await shot("03-genres-editor");
  const sheetSlide = await evaluate(title);
  await delay(5150);
  assert.equal(await evaluate(title),sheetSlide,"Rotation pauses in the sheet. " + await evaluate("JSON.stringify({disabled:" + hero + ".disabled,dialog:" + editor + "?.textContent})"));
  await evaluate(editor + ".querySelector('button[aria-pressed=true]').click()");
  await evaluate(editor + ".querySelector('button[aria-label]').click()");
  await until("!" + editor);
  assert.equal(await evaluate(music + ".querySelectorAll('a').length"),4);
  await evaluate("document.querySelector('[data-home-section=nearby]').scrollIntoView({block:'start'})");
  await shot("04-nearby-grid-upcoming");
  await evaluate("window.scrollTo({top:0,behavior:'instant'})");
  const initial = await evaluate(title);
  await evaluate(hero + ".click()"); await until("location.search.includes('eventId=')");
  await shot("05-event-details"); await evaluate("history.back()");
  await until("!location.search.includes('eventId=') && " + title + " && " + title + " !== " + JSON.stringify(initial));
  await shot("06-return-from-detail");
  assert.ok(await evaluate("homeQA.metrics.every(m => m.metric !== 'click')"),"Opening an organic hero records no paid click");
  await evaluate(music + ".querySelector('a').click()");
  await until("location.pathname === '/events' && document.querySelector('[data-event-card]')",45_000);
  assert.ok(await evaluate("location.search.includes('home=genre') && location.search.includes('categories=TECHNO') && !location.search.includes('date=')"));
  await shot("07-genre-results");
  await resize(1280,900);
  await go("small"); await until(hero + "?.dataset.homeHero.startsWith('organic:')");
  await shot("08-small-city-desktop");
  await go("empty"); await until("document.body.innerText.includes('No upcoming or live events')");
  assert.equal(await evaluate("document.querySelectorAll('[data-home-event]').length"),0);
  await shot("09-empty-desktop");
  await resize(320,700);
  await go("unknown"); await until("document.querySelector('[data-testid=home-city]')");
  assert.equal(await evaluate(hero),null);
  await shot("10-unknown-small-mobile");
  await evaluate("document.querySelector('[data-testid=home-city]').click()");
  await until("document.querySelector('[role=option][data-value=Bucuresti]')");
  await evaluate("document.querySelector('[role=option][data-value=Bucuresti]').click()");
  await until(hero + "?.dataset.homeHero.startsWith('organic:')");
  assert.ok(await evaluate("document.body.innerText.includes('Saved location')"));
  assert.equal(await evaluate("document.querySelector('[data-home-section=nearby]')"),null);
  await go("unknown");
  await until("document.body.innerText.includes('Location access is off')");
  await evaluate("homeQA.holdCatalog=true;document.querySelector('[data-testid=home-city]').click()");
  await until("document.querySelector('[role=option][data-value=Bucuresti]')");
  await evaluate("document.querySelector('[role=option][data-value=Bucuresti]').click()");
  await until("homeQA.releaseCatalog");
  await evaluate("document.querySelector('[data-testid=home-saved-city]').click()");
  await until("document.querySelector('[data-testid=home-city]')");
  await evaluate("document.querySelector('[data-testid=home-city]').click()");
  await until("document.querySelector('[role=option][data-value=\"Cluj-Napoca\"]')");
  await evaluate("document.querySelector('[role=option][data-value=\"Cluj-Napoca\"]').click()");
  await until("document.body.innerText.includes('No upcoming or live events in Cluj-Napoca')");
  await evaluate("homeQA.holdCatalog=false;homeQA.releaseCatalog()");
  await delay(250);
  assert.equal(await evaluate(hero),null,"A delayed Bucharest catalog cannot replace Cluj");
  await go("failure"); await until("document.querySelector('[role=alert]')"); assert.equal(await evaluate(hero),null);
  await evaluate("homeQA.mode='organic';document.querySelector('[role=alert] button').click()");
  await until(hero + "?.dataset.homeHero.startsWith('organic:')");
  await go("old-api"); await until("document.querySelector('[role=alert]')"); assert.equal(await evaluate(hero),null);
  await go("premium"); await until(hero + "?.dataset.homeHero.startsWith('premium:')");
  await evaluate("window.heroBeforeReturn=document.querySelector('[data-home-hero]'); Object.defineProperty(document,'hidden',{value:true, configurable:true});document.dispatchEvent(new Event('visibilitychange'))");
  await until("window.heroBeforeReturn.disabled");
  await evaluate("homeQA.mode='organic';Object.defineProperty(document,'hidden',{value:false, configurable:true});document.dispatchEvent(new Event('visibilitychange'))");
  await until(hero + "?.dataset.homeHero.startsWith('organic:') && !" + hero + ".disabled");
  assert.ok(await evaluate("window.heroBeforeReturn === " + hero),"Campaign removal on foreground keeps the same hero surface");
  await go("account"); await until(hero + "?.dataset.homeHero.startsWith('organic:')");
  await until("document.querySelector('button[aria-label=Notifications]')");
  const favoriteRow = "[data-home-section=live] article:first-child";
  await evaluate("document.querySelector('" + favoriteRow + " button[aria-pressed]').click()");
  await until("document.querySelector('" + favoriteRow + " button[aria-pressed=true]')");
  const id = await evaluate("document.querySelector('" + favoriteRow + "').dataset.homeEvent");
  assert.ok(await evaluate("Array.from(document.querySelectorAll('[data-home-event=\"" + id + "\"] button[aria-pressed]')).every(b=>b.getAttribute('aria-pressed')==='true')"));
  assert.equal(await evaluate("location.search.includes('eventId=')"), false);
  await edit(); await evaluate(editor + ".querySelector('button[aria-pressed=true]').click()");
  await evaluate("Array.from(" + editor + ".querySelectorAll('button')).find(b => b.textContent.trim() === 'Pop').click()");
  await evaluate("homeQA.failSave=true;Array.from(" + editor + ".querySelectorAll('button')).find(b=>b.textContent === 'Save').click()");
  await until(editor + ".querySelector('[role=alert]')");
  await evaluate("homeQA.failSave=false;Array.from(" + editor + ".querySelectorAll('button')).find(b=>b.textContent === 'Save').click()");
  await until("!" + editor);
  assert.equal(await evaluate(music + ".querySelector('a').textContent"),"Pop");
  await evaluate("document.documentElement.style.fontSize='125%'");
  assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"),"Enlarged text at 320px fits");
  await go("small"); await until(hero + "?.dataset.homeHero.startsWith('organic:')");
  await edit(); await evaluate(editor + ".querySelector('button[aria-pressed=true]').click()");
  await evaluate("Array.from(" + editor + ".querySelectorAll('button')).find(b => b.textContent.trim() === 'Rock').click()");
  await evaluate("Array.from(" + editor + ".querySelectorAll('button')).find(b => b.textContent === 'Save').click()");
  await until("!" + editor);
  await go("small"); await until(music + ".querySelector('a')?.textContent === 'Rock'");
  assert.ok(await evaluate("!homeQA.requests.some(r => r.route === '/users/me/home-genres')"));
  await go("account"); await until(music + ".querySelector('a')?.textContent === 'Pop'");
  await go("operator"); await until("document.querySelector('[data-testid=wardrobe-card]') && document.querySelector('[data-testid=home-city]')");
  assert.equal(await evaluate(hero),null,"Cloakroom remains accessible without a discovery city");
  assert.deepEqual(errors.filter(e => !/HOME_CITY_UNCONFIRMED|Eroare la încărcarea|Failed to load resource/.test(String(e))),[]);
  console.log("PASS local Home mobile, desktop, premium, organic, return, draft cancel/save/retry, pagination, shortcuts, unknown/saved/empty, error and legacy API guards. Screenshots: " + output);
}).catch(error => { console.error(error); process.exitCode = 1; });


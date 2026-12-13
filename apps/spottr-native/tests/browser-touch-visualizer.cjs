// Local development preview, synthetic account, no requests to external services.
const assert = require("node:assert/strict");
const { withBrowser } = require("./browser-harness.cjs");

function install() {
  const user = { id:"00000000-0000-4000-8000-000000000001", username:"Touch QA",
    email:"touch@example.test", role:"user", preferredLanguage:"en", hasPassword:true, createdAt:"2026-01-01T00:00:00Z" };
  localStorage.setItem("spottr-native.session.v1", JSON.stringify({ token:"local-touch-test", user }));
  const original = window.fetch.bind(window);
  window.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const route = url.pathname.split("/api/v1")[1];
    if (url.pathname === "/health") return Response.json({status:"ok"});
    if (!route && url.origin === location.origin) return original(input, options);
    if (!route) throw Error("Blocked external request");
    if (route === "/errors") return new Response(null, {status:204});
    if (route === "/users/me") return Response.json(user);
    if (route === "/wardrobe/mine") return Response.json({deposits:[],staffAccess:false});
    if (route === "/notifications") return Response.json({items:[], unreadCount:0});
    return Response.json([]);
  };
}

withBrowser(async ({ call, evaluate, until, click, capture, delay, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", {urls:["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"]});
  await call("Page.addScriptToEvaluateOnNewDocument", {source:"("+install.toString()+")()"});
  await call("Emulation.setTouchEmulationEnabled", {enabled:true});
  await call("Page.navigate", {url:"http://127.0.0.1:8083/users/me"});
  const dot = "document.querySelector('[data-testid=dev-touch-point]')";
  const touch = (type, x, y) => call("Input.dispatchTouchEvent", {
    type:"touch"+type, touchPoints:x === undefined ? [] : [{x, y, id:1}],
  });
  const point = () => evaluate("(()=>{const el="+dot+",r=el.getBoundingClientRect();return [r.x+15,r.y+15,+getComputedStyle(el).opacity,getComputedStyle(el).pointerEvents]})()");
  try {
    await until("document.querySelector('[data-testid=dev-touch-switch]')", 48000);
    assert.equal(await evaluate("!!"+dot), false);
    await click("dev-touch-switch");
    await until(dot);
    await evaluate("window.scrollArea=document.querySelector('[data-testid=profile-logout]');while(scrollArea && !['auto','scroll'].includes(getComputedStyle(scrollArea).overflowY)) window.scrollArea=scrollArea.parentElement;scrollArea.scrollTop=0");
    await delay(350);
    await touch("Start", 205, 621);
    assert.deepEqual(await point(), [205,621,0.48,"none"]);
    for (let i=1;i<=8;i++) {
      await delay(35);
      await touch("Move",205,621-50*i);
    }
    // Chromium can coalesce the last move into the next input frame.
    await touch("Move",205,220);
    await delay(100);
    assert.ok(Math.abs((await point())[1]-221)<=1);
    assert.equal((await point())[2],0.48);
    assert.ok(await evaluate("scrollArea.scrollTop > 100"));
    await capture("touch-profile-scroll");
    await touch("End");
    await delay(220);
    assert.equal((await point())[2], 0);
    await touch("Start",80,430);
    await touch("Move",280,430);
    await delay(70);
    assert.deepEqual(await point(), [280,430,0.48,"none"]);
    await touch("Cancel");
    await touch("Start",50,210);
    await delay(180);
    assert.deepEqual(await point(), [50,210,0.48,"none"]);
    await touch("Cancel");
    await delay(210);
    assert.equal((await point())[2], 0);
    await click("profile-help-toggle");
    await until("document.querySelector('[data-testid=profile-support-contact]')");
    // Let the disclosure finish moving the switch before taking its coordinates.
    await delay(550);
    await evaluate("document.querySelector('[data-testid=dev-touch-switch]').scrollIntoView({block:'center'})");
    await delay(100);
    await click("dev-touch-switch");
    await until("!"+dot);
    await touch("Start",50,210);
    assert.equal(await evaluate("!!"+dot),false);
    await touch("End");
    assert.deepEqual(errors,[]);
    console.log("PASS dev switch, passive scroll, swipe, fade, rapid touch, cancel, actions and disable");
  } catch (error) {
    await capture("touch-test-error");
    throw error;
  }
}).catch(error=>{console.error(error.message.slice(0,800));process.exitCode=1;});

// Expo Web on 8083. API, gallery and upload responses remain isolated in Chrome.
const assert = require("node:assert/strict");
const path = require("node:path");
const { readFileSync } = require("node:fs");
const file = path.resolve(__dirname, "../assets/party-event.webp");

function install({ language, mode }) {
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const user = { id: id(1), role: "organizer", username: "Studio QA", email: "studio@example.test",
    preferredLanguage: language, hasPassword: true, createdAt: "2026-01-01T00:00:00Z" };
  const start = Date.now();
  const at = days => new Date(start + days * 86400000).toISOString();
  const event = { id: id(10), organizerId: user.id, title: "Test show", status: "published", category: "House",
    description: "An isolated event for Studio editor tests", locationName: "QA Club", city: "Bucuresti",
    googlePlaceId: "ChIJ-qa", latitude: 44, longitude: 26, startTime: at(-1), endTime: at(39),
    vibe: "Energetic", vatPercentage: 21, organizerAbsorbsServiceFee: false, ticketTypes: [], lineup: [],
    bannerUrl: "https://studio.invalid/cover.webp", stats: { totalTicketsSold: 1, totalTicketsScanned: 0, totalRevenueRon: 50 } };
  const past = { ...event, id: id(11), title: "Previous edition", startTime: at(-8), endTime: at(-7), status: "completed" };
  const draft = { ...event, id: id(12), title: "Saved draft", status: "draft", startTime: at(2), bannerUrl:"invalid-url" };
  const events = mode === "none" ? [] : mode === "past" ? [past] : mode === "draft" ? [draft] : [event, past, draft];
  localStorage.setItem("spottr-native.session.v1", JSON.stringify({ token: "local-editor-test", user }));
  const original = window.fetch.bind(window);
  window.writes = [];
  window.uploads = 0;
  window.picks = 0;
  document.addEventListener("click", e => {
    if (e.target?.type !== "file") return;
    e.preventDefault();
    window.picks++;
    window.gallery = e.target;
  }, true);
  window.fetch = (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const route = url.pathname.split("/api/v1")[1];
    if (url.pathname === "/health") return Response.json({status:"ok"});
    if (!route && (url.origin === location.origin || ["data:", "blob:"].includes(url.protocol))) return original(input, options);
    if (!route) throw Error("Blocked external request");
    if (route === "/errors") return new Response(null, {status:204});
    if (route === "/dashboard/uploads/event-banner") {
      window.uploads++;
      return window.failUpload ? Response.json({message:"Upload failed"}, {status:400}) :
        Response.json({url:"https://studio.invalid/next.webp"});
    }
    if (options.method && options.method !== "GET") window.writes.push(route);
    if (route === "/users/me") return Response.json(user);
    if (route === "/notifications") return Response.json({items:[], unreadCount:0});
    if (route.startsWith("/dashboard/organizer/profile/")) return Response.json({userId:user.id,
      verificationStatus:"approved", isVerified:true, stripeChargesEnabled:true, stripePayoutsEnabled:true});
    if (route === "/dashboard/events") return Response.json(events);
    if (route.endsWith("/cancellation-request")) return Response.json(null);
    if (route === "/dashboard/places/autocomplete") return Response.json([{placeId:"test", name:"Lobby", description:"Lobby, Iași"}]);
    if (route === "/dashboard/places/details") return Response.json({placeId:"test", name:"Lobby", lat:47, lng:27});
    for (const item of events) if (route === "/dashboard/events/" + item.id) return Response.json(item);
    if (route.endsWith("/operations")) return Response.json({eventId:route.split("/")[3], asOf:at(0), totalTicketsSold:1,
      totalRevenueBani:5000, scans:{totalTickets:1,totalScanned:0,minutes:Array(15).fill(0),duplicates:0,refusals:0,staff:1},
      cloakroom:{capacity:100,occupied:16,reserved:0,storedItems:0,zones:1,staff:0},
      social:{attributedTickets:0,shares:0,groups:0,confirmations:0,attributedRevenueBani:0}});
    return Response.json([]);
  };
}

async function check({call, evaluate, until, delay, errors, capture, onCDPEvent}) {
  const [mode = "all", language = "en", widthArg = "390"] = process.argv.slice(2);
  const width = Number(widthArg);
  const height = width >= 1300 ? 960 : width < 360 ? 568 : 844;
  await call("Emulation.setDeviceMetricsOverride", { width, height, mobile: width < 700, deviceScaleFactor: 1 });
  await call("Page.setInterceptFileChooserDialog", {enabled:true});
  await call("Network.enable");
  await call("Network.setBlockedURLs", {urls:["http://localhost:8080/*", "http://127.0.0.1:8080/*"]});
  const image = readFileSync(file, "base64");
  onCDPEvent(({method,params}) => {
    if (method !== "Fetch.requestPaused") return;
    const requestId = params.requestId;
    if (params.request.url.startsWith("https://studio.invalid/"))
      void call("Fetch.fulfillRequest", {requestId, responseCode:200, body:image,
        responseHeaders:[{name:"Content-Type",value:"image/webp"},{name:"Access-Control-Allow-Origin",value:"*"}]});
    else void call("Fetch.failRequest", {requestId,errorReason:"BlockedByClient"});
  });
  await call("Fetch.enable", {patterns:[{urlPattern:"https://*"}]});
  await call("Page.addScriptToEvaluateOnNewDocument", {source:"("+install.toString()+")("+JSON.stringify({mode, language})+")"});
  const el = id => `[...document.querySelectorAll('[data-testid="${id}"]')].reverse().find(n => n.offsetWidth && !n.closest('[aria-hidden=true]'))`;
  const exists = id => evaluate("!!" + el(id));
  const wait = id => until(el(id), 8000);
  const act = async (id, twice = false) => {
    await wait(id);
    await evaluate(`{const node=${el(id)}; node.click(); ${twice ? "node.click();" : ""}}`);
    await delay(310);
  };
  const field = async (id, value) => {
    await wait(id);
    await evaluate(`{const node=${el(id)};node.focus();node.select()}`);
    await call("Input.insertText", {text:value});
    await delay(140);
  };
  const text = id => evaluate(el(id) + (id === "flow-cover" ? '.getAttribute("aria-label")' : ".innerText"));
  const value = id => evaluate(el(id) + ".value");
  const shot = name => capture("editor-audit-" + language + "-" + width + "-" + name);
  // Stress web layout independently of physical iOS Dynamic Type.
  const enlarge = async () => {
    if (width >= 360) return;
    await evaluate(`{ const editor=${el("flow-editor")};
      for (const n of editor.querySelectorAll("div,input,textarea")) {
        if (n.dataset.enlarged || !n.matches("input,textarea") && !Array.from(n.childNodes).some(t=>t.nodeType===3 && t.data.trim())) continue;
        const css=getComputedStyle(n), size=parseFloat(css.fontSize), line=parseFloat(css.lineHeight);
        n.style.fontSize=1.3*size+"px";
        if (line) n.style.lineHeight=1.3*line+"px";
        n.dataset.enlarged="true";
      }
    }`);
    await delay(120);
  };
  const cancel = async () => {
    await evaluate('window.gallery.dispatchEvent(new Event("cancel"))');
    await delay(150);
  };
  const attach = async invalid => {
    const uploads = await evaluate("window.uploads");
    await evaluate("window.failUpload=" + invalid);
    const {root} = await call("DOM.getDocument");
    const {nodeId} = await call("DOM.querySelector", {nodeId:root.nodeId,selector:"input[type=file]"});
    await call("DOM.setFileInputFiles", {nodeId,files:[file]});
    await until("window.uploads > " + uploads);
    await wait(invalid ? "flow-cover-error" : "flow-remove-cover");
    await delay(150);
  };
  const back = () => act("flow-back");
  const reveal = async id => {
    await wait(id);
    await evaluate(el(id) + '.scrollIntoView({block:"nearest"})');
    await delay(120);
    const gap = await evaluate(`${el("flow-advance")}.getBoundingClientRect().top - ${el(id)}.getBoundingClientRect().bottom`);
    assert.ok(gap >= 0, "Visible " + id + " must clear the action bar, gap " + gap);
  };
  const pressPhoto = async label => {
    const point = await evaluate(`{ const r=${el("flow-cover")}.getBoundingClientRect();
      ({x:${label} ? r.right-46 : r.x+r.width/2, y:${label} ? r.top+27 : r.y+r.height*.66}) }`);
    const count = await evaluate("window.picks");
    for (const type of ["mousePressed","mouseReleased"])
      await call("Input.dispatchMouseEvent", { type, ...point, button:"left", clickCount:1 });
    await until("window.picks === " + (count + 1));
  };
  const row = n => "flow-event-row-00000000-0000-4000-8000-0000000000" + n;
  const source = "flow-source-00000000-0000-4000-8000-000000000011";
  const template = async () => {
    await wait("flow-input-name");
    assert.equal(await value("flow-input-name"), "Previous edition");
    assert.equal(await exists("flow-template"), false);
    assert.match(await text("flow-cover"), /Change|Schimbă/);
    await shot("template");
  };
  await call("Page.navigate", {url:"http://127.0.0.1:8083/dashboard/flow"});
  await until(el("flow-tab-events"), 45000);
  try {
    if (mode !== "all") {
      await act("flow-primary");
      if (mode === "past") {
        await wait("flow-start-scratch");
        await act("flow-template");
        await act(source);
        await act("flow-advance");
        await template();
        await back();
        await wait(source);
        await back();
        await wait("flow-start-scratch");
      } else {
        await wait("flow-input-name");
        assert.equal(await value("flow-input-name"), mode === "draft" ? "Saved draft" : "");
        assert.equal(await exists("flow-template"), false);
        assert.equal(await exists("flow-start-scratch"), false);
        if (mode === "draft") {
          await act("flow-advance");
          await wait("flow-cover-error");
          assert.equal(await evaluate("window.picks"), 0);
        }
        await shot(mode);
      }
      await back();
      await wait("flow-primary");
      assert.deepEqual(await evaluate("window.writes"), []);
      assert.deepEqual(errors, []);
      return;
    }
    await act("flow-tab-events");
    await act("flow-create");
    assert.ok(await exists("flow-start-scratch"), "Offer creation methods before opening any editable fields");
    assert.equal(await exists("flow-input-name"), false);
    await shot("start");
    await act("flow-start-scratch");
    await wait("flow-input-name");
    assert.equal(await exists("flow-template"), false);
    assert.equal(await value("flow-input-name"), "");
    assert.match(await text("flow-cover"), /Add photo|Adaugă/);
    await shot("scratch");
    await back();
    await act("flow-start-scratch", true);
    await field("flow-input-name", "Local draft title");
    await act("flow-cover", true);
    assert.equal(await evaluate("window.picks"), 1);
    await cancel();
    assert.equal(await value("flow-input-name"), "Local draft title");
    assert.equal(await exists("flow-remove-cover"), false);
    await pressPhoto(true);
    await attach(false);
    assert.match(await text("flow-cover"), /Change|Schimbă/);
    await act("flow-cover", true);
    await attach(true);
    assert.equal(await evaluate("window.picks"), 3);
    assert.ok(await exists("flow-remove-cover"));
    assert.equal(await value("flow-input-name"), "Local draft title");
    await shot("photo-error");
    await act("flow-remove-cover");
    assert.match(await text("flow-cover"), /Add photo|Adaugă/);
    await act("flow-advance");
    assert.equal(await evaluate("window.picks"), 3, "Validation never launches the picker");
    await back();
    await act("flow-save-local");
    await act("flow-discard");
    await act("flow-create");
    await act("flow-template");
    await act(source);
    await act("flow-advance");
    await template();
    await act("flow-advance");
    await wait("event-venue-trigger");
    await back();
    await wait("flow-input-name");
    assert.equal(await value("flow-input-name"), "Previous edition");
    await back();
    await wait(source);
    await back();
    await act("flow-start-scratch");
    await act("flow-resume");
    assert.equal(await value("flow-input-name"), "Local draft title");
    await back();
    await act("flow-discard");
    console.log("PASS method, scratch, upload, cancel, error, removal and separate drafts");
    await act("studio-tab-past");
    await act(row(11));
    await act("flow-edition-template");
    await template();
    await back();
    await wait("flow-edition-template");
    await back();
    await act("studio-tab-active");
    await act(row(10));
    await act("flow-edition-manageEvent");
    await wait("flow-manage-mDetails");
    await evaluate("void (window.manageMenu = " + el("flow-manage-mDetails") + ")");
    for (const [action, section] of [["mDetails","overview"], ["mLineup","lineup"], ["mTypes","tickets"]]) {
      await act("flow-manage-" + action);
      await wait("flow-summary-" + section);
      assert.equal(await evaluate("window.manageMenu.isConnected"), true, "Back must reveal the mounted Manage event menu");
      await back();
      await wait("flow-manage-mDetails");
      assert.equal(await evaluate("window.manageMenu === " + el("flow-manage-mDetails")), true);
    }
    await act("flow-manage-mOps");
    await act("flow-manage-mEntry");
    await wait("flow-manage-mGateStaff");
    await back();
    await wait("flow-manage-mEntry");
    await back();
    await wait("flow-manage-mOps");
    await back();
    await act("flow-edition-edit");
    await wait("flow-edit-2");
    assert.equal(await exists("flow-advance"), false, "Clean menu only has one Back");
    await act("flow-edit-0");
    await field("flow-input-name", "Test show ");
    await back();
    await wait("flow-advance");
    await act("flow-edit-0");
    await field("flow-input-name", "Test show");
    await back();
    await wait("flow-edit-0");
    assert.equal(await exists("flow-advance"), false, "Restoring the original title clears the unsaved state");
    await back();
    await wait("flow-edition-edit");
    await act("flow-edition-edit");
    await wait("flow-edit-0");
    await shot("edit");
    await act("flow-edit-2");
    await wait("flow-advance");
    await back();
    await act("flow-edit-0");
    await wait("flow-input-name");
    assert.equal(await exists("flow-lineup"), false);
    await pressPhoto(false);
    await cancel();
    assert.ok(await exists("flow-remove-cover"));
    assert.equal(await value("flow-input-name"), "Test show");
    await enlarge();
    const description = "Line 1\n" + "A new line in the event description\n".repeat(12) + "End";
    await evaluate(`{const name=${el("flow-input-name")}, description=${el("flow-input-description")};
      for (let i=0; i<10; i++) { name.focus(); description.focus(); }}`);
    await field("flow-input-description", description);
    assert.equal(await evaluate("document.activeElement === " + el("flow-input-description")), true);
    const gap = await evaluate(`${el("flow-advance")}.getBoundingClientRect().top - ${el("flow-input-description")}.getBoundingClientRect().bottom`);
    assert.ok(gap >= 0, "Focused description must be above the action bar, gap " + gap);
    await shot("details");
    await back();
    await wait("flow-advance");
    await act("flow-edit-0");
    assert.equal(await value("flow-input-description"), description);
    await back();
    await act("flow-edit-1");
    await wait("event-venue-trigger");
    assert.match(await text("flow-editor"), /40 days|40 de zile/);
    await reveal("event-venue-trigger");
    await act("event-venue-trigger");
    await field("event-venue-input", "Lobby");
    await wait("event-venue-test");
    await shot("venue");
    await act("event-venue-test");
    await wait("venue-address");
    await field("venue-address", "Strada Test 7");
    await field("venue-city", "Iași");
    await act("venue-confirm");
    await delay(420);
    assert.match(await text("event-venue-trigger"), /Lobby/);
    await delay(320);
    assert.ok(await evaluate(`${el("event-venue-trigger")}.getBoundingClientRect().bottom <= ${el("flow-advance")}.getBoundingClientRect().top`));
    await shot("dates");
    await back();
    await back();
    await act("flow-discard");
    await wait("flow-edition-cover");
    console.log("PASS past template, menu, lineup, multiline, duration and address search");
    assert.deepEqual(await evaluate("window.writes"), []);
    assert.deepEqual(errors, []);
  } catch (error) {
    await shot("failure");
    throw error;
  }
}
module.exports = check;
if (require.main === module) require("./browser-harness.cjs").withBrowser(check).catch(error => {
  console.error(error); process.exitCode = 1;
});

// Local synthetic sessions. No calls to Stripe or shared APIs.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const base = "http://127.0.0.1:8085";
const id = "00000000-0000-4000-8000-000000000001";

function install(eventId) {
  const short = new URLSearchParams(location.search).has("short");
  const account = { id: "00000000-0000-4000-8000-000000000009", username: "Studio QA",
    email: "studio@example.test", role: "organizer", preferredLanguage: "en", hasPassword: true, createdAt: "2026-01-01T00:00:00Z" };
  const event = { id: eventId, organizerId: account.id, title: "Test Circle", description: "Local event preview",
    category: "TECHNO", city: "Cluj-Napoca", locationName: "Room 02", bannerUrl:"/party-event.webp", startTime:"2026-01-02T18:00:00Z", endTime:"2099-01-02T18:00:00Z",
    status:"published", canManage:true, lineup:[{ id:"artist", name:"Local artist", stage:"Main", performanceTime:"23:00", source:"MANUAL" }],
    ticketTypes:[{id:"general", name:"General Access", capacity:40, ticketsSold:7, priceRon:80,
      startSales:"2025-12-01T08:00:00Z", endSales:"2099-01-02T18:00:00Z"}],
    stats:{goingCount:5, interestedCount:12, ticketHolderCount:4, totalTicketsScanned:3, totalTicketsSold:7} };
  if (short) event.endTime = new Date(Date.now() + 86400000).toISOString();
  if (new URLSearchParams(location.search).has("past")) {
    event.status = "completed";
    event.endTime = "2026-01-03T02:00:00Z";
  }
  localStorage.setItem("pulse_token", "studio-browser-test");
  localStorage.setItem("i18nextLng","en");
  window.qa = { calls:[], deletes:0 };
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.pathname === "/health") return Response.json({status:"ok"});
    if (!url.pathname.includes("/api/v1/")) {
      if (url.origin === location.origin) return original(input, init);
      throw new Error("External fetch blocked");
    }
    const route = url.pathname.split("/api/v1")[1];
    window.qa.calls.push(route);
    if (init?.method === "DELETE") window.qa.deletes++;
    if (route === "/users/me") return Response.json(account);
    if (route === "/spotify/search") return Response.json([{id:"1",name:"Test DJ",genres:["House"],spotifyUrl:"https://open.spotify.com/artist/123"}]);
    if (route === "/wardrobe/events") return Response.json([event,{...event,id:"00000000-0000-4000-8000-000000000002",title:"Room 2"}]);
    if (route === "/wardrobe/events/"+event.id) return Response.json({
      eventId:event.id,title:event.title,canManage:true,canRecover:true,accepting:true,eventEnded:false,
      unclaimedCount:0,unclaimedItems:0,zones:[],staff:[],deposits:[],nextCursor:"",audit:[],
    });
    if (route === "/dashboard/promotions/plans") return Response.json(short ?
      [{id:"full_week",days:7,placement:"feed",name:"Week",amountRon:250}] :
      [{id:"one_day",days:1,placement:"feed",name:"Feed",amountRon:50}]);
    if (route === "/users/me/billing-details") return Response.json({details:null});
    if (route === "/notifications") return Response.json({items:[],unreadCount:0});
    if (route === "/errors") return new Response(null,{status:204});
    if (route === "/dashboard/events" || route === "/dashboard/ticket-validation/events") return Response.json([event]);
    if (route === "/dashboard/events/"+event.id) return Response.json(event);
    if (route.endsWith("/cancellation-request")) return Response.json(null);
    if (route.includes("/organizer/profile/") || route.includes("/stripe/")) return Response.json({userId:account.id,isVerified:true, verificationStatus:"approved",companyName:"Local QA",cui:"RO1234"});
    if (route.includes("invoicing/settings")) return Response.json({connected:false});
    if (route.includes("reconcile")) return Response.json({campaignId:event.id,status:"cancelled"});
    if (route.endsWith("/operations")) return Response.json({ eventId:event.id, asOf:new Date().toISOString(),
      totalTicketsSold:0,totalRevenueBani:0,scans:{totalTickets:0,totalScanned:0,minutes:Array(15).fill(0),staff:0},
      cloakroom:{zones:0,staff:0,capacity:0,occupied:0,reserved:0,storedItems:0},
      social:{shares:0,groups:0,confirmations:0,attributedTickets:0,attributedRevenueBani:0} });
    return Response.json([]);
  };
}

withBrowser(async ({call, evaluate, until, delay, errors}) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", {urls:["https://*"]});
  await call("Page.addScriptToEvaluateOnNewDocument", {source:"("+install.toString()+")("+JSON.stringify(id)+")"});
  const test = name => "document.querySelector('[data-testid="+name+"]')";
  const legacy = ["dashboard-sidebar","dashboard-header","organizer-dashboard"].map(test).join(" || ");
  const navigate = async (path, target, element) => {
    console.log("checking",path);
    await call("Page.navigate",{url:base+path});
    await until("location.pathname==="+JSON.stringify(target)+" && "+test(element),45000);
    assert.equal(await evaluate("!!("+legacy+")"),false);
    for(const width of [390,1194,1440,320]){
      await call("Emulation.setDeviceMetricsOverride",{width,height:844,mobile:width<600,deviceScaleFactor:1});
      await delay(110);
      assert.ok(await evaluate("document.body.scrollWidth<="+width),path+" at "+width);
      // Some pages put the inset inside a sticky header, others on its parent.
      // Measure where header content starts, including both arrangements.
      if (width < 760 || ["studio-purchases", "studio-invoicing", "studio-finance", "validation-event-list"].includes(element)) {
        const [left, top] = await evaluate(`(() => {
          const header = [...document.querySelectorAll("main header")].find(node => node.offsetWidth);
          const rect = header.getBoundingClientRect();
          const style = getComputedStyle(header);
          return [rect.left, rect.top + parseFloat(style.paddingTop)].map(Math.round);
        })()`);
        assert.equal(top, 24, element + " top inset at " + width);
        if (width < 760) assert.equal(left, 20, element + " side inset at " + width);
      }
      if (element === "studio-live" || (element === "studio-edition" && width < 760)) {
        assert.ok(await evaluate(`{
          const hero = ${test(element)}.querySelector('h1').closest('section');
          const photo = hero.querySelector('img').getBoundingClientRect();
          const progress = [...hero.querySelectorAll('progress')].filter(n => n.offsetWidth);
          const sold = progress.find(n => n.max === 40);
          const bar = sold?.getBoundingClientRect();
          const title = hero.querySelector('h1').getBoundingClientRect();
          const date = hero.querySelector('time')?.getBoundingClientRect();
          const eventLink = hero.querySelector('h1').closest('a');
          eventLink?.focus({ preventScroll: true });
          const canOpen = !eventLink || (document.activeElement === eventLink &&
            eventLink.contains(document.elementFromPoint(photo.x + photo.width / 2, photo.y + photo.height / 2)));
          eventLink?.blur();
          const figures = [...sold.closest('button').parentElement.querySelectorAll('strong')].filter(n => n.offsetWidth);
          const reachable = n => {
            const box = n.getBoundingClientRect();
            return box.top > photo.top && box.bottom < bar.top &&
              document.elementFromPoint(box.x + box.width/2, box.y + box.height/2)?.closest('button,a') === n.closest('button,a');
          };
          ${width} < 760
            ? canOpen && progress.length === 1 && bar?.bottom <= photo.bottom && bar.top > photo.top &&
              figures.length === 2 && figures.every(reachable) &&
              title.top > photo.bottom && date.top > photo.bottom &&
              Math.abs(title.left - photo.left) < 1 && Math.abs(date.right - photo.right) < 1 &&
              [bar.left, figures[0].getBoundingClientRect().left].every(x => Math.abs(x - photo.left - 18) < 1) &&
              [bar.right, figures[1].getBoundingClientRect().right].every(x => Math.abs(photo.right - x - 18) < 1)
            : title.left > photo.right && bar?.top > photo.bottom;
        }`), "Sales progress on mobile artwork and below the desktop header at " + width);
      }
      if (process.env.SPOTTR_STUDIO_CAPTURE && ["studio-live","studio-edition","studio-invoicing","studio-purchases","studio-finance","stripe-account-panel"].includes(element)) {
        await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
        const screen = await call("Page.captureScreenshot", {format:"png"});
        const target = require("node:path").resolve(__dirname, "../../../.dev/flow-next-pg-" + element + "-" + width + ".png");
        require("node:fs").writeFileSync(target, Buffer.from(screen.data,"base64"));
      }
    }
  };
  await navigate("/dashboard","/studio","studio-live");
  await navigate("/dashboard/studio","/studio/account","studio-account");
  await navigate("/dashboard/events?filter=live&q=Circle","/studio/events","studio-catalog");
  assert.equal(await evaluate("document.querySelector('input').value"),"Circle");
  await navigate("/dashboard/events/"+id,"/studio/event","studio-edition");
  const click = async name => {
    await until(test(name));
    await evaluate(test(name)+".click()");
    await delay(120);
  };
  await call("Page.navigate", { url: base + "/studio/event?past=1&eventId=" + id });
  await until(test("studio-edition-manage"), 45000);
  await click("studio-edition-manage");
  await until(test("studio-edition-details"));
  assert.equal(await evaluate("document.body.innerText.includes('Event overview')"), false,
    "Manage event should not offer the previous screen as an action");
  assert.equal(await evaluate("!!" + test("studio-mEdit")), false);
  await click("studio-edition-details");
  await until(test("studio-summary-overview"));
  assert.equal(await evaluate("!!" + test("studio-summary-edit")), false);
  await click("studio-tool-back");
  await until(test("studio-edition-details"));
  await click("studio-tool-back");
  await until(test("studio-edition-manage"));
  console.log("PASS read-only event details and consecutive Back actions");
  // Two consecutive UI backs must restore the actual entries, not new copies of the same pages.
  await call("Page.navigate", { url: base + "/studio/event?eventId=" + id + "&from=studio-events" });
  await until(test("studio-edition-manage") + " && history.state?.__spottrNavigation?.id");
  const entry = () => evaluate("history.state.__spottrNavigation.id");
  const eventEntry = await entry();
  await click("studio-edition-manage");
  await until(test("studio-edition-details"));
  await until(test("studio-mEdit"));
  const menuEntry = await entry();
  await click("studio-edition-details");
  await until(test("studio-summary-overview"));
  await click("studio-tool-back");
  await until(test("studio-edition-details"));
  assert.equal(await entry(), menuEntry, "Back should restore the original Manage event entry");
  await click("studio-tool-back");
  await until(test("studio-edition-manage"));
  assert.equal(await entry(), eventEntry, "Back should restore the original event entry");
  console.log("PASS consecutive returns to Manage event and event");
  const management = "/dashboard/events/mobile?eventId="+id+"&section=admin";
  await navigate(management,"/studio/manage","studio-manage");
  // Wide Studio opens the desktop workspace. Re-enter the mobile alias after the resize.
  await call("Page.navigate",{url:base+management});
  for (const [action, section, label, panel] of [
    ["studio-edition-details", "overview", "Local event preview", "details"],
    ["studio-mLineup", "lineup", "Local artist", "lineup"],
    ["studio-mTypes", "tickets", "7 of 40 sold", "tickets"],
  ]) {
    await click(action);
    const summary = test("studio-summary-"+section);
    await until(summary);
    assert.ok(await evaluate(summary+".innerText.includes("+JSON.stringify(label)+")"));
    assert.ok(await evaluate("document.body.scrollWidth <= innerWidth"));
    if (section !== "lineup") {
      assert.deepEqual(await evaluate("Array.from("+summary+".querySelectorAll('dd'),n=>n.textContent)"),
        section === "overview" ? ["5","12","3"] : ["7","33","40"]);
    }
    await click("studio-summary-edit");
    await until(test("studio-editor-"+panel));
    const returnSteps = panel === "tickets" ? ["tickets", "date", "details"] : panel === "lineup" ? ["lineup", "details"] : ["details"];
    for (const step of returnSteps) {
      await until(test("studio-editor-" + step));
      await evaluate(test("studio-editor-"+step)+".querySelector('section > header button').click()");
    }
    await until(summary);
    await click("studio-tool-back");
    await until(test("studio-edition-details"));
  }
  console.log("PASS mobile Manage event summaries, editor sections and return to management");
  await click("studio-mNewPromo");
  await until(test("studio-placement-feed"));
  assert.equal(await evaluate("new URLSearchParams(location.search).get('eventId')"),id);
  await click("studio-promotion-back");
  await until(test("studio-mNewPromo"));
  await call("Page.navigate",{url:base+"/studio/manage?short=1&eventId="+id});
  await click("studio-mNewPromo");
  await until(test("studio-adv-no-period"));
  assert.equal(await evaluate("!!"+test("studio-placement-feed")),false);
  await click("studio-adv-history");
  await until(test("studio-promotion-figures"));
  await click("studio-promotion-back");
  await until(test("studio-adv-no-period"));
  await click("studio-adv-action");
  await until("new URLSearchParams(location.search).get('view')==='picker'");
  await click("studio-promotion-back");
  await until(test("studio-adv-no-period"));
  await click("studio-promotion-back");
  await until(test("studio-mNewPromo"));
  assert.equal(await evaluate("window.qa.calls.filter(path=>path.includes('checkout')).length"),0);
  console.log("PASS live promotion placement and no eligible period, history and event picker without checkout");
  await click("studio-edition-details");
  await click("studio-summary-more");
  await until(test("studio-edition-sheet"));
  const detailsDialog = test("studio-edition-sheet");
  assert.ok(await evaluate(`{
    const dialog = ${detailsDialog};
    dialog.scrollWidth <= dialog.clientWidth &&
      dialog.innerText.includes("General Access") && dialog.innerText.includes("Local artist") &&
      dialog.querySelector("progress")?.value === 7 && dialog.querySelector("progress").max === 40;
  }`), "Event details fit the screen and include ticket inventory and lineup");
  await evaluate(test("studio-delete-event")+".click()");
  await until("document.querySelector('dialog[open]') && !"+test("studio-delete-event"));
  await until("document.activeElement?.textContent === 'Cancel'");
  await call("Input.dispatchKeyEvent", {type:"keyDown", key:"Escape", code:"Escape", windowsVirtualKeyCode:27});
  await until("document.activeElement === "+test("studio-delete-event"));
  await evaluate(detailsDialog+".querySelector('footer button:last-child').click()");
  await until("!"+detailsDialog);
  assert.equal(await evaluate("window.qa.deletes"),0);
  await navigate("/dashboard/events/new","/studio/editor","studio-editor-details");
  const capture = async name => {
    await delay(220);
    assert.ok(await evaluate("Array.from(document.querySelectorAll('dialog[open]')).every(node=>node.scrollWidth<=node.clientWidth)"),name);
    if (!process.env.SPOTTR_STUDIO_CAPTURE) return;
    await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
    const screen = await call("Page.captureScreenshot",{format:"png"});
    const target = require("node:path").resolve(__dirname, "../../../.dev/flow-next-pg-" + name + "-390.png");
    require("node:fs").writeFileSync(target, Buffer.from(screen.data,"base64"));
  };
  const type = async (target,text) => {
    await evaluate("{const node="+target+";Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,"+
      JSON.stringify(text)+");node.dispatchEvent(new Event('input',{bubbles:true}));}");
    await delay(100);
  };
  await call("Emulation.setDeviceMetricsOverride",{width:390,height:844,mobile:true,deviceScaleFactor:1});
  assert.equal(await evaluate("!!document.querySelector('main select')"),false);
  for (const name of ["category","vibe"]) {
    await click("studio-"+name);
    await until(test("studio-choice"));
    await capture(name);
    await evaluate(test("studio-choice")+".querySelector('[aria-pressed]').click()");
    await until("!"+test("studio-choice"));
    assert.notEqual(await evaluate(test("studio-"+name)+".innerText"),"—");
  }
  await click("studio-open-lineup");
  await click("studio-add-artist");
  const artistSearch = "document.querySelector('dialog[open] input[type=search]')";
  await evaluate(artistSearch+".focus()");
  assert.ok(await evaluate(`{
    const input = ${artistSearch}, bar = input.parentElement;
    document.activeElement === input && bar.querySelector("svg") &&
      getComputedStyle(input).outlineStyle === "none" &&
      getComputedStyle(bar).outlineWidth === "2px" &&
      input.offsetHeight <= bar.clientHeight;
  }`), "Spotify focus encloses the icon and the input in one outline");
  await capture("artist-search");
  await click("studio-manual-artist");
  await type(test("studio-artist-name"),"Night Train");
  await evaluate("document.querySelector('dialog[open] [role=switch]').click()");
  await capture("artist-manual");
  await click("studio-artist-save");
  await click("studio-add-artist");
  await type(artistSearch,"test");
  await until(test("studio-artist-result"));
  await capture("artist-spotify");
  await evaluate(test("studio-artist-clear")+".focus()");
  await click("studio-artist-clear");
  await until(artistSearch+".value === '' && document.activeElement === "+artistSearch+" && !"+test("studio-artist-result"));
  await type(artistSearch,"test");
  await until(test("studio-artist-result"));
  await click("studio-artist-result");
  await click("studio-artist-save");
  await capture("lineup");
  const artists = "Array.from(document.querySelectorAll('[data-testid=studio-artist] strong'),node=>node.textContent)";
  assert.deepEqual(await evaluate(artists),["Night Train","Test DJ"]);
  await click("studio-artist");
  await type(test("studio-artist-name"),"Night Train 2");
  await click("studio-artist-save");
  assert.deepEqual(await evaluate(artists),["Night Train 2","Test DJ"]);
  await click("studio-artist");
  await click("studio-artist-remove");
  assert.deepEqual(await evaluate(artists),["Night Train 2","Test DJ"]);
  await click("studio-artist-confirm");
  assert.deepEqual(await evaluate(artists),["Test DJ"]);
  console.log("PASS Studio sheets, manual and Spotify artists, edit and confirmed removal");
  await navigate("/dashboard/events/"+id+"/edit","/studio/editor","studio-editor-details");
  await navigate("/dashboard/events/edit?eventId="+id,"/studio/editor","studio-editor-details");
  await navigate("/dashboard/ticket-validation","/studio/scan","validation-event-list");
  await navigate("/dashboard/company","/studio/account","studio-profile-panel");
  await navigate("/dashboard/wardrobe","/studio","studio-assignments");
  await navigate("/dashboard/wardrobe?eventId="+id,"/studio/desk","studio-setup");
  await call("Emulation.setDeviceMetricsOverride",{width:390,height:844,mobile:true,deviceScaleFactor:1});
  await evaluate("document.querySelector('[data-testid=studio-setup] section div button').click()");
  await until(test("wardrobe-setup-wizard"));
  const kind = "document.querySelector('input[name=wardrobe-setup-kind-0]')";
  await evaluate(kind+".nextElementSibling.click()");
  await until(test("studio-choice"));
  await capture("wardrobe-choice");
  await evaluate(test("studio-choice")+".querySelector('[data-value=coat]').click()");
  await until(kind+".value==='coat'");
  await navigate("/studio/team?eventId="+id,"/studio/team","studio-gate");
  await call("Emulation.setDeviceMetricsOverride",{width:390,height:844,mobile:true,deviceScaleFactor:1});
  await click("studio-gate");
  await until(test("studio-when-gateFrom"));
  await evaluate(test("studio-when-gateFrom")+".querySelector('button').click()");
  await until("document.querySelector('dialog[open] [data-day]')");
  await capture("gate-calendar");
  await evaluate("document.querySelector('dialog[open] [data-day][aria-pressed=true]').click()");
  await until("!document.querySelector('dialog[open]')");
  await type(test("studio-gate-title"),"Room 2");
  await until(test("studio-gateMake")+".matches(':enabled')");
  assert.equal(await evaluate(test("studio-when-gateFrom")+".querySelector('button').matches(':disabled')"),false);
  await navigate("/dashboard/profile","/studio/account","studio-account");
  for (const page of ["purchases","invoicing","finance"]) {
    await navigate("/dashboard/"+page,"/dashboard/"+page,"studio-"+page);
    assert.equal(await evaluate(test("studio-account-return")+".pathname"),"/studio/account");
  }
  await navigate("/dashboard?stripe=success","/dashboard/finance","stripe-account-panel");
  await until("!new URLSearchParams(location.search).has('stripe') && new URLSearchParams(location.search).get('view')==='stripe' && !"+test("stripe-account-panel")+".closest('[hidden]')");
  await navigate("/dashboard/promotions","/studio/promotions","studio-promotion");
  await call("Page.navigate",{url:base+"/dashboard/promotions?from=studio-promotion&plan=one_day&placement=feed&eventId="+id});
  await until("document.querySelector('#promotion-billing-city')",45000);
  await call("Emulation.setDeviceMetricsOverride",{width:390,height:844,mobile:true,deviceScaleFactor:1});
  await type("document.querySelector('#promotion-billing-city')","Bucuresti");
  const sector = "document.querySelector('#promotion-billing-sector')";
  await until(sector);
  await evaluate(sector+".click()");
  await until(test("studio-choice"));
  await capture("checkout-sector");
  await evaluate(test("studio-choice")+".querySelectorAll('[aria-pressed]')[1].click()");
  await until(sector+".dataset.value && !"+test("studio-choice"));
  assert.equal(await evaluate("window.qa.calls.filter(path=>path.includes('checkout')).length"),0);
  console.log("PASS Studio wardrobe advanced setup, gate date confirmation and checkout sector");
  await call("Page.navigate",{url:base+"/dashboard/promotions?payment=cancelled&campaignId="+id});
  await until("window.qa?.calls.some(path=>path.includes('reconcile'))",45000);
  assert.equal(await evaluate("window.qa.calls.filter(path=>path.includes('reconcile')).length"),1);
  await navigate("/dashboard/promotions?payment=success&campaignId=incorrect","/studio/promotions","studio-promotion");
  assert.equal(await evaluate("window.qa.calls.filter(path=>path.includes('reconcile')).length"),0);
  assert.deepEqual(errors,[]);
  console.log("PASS Studio destinations, deep links, Stripe and promotions callbacks");
}).catch(error=>{console.error(error);process.exitCode=1;});

// Isolated Studio draft. External requests (including Google) are blocked.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const eventId = "00000000-0000-4000-8000-000000000010";
function install(eventId, language) {
  const account = { id: "00000000-0000-4000-8000-000000000001", username: "Studio QA",
    email: "studio@example.test", role: "organizer", preferredLanguage: language, hasPassword: true, createdAt: "2026-01-01T00:00:00Z" };
  const event = {id:eventId,organizerId:account.id,title:"Spottr venue night",category:"House",city:"Bucuresti",vibe:"Energetic",
    description:"Test event to verify details for the selected venue.",startTime:"2035-10-15T18:00:00Z",endTime:"2035-10-16T06:00:00Z",locationName:"Initial venue",
    googlePlaceId:"ChIJ-original",latitude:44,longitude:26,status:"draft",vatPercentage:21,organizerAbsorbsServiceFee:false,canManage:true,
    ticketTypes:[{id:"00000000-0000-4000-8000-000000000011",name:"General access",priceRon:50,capacity:100,ticketsSold:0,startSales:"2025-01-01T00:00:00Z",endSales:"2035-10-16T06:00:00Z"}],lineup:[]};
  const item = {placeId:"ChIJ-qa",name:"Control Club",description:"Control Club, București"};
  if(location.pathname==="/studio/event")Object.assign(event,{
    status:"published",googlePlaceId:"",locationAddress:"Test 7",
    locationSelection:{kind:"venue",venueId:"club",expectedLocationRevision:1},
    association:{id:"link",eventId:event.id,venueId:"club",venueName:"Initial venue",revision:4,
      status:"disputed",reason:"Changed booking",canAppeal:true,origin:"manual"},
    stats:{totalTicketsSold:0,totalTicketsScanned:0,totalRevenueRon:0},
  });
  localStorage.setItem("spottr-native.session.v1",JSON.stringify({token:"studio-fixture",user:account}));
  localStorage.setItem("pulse_token","studio-browser-test");
  localStorage.setItem("i18nextLng",language);
  window.qa = {calls:[],saves:[],fail:false,slow:false,locationCalls:0,denied:true,offline:true};
  Object.defineProperty(navigator,"geolocation",{value:{
    getCurrentPosition(success,fail) {
      qa.locationCalls++;
      if (qa.denied) return fail({code:1});
      success({coords:{latitude:44.43218,longitude:26.10591,accuracy:3}, timestamp:Date.now()});
    },
  }});
  const original = window.fetch.bind(window);
  window.fetch = async (input,init={}) => {
    const url=new URL(input instanceof Request ? input.url : input, location.href);
    if(url.pathname==="/health") return Response.json({status:"ok"});
    if(!url.pathname.includes("/api/v1/")){
      if(url.origin===location.origin) return original(input,init);
      throw new Error("External fetch blocked");
    }
    const route=url.pathname.split("/api/v1")[1];
    if(route==="/users/me/venues" && init.method==="POST") {
      qa.appeal=JSON.parse(init.body);
      Object.assign(event.association,{reviewRequested:true,appealReason:qa.appeal.reason,revision:5,canAppeal:false});
      return Response.json({id:"link",revision:5,status:"disputed"});
    }
    if(route==="/users/me/venues") return Response.json({userId:account.id,management:true,selection:true,memberships:[]});
    if(route.includes("cancellation")) return Response.json(null);
    if(route==="/venues") {
      if (qa.offline) return Response.json({}, {status:503});
      const bounds=url.searchParams.has("west");
      const items=bounds || !url.searchParams.get("q") && qa.showClubs ? [{
        id:"club",name:"Nova",city:"București",address:"Test 7",latitude:44.4321,longitude:26.1061,
        status:"active",locationRevision:7,
      }] : [];
      return Response.json({management:true,selection:true,items});
    }
    if(route==="/users/me") return Response.json(account);
    if(route.includes("/organizer/profile/")) return Response.json({userId:account.id,isVerified:true,verificationStatus:"approved",stripeChargesEnabled:true,stripePayoutsEnabled:true});
    if(route==="/notifications") return Response.json({items:[],unreadCount:0});
    if(route==="/errors") return new Response(null,{status:204});
    if(route==="/dashboard/events" || route==="/dashboard/events/"+event.id) {
      if(init.method==="POST" || init.method==="PUT"){
        qa.saves.push(JSON.parse(init.body));
        return Response.json({...event,...qa.saves.at(-1)});
      }
      return Response.json(route.endsWith(event.id)?event:[event]);
    }
    if(route.startsWith("/dashboard/places/")) {
      const q=url.searchParams.get("q");
      qa.calls.push({route,q,session:url.searchParams.get("session"),id:url.searchParams.get("placeId"),auth:!!new Headers(init.headers).get("Authorization")});
      if (qa.slow || q === "slow") await new Promise(resolve=>setTimeout(resolve,850));
      if (q === "slow") return Response.json([{...item,placeId:"ChIJ-stale"}]);
      if(qa.fail)return Response.json({}, {status:503});
      if(route.endsWith("/autocomplete"))return Response.json(q==="empty"?[]:[item,{placeId:"ChIJ-second",name:"Control Venue",description:"Control Venue, Brașov"}]);
      if(route.endsWith("/details"))return Response.json({...item,lat:44.4321,lng:26.1061});
    }
    return Response.json([]);
  }
}
const language = process.argv[3] || "en";
withBrowser(async ({base,call,evaluate,until,click:tap,input,capture,delay,errors})=>{
  await call("Network.enable");
  await call("Network.setBlockedURLs",{urls:["https://*","http://127.0.0.1:8080/*","http://localhost:8080/*"]});
  await call("Page.addScriptToEvaluateOnNewDocument",{source:"("+install.toString()+")("+JSON.stringify(eventId)+","+JSON.stringify(language)+")"});
  const test = name => "document.querySelector('[data-testid="+name+"]')";
  const click = async id => {
    if (/^(venue-|association-|event-venue-)/.test(id)) {
      await until(test(id));
      await evaluate(test(id)+".scrollIntoView({block:'center',behavior:'instant'})");
      await delay(350);
      const covered = await evaluate(`{const n=${test(id)},r=n.getBoundingClientRect(); !n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}`);
      if (covered) {
        await capture("studio-venue-covered-"+client+"-"+id);
        assert.fail(id+" is covered");
      }
    }
    await tap(id);
  };
  const client=process.argv[2]||"expo", native=client==="expo";
  const setSize=(width,height)=>call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:true});
  await setSize(390,844);
  const origin=native?(process.env.STUDIO_EXPO_URL||base):process.env.STUDIO_CLUBS_URL||"http://127.0.0.1:8084";
  assert.match(origin,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
  if(process.argv[4]==="appeal"){
    await call("Page.navigate",{url:origin+"/studio/event?eventId="+eventId+"&section=details"});
    await until(test("association-edit"),45000);
    await click("association-appeal");
    await input("association-reason","Check booking");
    await click("association-appeal");
    await until("qa.appeal && "+test("association-status"));
    assert.equal(await evaluate("qa.appeal.action"),"appeal");
    assert.equal(await evaluate("qa.appeal.revision"),4);
    assert.equal(await evaluate("qa.appeal.reason"),"Check booking");
    await delay(500);
    assert.equal(await evaluate("!!"+test("association-appeal")),false);
    await capture("studio-appeal-"+client+"-"+language);
    await click("association-edit");
    await until(test("event-venue-trigger"));
    assert.ok(await evaluate(test("event-venue-trigger")+".textContent.includes('Initial venue')"));
    assert.deepEqual(errors,[]);
    console.log("PASS",client,language,"association appeal, reload, correction opens location");
    return;
  }
  await call("Page.navigate",{url:origin+(native?"/dashboard/flow":"/studio/editor?eventId="+eventId)});
  if(native) {
    await until(test("flow-tab-events"),45000);
    await click("flow-tab-events");
    await click("studio-tab-drafts");
    await click("flow-event-row-"+eventId);
    await until(test("flow-input-name"));
  } else await until(test("studio-editor-details"),45000);
  await delay(450);
  await click(native?"flow-advance":"studio-editor-next");
  await until(native?test("event-venue-trigger"):test("studio-editor-date"));
  await delay(650);
  const trigger=test("event-venue-trigger"), field=test("event-venue-input");
  const result=test("event-venue-ChIJ-qa");
  const open=async()=>{
    await until(trigger,3000);
    const point=await evaluate(`{const node=${trigger};node.scrollIntoView({block:"center"});const r=node.getBoundingClientRect();({x:r.right-21,y:r.top+r.height/2})}`);
    for(const type of ["mousePressed","mouseReleased"])
      await call("Input.dispatchMouseEvent",{type,...point,button:"left",clickCount:1});
    await until(field);
    await delay(400);
  };
  await open();
  assert.equal(await evaluate(field+".placeholder"), language==="ro" ? "Caută un club sau o adresă" : "Search for a club or address");
  await until(test("venue-directory-retry"));
  await click("venue-map");
  await until(test("venue-locate"));
  assert.equal(await evaluate("qa.locationCalls"),0);
  await click("venue-locate");
  await until("qa.locationCalls > 0");
  await until("document.body.innerText.includes("+JSON.stringify(language==="ro" ? "Poziția nu este disponibilă" : "Your location is unavailable")+")");
  await click("venue-cancel");
  await until(test("venue-directory-retry"));
  await delay(450);
  assert.ok(await evaluate(trigger+".textContent.includes('Initial venue')"));
  await evaluate("qa.offline=false");
  await evaluate(test("venue-directory-retry")+".scrollIntoView({block:'center',behavior:'instant'})");
  await delay(280);
  await click("venue-directory-retry");
  await until("!"+test("venue-directory-retry"));
  await input("event-venue-input","C");
  await delay(400);
  assert.equal(await evaluate("qa.calls.length"),0);
  await input("event-venue-input","slow");
  await until("qa.calls.some(c=>c.q==='slow')");
  await input("event-venue-input","Control");
  await until(result);
  await delay(950);
  assert.equal(await evaluate("!!"+test("event-venue-ChIJ-stale")),false);
  assert.ok(await evaluate(`{const n=${result},r=n.getBoundingClientRect(); n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}`),"First result must be tappable without scrolling");
  await capture("studio-venue-"+client+"-"+language);
  for (const [width, height] of [[320,568],[844,390],[390,844]]) {
    await setSize(width,height);
    await delay(500);
    assert.equal(await evaluate(field+".value"),"Control","Rotation should preserve search text");
    assert.ok(await evaluate("!!"+result),"Rotation should preserve search results");
  }
  await input("event-venue-input","empty");
  await until(test("event-venue-empty"));
  await evaluate("qa.fail=true");
  await input("event-venue-input","Club");
  await until(test("event-venue-retry"));
  await evaluate("qa.fail=false");
  await click("event-venue-retry");
  await until(result);
  await delay(300);
  await evaluate("qa.slow=true");
  await click("event-venue-ChIJ-qa");
  await until("qa.calls.some(c=>c.id)");
  await evaluate("qa.slow=false");
  await input("event-venue-input","Control Club");
  await delay(1000);
  assert.equal(await evaluate(field+".value"),"Control Club");
  await until(result);
  await click("event-venue-ChIJ-qa");
  await until(test("venue-confirm"));
  assert.equal(await evaluate(test("venue-name")+".value"),"Control Club");
  await input("venue-address","Strada Test 7");
  await until(test("venue-city")+".value");
  await delay(350);
  await capture("studio-venue-pin-"+client+"-"+language);
  await click("venue-confirm");
  await until("!"+field+" && "+trigger+".textContent.includes('Control Club')");
  const calls=await evaluate("qa.calls");
  assert.ok(calls.every(c=>c.auth && c.session && c.session.length>=16));
  assert.equal(calls.at(-1).id,"ChIJ-qa");
  assert.equal(calls.at(-1).session,calls.at(-2).session);
  assert.notEqual(calls.at(-1).session,calls.find(c=>c.id).session);
  const mode=process.argv[4]||"google";
  if(mode!=="google"){
    await evaluate("qa.denied=false;qa.showClubs=true");
    await open();
    if(mode==="club"){
      await click("venue-club-club");
      await until("!"+field+" && "+trigger+".textContent.includes('Nova')");
    }else{
      await click("venue-adjust");
      await until(test("venue-locate"));
      await delay(350);
      await click("venue-locate");
      await until("qa.locationCalls>1");
      await input("venue-name","Park");
      await input("venue-address","North gate");
      await click("venue-confirm");
      await until("!"+field+" && "+trigger+".textContent.includes('Park')");
    }
  }
  await delay(450);
  await click(native?"flow-save-draft":"studio-save-draft");
  await until("qa.saves.length===1");
  const [payload]=await evaluate("qa.saves");
  assert.equal(payload.title,"Spottr venue night");
  assert.equal(payload.locationName,mode==="club"?"Nova":mode==="manual"?"Park":"Control Club");
  assert.equal(payload.googlePlaceId,mode==="google"?"ChIJ-qa":"");
  assert.equal(payload.locationAddress,mode==="club"?"Test 7":mode==="manual"?"North gate":"Strada Test 7");
  if(mode==="google")assert.deepEqual(payload.locationSelection,{kind:"google",googlePlaceId:"ChIJ-qa"});
  if(mode==="manual")assert.equal(payload.locationSelection.kind,"manual");
  if(mode==="club")assert.deepEqual(payload.locationSelection,{kind:"venue",venueId:"club",expectedLocationRevision:7});
  assert.equal(payload.latitude,mode==="manual"?44.43218:44.4321);
  assert.equal(payload.longitude,mode==="manual"?26.10591:26.1061);
  assert.deepEqual(errors,[]);
  console.log(client,language,mode,"PASS venue picker, cancel, GPS denial, stale searches and details, retry, session, draft payload");
}).catch(error=>{console.error(error.message.slice(0,1250));process.exitCode=1;});

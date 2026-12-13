// Requires local Expo 8083 and Next 8085. Only fixture requests, no real camera or writes.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const account = require("./studio-account-fixture.cjs");

function seed(account) {
  if (!["http://127.0.0.1:8083","http://127.0.0.1:8085"].includes(location.origin)) return;
  const station = new URLSearchParams(location.search).get("qaStation") || sessionStorage.qaStation || "";
  sessionStorage.qaStation = station;
  sessionStorage.qaRole = station ? "user" : "organizer";
  account();
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12,"0");
  const event = {id:id(2), title:"After Dark", startTime:"2025-11-08T19:00:00Z", endTime:"2099-12-19T02:00:00Z",
    locationName:"Hala Laminor", status:"published", canManage:!station, organizerId:id(1),
    ticketTypes:[{id:id(3),name:"General Access",capacity:400,price:100}]};
  const seconds = count => new Date(Date.now() - count*1000).toISOString();
  const scans = Array.from({length:6},(_,i)=>({ticketId:id(10+i), ticketType:i%2?"VIP Access":"General Access",
    scannedBy:{name:i%3?"Main gate":"Second shift",kind:"access",scannerAccessId:id(i%3+70)},
    validatedAt:seconds(80*i), source:i===4?"offline":"online"}));
  const stock = Array.from({length:14},(_,i)=>({
    id:id(100+i),eventId:event.id,eventTitle:event.title,zoneId:id(4),zoneName:"Main cloakroom",
    userId:id(200+i),customerName:"Guest "+(i+1),number:"A"+String(14-i).padStart(3,"0"),status:"stored",
    items:{coat:1,bag:i%4?0:1,backpack:0},remaining:{coat:1,bag:i%4?0:1,backpack:0},revision:1,
    createdAt:seconds(i*120),storedAt:seconds(i*120),returnedAt:null,pickupId:null,pickupItems:null,pickupApproved:false,
  }));
  const qa = window.__desk={station,requests:[],commands:[],fault:0,camera:0};
  if(navigator.mediaDevices) navigator.mediaDevices.getUserMedia=async()=>{qa.camera++; throw new DOMException("Test camera denied","NotAllowedError");};
  const previous = window.fetch.bind(window);
  window.fetch = async (input,init) => {
    const url=new URL(input instanceof Request ? input.url : input, location.href);
    const path=url.pathname.split("/api/v1")[1];
    if(!path) return previous(input,init);
    qa.requests.push(path);
    if(path==="/dashboard/events")return Response.json(station?[]:[event]);
    if(path==="/dashboard/ticket-validation/events") return Response.json(station==="desk"?[]:[event]);
    if(path==="/dashboard/events/"+event.id) return Response.json(event);
    if(path.endsWith("/operations")) return Response.json({eventId:event.id,asOf:seconds(0),
      totalTicketsSold:324,totalRevenueBani:3040000,scans:{totalTickets:324,totalScanned:184,minutes:[1,2,4,2,3,1,2,5,3,2,1,4,6,3,3],staff:2,duplicates:2,refusals:1,recordedSince:event.startTime},
      cloakroom:{zones:1,staff:0,capacity:22,occupied:14,reserved:0,storedItems:18},social:{attributedTickets:2,attributedRevenueBani:20000,shares:4,groups:3,confirmations:2}});
    if(path.endsWith("/tickets/validate-code")) return Response.json({status:"invalid"});
    if(path.endsWith("/scans"))return Response.json({totalScans:6,scans});
    if(path.endsWith("/tickets/search"))return Response.json({totalTickets:324,totalScanned:184,tickets:[]});
    if(path==="/wardrobe/events"){
      await new Promise(resolve=>setTimeout(resolve,570));
      if(qa.fault) return Response.json({error:qa.fault===403?"WARDROBE_FORBIDDEN":"FAILED"},{status:qa.fault});
      return Response.json(station==="gate"?[]:[{...event,location:event.locationName,configured:true}]);
    }
    if(path==="/wardrobe/events/"+event.id) return Response.json({eventId:event.id,title:event.title,canManage:!station,canRecover:true,accepting:true,eventEnded:false,
      unclaimedCount:0,unclaimedItems:0,storedItems:18,zones:[{id:id(4),name:"Main cloakroom",prefix:"A",kind:"any",enabled:true,revision:1,capacity:22,occupied:14}],
      staff:[],deposits:stock,nextCursor:"",audit:[]});
    if(path.endsWith("/commands")){
      const body=JSON.parse(init?.body??await input.clone().text());
      qa.commands.push(body.action);
      if(body.action==="lookup") return Response.json({deposits:[]});
      if(body.action==="reserve") return Response.json({deposit:{...stock[0],id:id(999),number:"A015",status:"reserved",reservedUntil:seconds(-120)}});
      return Response.json({error:"Unexpected action"},{status:400});
    }
    if(path.endsWith("/deposits/"+id(999))) return Response.json({deposit:{...stock[0],id:id(999),number:"A015",status:"reserved",reservedUntil:seconds(-120)}});
    return previous(input,init);
  };
}

withBrowser(async ({call,evaluate,until,click,input,delay,capture,errors})=>{
  await call("Network.enable");
  await call("Network.setBlockedURLs",{urls:["https://*","http://127.0.0.1:8080/*","http://localhost:8080/*"]});
  await call("Page.addScriptToEvaluateOnNewDocument",{source:"("+seed.toString()+")("+account.toString()+")"});
  const el=id=>"Array.from(document.querySelectorAll('[data-testid="+id+"]')).find(el=>el.offsetWidth>0)";
  const rail=async id=>{await until(el(id));const ready=el(id)+".getAttribute('aria-disabled')!=='true'";await until(ready);await evaluate(el(id)+".click()");};
  const title=label=>"Array.from(document.querySelectorAll('button,a,[role=button]')).find(el=>el.offsetWidth>0 && el.innerText?.trim()==="+JSON.stringify(label)+")";
  const press=async label=>{await until(title(label));await evaluate(title(label)+".click()");};
  const visit=async url=>{
    await evaluate("location.href="+JSON.stringify(url));
    await delay(800);
  };
  const widths=process.env.STUDIO_COMPACT?[[1320,766],[1024,832],[820,1000]]:process.env.STUDIO_SIZES?[[1320,766],[1280,720],[1440,900],[1920,1080],[1024,832],[820,1000]]:[[1320,766]];
  const size=async(width,height)=>{await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});await delay(310)};
  for(const client of process.argv.length>2?process.argv.slice(2):["expo","next"]){
    const rn=client==="expo";
    const base="http://127.0.0.1:"+(rn?8083:8085)+"/studio?qaRole=organizer";
    const nav=page=>(rn?"flow-tab-":"studio-nav-")+page;
    const take=async(name)=>{
      await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
      for(const [w,h] of widths){
        await size(w,h);
        console.log(client,name,w);
        await capture("operations-"+client+"-"+name+"-"+w);
        assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth+1"),client+" "+name+" "+w);
      }
      if(widths.length>1)await size(1320,766);
    };
    await size(1320,766);
    if (process.env.STUDIO_STAFF) {
      const station=id=>rn?el("flow-shift-"+id+"-00000000-0000-4000-8000-000000000002"):
        "document.querySelector('[data-operation="+(id==="desk"?"desk":"scan")+"]')";
      for(const role of ["both","gate","desk"]) {
        await visit(base.replace("organizer","user")+"&qaStation="+role);
        await until("window.__desk?.station==="+JSON.stringify(role),80000);
        const gates = el(rn?"flow-camera-find":"studio-entry-find");
        if(role==="both"){
          await until(station("scanner")+" && "+station("desk"),55000);
          assert.equal(await evaluate("__desk.camera"),0);
          await evaluate(station("scanner")+".click()");
        }
        if(role==="desk"){
          await until(el("studio-rack"),55000);
          assert.ok(await evaluate("!"+gates+" && !document.body.innerText.includes('Zone settings')"));
        } else {
          await until(gates,55000);
          await click(rn?"flow-camera-find":"studio-entry-find");
          await until(el("studio-admission-lookup"));
          await press("Entry history");
          await until(el("studio-entry-table"));
          assert.ok(await evaluate("!"+el("studio-rack")));
        }
        assert.ok(await evaluate("!"+el(nav("finance"))+" && !"+el(nav("promotions"))));
        console.log("PASS",client,"assigned",role);
      }
      continue;
    }
    await visit(base);
    await until(el(nav("scans")),105000);
    const noAccess="document.body.innerText.includes('no longer have access to this event cloakroom')";
    if(process.env.STUDIO_DENIED){
      await evaluate("__desk.fault=403");
      await rail(nav("team"));await delay(550);await rail(nav("wardrobe"));
      await until("__desk.requests.includes('/wardrobe/events')",25000);
      assert.ok(await evaluate("!"+noAccess+" && !"+el("studio-rack")));
      await until(noAccess);
      assert.ok(await evaluate("!"+el("studio-rack")));
      console.log("PASS",client,"slow response then denied");
      continue;
    }
    await rail(nav("scans"));
    await until(el("studio-entry-table"),45000);
    await take("report");
    assert.equal(await evaluate("__desk.camera"),0);
    await press("Entry history");
    await until(el("studio-entry-table"));
    await take("history");
    await evaluate(el("studio-entry-table")+".querySelector('button,[role=button]').click()");
    await until("document.body.innerText.includes('00000000-0000-4000-8000-000000000010')");
    await delay(540);
    await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await call("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await delay(450);
    if(await evaluate("document.body.innerText.includes('00000000-0000-4000-8000-000000000010')")) {
      console.log("close via X",client);
      await evaluate("Array.from(document.querySelectorAll('[aria-label=Close]')).at(-1)?.click()");
    }
    await until("!document.body.innerText.includes('00000000-0000-4000-8000-000000000010')");
    assert.equal(await evaluate("__desk.camera"),0);
    await press("Scan tickets");
    const find=rn?"flow-camera-find":"studio-entry-find";
    await until(el(find),45000);await delay(500);
    if(rn&&await evaluate("!!"+el("flow-camera-allow"))){
      await click("flow-camera-allow");await delay(550);
    }
    await take("camera");
    if(process.env.STUDIO_MANUAL){
      await input(rn?"flow-manual-code":"scanner-code-input","012345678901");
      await delay(350);
      await click(rn?"flow-verify":"scanner-validate");
      await until(el(rn?"flow-camera-next":"scanner-next"));
      assert.equal(await evaluate("__desk.requests.filter(x=>x.endsWith('/tickets/validate-code')).length"),1);
      await click(rn?"flow-camera-next":"scanner-next");
      await delay(400);
      console.log("PASS",client,"manual ticket rejection");
    }
    await click(find);await until(el("studio-admission-lookup"));
    const before=await evaluate("__desk.camera");
    await press("Entry history");await until(el("studio-entry-table"));
    await press("Find a ticket");await until("!"+el("studio-entry-table"));
    assert.equal(await evaluate("__desk.camera"),before);
    await rail(nav("team"));
    await delay(450);
    await rail(nav("wardrobe"));
    await until("__desk.requests.includes('/wardrobe/events')",45000);
    assert.ok(await evaluate("!"+noAccess+" && !"+el("studio-rack")));
    await until(el("studio-rack"));await take("cloak");
    await click(rn?"flow-desk-receive":"studio-drop");
    const manual=rn?"flow-op-manualProfile":"studio-manualProfile";
    await until(el(manual));await delay(200);
    assert.ok(await evaluate(el("studio-rack")+" && !"+el(rn?"flow-items":"studio-change-items")));
    await click(manual);
    await input(rn?"flow-profile-code":"studio-profile-code","glow://friend/00000000-0000-4000-8000-000000000033");
    await delay(240);await click(rn?"flow-op-verify":"studio-verify");
    const reserve=rn?"flow-op-reserve":"studio-reserve";
    await until(el(reserve));
    assert.deepEqual(await evaluate("__desk.commands"),["lookup"]);
    await take("items");
    await click(reserve);
    await until("document.body.innerText.includes('A015') && __desk.commands.length===2");
    assert.deepEqual(await evaluate("__desk.commands"),["lookup","reserve"]);
    console.log("PASS",client,"desktop operations",errors.slice(0,1));
  }
}).catch(e=>{console.error(String(e).slice(0,2100));process.exitCode=1;});

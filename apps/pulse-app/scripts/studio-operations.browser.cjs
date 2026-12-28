// Requires local Expo 8083 and Next 8085. Only fixture requests, no real camera or writes.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const account = require("./studio-account-fixture.cjs");

function seed(account, switchEvents, settings) {
  if (!["http://127.0.0.1:8083","http://127.0.0.1:8085"].includes(location.origin)) return;
  const station = new URLSearchParams(location.search).get("qaStation") || sessionStorage.qaStation || "";
  sessionStorage.qaStation = station;
  sessionStorage.qaRole = station ? "user" : "organizer";
  account(new URLSearchParams(location.search).get("qaLang")==="ro"?"ro":"en");
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12,"0");
  const event = {id:id(2), title:"After Dark", startTime:"2025-11-08T19:00:00Z", endTime:"2099-12-19T02:00:00Z",
    locationName:"Hala Laminor", status:"published", canManage:!station, organizerId:id(1),
    ticketTypes:[{id:id(3),name:"General Access",capacity:400,price:100}]};
  const second = {...event,id:id(5),title:"Roof Top",locationName:"City Hall",startTime:"2099-12-17T19:00:00Z"};
  const events = switchEvents ? [event,second] : [event];
  const empty = {...second,id:id(7),title:"City Beats",locationName:"City Garden",configured:false};
  if (switchEvents) {
    event.bannerUrl = "/party-event.webp?custom";
    empty.bannerUrl = "data:image/webp;base64,AAAA";
  }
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
  const zones=[{id:id(4),name:"Main cloakroom",prefix:"A",kind:"any",enabled:true,revision:1,capacity:22,occupied:14}];
  const staff=[];
  if(settings) {
    zones.push({id:id(8),name:"Backpacks",prefix:"B",kind:"bag",enabled:false,revision:4,capacity:60,occupied:0});
    staff.push({id:id(9),name:"Studio QA",role:"operator"});
  }
  if(navigator.mediaDevices) navigator.mediaDevices.getUserMedia=async()=>{qa.camera++; throw new DOMException("Test camera denied","NotAllowedError");};
  const previous = window.fetch.bind(window);
  window.fetch = async (input,init) => {
    const url=new URL(input instanceof Request ? input.url : input, location.href);
    const path=url.pathname.split("/api/v1")[1];
    if(!path) return previous(input,init);
    qa.requests.push(path);
    if(path==="/wardrobe/mine")return Response.json({
      deposits:station==="customer" ? [{...stock[0],userId:id(1)}] : [],
      staffAccess:["both","desk","mixed","customer"].includes(station),
    });
    if(path==="/dashboard/events")return Response.json(station ? [] : switchEvents ? [...events, empty] : events);
    if(path==="/dashboard/ticket-validation/events" && station==="scan-failed" && !qa.recovered)
      return Response.json({error:"FAILED"},{status:503});
    if(path==="/dashboard/ticket-validation/events") return Response.json(station==="desk" || station==="guest"?[]:[event]);
    const active = path.includes(second.id) ? second : event;
    if(path==="/dashboard/events/"+active.id) return Response.json(active);
    if(path.endsWith("/operations")) return Response.json({eventId:active.id,asOf:seconds(0),
      totalTicketsSold:324,totalRevenueBani:3040000,scans:{totalTickets:324,totalScanned:active===second?123:184,minutes:[1,2,4,2,3,1,2,5,3,2,1,4,6,3,3],staff:2,duplicates:2,refusals:1,recordedSince:active.startTime},
      cloakroom:{zones:1,staff:0,capacity:22,occupied:14,reserved:0,storedItems:18},social:{attributedTickets:2,attributedRevenueBani:20000,shares:4,groups:3,confirmations:2}});
    if(path.endsWith("/tickets/validate-code")) return Response.json({status:"invalid"});
    if(path.endsWith("/scans"))return Response.json({totalScans:6,scans});
    if(path.endsWith("/tickets/search"))return Response.json({totalTickets:324,totalScanned:184,tickets:[]});
    if(path==="/wardrobe/events"){
      await new Promise(resolve=>setTimeout(resolve,570));
      if(station==="desk-failed" && !qa.recovered) return Response.json({error:"FAILED"},{status:503});
      if(qa.fault) return Response.json({error:qa.fault===403?"WARDROBE_FORBIDDEN":"FAILED"},{status:qa.fault});
      if(station==="mixed") return Response.json([event,second].map(row=>({...row,location:row.locationName,configured:true})));
      const desks=events.map(row=>({...row,location:row.locationName,configured:true}));
      if(switchEvents) desks.push({...empty,location:empty.locationName});
      return Response.json(station==="gate" || station==="guest"?[]:desks);
    }
    if(path==="/wardrobe/events/"+empty.id) return Response.json({eventId:empty.id,title:empty.title,canManage:true,canRecover:true,accepting:true,eventEnded:false,
      unclaimedCount:0,unclaimedItems:0,storedItems:0,zones:[],staff:[],deposits:[],nextCursor:"",audit:[]});
    if(path==="/wardrobe/events/"+second.id) return Response.json({eventId:second.id,title:second.title,canManage:true,canRecover:true,accepting:true,eventEnded:false,
      unclaimedCount:0,unclaimedItems:0,storedItems:0,zones:[{id:id(6),name:"South cloakroom",prefix:"B",kind:"any",enabled:true,revision:1,capacity:18,occupied:0}],
      staff:[],deposits:[],nextCursor:"",audit:[]});
    if(settings && qa.pauseAfterWrite && qa.commands.length && path==="/wardrobe/events/"+event.id) {
      await new Promise(resolve=>{qa.resumeRead=()=>{qa.pauseAfterWrite=false;resolve();};});
    }
    if(path==="/wardrobe/events/"+event.id) return Response.json({eventId:event.id,title:event.title,canManage:!station,canRecover:true,accepting:true,eventEnded:false,
      unclaimedCount:0,unclaimedItems:0,storedItems:18,zones,staff,deposits:stock,nextCursor:"",audit:[]});
    if(path.endsWith("/commands")){
      const body=JSON.parse(init?.body??await input.clone().text());
      qa.commands.push(body.action);
      if(settings && path==="/wardrobe/events/"+event.id+"/commands") {
        if(body.action==="zone") {
          const current=zones.find(z=>z.id===body.zoneId);
          if(current && current.revision===body.revision) Object.assign(current,body,{revision:current.revision+1});
          else if(!body.zoneId) zones.push({...body,id:id(50+zones.length),occupied:0,revision:1});
          else return Response.json({error:"STALE"},{status:409});
        } else if(body.action==="staff") staff.push({id:id(80),name:"New member",role:body.role});
        else if(body.action==="remove-staff") staff.splice(staff.findIndex(m=>m.id===body.userId),1);
        else return Response.json({error:"Unexpected action"},{status:400});
        return Response.json({});
      }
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
  await call("Page.addScriptToEvaluateOnNewDocument",{source:"("+seed.toString()+")("+account.toString()+","+Boolean(process.env.STUDIO_SWITCH)+","+Boolean(process.env.STUDIO_ZONES)+")"});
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
    if (process.env.STUDIO_SHIFT) {
      const profile = role => base.replace("/studio?qaRole=organizer","/users/me?qaRole=user&qaStation="+role);
      await size(390,844);
      await visit(profile("mixed"));
      await until(el("wardrobe-card"),70000);
      assert.ok(await evaluate("!!"+el("profile-shift")), "Profile should have one My shift shortcut");
      await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
      await capture("staff-"+client+"-profile");
      await click("profile-shift");
      await until(el("shift-station"),50000);
      const count = selector => evaluate("document.querySelectorAll('"+selector+"').length");
      assert.equal(await count("[data-testid=shift-station]"),2);
      const scan = rn ? "[data-testid^=flow-shift-scanner-]" : "[data-operation=scan]";
      const desk = rn ? "[data-testid^=flow-shift-desk-]" : "[data-operation=desk]";
      assert.equal(await count(scan),1);
      assert.equal(await count(desk),2);
      assert.equal(await evaluate("__desk.camera"),0);
      for(const width of [390,320,1280]){
        await size(width,844);
        await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
        await capture("staff-"+client+"-"+width);
        assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth+1"));
      }
      await size(390,844);
      await evaluate("document.querySelector('"+desk+"').click()");
      await until(el(rn?"flow-desk-receive":"studio-drop"),50000);
      assert.equal(await count("[data-testid=wardrobe-event-picker]"),0);
      await rail(rn?"flow-back":"studio-desk-back");
      await until(el("shift-station"),30000);
      await evaluate("document.querySelector('"+scan+"').click()");
      await until(el(rn?"flow-camera-page":"studio-entry"),50000);
      await rail(rn?"flow-camera-back":"studio-entry-back");
      await until(el("shift-station"),30000);
      await visit(profile("desk"));
      await until(el("wardrobe-card")+" && "+el("profile-shift"),40000);
      await click("wardrobe-card");
      await until(el("wardrobe-page")+" && document.body.innerText.includes('Account QR')",40000);
      assert.ok(await evaluate("!document.body.innerText.includes('Cloakroom staff') && !"+el("wardrobe-event-picker")));
      await capture("staff-"+client+"-personal");
      await visit(profile("customer"));
      await until(el("wardrobe-card")+"?.textContent.includes('A014') && "+el("profile-shift"),40000);
      await click("wardrobe-card");
      await until(el("wardrobe-deposit")+"?.textContent.includes('A014')",30000);
      assert.ok(await evaluate("!__desk.requests.includes('/wardrobe/events')"));
      await visit(profile("guest"));
      await until("__desk.requests.includes('/wardrobe/mine') && __desk.requests.includes('/dashboard/ticket-validation/events')",40000);
      await delay(350);
      assert.equal(await count("[data-testid=profile-shift]"),0);
      for (const failed of ["scan","desk"]) {
        await visit(base.replace("organizer","user")+"&qaStation="+failed+"-failed");
        await until(el("shift-station")+" && document.body.innerText.includes('Some assignments')",35000);
        assert.equal(await count(scan),failed==="scan"?0:1);
        assert.equal(await count(desk),failed==="desk"?0:1);
        assert.equal(await evaluate("__desk.camera"),0);
        await evaluate("__desk.recovered=true");
        const retry = "Array.from(document.querySelectorAll('button,[role=button]')).find(el=>el.offsetWidth && /retry|try again/i.test(el.getAttribute('aria-label')||el.innerText))";
        await until(retry);
        await evaluate(retry+".click()");
        await until("document.querySelector('"+scan+"') && document.querySelector('"+desk+"') && !document.body.innerText.includes('Some assignments')",30000);
        assert.equal(await evaluate("__desk.camera"),0);
      }
      await visit(profile("mixed").replace("/users/me", "/wardrobe")+"&staff=true&qaLang=ro");
      await until(el("shift-station"),40000);
      assert.equal(await count(scan),1);
      assert.equal(await count(desk),2);
      assert.ok(await evaluate("document.body.innerText.includes('Tura mea')"));
      await delay(400);
      await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
      await capture("staff-"+client+"-ro");
      console.log("PASS",client,"profile, dual access, scan/desk return, personal deposit and QR, no assignments, partial failure, legacy link");
      continue;
    }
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
    if(process.env.STUDIO_ZONES){
      const desk=el(rn?"flow-desk-receive":"studio-drop");
      const back=async(browser=false)=>{
        if(browser) await evaluate("history.back()"); else await click("wardrobe-back-operations");
        await until(desk);
        await delay(450);
        assert.ok(await evaluate("document.body.innerText.includes('After Dark') && !"+el("zone-settings")+" && __desk.camera===0"));
      };
      const labeled=label=>"document.querySelector('[aria-label=\""+label+"\"]')";
      const activate=async selector=>{await until(selector);await evaluate(selector+".click()");};
      const save=async(checkLock=false)=>{
        await delay(200);
        if(checkLock) await evaluate("__desk.pauseAfterWrite=true");
        await click("settings-save");
        if(checkLock){
          await until("typeof __desk.resumeRead==='function'");
          await delay(250);
          assert.ok(await evaluate(el("settings-save")+".matches(':disabled,[aria-disabled=true]')"));
          await evaluate("__desk.resumeRead()");
        }
        await until("!"+el("settings-save"));
        await delay(350);
      };
      await rail(nav("wardrobe"));
      await until(el("studio-rack"),45000);
      await press("Zone settings");
      await until(el("wardrobe-back-operations"));
      await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
      for (const [w,h] of [[1320,766],[820,1000],[390,844],[320,640]]) {
        await size(w,h);
        await until(el("settings-zone"));
        await capture("zones-"+client+"-"+w);
        assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth+1 && document.body.innerText.includes('B001')"));
      }
      await size(1320,766);
      await back();
      assert.ok(await evaluate("__desk.camera===0 && __desk.commands.length===0"));
      console.log(client,"settings back to desk");
      if(!rn){
        await press("Zone settings");
        await until(el("zone-settings"));
        await delay(300);
        await back(true);
      }
      await press("Zone settings");
      await until(el("settings-zone"));
      const toggle=labeled("New deposits · Main cloakroom");
      await activate(toggle);
      await until(toggle+"?.getAttribute('aria-checked')==='false'");
      await activate(toggle);
      await until(toggle+"?.getAttribute('aria-checked')==='true'");
      await activate(labeled("Rename · Main cloakroom"));
      await until(el("settings-name"));
      await delay(450);
      await input("settings-name","Front desk");
      await save(true);
      await until("document.body.innerText.includes('Front desk')");
      console.log(client,"toggle and rename");
      await click("settings-add");
      await until(el("settings-name"));
      await delay(450);
      await input("settings-name","VIP");
      await input("settings-capacity","2001");
      await delay(150);
      assert.ok(await evaluate(el("settings-save")+".matches(':disabled,[aria-disabled=true]')"));
      await input("settings-capacity","120");
      await capture("zones-create-"+client);
      await save();
      await until("document.body.innerText.includes('C120')");
      await click("settings-team");
      await activate(labeled("Revoke access · Studio QA"));
      await until(el("settings-save"));
      await delay(350);
      await save();
      await click("settings-add");
      await until(el("settings-email"));
      await delay(450);
      await input("settings-email","desk@example.invalid");
      await save();
      await until("document.body.innerText.includes('New member')");
      await back();
      assert.deepEqual(await evaluate("__desk.commands"),["zone","zone","zone","zone","remove-staff","staff"]);
      console.log(client,"add, validation and team");
      await size(390,844);
      await visit(base.split("?")[0]+"/desk?eventId=00000000-0000-4000-8000-000000000002&qaRole=organizer");
      await until(desk,45000);
      await activate(labeled(rn?"Zone details":"Cloakroom settings"));
      await until(el("settings-zone"));
      await delay(400);
      await click("settings-add");
      await until(el("settings-name"));
      await delay(450);
      await capture("zones-create-phone-"+client);
      await input("settings-name","Coats");
      await input("settings-capacity","80");
      await save();
      await until("document.body.innerText.includes('C080')");
      await back();
      assert.deepEqual(await evaluate("__desk.commands"),["zone"]);
      console.log("PASS",client,"phone settings");
      if(!rn){
        const eventId="00000000-0000-4000-8000-000000000002";
        const link=base.split("?")[0]+"/desk?eventId="+eventId+"&qaRole=organizer&from=operations&action=setup&qaLang=ro";
        await visit(link);
        await until(el("settings-zone"),30000);
        await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
        await until("document.body.innerText.includes('Setări zone')");
        for(const [w,h] of [[390,844],[1320,766]]){
          await size(w,h);
          await capture("zones-ro-"+w);
        }
        await click("wardrobe-back-operations");
        await until("location.pathname==='/studio/manage' && location.search.includes('view=operations')");
        assert.ok(await evaluate("location.search.includes("+JSON.stringify(eventId)+") && __desk.camera===0 && __desk.commands.length===0"));
        console.log("PASS",client,"management shortcut");
      }
      continue;
    }
    if(process.env.STUDIO_SWITCH){
      const first="00000000-0000-4000-8000-000000000002", second="00000000-0000-4000-8000-000000000005";
      const empty="00000000-0000-4000-8000-000000000007";
      for (const area of ["scans","wardrobe"]) {
        const trigger=rn?"flow-workspace-event":"studio-workspace-event";
        const checkDeskPicker=async(title,setup=false)=>{
          if(area!=="wardrobe") return;
          const desk=el(rn?"flow-desk":setup?"studio-setup":"studio-desk");
          await until(desk+"?.innerText.includes("+JSON.stringify(title)+")");
          assert.ok(await evaluate("!document.querySelector('[data-testid=wardrobe-event-picker]')"));
          assert.ok(await evaluate(el(trigger)+"?.innerText.includes("+JSON.stringify(title)+")"));
        };
        const path=area==="scans"?"report?view=scans&":"desk?";
        for(const [w,h] of [[1320,766],[390,844]]){
          console.log(client,area,w);
          await size(w,h);
          await visit(base.split("?")[0]+"/"+path+"eventId="+first+"&qaRole=organizer");
          if(w<760) {
            await until(area==="scans"?"document.body.innerText.includes('184')":"document.body.innerText.includes('Main cloakroom')",45000);
            assert.ok(await evaluate("document.body.innerText.includes('After Dark') && !"+el(trigger)));
            continue;
          }
          await until(el(trigger)+"?.innerText.includes('After Dark')",45000);
          await checkDeskPicker("After Dark");
          await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
          await delay(350);
          if(w>800) {
            await size(820,1000);
            await checkDeskPicker("After Dark");
            await capture("switch-"+client+"-"+area+"-820");
            assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth+1"));
            await size(w,h);
          }
          const select=async(id,title,venue,screenshot)=>{
            await rail(trigger);
            const option=`document.querySelector('[role=option][data-value="${id}"]')`;
            await until(option+"?.innerText.includes("+JSON.stringify(venue)+")");
            for(const value of area==="scans" ? [first,second] : [first,second,empty]) {
              const image=`document.querySelector('[role=option][data-value="${value}"] img')`;
              await until(image+"?.naturalWidth > 0");
              assert.deepEqual(await evaluate(`[${image}.getAttribute('src'), ${image}.width, ${image}.height]`),
                [value===first ? "/party-event.webp?custom" : "/party-event.webp", 50, 40]);
            }
            await delay(340);
            if(screenshot) await capture("switch-"+client+"-"+area+"-"+w);
            await evaluate(option+".click()");
            await until(el(trigger)+"?.innerText.includes("+JSON.stringify(title)+")",16000);
            const selectedImage=el(trigger)+".querySelector('img')";
            // Expo bundles the default asset, so its URL differs from Next's public path.
            await until(`(() => {
              const image = ${selectedImage};
              return image?.naturalWidth > 0 && image.src.includes("?custom") === ${id===first};
            })()`);
          };
          await select(second,"Roof Top","City Hall",true);
          const request=area==="scans"?"/dashboard/events/"+second+"/operations":"/wardrobe/events/"+second;
          await until("__desk.requests.includes("+JSON.stringify(request)+")");
          await until(area==="scans"?"document.body.innerText.includes('123')":"document.body.innerText.includes('South cloakroom')");
          await checkDeskPicker("Roof Top");
          assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth+1 && __desk.camera===0 && __desk.commands.length===0"));
          await capture("switch-"+client+"-"+area+"-"+w+"-changed");
          if(area==="wardrobe"){
            await select(empty,"City Beats","City Garden");
            const capacity=rn?el("flow-capacity"):"document.getElementById('studio-capacity')";
            await until(capacity);
            await checkDeskPicker("City Beats",true);
            await capture("switch-"+client+"-setup-"+w);
            await evaluate(capacity+".focus()");
            await evaluate(capacity+".select()");
            await call("Input.insertText",{text:"23"});
            await until(capacity+".value==='23'");
            if(rn){
              await until(el(trigger)+".getAttribute('aria-disabled')==='true'");
              await evaluate(capacity+".select()");
              await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Backspace",windowsVirtualKeyCode:8});
              await call("Input.dispatchKeyEvent",{type:"keyUp",key:"Backspace",windowsVirtualKeyCode:8});
              await until(capacity+".value===''");
            }
            await select(first,"After Dark","Hala Laminor");
            await until("document.body.innerText.includes('Main cloakroom')");
            if(!rn){
              await select(empty,"City Beats","City Garden");
              await until(capacity+"?.value==='23'");
            }
            assert.ok(await evaluate("__desk.camera===0 && __desk.commands.length===0"));
          }
        }
      }
      await visit(base.split("?")[0]+"/events?qaRole=organizer");
      const card=rn?"flow-event-row-":"poster-";
      await until(el(card+first)+" && "+el(card+second),45000);
      await until(el(card+second)+".querySelector('img')?.naturalWidth > 0");
      assert.ok(await evaluate("!document.querySelector('[data-testid$=event-picker]')"));
      await capture("switch-"+client+"-cards-390");
      console.log("PASS",client,"desktop event switching and mobile cards",errors.slice(0,1));
      continue;
    }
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
    await until(el(rn?"flow-report-scans":"studio-scans"),45000);
    await until("document.body.innerText.includes('View history')");
    assert.ok(await evaluate("!"+el("scans-event-picker")));
    const picker=rn?"flow-workspace-event":"studio-workspace-event";
    // Even the only eligible event can be opened to check the venue and date.
    await until(el(picker)+"?.innerText.includes('After Dark')");
    await rail(picker);
    const current = "document.querySelector('[role=option][data-value=\"00000000-0000-4000-8000-000000000002\"]')";
    await until(current+"?.innerText.includes('Hala Laminor')");
    await evaluate(current+".click()");
    await until("!"+current);
    await take("report");
    assert.equal(await evaluate("__desk.camera"),0);
    await press("View history");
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
    if(await evaluate("!!"+el("studio-lookup-close"))) await click("studio-lookup-close");
    await until("!"+el("studio-admission-lookup"));
    await press("Scan tickets");
    const find=rn?"flow-camera-find":"studio-entry-find";
    await until(el(find),45000);await delay(500);
    if(rn&&await evaluate("!!"+el("flow-camera-allow"))){
      await click("flow-camera-allow");await delay(550);
    }
    await take("camera");
    if(process.env.STUDIO_MANUAL){
      const codeInput = rn ? "flow-manual-code" : "scanner-code-input";
      const checkFocus = async (suffix) => {
        if(!rn) await click("scanner-manual-toggle");
        await input(codeInput,"012345678901");
        await delay(350);
        await capture("operations-"+client+"-manual-focus"+suffix);
        const focus = await evaluate(`(() => {
          const field = document.activeElement;
          const outline = node => getComputedStyle(node).outlineStyle !== "none" && parseFloat(getComputedStyle(node).outlineWidth)>0;
          let wrapper = field.parentElement;
          while (wrapper && !outline(wrapper)) wrapper = wrapper.parentElement;
          return { input: field.tagName, innerOutline: outline(field),
            roundedFocus: !!wrapper && parseFloat(getComputedStyle(wrapper).borderRadius) >= 20 };
        })()`);
        assert.deepEqual(focus,{input:"INPUT",innerOutline:false,roundedFocus:true});
      };
      await checkFocus("");
      assert.equal(await evaluate("__desk.requests.filter(x=>x.endsWith('/tickets/validate-code')).length"),0);
      await click(rn?"flow-verify":"scanner-validate");
      await until(el(rn?"flow-camera-next":"scanner-next"));
      assert.equal(await evaluate("__desk.requests.filter(x=>x.endsWith('/tickets/validate-code')).length"),1);
      await click(rn?"flow-camera-next":"scanner-next");
      await delay(400);
      await size(390,844);
      await checkFocus("-phone");
      await evaluate("document.activeElement?.blur()");
      if(!rn){await evaluate("history.back()");await until("!"+el(codeInput));}
      assert.equal(await evaluate("__desk.requests.filter(x=>x.endsWith('/tickets/validate-code')).length"),1);
      await size(1320,766);
      console.log("PASS",client,"manual ticket rejection");
    }
    await click(find);await until(el(rn?"studio-admission-lookup":"studio-roster"));
    const before=await evaluate("__desk.camera");
    if(rn) {
      await press("Entry history");await until(el("studio-entry-table"));
      await press("Find a ticket");await until("!"+el("studio-entry-table"));
    } else {
      await click("studio-reg-history");
      await until(el("scanner-history-refresh"));
      await evaluate("history.back()");
      await until("!"+el("scanner-history-refresh"));
      await until(el("studio-roster"));
      await click("studio-lookup-close");
    }
    assert.equal(await evaluate("__desk.camera"),before);
    await rail(nav("team"));
    await delay(450);
    await rail(nav("wardrobe"));
    await until("__desk.requests.includes('/wardrobe/events')",45000);
    assert.ok(await evaluate("!"+noAccess+" && !"+el("studio-rack")));
    await until(el("studio-rack"));await take("cloak");
    assert.ok(await evaluate("!"+el("wardrobe-event-picker")));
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

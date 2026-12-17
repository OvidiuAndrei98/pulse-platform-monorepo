// Both web clients, local fixtures and a deliberately rejected final write.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {withBrowser}=require("../../spottr-native/tests/browser-harness.cjs");
const source=fs.readFileSync(require.resolve("./groups.browser.cjs"),"utf8");
const start=source.indexOf("function(){"),end=source.indexOf("}.toString()})()`",start);
assert.ok(start>0&&end>start,"Expected a shared Groups fixture.");
const baseFixture=source.slice(start,end+1);
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");

function install(id,language){
 const actor={id:id(1),username:"Franco QA",email:"group1@example.invalid",role:"user",hasPassword:true,preferredLanguage:language,createdAt:"2026-01-01T00:00:00Z"};
 localStorage.setItem("spottr-native.session.v1",JSON.stringify({version:1,token:"isolated-permanent-groups",user:actor}));
 localStorage.setItem("i18nextLng",language);
 localStorage.setItem("spottr.home.city.v1","Bucuresti");
 sessionStorage.setItem("spottr:home-location-requested","1");
 const load=window.fetch, fixture=window.__permanentGroups;
 const format=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Bucharest",day:"2-digit",month:"2-digit",year:"numeric"});
 const date=offset=>format.format(new Date(Date.now()+offset*86400000));
 const offsets=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Bucharest",timeZoneName:"longOffset"});
 function local(day,time){
  const stamp=day+"T"+time+":00";
  let value=stamp+"Z";
  for(let i=0;i<2;i++){
   const offset=offsets.formatToParts(new Date(value)).find(part=>part.type==="timeZoneName").value;
   value=stamp+offset.slice(3);
  }
  return value;
 }
 const [first,second,closing]=window.nights=[date(1),date(2),date(3)];
 const sessions=[
  {id:id(41),date:first,startTime:local(first,"18:00"),endTime:local(second,"02:00")},
  {id:id(42),date:second,startTime:local(second,"19:00"),endTime:local(closing,"02:00")},
  {id:id(43),date:second,startTime:local(closing,"01:22"),endTime:local(closing,"05:00")},
 ];
 const event={...fixture.events[0],bannerUrl:undefined,title:"Nightshift",startTime:sessions[0].startTime,endTime:sessions[2].endTime,program:{mode:"daily",sessions}};
 const unknown={...event,id:id(15),title:"City Beats",program:undefined,checkProgram:true};
 window.taps=[];window.datesLoaded=[];window.failed=false;
 window.fetch=async (input,init={})=>{
  const url=new URL(typeof input==="string"?input:input.url,location.href);
  const route=url.pathname.split("/api/v1")[1];
  if(route==="/events"&&url.searchParams.has("nightDate")){
   const night=url.searchParams.get("nightDate");
   window.datesLoaded.push([night,url.searchParams.get("includeUnconfirmed")]);
   if(window.failed)return Response.json({code:"TEMPORARY"},{status:503});
   if(url.searchParams.get("q"))return Response.json([]);
   return Response.json(night===first?[event]:night===second?[event,unknown]:[]);
  }
  if(route==="/outings/groups/"+id(20)+"/outings"&&init.method==="POST"){
   window.taps.push(JSON.parse(init.body));
   return Response.json({code:"EVENT_UNAVAILABLE",message:"EVENT_UNAVAILABLE"},{status:409});
  }
  return load(input,init);
 };
}
async function check(client,language){
 await withBrowser(async({base,call,evaluate,until,click,delay,capture,errors})=>{
  const expo=client==="expo",origin=expo?base:"http://127.0.0.1:8084";
  const node=key=>'document.querySelector("[data-testid='+key+']")';
  const press=async key=>{await until(node(key),30000);await delay(240);await click(key);await delay(280)};
  const open=id(20),choose=(expo?"group-send-event-":"group-select-event-")+id(10);
  const size=(width,height)=>call("Emulation.setDeviceMetricsOverride",{width,height,mobile:false,deviceScaleFactor:1});
  await call("Network.enable");
  await call("Network.setBlockedURLs",{urls:["https://*","http://localhost:8080/*","http://127.0.0.1:8080/*"]});
  const localized=baseFixture.replace("preferredLanguage:'en'","preferredLanguage:'"+language+"'");
  await call("Page.addScriptToEvaluateOnNewDocument",{source:"("+localized+")();("+install.toString()+")("+id.toString()+",'"+language+"');"});
  await size(390,844);
  await call("Page.navigate",{url:origin+"/groups/"+open+"/outings/new?case=conversation&qaLang="+language});
  try {
   await until(node("group-event-search"),60000);
   const [first,second]=await evaluate("window.nights");
   await until(node("group-next-night"),15000);
   await evaluate("window.failed=true");
   await press("ribbon-day-"+first);
   const retry=expo?node("group-picker-retry"):'document.querySelector(".ui-status--error button")';
   await until(retry,30000);
   assert.equal(await evaluate("!!"+node("group-next-night")),false,"A request error is not an empty night");
   await evaluate("window.failed=false;"+retry+".click()");
   await press(choose);
   const selected=expo?"group-night-selected-event":"group-night-event-menu";
   await until(node(selected));
   await press("ribbon-day-"+second);
   await until(node("group-toggle-advisories"));
   const advisory=node("group-check-program-"+id(15));
   assert.equal(await evaluate("!!"+advisory),false,"Unconfirmed dates should start collapsed");
   await press("group-toggle-advisories");
   await until(advisory);
   assert.ok(await evaluate(node(choose)+".getBoundingClientRect().top < "+advisory+".getBoundingClientRect().top"));
   assert.ok(await evaluate("!document.body.innerText.includes('18:00')"),"Prior opening time is not a confirmed session on this night");
   await press("group-toggle-advisories");
   await until("!"+advisory);
   assert.equal(await evaluate(node("ribbon-day-"+second)+".getAttribute('data-event-availability')"),"available");
   assert.equal(await evaluate(node("ribbon-day-"+first)+".getAttribute('data-event-availability')"),"unknown");
   assert.match(await evaluate(node("ribbon-day-"+second)+".getAttribute('aria-label')"),language==="ro"?/Evenimente disponibile/:/Events available/);
   assert.equal(await evaluate("!!"+node(selected)),false,"Changing the day must clear the first session");
   assert.equal(await evaluate('document.querySelectorAll("[data-testid='+choose+']").length'),1);
   await press(choose);
   await until(node("group-session-"+id(43)));
   assert.ok(await evaluate(node("group-session-"+id(43))+".innerText.includes('01:22')"));
   for (const [width,height] of [[320,680],[390,844],[430,930],[820,1080],[1440,960]]){
    await size(width,height);await delay(450);
    await evaluate(node("group-session-"+id(43))+".scrollIntoView({block:'center'})");await delay(200);
    assert.ok(await evaluate("document.body.scrollWidth <= innerWidth"),client+" overflow "+width);
    await capture("groups-program-"+client+"-"+language+"-"+width);
   }
   await press("group-session-"+id(43));await until(node(selected));
   await press(expo?"group-create-outing":"group-night-submit");
   await until("window.taps.length",15000);
   const [body]=await evaluate("window.taps");
   assert.equal(body.sessionId,id(43));assert.equal(body.date,second);assert.equal(body.eventId,id(10));
   assert.ok((await evaluate("window.datesLoaded")).every(([,flag])=>flag==="true"));
   assert.deepEqual(errors,[]);
   console.log(client,language,"two nights, overlap, advisory, stale selection and exact proposal passed");
  } catch(error) {
   console.error(await evaluate("JSON.stringify([location.pathname,document.body.innerText.slice(0,800),window.datesLoaded,window.taps])"));
   console.error(errors.slice(-2));await capture("groups-program-error-"+client);throw error;
  }
 });
}
(async()=>{
 for(const client of process.argv[2]?[process.argv[2]]:["next","expo"])
  for(const language of process.argv[3]?[process.argv[3]]:["ro","en"])await check(client,language);
})().catch(error=>{console.error(error);process.exitCode=1;});

// Headless Next UI on a local fixture. No external API or real accounts.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {withBrowser}=require("../../spottr-native/tests/browser-harness.cjs");
const source=fs.readFileSync(require.resolve("./groups.browser.cjs"),"utf8");
const start=source.indexOf("function(){"),end=source.indexOf("}.toString()})()`",start);
assert.ok(start>0&&end>start,"Expected a shared Groups fixture.");
const baseFixture=source.slice(start,end+1);
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");

function install(id,language){
 localStorage.setItem("i18nextLng",language);
 const user={id:id(1),username:"Franco QA",email:"group1@example.invalid",role:"user",hasPassword:true,preferredLanguage:language,createdAt:"2026-01-01T00:00:00Z",avatarUrl:"/party-event.webp"};
 localStorage.setItem("spottr-native.session.v1",JSON.stringify({version:1,token:"isolated-permanent-groups",user}));
 localStorage.setItem("spottr.home.city.v1","Bucuresti");
 sessionStorage.setItem("spottr:home-location-requested","1");
 const qa=window.__permanentGroups,{group,messages}=qa;
 const mode=new URL(location.href).searchParams.get("mode");
 const plan=group.outings[0];
 const [update,incoming,outgoing,text]=messages;
 const words=language==="ro"?["Ne vedem acolo.","La ce oră plecăm?"]:["See you there.","When should we leave?"];
 const textRow=(seq,own=seq%2===0)=>({...text,content:words[Number(own)],id:id(1000+seq),seq,requestId:id(2000+seq),
  senderId:id(own?1:2),username:own?"Franco QA":"Ana QA",createdAt:new Date(Date.now()-(60-seq)*90000).toISOString()});
 const card=(seq,source)=>({...source,...textRow(seq,source===outgoing),content:"",kind:"event",
  username:source===outgoing?"Franco QA":"Ana QA · Atelier de Muzică și Dans · București",
  ...(seq===56?{referenceMessageId:id(1056),outingId:plan.id,outingContext:update.outingContext}:{})});
 const received=card(54,incoming);
 received.event={...received.event,imageUrl:"data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="white"/></svg>')};
 const sent=card(56,outgoing);
 const other=card(58,incoming);other.event={...incoming.event,id:id(12)};
 const rows=[...Array.from({length:53},(_,i)=>textRow(i+1)),received,textRow(55,true),sent,textRow(57),other,textRow(59,true),textRow(60),textRow(61),textRow(62)];
 messages.splice(0,messages.length,...(mode==="short"?[textRow(1)]:rows.reverse()));
 group.lastSeq=messages[0].seq;
 if(mode==="short")group.outings=[];
 if(mode==="without-ticket"){
  const actor=plan.members.find(m=>m.userId===id(1));
  actor.ticketState="none";actor.hasTicket=false;
 }
 if(mode==="pending")group.members[2].status="pending";
 const q=(key)=>document.querySelector('[data-testid="'+key+'"]');
 const row=seq=>document.querySelector('[data-message-id="'+id(1000+seq)+'"]');
 window.qaLayout=()=>{
  const viewport=q("group-messages"),chat=q("friend-group");
  const rect=n=>{if(!n)return;const {top,right,bottom,left,width,height}=n.getBoundingClientRect();return {top,right,bottom,left,width,height}};
  const measure=seq=>{
   const node=row(seq);if(!node)return;
   const author=node.querySelector('[data-testid="outing-member-photo"]'),card=node.querySelector("article");
   return {card:rect(card),avatar:rect(author),time:rect(node.querySelector("time")),own:node.dataset.own,width:node.scrollWidth,client:node.clientWidth};
  };
  return {viewport:rect(viewport),chat:rect(chat),offset:viewport.scrollTop,max:viewport.scrollHeight-viewport.clientHeight,
   top:rect(q("group-chat-top")),bottom:rect(q("group-chat-bottom")),pin:rect(q("group-summary")),
   last:rect(Array.from(viewport.querySelectorAll("[data-message-id]")).at(-1)),received:measure(54),sent:measure(56),
   overflow:document.documentElement.scrollWidth>innerWidth||viewport.scrollWidth>viewport.clientWidth+1};
 };
 window.qaScroll=offset=>{const viewport=q("group-messages");viewport.dispatchEvent(new WheelEvent("wheel",{bubbles:true}));viewport.scrollTop=offset};
 window.qaNode=q;
 window.qaRow=row;
}
async function check(language){
 const origin="http://127.0.0.1:8084/groups/"+id(20)+"?case=conversation&mode=";
 // Let the isolated Next dev server compile this route before starting Chrome.
 const warm=await fetch(origin+"pending",{redirect:"manual",signal:AbortSignal.timeout(120000)});
 if(!warm.ok)throw Error("Next group route returned "+warm.status);
 await warm.arrayBuffer();
 console.log("Next group route ready");
 await withBrowser(async({call,evaluate,until,click,input,delay,capture,errors})=>{
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'no-preference'}]});
  const open=async mode=>{
   await evaluate("setTimeout(()=>location.assign("+JSON.stringify(origin+mode)+"),0)");
   const deadline=Date.now()+120000;
   while(Date.now()<deadline){
    const ready=await evaluate("location.href==="+JSON.stringify(origin+mode)+"&&!!window.qaNode?.('group-composer')").catch(()=>false);
    if(ready)break;
    await delay(350);
   }
   await until('window.qaLayout().last',20000);await delay(400);
  };
  const size=async(width,height)=>{await call("Emulation.setDeviceMetricsOverride",{width,height,mobile:false,deviceScaleFactor:1});await delay(400)};
  const shot=async label=>{await delay(220);await capture("floating-next-"+language+"-"+label)};
  const measure=()=>evaluate("qaLayout()");
  const near=(a,b,tolerance=1)=>assert.ok(Math.abs(a-b)<=tolerance,a+" should be "+b);
  const scroll=async expression=>{await evaluate("qaScroll("+expression+")");await delay(400)};
  await call("Network.enable");
  await call("Network.setBlockedURLs",{urls:["https://*","http://localhost:8080/*","http://127.0.0.1:8080/*"]});
  const localized=baseFixture.replace("preferredLanguage:'en'","preferredLanguage:'"+language+"'");
  await call("Page.addScriptToEvaluateOnNewDocument",{source:"("+localized+")();("+install.toString()+")("+id.toString()+",'"+language+"');"});
  try {
   await size(390,844);
   await open("pending");
   await until("qaLayout().sent?.card");
   assert.deepEqual(await evaluate('(()=>{const h=qaNode("group-chat-top").querySelector("header");return [h.getBoundingClientRect().top,getComputedStyle(h).backgroundImage,getComputedStyle(qaNode("group-header-fade")).backdropFilter]})()'),[0,"none","blur(14px)"]);
   for(const [width,height] of process.argv[3]==="focus"?[[390,844]]:[[320,680],[390,844],[430,930],[820,1080],[1440,960]]){
    await size(width,height);
    await scroll("qaLayout().max");
    let info=await measure();
    assert.ok(!info.overflow,"panel overflow "+width);
    near(info.chat.top,info.viewport.top);near(info.chat.bottom,info.viewport.bottom);
    assert.ok(info.last.bottom<=info.bottom.top+1,"last message overlaps composer");
    assert.ok(info.pin,"pinned summary is absent");
    near(await evaluate('qaNode("group-header-fade").getBoundingClientRect().bottom'),info.pin.top+1);
    near(await evaluate('qaNode("group-dock-fade").getBoundingClientRect().top'),await evaluate('qaNode("group-composer-field").getBoundingClientRect().top'));
    await shot("rest-"+width);
    await until("qaLayout().received?.card");
    await scroll("qaLayout().offset+qaLayout().received.avatar.top-qaLayout().top.bottom");
    info=await measure();
    const w=info.chat.width,cardWidth=Math.min(348,w*(w<356?.8:.79));
    near(w,Math.min(width,760));
    const {received,sent}=info;
    near(received.card.width,cardWidth);near(sent.card.width,cardWidth);
    near(received.card.left-info.chat.left,16);near(info.chat.right-sent.card.right,16);
    near(received.avatar.left,received.card.left,2.1);near(received.avatar.width,26);near(received.card.top-received.avatar.bottom,7);
    assert.equal(received.own,"false");assert.equal(sent.own,"true");
    assert.equal(await evaluate('!!qaRow(56).querySelector(":scope>div>div:first-child>[data-testid=outing-member-photo]")'),false);
    assert.ok(received.time.top>=received.card.bottom&&sent.time.top>=sent.card.bottom);
    await shot("both-"+width);
    await scroll("qaLayout().offset+118");
    near((await measure()).pin.top,info.pin.top);
    assert.ok((await measure()).received.card.top<info.pin.bottom);
    await shot("scroll-"+width);
    for(const [edge,blur] of [["group-header-fade","blur(14px)"],["group-dock-fade","blur(11px)"]]){
     assert.deepEqual(await evaluate('(()=>{const s=getComputedStyle(qaNode("'+edge+'"));return [s.backdropFilter,s.opacity]})()'),[blur,"1"]);
    }
    console.log(language,width,"card width",received.card.width,"insets",info.top.height,info.bottom.height);
   }
   await size(390,844);
   await scroll("qaLayout().offset+qaLayout().received.card.top-20");
   const hidden=(await measure()).pin.bottom+5;
   assert.equal(await evaluate('qaRow(54).contains(document.elementFromPoint(68,'+hidden+'))'),true,"Header gaps must allow scrolling the list");
   for(const type of ["mousePressed","mouseReleased"])await call("Input.dispatchMouseEvent",{type,x:68,y:hidden,button:"left",clickCount:1});
   await delay(350);
   assert.equal(await evaluate('location.pathname'),"/groups/"+id(20),"Covered event buttons must not open");
   await evaluate('qaRow(54).querySelector("button").scrollIntoView({block:"start",behavior:"instant"})');
   console.log("focus",await evaluate('[qaLayout().offset,qaLayout().top.bottom,qaRow(54).querySelector("button").getBoundingClientRect().top,getComputedStyle(qaNode("group-messages")).scrollPaddingTop]'));
   await delay(350);
   assert.ok(await evaluate('qaRow(54).querySelector("button").getBoundingClientRect().top>=qaLayout().top.bottom-1'));
   await evaluate('document.documentElement.style.fontSize="22px"');
   await delay(500);assert.ok(!(await measure()).overflow);await shot("large-type");
   await evaluate('document.documentElement.style.fontSize=""');
   await scroll("0");
   await until('qaNode("group-older")');
   const anchor=await evaluate('qaRow(13)?.getBoundingClientRect().top');
   await click("group-older");
   await until('!qaNode("group-older")');await delay(650);
   near(await evaluate('qaRow(13).getBoundingClientRect().top'),anchor,3);
   await scroll("0");
   assert.ok(await evaluate('qaRow(1).getBoundingClientRect().top>=qaLayout().top.bottom-1'));
   await evaluate('(()=>{const group=window.__permanentGroups.group,plan=group.outings[0];plan.lifecycle="completed";plan.expiresAt="2020-01-01T04:00:00Z";plan.revision++;group.revision++;document.dispatchEvent(new Event("visibilitychange"))})()');
   await until('!qaLayout().pin',18000);
   await delay(300);
   near(await evaluate('qaRow(1).getBoundingClientRect().top'),(await measure()).top.bottom,2);
   await evaluate('(()=>{const q=window.__permanentGroups,m=q.messages[0];q.messages.unshift({...m,id:"'+id(1063)+'",requestId:"'+id(2063)+'",seq:63,content:"New arrival",createdAt:new Date().toISOString()});q.group.lastSeq=63;q.group.revision++;document.dispatchEvent(new Event("visibilitychange"))})()');
   await until('qaNode("group-chat-bottom").querySelector(":scope>div>button")',18000);
   assert.ok((await measure()).offset<3,"New messages should not move the reader");
   await scroll("qaLayout().max");
   await input("group-composer","One\nTwo\nThree\nFour");await delay(500);
   await size(390,520);
   const compact=await measure();
   assert.ok(compact.bottom.height>100&&compact.last.bottom<=compact.bottom.top+1);
   await shot("multiline");
   await click("group-menu");await until('qaNode("group-menu").getAttribute("aria-expanded")==="true"');await click("group-menu-dismiss");
   await click("group-add");await until('qaNode("group-add").getAttribute("aria-expanded")==="true"');await click("group-menu-dismiss");
   await size(390,844);
   await open("without-ticket");await until("qaLayout().sent?.card");await shot("no-ticket");
   await open("short");
   const short=await measure();assert.ok(!short.pin&&short.max<=1&&short.last.bottom<=short.bottom.top+1);await shot("short");
   await evaluate('document.querySelector("header a[href=\'/friends\']").click()');
   await until('location.pathname==="/friends"');
   assert.deepEqual(errors,[]);
   console.log(language,"floating conversation passed");
  } catch(error) {
   console.error(error);
   console.error(await evaluate("JSON.stringify([location.pathname,window.qaLayout?.()])").catch(()=>null));
   console.error(errors.slice(-2));await capture("floating-next-error-"+language).catch(()=>{});throw error;
  }
 });
}
module.exports={install,id,baseFixture};
if(require.main===module)(async()=>{for(const language of process.argv[2]?[process.argv[2]]:["ro","en"])await check(language)})()
 .catch(error=>{console.error(error);process.exitCode=1;});

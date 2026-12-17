// Synthetic membership and ticket state. Both actual clients exercise the
// same settings, routes, partial counts, privacy and authorization cases.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {withBrowser}=require('./browser-harness.cjs');
const source=fs.readFileSync(path.resolve(__dirname,'../../pulse-app/scripts/groups.browser.cjs'),'utf8');
const begin=source.indexOf('function(){'),end=source.indexOf('}.toString()})()`',begin);
assert.ok(begin>0&&end>begin);
const fixture=source.slice(begin,end+1)
 .replaceAll('avatarUrl:photo','avatarUrl:undefined')
 .replace("preferredLanguage:'en'","preferredLanguage:new URL(location.href).searchParams.get('lang')||'en'")
 .replace("setItem('i18nextLng','en')","setItem('i18nextLng',user.preferredLanguage)");
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const web=process.env.GROUPS_NEXT_URL||'http://127.0.0.1:8084';
assert.ok(['localhost','127.0.0.1'].includes(new URL(web).hostname));
function setup(){
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const qa=window.__permanentGroups,g=qa.group,params=new URL(location.href).searchParams;
 const variant=params.get('variant'),lang=params.get('lang'),isMember=['settings-member','invited'].includes(qa.mode);
 const actor=isMember?2:1,photo=new URL('/party-event.webp',location.origin).href;
 localStorage.setItem('spottr-native.session.v1',JSON.stringify({version:1,token:'info-local-only',user:{id:id(actor),username:'Ana',email:'qa@example.invalid',role:'user',hasPassword:true,preferredLanguage:lang}}));
 g.name=variant==='long'?'Numele cel mai lung al grupului de prieteni pentru o seară de neuitat':'GANG';
 g.members=['Laura','Mara','Vlad','Ana','Radu','Ioana'].map((username,i)=>({userId:id(i===2?3:i<2?i+1:i+2),username,status:i===5?'pending':'accepted'}));
 if(qa.mode==='invited'){g.members=[];return}
 g.activeOutingCount=3;g.nextOutingDate=g.outings[0]?.outingDate;g.sharedEventCount=2;
 g.sharedEventPosters=[photo,photo+'?poster=2'];
 if(variant==='empty'){g.activeOutingCount=0;g.outings=[];delete g.nextOutingDate;g.sharedEventCount=0;g.sharedEventPosters=[]}
 if(variant==='partial'){delete g.activeOutingCount;g.outingsHasMore=true;delete g.sharedEventCount;g.sharedEventPosters=[photo]}
 if(variant==='broken')g.sharedEventPosters=[location.origin+'/test-broken-image.webp'];
 if(variant==='solo')g.members=[g.members[0],g.members.at(-1)];
 if(variant==='repeat'){
  const first=qa.messages.find(m=>m.id===id(101));
  qa.messages.unshift({...first,id:id(104),requestId:id(204),seq:++g.lastSeq,senderId:id(2),username:'Ana QA',content:'What a night!'});
 }
}
const node=key=>'document.querySelector('+JSON.stringify('[data-testid="'+key+'"]')+')';
process.env.SPOTTR_WEB_DIST||='../artifacts/group-info-check';
withBrowser(async({base,call,evaluate,until,click,input,capture,errors,delay})=>{
 await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+fixture+')();('+setup.toString()+')()'});
 try{
 for(const [client,origin] of [['web',web],['expo',base]]){
  if(process.env.GROUP_INFO_CLIENT&&process.env.GROUP_INFO_CLIENT!==client)continue;
  const native=client==='expo',route='/groups/'+id(20),info=route+'/info';
  const eventTile=native?'group-info-shared':'group-info-events';
  const invite=native?'group-info-invite':'group-invite';
  const open=async(width,variant='full',lang='ro',mode='conversation')=>{
   await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});
   await call('Page.navigate',{url:origin+info+'?case='+mode+'&variant='+variant+'&lang='+lang});
   await call('Page.bringToFront');
   if(mode==='invited'){
    await until('document.body?.innerText.includes("Group invitation")',60000);
    for(const key of ['group-info-outings',eventTile,'group-history-visibility','group-info-name',invite])assert.ok(!await evaluate('!!'+node(key)));
    return;
   }
   await until(node('group-info-outings'),60000);await delay(650);
   const layout=await evaluate('['+node('group-info-outings')+','+node(eventTile)+'].map(n=>n.getBoundingClientRect().toJSON())');
   assert.ok(Math.abs(layout[0].width-layout[1].width)<1&&Math.abs(layout[0].y-layout[1].y)<1);
   assert.ok(layout[1].x-layout[0].right>=9&&layout[1].x-layout[0].right<=13);
   assert.ok(layout[0].height>=170&&layout[1].width<=285);
   if(!native&&mode==='conversation')assert.ok(await evaluate("getComputedStyle("+node(invite)+").color==='rgb(255, 56, 105)'"));
   if(variant==='partial')assert.ok(await evaluate(node('group-info-outings')+'.innerText.includes("1+")'));
   assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
   assert.ok(await evaluate('!'+node('group-history-visibility')+' || !!'+node('group-history-visibility')+'.closest("details:not([open])")'));
   assert.ok(!await evaluate('window.__permanentGroups.reads.some(url=>url.includes("collection=events"))'));
  };
  const shot=async label=>{await delay(400);await capture('v3-info-'+client+'-'+label);console.log('PASS',client,label)};
  const press=async key=>{await until(node(key),35000);await evaluate(node(key)+'.scrollIntoView({block:"center"})');await delay(200);await click(key)};
  const confirm=native?'group-info-confirm':'group-dialog-save';
  const actions=native?'group-info-member-':'group-member-';
  const collections=async()=>{
   const visit=async(path,mode)=>{await call('Page.navigate',{url:origin+route+'/'+path+'?case='+mode+'&lang=en&variant=full'});await until('window.__permanentGroups',30000)};
   await visit('outings','settings-empty');
   await until(node(native?'group-outings-empty':'group-content-empty'),30000);await shot('empty-outings');
   await visit('events','settings-empty');
   await until(node(native?'group-shared-empty':'group-content-empty'),30000);await shot('empty-shared');
   await open(320,'long');
   await evaluate('document.querySelectorAll("button,h1,h2,small,strong,div[dir]").forEach(n=>{if(n.innerText&&n.childElementCount===0)n.style.fontSize=parseFloat(getComputedStyle(n).fontSize)*1.25+"px"})');
   await shot('large-text');
   assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
   // The equivalent Expo collection checks use a 65-row virtualized list
   // and live in browser-groups-settings.cjs.
   if(native)return;
   for(const [path,first,total] of [['outings',20,35],['events',50,65]]){
    await visit(path,'settings-many');
    const count='document.querySelectorAll("[data-testid^='+(path==='outings'?'group-outing-row-':'group-shared-by-')+']").length';
    await until(count+'==='+first,30000);
    await evaluate(node('group-content-more')+'.scrollIntoView({block:"center"})');await delay(400);
    const before=await evaluate('scrollY');
    await click('group-content-more');await until(count+'==='+total,30000);
    assert.ok(Math.abs(await evaluate('scrollY')-before)<3,'Appending '+path+' moved the viewport');
    await shot('pages-'+path);
    if(path==='outings'){
     const last='group-outing-row-'+id(60);
     await evaluate(node(last)+'.scrollIntoView({block:"center"})');await delay(400);
     const y=await evaluate('scrollY');
     await click(last);await until(node('group-outing-back'),30000);
     await press('group-outing-back');await until(count+'==='+total,30000);await delay(400);
     assert.ok(Math.abs(await evaluate('scrollY')-y)<3,'Returning to outings lost the source position');
    }
   }
  };
  if(!process.env.GROUP_INFO_RENAME_ONLY)await collections();
  if(process.env.GROUP_INFO_COLLECTIONS_ONLY)continue;
  const viewport=async(height,field,save)=>{
   await evaluate('Object.defineProperty(visualViewport,"height",{value:'+height+',configurable:true});visualViewport.dispatchEvent(new Event("resize"))');
   await delay(800);
   const bounds=await evaluate('['+node(field)+','+node(save)+'].map(n=>n.getBoundingClientRect().toJSON())');
   await shot('keyboard-'+field);
   assert.ok(bounds[0].y>=0&&bounds[0].bottom<=bounds[1].y&&bounds[1].bottom<=height+1,JSON.stringify(bounds));
   await evaluate('delete visualViewport.height;visualViewport.dispatchEvent(new Event("resize"))');await delay(600);
  };
  await open(390,'solo','en');await shot('solo');
  const field=native?'group-rename-input':'group-rename-name',save=native?'group-rename-save':confirm;
  await evaluate('window.renameFocus=0;document.addEventListener("focusin",e=>{if(e.target.dataset.testid==="'+field+'")window.renameFocus++})');
  await press(native?'group-info-rename':'group-rename');await until(node(field));await delay(650);
  await until('document.activeElement==='+node(field));
  const fieldStyle=await evaluate('(()=>{const s=getComputedStyle('+node(field)+');return [s.fontSize,s.color,s.outlineWidth,s.borderWidth]})()');
  await shot('rename');
  assert.ok(parseFloat(fieldStyle[0])>=16);
  assert.deepEqual(fieldStyle.slice(1),['rgb(255, 255, 255)','0px','0px']);
  const positions=[];
  for(const height of [844,810,700,535,450,360,325]){
   await evaluate('Object.defineProperty(visualViewport,"height",{value:'+height+',configurable:true});visualViewport.dispatchEvent(new Event("resize"))');
   await delay(350);
   const [inputY,saveY]=await evaluate('['+node(field)+','+node(save)+'].map(n=>n.getBoundingClientRect().top)');
   positions.push([height,inputY,saveY]);
   if(native)assert.ok(Math.abs((height-saveY)-(844-positions[0][2]))<1,'Sheet did not follow viewport '+JSON.stringify(positions));
   assert.ok(Math.abs((saveY-inputY)-(positions[0][2]-positions[0][1]))<2,'Field moved independently of Save '+JSON.stringify(positions));
   if(positions.length>1)assert.ok(inputY<=positions.at(-2)[1]+1,'Unexpected reversal '+JSON.stringify(positions));
  }
  assert.equal(await evaluate('window.renameFocus'),1);
  if(!native){
   const panel=await evaluate('['+node(field)+'.parentElement,'+node(save)+'.parentElement,'+node('group-dialog-rename')+'].map(n=>({client:n.clientHeight,scroll:n.scrollHeight,padding:getComputedStyle(n).padding,margin:getComputedStyle(n).margin}))');
   assert.ok(panel[0].scroll<=panel[0].client+1,JSON.stringify(panel));
  }
  console.log('PASS',client,'rename focus once, visual viewport / field / save',JSON.stringify(positions));
  assert.ok(await evaluate(node(save)+'.matches(":disabled,[aria-disabled=true]")'));
  await input(field,'QA renamed');await viewport(325,field,save);
  await evaluate('window.__permanentGroups.failNextRename=true');await press(save);
  await until('!window.__permanentGroups.failNextRename');await delay(300);
  assert.equal(await evaluate(node(field)+'.value'),'QA renamed');
  await press(save);await until('window.__permanentGroups.group.name==="QA renamed"');
  await until('!'+node(field));await until(node('group-info-name')+'.innerText==="QA renamed"');
  console.log('PASS',client,'rename retained on failure and retried');
  if(process.env.GROUP_INFO_RENAME_ONLY)continue;
  await open(390);await shot('390');
  await press(invite);
  await until(node('group-invite-history'));await shot('invite');
  const search=native?'group-event-search':'group-invite-search';
  await input(search,'Io');await viewport(338,search,native?'group-invite-save':confirm);
  await press('group-invite-friend-'+id(4));await press(native?'group-invite-save':'group-dialog-save');
  await until(node(actions+id(4)),30000);console.log('PASS',client,'invitation added');
  await open(320);await shot('320');
  await press('group-info-privacy');await until('document.body.innerText.includes("QR")');await until(node('group-history-visibility')+'.getClientRects().length');await shot('privacy');
  await evaluate('window.__permanentGroups.failNextGroupAction={status:503}');
  await press('group-info-mute');await until('!window.__permanentGroups.failNextGroupAction');await delay(400);
  assert.equal(await evaluate('window.__permanentGroups.group.muted'),false);
  await press('group-info-mute');await until('window.__permanentGroups.group.muted===true');
  await open(430,'empty','en');await shot('empty');
  await open(390,'partial','en','settings-member');
  assert.ok(await evaluate('!'+node(invite)+'&&!'+node('group-member-menu-'+id(1))));
  await shot('member');
  await press(native?'group-info-leave':'group-leave');await press(confirm);
  await until('location.pathname.endsWith("/groups")',90000);console.log('PASS',client,'leave');
  await open(390,'full','en','invited');await shot('pending');
  await open(1280,'broken','en');await shot('desktop');
  await open(320,'long');await shot('long');
  const shortHeight=await evaluate(node('group-info-name')+'.getBoundingClientRect().height');
  await press('group-info-name');
  await until(node('group-info-name')+'.getBoundingClientRect().height>'+shortHeight);
  await open(390,'full','en');
  await press('group-member-menu-'+id(7));await press('group-remove-'+id(7));
  await until(node(native?'group-info-confirm':'group-dialog-save'));
  await until('document.body.innerText.includes("Ioana?")');await shot('cancel-invite');
  await press(confirm);await until('!'+node(actions+id(7)),30000);
  for(const [tile,name,suffix] of [[eventTile,'shared','events'],['group-info-outings','outings','outings']]){
   await open(390,'repeat','en','proposals');
   const back=native?'group-'+name+'-page-back':'group-page-back';
   await press(tile);await until('location.pathname.endsWith("/'+suffix+'")',90000);await until(node(native?'group-'+name+'-page':'group-'+suffix+'-page'),60000);
   if(name==='shared'){
    const sources='group-shared-by-'+id(104);
    await until(node(sources));await shot(name);
    assert.ok(await evaluate(node(sources)+'.innerText.includes("Shared 2 times")'));
    assert.ok(!await evaluate('!!'+node('group-shared-by-'+id(101))));
    await press(sources);await until(node('group-source-'+id(104))+'&&'+node('group-source-'+id(101)));
    await shot('sources');
    if(native)await press('group-shared-sources-close');
    else for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape'});
    await until('!'+node('group-source-'+id(104)));await delay(400);
   }else{
    await until('document.body.innerText.includes("See vote")');await shot(name);
    await press('group-outings-past');await until('document.body.innerText.includes("No past outings yet.")');
    await press('group-outings-upcoming');await until('document.body.innerText.includes("See vote")');
   }
   await press(back);await until('location.pathname.endsWith("/info")',60000);await until(node('group-info-outings'),30000);await delay(500);
  }
 }
 assert.deepEqual(errors,[]);
 }finally{
  await call('Page.navigate',{url:'about:blank'}).catch(()=>{});await delay(1500);
  await call('Browser.close').catch(()=>{});await delay(2000);
 }
}).catch(error=>{console.error(error);process.exitCode=1});

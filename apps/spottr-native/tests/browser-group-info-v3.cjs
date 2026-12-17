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
 g.activeOutingCount=3;g.nextOutingDate=g.outings[0].outingDate;g.sharedEventCount=2;
 g.sharedEventPosters=[photo,photo+'?poster=2'];
 if(variant==='empty'){g.activeOutingCount=0;g.outings=[];delete g.nextOutingDate;g.sharedEventCount=0;g.sharedEventPosters=[]}
 if(variant==='partial'){delete g.activeOutingCount;g.outingsHasMore=true;delete g.sharedEventCount;g.sharedEventPosters=[photo]}
 if(variant==='broken')g.sharedEventPosters=[location.origin+'/test-broken-image.webp'];
}
const node=key=>'document.querySelector('+JSON.stringify('[data-testid="'+key+'"]')+')';
process.env.SPOTTR_WEB_DIST||='../artifacts/group-info-check';
withBrowser(async({base,call,evaluate,until,click,capture,errors,delay})=>{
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
   assert.ok(await evaluate('!!'+node('group-history-visibility')));
   assert.ok(!await evaluate('window.__permanentGroups.reads.some(url=>url.includes("collection=events"))'));
  };
  const shot=async label=>{await delay(400);await capture('v3-info-'+client+'-'+label);console.log('PASS',client,label)};
  const press=async key=>{await until(node(key),35000);await evaluate(node(key)+'.scrollIntoView({block:"center"})');await delay(200);await click(key)};
  const confirm=native?'group-info-confirm':'group-dialog-save';
  const actions=native?'group-info-member-':'group-member-';
  await open(390);await shot('390');
  await press(invite);
  await until(node('group-invite-history'));await shot('invite');
  await press('group-invite-friend-'+id(4));await press(native?'group-invite-save':'group-dialog-save');
  await until(node(actions+id(4)),30000);console.log('PASS',client,'invitation added');
  await open(320);await shot('320');
  await press('group-info-privacy');await until('document.body.innerText.includes("QR")');await shot('privacy');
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
  await open(390,'full','en');
  await press('group-member-menu-'+id(7));await press('group-remove-'+id(7));
  await until(node(native?'group-info-confirm':'group-dialog-save'));
  await until('document.body.innerText.includes("Ioana?")');await shot('cancel-invite');
  await press(confirm);await until('!'+node(actions+id(7)),30000);
  await open(390,'full','en');
  for(const [tile,name,suffix] of [['group-info-outings','outings','outings'],[eventTile,'shared','events']]){
   const back=native?'group-'+name+'-page-back':'group-page-back';
   await press(tile);await until('location.pathname.endsWith("/'+suffix+'")',90000);await until(node(native?'group-'+name+'-page':'group-'+suffix+'-page'),60000);
   await shot(name);
   await press(back);await until('location.pathname.endsWith("/info")',60000);await until(node('group-info-outings'),30000);await delay(500);
  }
 }
 assert.deepEqual(errors,[]);
 }finally{
  await call('Page.navigate',{url:'about:blank'}).catch(()=>{});await delay(1500);
  await call('Browser.close').catch(()=>{});await delay(2000);
 }
}).catch(error=>{console.error(error);process.exitCode=1});

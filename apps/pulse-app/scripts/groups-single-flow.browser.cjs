// UI state/interaction matrix with explicit synthetic data. Real API checks are separate.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {withBrowser}=require('../../spottr-native/tests/browser-harness.cjs');
const origin=process.env.GROUPS_NEXT_URL||'http://localhost:8084';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname))throw Error('LOCAL_ONLY');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),root='/groups/'+id(20);
const source=fs.readFileSync(path.join(__dirname,'groups.browser.cjs'),'utf8'),fixture=source.slice(source.indexOf('function(){'),source.indexOf('}.toString()})()`')+1);
function references(){
 const qa=window.__permanentGroups,id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),mode=new URL(location.href).searchParams.get('flow')||'chosen',p=qa.group.outings[0],original=window.fetch;
 const event=e=>({id:e.id,title:e.title,imageUrl:e.bannerUrl,location:e.locationName,city:e.city,startTime:e.startTime,endTime:e.endTime,status:e.status});
 p.options=qa.events.slice(0,2).map((e,n)=>({eventId:e.id,title:e.title,location:e.locationName,imageUrl:e.bannerUrl,startTime:e.startTime,available:mode!=='incompatible',proposedBy:id(2),reactions:[],priceRon:50,totalPriceRon:54,ticketAvailability:'on_sale',referenceMessageId:id(101+n)}));
 p.chosenEventId=mode==='comparing'||mode==='incompatible'?undefined:qa.events[0].id;p.lifecycle=p.chosenEventId?'event_selected':'choosing_event';p.members.forEach(member=>member.attendance='unanswered');
 const first=qa.messages.find(m=>m.id===id(101)),second=qa.messages.find(m=>m.id===id(102));
 for(const m of [first,second])Object.assign(m,{outingId:p.id,referenceMessageId:m.id});
 qa.messages=qa.messages;qa.messages.splice(0,1,{...qa.messages[0],kind:'outing',referenceMessageId:first.id});
 const independent={...first,id:id(104),requestId:id(204),seq:5,content:'Another standalone share',outingId:undefined,referenceMessageId:undefined};qa.messages.unshift(independent);qa.group.lastSeq=5;
 if(mode==='incompatible')p.outingDate=qa.events[2].startTime.slice(0,10);
 if(mode==='past')p.outingDate=new Date(Date.now()-7*86400000).toISOString().slice(0,10);
 if(mode.startsWith('collection-')){const alias={...first,id:id(105),requestId:id(205),seq:6,username:'Alias author must not replace original'};if(mode==='collection-source-first')qa.messages.push(alias);else qa.messages.unshift(alias);qa.group.lastSeq=6}
 window.fetch=async(input,init={})=>{const route=new URL(typeof input==='string'?input:input.url,location.href).pathname,body=init.body?JSON.parse(init.body):undefined;if(qa.failResponse&&route.endsWith('/attendance')&&init.method==='POST'){qa.failResponse=false;return new Response(JSON.stringify({error:'PLAN_CHANGED',title:'PLAN_CHANGED',status:409}),{status:409,headers:{'content-type':'application/json'}})}const response=await original(input,init);if(route.endsWith('/attendance')&&init.method==='POST'&&response.ok){const newest=qa.messages[0];if(newest.kind==='outing'&&newest.id!==first.id)newest.referenceMessageId=first.id;}return response;};
}
withBrowser(async({call,evaluate,until,click,delay,capture,errors})=>{
 await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+fixture+')();('+references.toString()+')()'});
 const output=[],open=async(mode='chosen',actor='conversation')=>{await call('Page.navigate',{url:origin+root+'?case='+actor+'&flow='+mode});await until('document.querySelector("[data-testid=group-composer]")',40000);await delay(200)};
 const card='[data-message-id="'+id(101)+'"] [data-testid=group-event-reference]';
 await open();await until('document.querySelector('+JSON.stringify(card+' [data-testid=group-message-response-yes]')+')');
 const identity=await evaluate('(()=>{const q=window.__permanentGroups,m=q.messages.find(m=>m.id==="'+id(101)+'");return{id:m.id,sender:m.senderId,time:m.createdAt,content:m.content}})()');
 assert.equal(await evaluate('document.querySelectorAll("[data-reference-state=chosen]").length'),1);assert.equal(await evaluate('document.querySelectorAll("[data-reference-state=alternative]").length'),1);assert.equal(await evaluate('document.querySelectorAll("[data-reference-state=shared]").length'),1);
 await evaluate('document.querySelector("[data-reference-state=shared]").scrollIntoView({block:"center"})');await delay(100);await capture('groups-single-flow-next-00-shared');
 await evaluate('document.querySelector('+JSON.stringify(card)+').scrollIntoView({block:"center"})');await delay(100);await capture('groups-single-flow-next-01-unanswered');
 const waitForAnswer=value=>until('document.querySelector("[data-testid=group-message-response]")?.dataset.value==='+JSON.stringify(value)+'&&!document.querySelector("[data-testid=group-message-response] [role=status]")');
 await click('group-message-response-yes');await waitForAnswer('yes');assert.ok(await evaluate('!!document.querySelector("[data-testid=group-message-response-no]")'));assert.ok(await evaluate('!!document.querySelector("[data-testid=group-reference-tickets]")'));
 await capture('groups-single-flow-next-02-answered');
 await click('group-message-response-yes');await waitForAnswer('');
 const finalIdentity=await evaluate('(()=>{const m=window.__permanentGroups.messages.find(m=>m.id==="'+id(101)+'");return{id:m.id,sender:m.senderId,time:m.createdAt,content:m.content}})()');assert.deepEqual(finalIdentity,identity);
 await click('group-message-response-no');await waitForAnswer('no');await evaluate('window.__permanentGroups.failResponse=true');await click('group-message-response-yes');await until('document.querySelector("[data-testid=group-message-response] [role=alert]")');await waitForAnswer('no');await capture('groups-single-flow-next-03-response-error');await click('group-message-response-yes');await waitForAnswer('yes');
 output.push({identityPreserved:true,withdraw:true,errorKeepsSelection:true,retry:true,standaloneShareIndependent:true});
 await open('comparing','proposals-owner');await until('document.querySelector("[data-testid=group-preference-'+id(10)+'-toggle]")');await click('group-preference-'+id(10)+'-toggle');await until('document.querySelector("[data-testid=group-preference-'+id(10)+'-toggle]")?.getAttribute("aria-pressed")==="true"');await click('group-preference-'+id(11)+'-toggle');await until('document.querySelector("[data-testid=group-preference-'+id(11)+'-toggle]")?.getAttribute("aria-pressed")==="true"');await capture('groups-single-flow-next-04-comparing');assert.equal(await evaluate('!!window.__permanentGroups.group.outings[0].chosenEventId'),false);output.push({multiplePreferences:true,noImplicitDestination:true});
 await open('incompatible');assert.equal(await evaluate('document.querySelectorAll("[data-reference-state=unavailable]").length'),2);assert.equal(await evaluate('document.querySelectorAll("[data-testid^=group-preference-]").length'),0);await capture('groups-single-flow-next-05-incompatible');output.push({incompatibleNoVote:true});
 await open();await call('Emulation.setDeviceMetricsOverride',{width:320,height:740,deviceScaleFactor:1,mobile:true});await delay(120);assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false);await click('group-message-response-yes');await waitForAnswer('yes');await capture('groups-single-flow-next-06-narrow');
 const geometry=await evaluate('(()=>{const e=document.querySelector('+JSON.stringify(card)+'),r=e.getBoundingClientRect();return{width:r.width,height:r.height,overflow:document.documentElement.scrollWidth>innerWidth}})()');assert.ok(geometry.width<=280);assert.ok(geometry.height<350);output.push({narrow:geometry});
 await call('Page.navigate',{url:origin+root+'/outings/'+id(30)+'?case=proposals-owner&flow=past'});await until('document.querySelector("[data-testid=group-edit-date]")');const savedDate=await evaluate('window.__permanentGroups.group.outings[0].outingDate');await click('group-edit-date');await until('document.querySelector("[data-testid=group-night-replace-past]")');assert.equal(await evaluate('document.querySelectorAll("[data-testid^=ribbon-day-]").length'),0);assert.equal(await evaluate('document.querySelector("[data-testid=group-night-submit]").disabled'),true);await capture('groups-single-flow-next-07-past-context');await click('group-night-replace-past');await until('document.querySelector("[data-testid^=ribbon-day-]")');assert.equal(await evaluate('window.__permanentGroups.group.outings[0].outingDate'),savedDate);await evaluate('document.querySelector("dialog[open] button[aria-label=Close]").click()');await until('!document.querySelector("dialog[open]")');assert.equal(await evaluate('window.__permanentGroups.group.outings[0].outingDate'),savedDate);output.push({pastDateExplicitReplacement:true,closePreservesStoredDate:true});
 for(const mode of ['collection-source-first','collection-alias-first']){
  await call('Page.navigate',{url:origin+root+'/events?case=conversation&flow='+mode});await until('document.querySelectorAll("[data-testid=group-event-reference]").length===3');
  const author=await evaluate('document.querySelector('+JSON.stringify('[data-reference-message="'+id(101)+'"]')+').parentElement.querySelector("p").innerText');
  assert.equal(author,await evaluate('window.__permanentGroups.messages.find(m=>m.id==="'+id(101)+'").username'));
  assert.equal(await evaluate('document.body.innerText.includes("Alias author must not replace original")'),false);
 }
 output.push({collectionPrefersCanonicalAuthorInEitherOrder:true,independentSharePreserved:true});
 assert.deepEqual(errors.filter(e=>!e.includes('Failed to load resource')&&!e.includes('fonts.googleapis')),[]);
 fs.mkdirSync(path.join(__dirname,'../.tmp'),{recursive:true});fs.writeFileSync(path.join(__dirname,'../.tmp/groups-single-flow-ui.json'),JSON.stringify(output,null,2));console.log(JSON.stringify(output,null,2));console.log('PASS synthetic browser state matrix. Does not establish API identity or ticketing integration.');
}).catch(error=>{console.error(error);process.exitCode=1});

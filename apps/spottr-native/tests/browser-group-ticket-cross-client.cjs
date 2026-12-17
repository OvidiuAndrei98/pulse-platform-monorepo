// Start a fresh TestFriendsBrowserFixtureServer on SPOTTR_FRIENDS_BROWSER_PORT=8087.
// Set SPOTTR_TICKET_BUYER=expo to reverse the two independent browser sessions.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {withBrowser}=require('./browser-harness.cjs');
const port=Number(process.env.SPOTTR_FRIENDS_BROWSER_PORT||8087);
assert.ok(Number.isInteger(port)&&port>=8084&&port<=65535);
const fixture=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../../api/.tmp/friends-browser-'+port+'-fixture.json'),'utf8'));
const web=process.env.GROUPS_NEXT_URL||'http://127.0.0.1:8084';
assert.ok(['localhost','127.0.0.1'].includes(new URL(web).hostname));
assert.equal(fixture.baseUrl,'http://127.0.0.1:'+port);
assert.equal(fixture.testOnly,true);
const buyer=process.env.SPOTTR_TICKET_BUYER==='expo'?'expo':'web';
const node=id=>'document.querySelector('+JSON.stringify('[data-testid="'+id+'"]')+')';
const planPath='/outings/plans/'+fixture.planId;
const byEvent=rows=>rows.filter(item=>item.eventId===fixture.freeEventId);
const own=async i=>byEvent(await api(i,'/users/me/tickets')).filter(t=>!t.assignedRecipientId||t.assignedRecipientId===fixture.actors[i].id);
async function api(index,route,body){
 const res=await fetch(fixture.baseUrl+'/api/v1'+route,{method:body?'POST':'GET',headers:{authorization:'Bearer '+fixture.actors[index].token,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 assert.ok(res.ok,route+' '+res.status);return res.json();
}
function bootstrap(base,person,hold){
 const user={...person,role:'user',hasPassword:true,preferredLanguage:'en',createdAt:'2026-01-01T00:00:00Z'};delete user.token;
 localStorage.setItem('pulse_token',person.token);localStorage.setItem('i18nextLng','en');
 localStorage.setItem('spottr-native.session.v1',JSON.stringify({version:1,token:person.token,user}));
 const qa=window.__ticketQA={bookings:[]},original=fetch.bind(window);
 const hide=()=>{const style=document.createElement('style');style.textContent='nextjs-portal{display:none!important}';document.head.append(style)};
 document.head?hide():document.addEventListener('DOMContentLoaded',hide,{once:true});
 window.fetch=async(input,init={})=>{
  const u=new URL(typeof input==='string'?input:input.url,location.href);
  if(!u.pathname.includes('/api/v1/'))return original(input,init);
  const route=u.pathname.split('/api/v1')[1];
  const reply=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
  if(route==='/users/me')return reply(user);
  if(route==='/notifications')return reply({items:[],unreadCount:0});
  if(route==='/wardrobe/mine')return reply({deposits:[],staffAccess:false});
  if(route==='/users/me/billing-details')return reply({details:null});
  if(route.endsWith('/purchase')||route.includes('/checkout'))throw Error('Paid checkout disallowed');
  if(!route.startsWith('/outings/')&&!route.startsWith('/events')&&!['/users/me/tickets','/users/me/orders','/friends','/feed'].includes(route))return reply([]);
  const headers=new Headers(init.headers||(input instanceof Request?input.headers:undefined));
  headers.set('authorization','Bearer '+person.token);
  const book=route.endsWith('/tickets/book');
  if(book&&hold&&!qa.bookings.length)await new Promise(resolve=>{qa.release=resolve});
  const result=await original(base+'/api/v1'+route+u.search,{...init,headers});
  if(book)qa.bookings.push(result.status);
  return result;
 };
}
process.env.SPOTTR_WEB_DIST||='../artifacts/ticket-v3';
async function run(){
 const status=await (await fetch(fixture.baseUrl+'/__fixture/status')).json();
 assert.ok(status.testOnly&&status.database==='spottr_security_test');
 const plan=await api(0,planPath);
 if(!plan.chosenEventId)await api(0,planPath+'/choose',{eventId:fixture.freeEventId,revision:plan.revision});
 const chosen=await api(0,planPath);
 assert.equal(chosen.chosenEventId,fixture.freeEventId);
 for(const index of [0,1]){
  assert.equal((await own(index)).length,0,'Use a fresh isolated fixture');
  await api(index,planPath+'/attendance',{answer:'yes',decisionRound:chosen.decisionRound});
 }
 const open=async(tools,name,index)=>{
  const {call,until,delay,click,base,capture}=tools;
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+bootstrap.toString()+')('+JSON.stringify(fixture.baseUrl)+','+JSON.stringify(fixture.actors[index])+','+(index===1)+')'});
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  tools.url=(name==='web'?web:base)+'/groups/'+fixture.groupId+'/outings/'+fixture.planId;
  await call('Page.navigate',{url:tools.url});await call('Page.bringToFront');
  await until(node('group-buy'),50000);await delay(400);await click('group-buy');
  await until(node('group-ticket-select-without'),30000);await delay(650);
  if(index===0)await click('group-ticket-select-without');
  const own=node('outing-recipient-'+fixture.actors[index].id);
  await until('('+own+'.checked||'+own+'.getAttribute("aria-checked")==="true")');
  assert.ok(await tools.evaluate('!'+node('outing-recipient-'+fixture.actors[2].id)));
  await capture('v3-real-'+buyer+'-cart-'+name);
 };
 await withBrowser(async a=>withBrowser(async b=>{
  await open(a,buyer,0);
  await open(b,buyer==='web'?'expo':'web',1);
  // Pause only the transport of the second, already confirmed selection.
  // Both server responses come from the actual booking transaction.
  await b.click('outing-recipients-continue');await b.until('typeof window.__ticketQA.release==="function"');
  await a.click('outing-recipients-continue');await a.until('window.__ticketQA.bookings.length');
  assert.ok(await a.evaluate('window.__ticketQA.bookings[0]<300'));
  assert.equal((await own(0)).length,1);assert.equal((await own(1)).length,0);
  await b.evaluate('window.__ticketQA.release()');
  await b.until('window.__ticketQA.bookings.length');await b.delay(1300);
  assert.deepEqual(await b.evaluate('window.__ticketQA.bookings'),[409]);
  assert.ok(await b.evaluate('!'+node('outing-recipients-continue')));
  await b.capture('v3-real-'+buyer+'-conflict');
  const other=await api(1,planPath);
  assert.equal(other.members.find(m=>m.userId===fixture.actors[1].id).ticketState,'offered');
  assert.ok(!other.myOrderId&&!other.myPendingPayment&&!other.myCheckoutReservation);
  await b.call('Page.navigate',{url:b.url});await b.until(node('group-accept-ticket'),30000);await b.delay(500);
  await b.capture('v3-real-'+buyer+'-offer');await b.click('group-accept-ticket');
  await b.until(node('group-my-ticket'),30000);
  assert.equal((await own(1)).length,1);assert.equal((await own(0)).length,1);
  assert.equal(byEvent(await api(0,'/users/me/orders')).length,1);
  assert.equal(byEvent(await api(1,'/users/me/orders')).length,0);
  const after=await api(1,planPath);
  assert.equal(after.readyCount,2);assert.ok(after.members.filter(m=>m.status==='accepted').every(m=>m.hasTicket&&m.attendance==='yes'));
  await b.capture('v3-real-'+buyer+'-accepted');
  assert.deepEqual([...a.errors,...b.errors],[]);
  // Release both app runtimes before closing their temporary profiles.
  await Promise.all([a,b].map(tools=>tools.call('Page.navigate',{url:'about:blank'})));
  await b.delay(1200);
  console.log('PASS',buyer,'buyer. One free order, two recipients, rejected stale booking, private offer, two final holders.');
 }));
}
run().catch(error=>{console.error(error.message);process.exitCode=1});

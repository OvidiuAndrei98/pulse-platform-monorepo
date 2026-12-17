// Both real renderers against the same local-only roster and conflict responses.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {withBrowser}=require('./browser-harness.cjs');
const source=fs.readFileSync(path.resolve(__dirname,'../../pulse-app/scripts/groups.browser.cjs'),'utf8');
const begin=source.indexOf('function(){'),end=source.indexOf('}.toString()})()`',begin);
assert.ok(begin>0&&end>begin);
const fixture=source.slice(begin,end+1);
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const web=process.env.GROUPS_NEXT_URL||'http://127.0.0.1:8084';
assert.ok(['localhost','127.0.0.1'].includes(new URL(web).hostname));
function cases(){
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const qa=window.__permanentGroups,p=qa.group.outings[0],base=qa.group.members[0];
 const kind=new URL(location.href).searchParams.get('scenario');
 qa.events.forEach(e=>e.bannerUrl=new URL('/party-event.webp',location.origin).href);
 qa.group.members=['Franco','Ana','Mihai','Irina','Alexandra','Cristian'].map((username,i)=>({...base,avatarUrl:undefined,username,userId:id(1+i)}));
 p.members=qa.group.members.map((m,i)=>({...m,attendance:i===4?'unanswered':i===5?'no':'yes',hasTicket:i<2,ticketState:i<2?'valid':i===2?'offered':'none'}));
 p.members[0].myAccessVersion='a'.repeat(64);
 p.myOrderId=id(81);
 if(kind==='solo'){p.members.splice(1);qa.group.members.splice(1);qa.group.members.push({...base,username:'Dan',userId:id(65),status:'pending'})}
 if(kind==='tiers')qa.events[0].ticketTypes.unshift({...qa.events[0].ticketTypes[0],id:id(61),name:'VIP',priceRon:90});
 if(kind==='stock')qa.events[0].ticketTypes[0].capacity=1;
 p.giftPurchasesAvailable=true;
 p.confirmedCount=4;
 if(kind==='cancelled'){p.destinationInvalid=true;p.lifecycle='cancelled';p.myOrderId=id(81);p.options[0].eventStatus='cancelled';p.options[0].available=false}
 if(kind==='reserved')p.myCheckoutReservation={orderId:id(81)};
 if(kind==='submitted')p.myPendingPayment={orderId:id(81),sessionId:'cs_test_private'};
 if(kind==='recipient'){
  qa.tickets.splice(0);p.members[0]={...p.members[0],ticketState:'processing',hasTicket:false,reserved:true,myAccessVersion:undefined};
 }
 if(kind==='race'||kind==='empty')qa.events[0].ticketTypes[0].priceRon=0;
 const original=window.fetch.bind(window);
 qa.attempts=0;
 window.fetch=async(input,init={})=>{
  const url=new URL(typeof input==='string'?input:input.url,location.href);
  const reply=(object,status=200)=>new Response(JSON.stringify(object),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
  if(url.pathname.endsWith('/users/me/orders'))return reply([81,82].map(n=>({
   id:id(n),eventTitle:n===81?'Authorized order':'Different order',status:'completed',createdAt:'2026-01-01T10:00:00Z',
   invoiceRequested:false,paidTotalBani:5425,refundedAmountBani:0,orderTotalBani:5425
  })));
  if(url.pathname.endsWith('/outings/plans/'+p.id))return reply(p);
  if(url.pathname.endsWith('/tickets/book')){
   qa.attempts++;qa.body=JSON.parse(init.body);
   p.members[3].ticketState='processing';
   return reply({error:'OUTING_RECIPIENTS_CHANGED',reason:'pending_access'},409);
  }
  if(url.pathname.includes('/payments/'))throw Error('Unexpected payment');
  return original(input,init);
 };
}
const node=key=>'document.querySelector('+JSON.stringify('[data-testid="'+key+'"]')+')';
const row=n=>node('outing-recipient-'+id(n));
const selected=n=>'('+row(n)+'.checked || '+row(n)+'.getAttribute("aria-checked")==="true")';
process.env.SPOTTR_WEB_DIST||='../artifacts/ticket-v3';
withBrowser(async({base,call,evaluate,until,click,capture,errors,delay})=>{
 await call('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('spottr-native.session.v1',JSON.stringify({version:1,token:'local-ticket-matrix',user:{id:'"+id(1)+"',username:'Franco',email:'surface@example.invalid',role:'user',hasPassword:true,preferredLanguage:'en'}}));("+fixture+")();("+cases.toString()+")()"});
 for(const [name,url] of [['web',web],['expo',base]]){
  const open=async(kind,width)=>{
   await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});
   await call('Page.navigate',{url:url+'/groups/'+id(20)+'/outings/'+id(30)+'?case=has-owned&scenario='+kind});
   await call('Page.bringToFront');
   await until('window.__permanentGroups',30000);
   if(kind==='cancelled'){
    await until(node('group-my-order'),30000);await delay(400);await evaluate(node('group-my-order')+'.scrollIntoView({block:"center"})');
    assert.ok(await evaluate('!'+node('group-my-ticket')+'&&!'+node('group-buy-more')+'&&!'+node('group-buy')));return;
   }
   const recovery={reserved:'group-resume-checkout',submitted:'group-check-payment',recipient:'group-verify-access'}[kind];
   if(recovery){
    await until(node(recovery),30000);await delay(400);
    if(kind==='recipient'){
     for(const key of ['group-my-ticket','group-check-payment','group-my-order','group-resume-checkout'])assert.ok(await evaluate('!'+node(key)));
     assert.ok(!await evaluate('document.body.innerText.includes("'+id(81)+'")'));
    }else{
     await until(node('group-my-ticket'));
     if(kind==='submitted'&&name==='web')assert.ok(await evaluate(node(recovery)+'.href.includes("session_id=cs_test_private")'));
    }
    assert.ok(await evaluate('!'+node('group-buy-more')+'&&!'+node('group-buy')));
    await evaluate(node(recovery)+'.scrollIntoView({block:"center"})');return;
   }
   await until(node('group-my-ticket'),40000);await delay(400);
   assert.ok(await evaluate('!'+node('group-buy-more')+'&&!'+node('group-buy')+'&&!'+node('group-my-order')),'no generic purchase or order for a ticket owner');
   for(const n of [1,2,3])assert.ok(await evaluate('!'+node('group-get-ticket-'+id(n))));
   if(kind==='solo'){assert.ok(await evaluate('document.body.innerText.includes("Dan")&&!document.querySelector("[data-testid^=group-get-ticket]")'));return}
   if(kind==='extra'){await click('outing-self-extra');await until(node('outing-recipients-continue'));return}
   await click('group-get-ticket-'+id(4));await until(row(4),20000);await delay(600);
   assert.ok(await evaluate(selected(4)));
   for(const n of [1,2,3])assert.ok(await evaluate('!'+row(n)));
   for(const n of [5,6])assert.ok(await evaluate('!'+selected(n)));
   assert.ok(await evaluate('!'+node(name==='web'?'group-ticket-recipients':'group-recipient-sheet')+'.querySelector("[data-testid=outing-self-extra]")'));
   if(kind==='tiers'){
    await until(node('outing-tier-'+id(60))+'.getAttribute("aria-checked")==="true"');
    await click('outing-tier-'+id(61));
    await until(node('outing-recipients-continue')+'.textContent.includes("96")');
    return;
   }
   if(kind!=='empty'&&kind!=='price'){await click('outing-recipient-'+id(5));await until(selected(5))}
  };
  const shot=async label=>{
   await delay(800);
   assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
   if(['paid','extra','race','tiers'].includes(label)){
    const footer=node('outing-recipients-continue');
    await until(footer+'?.getBoundingClientRect().bottom<=innerHeight+1');
   }
   await capture('final-tickets-'+name+'-'+label);console.log('PASS',name,label);
  };
  await open('solo',390);await shot('solo');
  await open('tiers',320);await shot('tiers');
  await open('stock',390);
  await until(node('outing-stock-warning'));
  await shot('stock');
  await open('price',430);
  await evaluate('window.__permanentGroups.events[0].ticketTypes[0].priceRon=70');
  await click('outing-recipients-continue');
  await until(node('outing-revised-selection'));
  await until(node(name==='web'?'group-ticket-total':'outing-ticket-total')+'.textContent.includes("75")');
  assert.equal(await evaluate('window.__permanentGroups.attempts'),0);
  await shot('price');
  await open('paid',390);
  await until(node(name==='web'?'group-ticket-total':'outing-ticket-total')+'.textContent.includes("107")');
  await shot('paid');
  await click('outing-recipient-'+id(4));await click('outing-recipient-'+id(5));
  await until('!'+node('outing-recipients-continue')+'&&!'+node(name==='web'?'group-ticket-total':'outing-ticket-total'));
  await shot('deselected');
  await open('extra',390);
  await until('!'+row(1)+'&&'+node('outing-recipients-continue'));
  await shot('extra');
  assert.equal(await evaluate('window.__permanentGroups.attempts'),0);
  for(const kind of ['race','empty']){
   await open(kind,kind==='race'?430:320);
   await click('outing-recipients-continue');
   await until(node('outing-revised-selection'));
   assert.ok(await evaluate('!'+row(4)));
   if(kind==='race')assert.ok(await evaluate(selected(5)+'&&!!'+node('outing-recipients-continue')));
   else assert.ok(await evaluate('!'+node('outing-recipients-continue')));
   await shot(kind);
   assert.equal(await evaluate('window.__permanentGroups.attempts'),1);
   assert.deepEqual(await evaluate('window.__permanentGroups.body.outing.recipientIds'),kind==='race'?[id(4),id(5)]:[id(4)]);
  }
  await open('cancelled',name==='web'?1280:390);await shot('cancelled');
  await click('group-my-order');await until(node('invoice-'+id(81)),30000);
  assert.ok(await evaluate('!'+node('invoice-'+id(82))));
  await shot('exact-order');
  for(const kind of ['recipient','reserved','submitted']){await open(kind,390);await shot(kind)}
 }
 assert.deepEqual(errors,[]);
}).catch(error=>{console.error(error);process.exitCode=1});

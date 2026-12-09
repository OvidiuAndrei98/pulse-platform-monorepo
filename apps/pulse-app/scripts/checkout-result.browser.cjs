// Real Next result sheet, local Chrome, synthetic API. No provider or shared data.
const assert = require('node:assert/strict');
const { withBrowser } = require('../../spottr-native/tests/browser-harness.cjs');
const base = process.env.NEXT_CHECKOUT_URL || 'http://127.0.0.1:8084';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw Error('LOCAL_TEST_SERVER_REQUIRED');
const eventId = '00000000-0000-4000-8000-000000000001';
withBrowser(async ({ call, evaluate, until, click, capture, errors }) => {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${function fixture() {
    const original=fetch.bind(window),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
    localStorage.setItem('pulse_token','result-test-only');localStorage.setItem('i18nextLng','en');
    const params=new URLSearchParams(location.search),orderNumber=({cs_test_result_pending:8,cs_test_result_interrupted:18,cs_test_result_deferred:28,cs_test_result_failed:38,cs_test_result_refunded:48,cs_test_result_desktop:58})[params.get('session_id')]||8,qa=window.__qa={status:params.get('outcome')||'pending',ready:params.get('ready')==='1',requests:[],purchases:0};
    window.fetch=async(input,init={})=>{
      const url=new URL(typeof input==='string'?input:input.url,location.href);
      if(!url.pathname.includes('/api/v1/')){if(url.origin===location.origin)return original(input,init);throw Error('Unexpected origin');}
      const route=url.pathname.split('/api/v1')[1];qa.requests.push(route);
      const reply=data=>new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
      if(route==='/users/me')return reply({id:id(9),username:'Result QA',email:'qa@example.test',role:'user',preferredLanguage:'en',hasPassword:true,createdAt:'2026-01-01T00:00:00Z'});
      if(route==='/checkout/reconcile')return reply({status:qa.status,orderId:id(orderNumber)});
      if(route==='/users/me/tickets')return reply(qa.ready?[{id:id(70),orderId:id(orderNumber),eventId:id(1),validationHash:'a'.repeat(64),isValidated:false,ticketTypeName:'General',eventTitle:'Result QA Night',locationName:'Test venue',startTime:'2099-01-01T18:00:00Z',endTime:'2099-01-02T03:00:00Z',priceRon:50,ticketPriceBani:5000,ticketingFeeBani:400,paidTotalBani:5400,organizerCompanyName:'QA',organizerCui:'',organizerFiscalAddress:''}]:[]);
      if(route.endsWith('/tickets/purchase')){qa.purchases++;throw Error('No new purchase allowed');}
      if(route.startsWith('/profiles/'))return reply({id:id(2),username:'organizer-qa',role:'organizer'});
      if(route==='/events/'+id(1))return reply({id:id(1),organizerId:id(2),title:'Result QA Night',description:'Synthetic result QA event.',category:'TECHNO',city:'Cluj-Napoca',locationName:'Test venue',latitude:46.77,longitude:23.59,startTime:'2099-01-01T18:00:00Z',endTime:'2099-01-02T03:00:00Z',status:'published',ticketTypes:[],lineup:[],stats:{goingCount:0,isFavorited:false}});
      if(route==='/notifications')return reply({items:[],unreadCount:0});
      return reply([]);
    };
  }.toString()})();` });
  const open=async(session,outcome='pending',ready=false)=>{
    await call('Page.navigate',{url:base+'/checkout/success?session_id='+session+'&event_id='+eventId+'&outcome='+outcome+(ready?'&ready=1':'')});
    await until('window.__qa && document.readyState === "complete"',60000);
  };
  await open('cs_test_result_pending');
  await until('document.querySelector("[data-testid=checkout-recheck]")',60000);
  await evaluate('window.__sheet=document.querySelector("[data-testid=purchase-success-sheet]");window.__qa.status="completed"');
  await click('checkout-recheck');
  await until('document.body.innerText.includes("Preparing your tickets")');
  assert.equal(await evaluate('!!document.querySelector("[data-testid=checkout-view-tickets]")'),false);
  assert.ok(await evaluate('window.__sheet===document.querySelector("[data-testid=purchase-success-sheet]")'));
  await evaluate('window.__qa.ready=true');
  await until('document.querySelector("[data-testid=checkout-view-tickets]")',15000);
  await until('Object.keys(localStorage).some(key=>key.includes("cs_test_result_pending")&&localStorage.getItem(key)==="seen")');
  assert.ok(await evaluate('window.__sheet===document.querySelector("[data-testid=purchase-success-sheet]")'));
  assert.equal(await evaluate('document.querySelectorAll("dialog[open]").length'),1);
  await capture('checkout-next-unified-result');
  for(let restart=0;restart<3;restart++){
    await open('cs_test_result_pending','completed',true);
    await until('location.pathname==="/events"',60000);
    assert.equal(await evaluate('!!document.querySelector("[data-testid=purchase-success-sheet]")'),false);
    assert.equal(await evaluate('window.__qa.requests.filter(path=>path==="/checkout/reconcile").length'),0);
  }
  console.log('PASS Next same sheet pending -> preparation -> success; no dismiss; three cold document restarts do not reopen or reconcile');
  await open('cs_test_result_interrupted','completed',true);
  await until('document.querySelector("[data-testid=checkout-view-tickets]")',60000);
  await click('checkout-view-tickets');await until('document.querySelector("[data-testid=ticket-preview]")');
  assert.equal(await evaluate('document.querySelector("[data-testid=ticket-preview]").getAttribute("data-ticket-preview")'),'00000000-0000-4000-8000-000000000070');
  console.log('PASS an unpresented order remains recoverable and opens its exact purchased ticket');
  await open('cs_test_result_deferred');await until('document.querySelector("[data-testid=checkout-recheck]")',60000);
  await click('checkout-success-dismiss');
  await until('!document.querySelector("[data-testid=purchase-success-sheet]")');
  await open('cs_test_result_deferred','completed',true);await until('location.pathname==="/events"',60000);
  assert.equal(await evaluate('window.__qa.requests.filter(path=>path==="/checkout/reconcile").length'),0);
  console.log('PASS deferred verification stays quiet on a later successful return');
  for(const status of ['failed','refunded']){
    await open('cs_test_result_'+status,status);await until('document.querySelector("[data-testid=purchase-success-sheet]")',60000);
    await until(status==='refunded'?'document.body.innerText.includes("refunded")':'document.body.innerText.includes("wasn")');
    assert.equal(await evaluate('!!document.querySelector("[data-testid=checkout-view-tickets]")'),false);
    assert.equal(await evaluate('window.__qa.purchases'),0);
  }
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
  await open('cs_test_result_desktop','completed',true);await until('document.querySelector("[data-testid=checkout-view-tickets]")',60000);
  await capture('checkout-next-result-desktop');
  assert.deepEqual(errors,[]);
  console.log('PASS mobile/desktop result, confirmed failures and refunds; no new purchases or browser errors');
}).catch(error=>{console.error(error);process.exitCode=1;});

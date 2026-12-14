// Expo Web on 8083. Both the API and payment window are simulated in this tab.
const assert = require("node:assert/strict");
const { withBrowser } = require("./browser-harness.cjs");

function install() {
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const user = { id:id(1), role:"organizer", username:"Studio QA", email:"studio@example.test",
    preferredLanguage:"en", hasPassword:true, createdAt:"2026-01-01T00:00:00Z" };
  const time = days => new Date(Date.now()+days*86400000).toISOString();
  const midnight = (startDate,offset=0)=>{
    const date=new Date(startDate+"T12:00:00Z");
    date.setUTCDate(date.getUTCDate()+offset);
    const noon=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Bucharest",hour:"numeric",hourCycle:"h23"});
    // At local midnight the offset is still the previous evening's on a DST change day.
    const midnight=Date.parse(date.toISOString().slice(0,10)+"T00:00:00Z");
    const offsetHours=Number(noon.format(midnight-12*3600000))-12;
    return new Date(midnight-offsetHours*3600000).toISOString();
  };
  const event = {id:id(10), organizerId:user.id, title:"After Dark", status:"published", category:"House",
    description:"Synthetic campaign", locationName:"QA Club", city:"Bucuresti", startTime:time(-1), endTime:time(18),
    ticketTypes:[], lineup:[], stats:{totalTicketsSold:1,totalTicketsScanned:0,totalRevenueRon:50,totalCheckIns:0}};
  const events = [event,{...event,id:id(11), title:"Sunrise", startTime:time(7)}].map((e,i)=>({
    ...e,bannerUrl:"data:image/svg+xml;base64,"+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="320"><rect width="100%" height="100%" fill="'+(i?"#aa4050":"#501655")+'"/><circle cx="'+(i?420:190)+'" cy="145" r="115" fill="#fd9c60"/></svg>'),
  }));
  localStorage.setItem("spottr-native.session.v1",JSON.stringify({token:"local-organizer-test",user}));
  let campaignId;
  const api = window.qa = {creates:0,opened:0,checks:0,status:"pending_payment",session:true,events,delta:0,slots:5};
  const hosted = "https://checkout.stripe.com/c/pay/local_fixture";
  window.open = () => {
    const popup = {document:{body:{style:{}}},close(){this.closed=true;},location:{replace(url){
      if(url!==hosted)throw Error("Unexpected payment destination");
      api.opened++;
      api.finish=()=>popup.close();
    }}};
    return popup;
  };
  const original = window.fetch.bind(window);
  window.fetch = async (input,opts={})=>{
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const route = url.pathname.split("/api/v1")[1];
    if(url.pathname==="/health")return Response.json({status:"ok"});
    if(!route && url.origin===location.origin)return original(input,opts);
    if(!route)throw Error("Unexpected external request");
    if(route==="/errors")return new Response(null,{status:204});
    if(route==="/users/me")return Response.json(user);
    if(route==="/notifications")return Response.json({items:[],unreadCount:0});
    if(route.startsWith("/dashboard/organizer/profile/"))return Response.json({userId:user.id,verificationStatus:"approved",
      isVerified:true,companyName:"Spottr QA",cui:"RO1234",stripeChargesEnabled:true,stripePayoutsEnabled:true});
    if(route==="/users/me/billing-details")return Response.json({details:{name:"Spottr QA",taxId:"RO1234",type:"company",
      address:"Local street 2",city:"Bucuresti",county:"Bucuresti",sector:"Sector 3",registrationNumber:"",country:"Romania"}});
    if(route==="/dashboard/events")return Response.json(events);
    if(route==="/dashboard/events/"+event.id)return Response.json(events[0]);
    if(route.endsWith("/operations"))return Response.json({eventId:event.id,asOf:time(0),totalTicketsSold:1,totalRevenueBani:5000,
      scans:{minutes:Array(15).fill(0),totalTickets:1,totalScanned:0,staff:1},cloakroom:{},social:{}});
    if(route==="/dashboard/promotions/plans")return Response.json(["home_banner","feed"].flatMap((placement,i)=>[
      {id:"one_day",days:1,amountRon:(i?50:100)+api.delta},
      {id:"thu_sat",days:3,amountRon:(i?130:240)+api.delta},
      {id:"full_week",days:7,amountRon:(i?250:490)+api.delta},
    ].map(plan=>({...plan,placement,acceptsExpectedTotal:true,reservationSeconds:i?undefined:900}))));
    if(route==="/dashboard/promotions/availability")return Response.json({capacity:5,availableSlots:api.slots});
    if(route==="/dashboard/promotions/checkout"&&opts.method==="POST"){
      api.creates++;
      campaignId=id(89+api.creates);
      const {placement,plan,eventId,startDate,expectedTotalBani}=JSON.parse(opts.body);
      api.intent={placement,plan,eventId,startDate,expectedTotalBani};
      return Response.json({campaignId,checkoutUrl:hosted});
    }
    if(route==="/dashboard/promotions/"+campaignId+"/reconcile"&&opts.method==="POST"){
      api.checks++;
      if(api.fail)return Response.json({error:"unavailable"},{status:503});
      return Response.json({campaignId,status:api.status,...(api.status==="pending_payment"&&api.session?{checkoutUrl:hosted}:{})});
    }
    if(route==="/dashboard/promotions")return Response.json(!api.intent?[]:[{
      id:campaignId,...api.intent,eventTitle:events.find(e=>e.id===api.intent.eventId).title,
      startsAt:midnight(api.intent.startDate),endsAt:midnight(api.intent.startDate,api.intent.plan==="full_week"?7:1),status:api.status,
      amountRon:api.intent.expectedTotalBani/100,impressionsCount:0,clicksCount:0,
    }]);
    if(opts.method&&opts.method!=="GET")throw Error("Unexpected write");
    return Response.json([]);
  };
}

withBrowser(async ({call,evaluate,until,delay,errors,capture})=>{
  await call("Network.enable");
  await call("Network.setBlockedURLs",{urls:["https://*","http://localhost:8080/*","http://127.0.0.1:8080/*"]});
  await call("Page.addScriptToEvaluateOnNewDocument",{source:"("+install.toString()+")()"});
  const el=id=>"[...document.querySelectorAll('[data-testid="+id+"]')].find(n=>n.offsetWidth)";
  const button=text=>"[...document.querySelectorAll('[role=button]')].find(n=>n.offsetWidth&&n.innerText.trim()==="+JSON.stringify(text)+")";
  const tap=async(target,twice=false)=>{
    await until(target);
    await evaluate("{const n="+target+";n.scrollIntoView({block:'center'});n.click();"+(twice?"n.click();":"")+"}");
    await delay(240);
  };
  const act=id=>tap(el(id));
  const title=text=>until(el("flow-adv-title")+"?.innerText==="+JSON.stringify(text));
  const totals=()=>evaluate("[qa.creates,qa.opened,qa.checks]");
  const content=()=>evaluate("document.body.innerText");
  const size=async(width,height,name)=>{
    await call("Emulation.setDeviceMetricsOverride",{width,height,mobile:width<600,deviceScaleFactor:1});
    await delay(300);
    assert.ok(await evaluate("document.body.scrollWidth <= "+width));
    if(name)await capture("studio-promo-"+name);
  };
  const ready=async()=>{
    await until(button("Pay and promote")+"?.getAttribute('aria-disabled')!=='true'&&document.body.innerText.includes('Local street 2')");
    await delay(180);
  };
  const paymentReachable=async()=>{
    const target=button("Pay and promote");
    await evaluate(target+".scrollIntoView({block:'end'})");
    await delay(150);
    assert.ok(await evaluate("{const n="+target+", r=n.getBoundingClientRect(); r.top>=0&&r.bottom<=innerHeight&&n.contains(document.elementFromPoint(r.x+r.width/2,r.bottom-7))}"));
  };
  await call("Page.navigate",{url:"http://127.0.0.1:8083/dashboard/flow"});
  await until(el("flow-tab-studio"),45000);
  await act("flow-tab-events");
  await act("flow-event-row-00000000-0000-4000-8000-000000000010");
  await act("flow-edition-promotions");
  await act("flow-adv-home_banner");
  await until(el("flow-adv-plan-full_week"));
  await capture("studio-promo-banner");
  const offer = () => evaluate(el("flow-adv-period") + ".innerText");
  assert.match(await offer(), /After Dark\s+Bucuresti\s+·\s+Home banner/i);
  assert.ok(await evaluate(el("flow-adv-switch-feed") + "?.innerText.includes('Standard')"));
  assert.equal(await evaluate(el("flow-adv-period")+".innerHTML.includes(qa.events[0].bannerUrl)"),true);
  await size(1194,834,"banner-wide");
  await size(390,844);
  await act("flow-adv-switch-feed");
  assert.match(await offer(), /After Dark\s+Bucuresti\s+·\s+Standard/i);
  assert.ok(await evaluate(el("flow-adv-switch-home_banner") + "?.innerText.includes('Home banner')"));
  assert.match(await content(),/250 RON/);
  assert.doesNotMatch(await content(),/490 RON/);
  await act("flow-adv-plan-full_week");
  await ready();
  assert.match(await content(),/Standard promotion/);
  assert.match(await content(),/Full week/);
  assert.match(await content(),/250 RON/);
  assert.doesNotMatch(await content(),/03 · Billing/);
  assert.equal(await evaluate(el("dashboard-promotions")+".innerHTML.includes(qa.events[0].bannerUrl)"),true);
  await capture("studio-promo-feed-review");
  await size(1194,834,"feed-wide");
  await paymentReachable();
  await size(320,640,"feed-small");
  await paymentReachable();
  await size(390,844);
  await act("flow-back");
  await act("flow-adv-switch-home_banner");
  await act("flow-adv-plan-one_day");
  await ready();
  assert.match(await content(),/Home banner/);
  assert.match(await content(),/One day/);
  assert.match(await content(),/100 RON/);
  assert.doesNotMatch(await content(),/03 · Billing/);
  await capture("studio-promo-banner-review");
  await paymentReachable();
  assert.equal(await evaluate(el("dashboard-promotions")+".innerHTML.includes(qa.events[0].bannerUrl)"),true);
  console.log("PASS event, banner, alternate placement, weekly and daily plan");
  await evaluate("qa.delta=7");
  await tap(button("Pay and promote"));
  await until("document.body.innerText.includes('price of this plan changed')");
  assert.deepEqual(await totals(),[0,0,0]);
  await ready();
  await tap(button("Pay and promote"),true);
  await until("qa.opened===1");
  assert.deepEqual(await evaluate("[qa.intent.eventId,qa.intent.placement,qa.intent.plan,qa.intent.expectedTotalBani]"),
    ["00000000-0000-4000-8000-000000000010","home_banner","one_day",10700]);
  await evaluate("qa.finish()");
  await title("Awaiting payment");
  await until(button("Continue payment"));
  assert.equal(await evaluate("!!"+button("Pay and promote")),false);
  await capture("studio-promo-awaiting");
  assert.deepEqual(await totals(),[1,1,1]);
  await tap(button("Check payment"),true);
  await title("Awaiting payment");
  assert.deepEqual(await totals(),[1,1,2]);
  // The pending receipt had a URL, but it expires before the user resumes.
  await evaluate("qa.session=false");
  await tap(button("Continue payment"));
  await title("Awaiting payment");
  assert.equal(await evaluate("!!"+button("Continue payment")),false);
  assert.deepEqual(await totals(),[1,1,3]);
  await evaluate("qa.fail=true");
  await tap(button("Check payment"));
  await until("document.body.innerText.includes('verify the payment')");
  await title("Awaiting payment");
  assert.equal(await evaluate("!!"+button("Continue payment")),false);
  assert.deepEqual(await totals(),[1,1,4]);
  await evaluate("qa.fail=false;qa.session=true");
  console.log("PASS expired URL, failed status check, no extra checkout or stale continuation");
  await act("flow-back");
  await act("flow-back");
  await act("flow-back");
  await act("flow-back");
  await act("flow-tab-studio");
  await act("flow-hub-promotions");
  await act("flow-adv-all");
  await act("flow-adv-campaign");
  await title("Awaiting payment");
  await tap(button("Check payment"));
  await until(button("Continue payment"));
  assert.deepEqual(await totals(),[1,1,5]);
  await tap(button("Continue payment"),true);
  await until("qa.opened===2");
  await evaluate("qa.finish()");
  await title("Awaiting payment");
  assert.deepEqual(await totals(),[1,2,7]);
  await evaluate("qa.status='scheduled'");
  await tap(button("Check payment"));
  await title("Payment received.");
  assert.deepEqual(await totals(),[1,2,8]);
  assert.equal(await evaluate("!!"+button("Continue payment")),false);
  await capture("studio-promo-confirmed");
  console.log("PASS dismissal, check, reopen Pending, resume once, delayed confirmation");
  await act("flow-back");
  await act("flow-adv-action");
  await act("flow-adv-edition-00000000-0000-4000-8000-000000000011");
  await act("flow-adv-feed");
  assert.equal(await evaluate(el("flow-adv-period")+".innerHTML.includes(qa.events[1].bannerUrl)"),true);
  await act("flow-adv-plan-full_week");
  await ready();
  assert.match(await content(),/Sunrise/i);
  assert.match(await content(),/257 RON/);
  assert.equal(await evaluate(el("dashboard-promotions")+".innerHTML.includes(qa.events[1].bannerUrl)"),true);
  await capture("studio-promo-second-event");
  await tap(button("Pay and promote"));
  await until("qa.opened===3");
  await evaluate("qa.status='active';qa.finish()");
  await title("Payment received.");
  assert.deepEqual(await evaluate("[qa.intent.eventId,qa.intent.placement,qa.intent.plan,qa.intent.expectedTotalBani]"),
    ["00000000-0000-4000-8000-000000000011","feed","full_week",25700]);
  assert.deepEqual(await totals(),[2,3,9]);
  assert.deepEqual(errors,[]);
  console.log("PASS separate event selected from Studio, correct photo, feed price and immediate payment");
}).catch(e=>{console.error(e);process.exitCode=1;});

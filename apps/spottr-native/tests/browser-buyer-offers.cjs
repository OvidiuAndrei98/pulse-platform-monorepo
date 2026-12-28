const assert=require('node:assert/strict');
const {withBrowser}=require('./browser-harness.cjs');
withBrowser(async({base,call,evaluate,until,click,input,capture,errors,delay})=>{
 const origin=base,id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 await call('Network.enable');
 await call('Network.setBlockedURLs',{urls:['https://*','http://localhost:8080/*','http://127.0.0.1:8080/*']});
 await call('Page.addScriptToEvaluateOnNewDocument',{source:`(${function fixture(){
  const original=fetch.bind(window),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const user={id:id(9),username:'Buyer QA',email:'buyer@example.invalid',role:'user',hasPassword:true,preferredLanguage:'en',createdAt:'2026-01-01T00:00:00Z'};
  localStorage.setItem('pulse_token','isolated-basket');localStorage.setItem('spottr-native.session.v1',JSON.stringify({version:1,token:'isolated-basket',user}));
  const guest=location.search.includes("guest");
  if (guest) {localStorage.removeItem("spottr-native.session.v1");localStorage.removeItem("pulse_token");}
  const qa=window.__basket={requests:[],sold:false,freePaid:false};
  const tier=(n,name,priceRon)=>({id:id(n),name,priceRon,capacity:100,ticketsSold:0,startSales:'2020-01-01T00:00:00Z',endSales:'2099-01-02T00:00:00Z'});
  const event=()=>({id:id(1),organizerId:id(8),title:'Multiple tickets',description:'Pick different ticket types.',category:'house',vibe:'indoor',city:'Bucuresti',locationName:'Venue',startTime:'2099-01-01T12:00:00Z',endTime:'2099-01-02T00:00:00Z',commissionRateBps:500,commissionPerTicketBani:150,latitude:44,longitude:26,lineup:[],stats:{goingCount:1,isFavorited:false},ticketTypes:guest?[]:[tier(2,"General",50)],hasLockedTickets:true});
  const windowHours={startsAt:"2020-01-01T00:00:00Z",endsAt:"2099-01-02T00:00:00Z"};
  const privateOffer={...tier(3,"Backstage",100),accessPolicy:{...windowHours,limit:24,perOrder:8},
    groupOffer:{...windowHours,size:4,totalPriceRon:320,limit:6,perOrder:2,individualSales:true}};
  const synthetic=n=>({eventId:id(1),orderId:id(20),id:id(90+n),ticketTypeName:"Backstage",eventTitle:event().title,
    locationName:event().locationName,startTime:event().startTime,endTime:event().endTime,
    accessStartsAt:"2099-01-01T10:00:00Z",accessEndsAt:"2099-01-02T01:00:00Z",manualCode:"TEST0000000"+n,
    validationHash:String(n).repeat(64),isValidated:false,walletProviders:n===1?["google"]:[]});
  window.open=()=>({closed:false,close(){this.closed=true;},focus(){},location:{replace(){}},document:{title:'',body:{style:{}}}});
  window.fetch=async(input,init={})=>{
   const url=new URL(typeof input==='string'?input:input.url,location.href);if(!url.pathname.includes('/api/v1/'))return original(input,init);
   const path=url.pathname.split('/api/v1')[1],method=init.method||'GET';
   const reply=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
   if(method!=='GET')qa.requests.push({path,body:init.body?JSON.parse(init.body):null});
   if(path==='/users/me')return reply(user);
   if(path==='/users/me/tickets')return reply([1,2,3].map(synthetic));
   if(path==='/checkout/reconcile')return reply({status:"completed",orderId:id(20)});
   if(path.includes('/wallet'))return reply({url:"https://bad.example.test/blocked"});
   if(path.endsWith('/tickets/unlock')){
     const valid=JSON.parse(init.body).code==="secret000";
     return valid?reply({ticket:privateOffer,unlockToken:"synthetic-pass",expiresAt:windowHours.endsAt}):reply({},404);
   }
   if(path==='/users/me/billing-details')return reply({details:{type:'individual',name:'Buyer QA',taxId:'',registrationNumber:'',address:'Test street 1',city:'Bucuresti',county:'Bucuresti',sector:'Sector 3',country:'Romania'}});
   if(path==='/event-feed')return reply({items:[{...event(),externalTickets:false,liked:false,likeCount:0}]});
   if(path==='/events')return reply([event()]);
   if(path.endsWith('/tickets/purchase'))return reply({message:'TEMPORARILY_UNAVAILABLE'},503);
   if(path.startsWith('/events/')&&path.endsWith(id(1)))return reply(event());
   if(path.endsWith('/social'))return reply({goingCount:1,interestedCount:0,currentUserStatus:null});
   if(path==='/notifications')return reply({items:[],unreadCount:0});
   if(path==='/wardrobe/mine')return reply({deposits:[],staffAccess:false});
   if(path.startsWith('/profiles/'))return reply({id:id(8),username:'Organizer'});
   return reply([]);
  };
 }.toString()})();`});
 const el=id=>'document.querySelector(\'[data-testid="'+id+'"]\')';
 const open=async guest=>{
  await call('Page.navigate',{url:origin+'/events/'+id(1)+(guest?'?guest':'')});
  await until(el("event-unlock-toggle")); await delay(700);
  assert.equal(await evaluate('document.body.innerText.includes("Backstage")'),false);
  await click("event-unlock-toggle"); await input("event-unlock-code","secret000");
  await click("event-unlock");
  await until(el("event-group-"+id(3)+"-plus"));
  if(!guest)assert.equal(await evaluate(el("event-ticket-"+id(2)+"-quantity")+".textContent"),"1");
  await click("event-group-"+id(3)+"-plus"); await click("event-group-"+id(3)+"-plus");
  await until('document.body.innerText.includes("2 packages")');
  await evaluate(el("event-ticket-"+id(3))+".scrollIntoView({block:'center'})"); await delay(400);
  await capture("buyer-group"+(guest?"-guest":""));
  await click("event-continue");
  await until(el("checkout-screen"));
  await until(el("checkout-group-"+id(3)+"-quantity"));
  assert.equal(await evaluate(el("checkout-group-"+id(3)+"-quantity")+".textContent"),"2");
  assert.equal(await evaluate("!!"+el("checkout-promo")),false);
  assert.equal(await evaluate('JSON.stringify([location.href,history.state,localStorage]).includes("synthetic-pass")'),false);
  await delay(450); await capture("buyer-checkout"+(guest?"-guest":""));
 };
 await open(false);
 for(let step=0;step<3;step++){await click("checkout-next");await delay(400);}
 await until('window.__basket.requests.some(r=>r.path.endsWith("/tickets/purchase"))');
 const order=await evaluate('window.__basket.requests.find(r=>r.path.endsWith("/tickets/purchase")).body');
 assert.deepEqual(order.items,[{ticketTypeId:id(2),quantity:1},{ticketTypeId:id(3),quantity:8,groupCount:2,unlockToken:"synthetic-pass"}]);
 assert.equal(order.promoCode,undefined);
 await open(true);
 console.log("PASS private offer and guest-only page, package price, quantities, original selection and checkout payload");
 await call('Page.navigate',{url:origin+'/checkout/return?eventId='+id(1)+'&sessionId=cs_test_qa'});
 await until(el("checkout-view-tickets")); await delay(750); await capture("buyer-confirmation");
 await click("checkout-view-tickets"); await until(el("ticket-qr")); await delay(700);
 const fs=require('node:fs'),path=require('node:path');
 await evaluate(fs.readFileSync(require.resolve('jsqr',{paths:[path.resolve(__dirname,'../../pulse-app')]}),'utf8')+';true');
 for(let n=1;n<=3;n++) {
   if(n>1){await click("ticket-next");await delay(350);}
   const {data}=await call("Page.captureScreenshot",{format:"png"});
   const decoded=await evaluate(`(async()=>{
    const image=new Image();image.src="data:image/png;base64,${data}";await image.decode();
    const canvas=document.createElement("canvas");canvas.width=image.width;canvas.height=image.height;
    const context=canvas.getContext("2d");context.drawImage(image,0,0);
    const pixels=context.getImageData(0,0,canvas.width,canvas.height);
    return jsQR(pixels.data,canvas.width,canvas.height)?.data;
   })()`);
   assert.equal(decoded,String(n).repeat(64));
   assert.equal(await evaluate("!!"+el("ticket-wallet-google")),n===1);
   await capture("buyer-ticket-"+n);
   if(n===1){await click("ticket-wallet-google");await until('document.body.innerText.includes("Couldn’t open Wallet")');}
 }
 console.log("PASS full-screen decode of three rendered QR codes, provider gating and safe failure");
 assert.deepEqual(errors.filter(e=>!e.includes('Failed to load resource')),[]);
}).catch(error=>{console.error(error);process.exitCode=1;});

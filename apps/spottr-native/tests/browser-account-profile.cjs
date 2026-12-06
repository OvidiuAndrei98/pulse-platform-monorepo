const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {withBrowser}=require('./browser-harness.cjs');

const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const el=name=>`document.querySelector('[data-testid="${name}"]')`;
const portArg=process.argv.slice(2).find(arg=>/^\d+$/.test(arg));
const ports=[8083,8084].filter(p=>!portArg||String(p)===portArg);
const layoutOnly=process.argv.includes('--section-layout');

withBrowser(async({call,evaluate,until,click,input,delay,capture,onCDPEvent})=>{
  const image=fs.readFileSync(path.resolve(__dirname,'../assets/party-event.webp')).toString('base64');
  await call('Fetch.enable',{patterns:[{urlPattern:'*/account-qa-*.webp'}]});
  onCDPEvent(({method,params})=>{
    if(method!=='Fetch.requestPaused')return;
    const found=new URL(params.request.url).pathname.endsWith('-cover.webp');
    void call('Fetch.fulfillRequest',{requestId:params.requestId,responseCode:found?200:404,
      responseHeaders:[{name:'Content-Type',value:found?'image/webp':'text/plain'}],body:found?image:''});
  });
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`(${function fixture(){
    if(window.top!==window||location.hostname!=='localhost'||!['8083','8084'].includes(location.port))return;
    const url=new URL(location.href),id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
    const count=url.searchParams.has('saved')?Number(url.searchParams.get('saved')):3, mode=url.searchParams.get('qa')||'normal';
    const user={id:id(2),username:'Alex QA',bio:'Profile fixture',email:'qa@example.invalid',role:'user',preferredLanguage:'en',hasPassword:true,showAttendancePublicly:false,createdAt:'2026-01-03T00:00:00Z'};
    Object.assign(user,JSON.parse(sessionStorage.getItem('account-fixture-edits')||'{}'));
    localStorage.setItem('spottr-native.session.v1',JSON.stringify({version:1,token:'profile-test-only',user}));
    localStorage.setItem('pulse_token','profile-test-only');localStorage.setItem('i18nextLng','en');
    const hide=()=>{const style=document.createElement('style');style.textContent='nextjs-portal{display:none!important}';document.head.append(style)};
    if(document.head)hide();else document.addEventListener('DOMContentLoaded',hide,{once:true});
    const saved=Array.from({length:count},(_,i)=>({id:id(10+i),organizerId:id(3),title:i===1?'A very long event title that wraps naturally even with enlarged text':'Rooftop Session '+(i+1),locationName:'Control Club',city:'Bucuresti',category:'techno',status:'published',bannerUrl:location.origin+(i===1?'/account-qa-missing.webp':'/account-qa-cover.webp'),startTime:'2026-10-19T18:00:00Z',endTime:'2026-10-20T02:00:00Z',stats:{isFavorited:true,goingCount:0},ticketTypes:[],lineup:[]}));
    const tickets=Array.from({length:35},(_,i)=>({id:id(100+i),eventId:id(10),eventTitle:'Rooftop Session 1',ticketTypeName:'General',locationName:'Control Club',startTime:'2026-10-19T18:00:00Z',endTime:'2026-10-20T02:00:00Z',validationHash:'fixture-ticket-'+i,isValidated:i%2===0}));
    const baseOrder={eventId:id(10),eventTitle:'Rooftop Session 1',locationName:'Control Club',startTime:'2026-10-19T18:00:00Z',createdAt:'2026-09-10T18:00:00Z',totalAmountRon:85,paidTotalBani:8570,orderTotalBani:8570,refundedAmountBani:0,invoiceRequested:true};
    const orders=[{...baseOrder,id:id(201),status:'completed',invoiceStatus:'pending'},
      {...baseOrder,id:id(202),status:'completed',invoiceStatus:'issued',invoiceSeries:'QA',invoiceNumber:'6',invoiceDocumentUrl:location.origin+'/document-qa.pdf'},
      {...baseOrder,id:id(203),status:'pending',invoiceStatus:'pending',paymentAttemptedAt:'2026-09-10T18:30:00Z'},
      {...baseOrder,id:id(204),status:'pending'}];
    const api=window.__accountQA={edits:0,failEdit:false,favorites:0,ticketCalls:0,orderCalls:0,copied:''};
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{api.copied=value;}}});
    const original=fetch.bind(window);
    window.fetch=async (input,init)=>{
      const req=typeof input==='string'?new URL(input,location.href):new URL(input.url,location.href);
      if(!req.pathname.includes('/api/v1'))return original(input,init);
      const path=req.pathname.split('/api/v1')[1],method=init?.method??input?.method??'GET';
      const reply=(value,status=200)=>Response.json(value,{status});
      if(path==='/users/me'){
        if(method==='PUT'){
          api.edits++;
          const draft=init?.body?JSON.parse(init.body):await input.clone().json();
          await new Promise(resolve=>setTimeout(resolve,240));
          if(api.failEdit)return reply({error:'TEMPORARILY_UNAVAILABLE'},503);
          Object.assign(user,draft);sessionStorage.setItem('account-fixture-edits',JSON.stringify(draft));
        }
        return reply(user);
      }
      if(path==='/users/me/saved-events')return reply(saved);
      if(/^\/events\/[^/]+\/favorite$/.test(path)&&method==='DELETE'){
        api.favorites++;const next=saved.findIndex(e=>path.includes(e.id));if(next!==-1)saved.splice(next,1);return reply({});
      }
      if(path==='/users/me/tickets'||path==='/users/me/orders'){
        const ticketsRoute=path.endsWith('/tickets');
        if(ticketsRoute)api.ticketCalls++;else api.orderCalls++;
        if(mode==='error'){await new Promise(resolve=>setTimeout(resolve,1050));return reply({error:'TEMPORARILY_UNAVAILABLE'},503);}
        const upcoming={...tickets[0],isValidated:false,startTime:new Date(Date.now()+86_400_000).toISOString(),endTime:new Date(Date.now()+100_800_000).toISOString()};
        return reply(ticketsRoute?(mode==='none'?[]:mode==='layout-active'?[upcoming]:tickets):orders);
      }
      if(path==='/notifications')return reply({items:[],unreadCount:0});
      if(path==='/wardrobe/mine')return reply({deposits:[],staffAccess:false});
      if(path==='/diagnostics/errors')return new Response(null,{status:204});
      if(path==='/events')return reply(saved);
      const event=saved.find(item=>path==='/events/'+item.id);if(event)return reply(event);
      return reply([]);
    };
  }.toString()})()`});
  for(const port of ports){
    const native=port===8083,name=native?'expo-web':'next';
    const go=path=>call('Page.navigate',{url:`http://localhost:${port}${path}`});
    const shown=(target,text)=>`(${el(target)}?.textContent||'').includes(${JSON.stringify(text)})`;
    const scroll=native?`(${el('profile-list')}?.scrollTop??0)`:'window.scrollY';
    const wheel=deltaY=>call('Input.dispatchMouseEvent',{type:'mouseWheel',x:190,y:560,deltaY,deltaX:0});
    const ready=async target=>{
      await until(el(target),45000);
      for(let attempts=0;attempts<5;attempts++){
        const {top,height}=await evaluate(`{const r=${el(target)}.getBoundingClientRect();({top:r.top,height:innerHeight})}`);
        if(top>=0&&top<height-100)break;
        await wheel(top<0?-250:250);await delay(200);
      }
    };
    const shot=async label=>{await evaluate('document.fonts.ready.then(()=>true)');await delay(200);await capture('account-'+name+'-'+label);};
    const sectionLayout=async savedCount=>{
      await evaluate('document.fonts.ready.then(()=>true)');
      const {gaps,styles,titleToSaved}=await evaluate(`(()=>{
        const tickets=${el('profile-tickets-heading')}.firstElementChild;
        const saved=${el('profile-saved-heading')}.firstElementChild;
        const accountHeader=${el('profile-account-heading')},supportHeader=${el('profile-support-heading')};
        const account=${native}?accountHeader.firstElementChild:accountHeader;
        const support=${native}?supportHeader.firstElementChild:supportHeader;
        const savedBody=${el(savedCount?'profile-saved-rows':'profile-empty-saved')};
        const accountBody=${native}?${el('profile-account-settings')}:accountHeader.nextElementSibling;
        const gap=(a,b)=>b.getBoundingClientRect().top-a.getBoundingClientRect().bottom;
        return {
          gaps:[gap(${el('profile-orders')},saved),gap(savedBody,account),gap(accountBody,support)],
          titleToSaved:gap(saved,savedBody),
          styles:[tickets,saved,account,support].map(title=>{const s=getComputedStyle(title);return [s.fontFamily,s.fontSize,s.fontWeight,s.lineHeight,s.color];}),
        };
      })()`);
      assert.ok(gaps.every(value=>Math.abs(value-gaps[0])<2),JSON.stringify({name,savedCount,gaps}));
      assert.ok(Math.abs(titleToSaved-12)<2,JSON.stringify({name,savedCount,titleToSaved}));
      for(const s of styles.slice(1))assert.deepEqual(s,styles[0]);
    };
    for(const n of [0,1,3,4,5]){
      const active=layoutOnly&&n===5;
      await go('/users/me?saved='+n+(active?'&qa=layout-active':''));await until(el('profile-tickets-all'),60000);
      if(active)await until(el('profile-featured-pass'),25000);
      await until(n?`${el('profile-saved-rows')}?.querySelectorAll('[data-testid^="saved-row-"]').length===${Math.min(n,4)}`:el('profile-empty-saved'),25000);
      assert.equal(await evaluate(`!!${el('profile-saved-all')}`),n>4);
      assert.equal(await evaluate(`document.body.innerText.includes('Where are we going?')`),false);
      await sectionLayout(n);
      if(layoutOnly){
        if(n===5){await click('profile-saved-all');await until(`location.pathname==='/users/me/saved-events'`,25000);}
        continue;
      }
      if(n===3){
        await until(`${el('saved-row-'+id(10))}.querySelector('img')?.naturalWidth>0`);
        await until(`!${el('saved-row-'+id(11))}.querySelector('img')`);
        await wheel(170);await delay(200);await shot('profile');
        await click('saved-bookmark-'+id(10));await until(`!${el('saved-row-'+id(10))}`);
        assert.equal(await evaluate('location.pathname'),'/users/me');assert.equal(await evaluate('__accountQA.favorites'),1);
      }
      if(n===5){await click('profile-saved-all');await until(`location.pathname==='/users/me/saved-events' && ${el('saved-events-page')}?.querySelectorAll('[data-testid^="saved-row-"]').length===5`,25000);}
    }
    if(layoutOnly){console.log('PASS',name,'consistent Profile section headings and spacing with 0–5 saved events');continue;}
    await go('/users/me');await until(el('profile-empty-tickets'));await click('profile-tickets-all');
    await until(shown('tickets-empty-active','Tickets for your upcoming events'),30000);await shot('wallet');
    await click('tickets-tab-history');
    await until(`!${el('tickets-empty-history')} && document.body.innerText.includes('Rooftop Session 1')`,30000);
    await go('/users/me/tickets?qa=none');
    if(!native){await until(`${el('tickets-empty-history')}||${el('tickets-empty-active')}`);if(await evaluate(`!!${el('tickets-empty-history')}`))await click('tickets-tab-active');}
    await until(shown('tickets-empty-active','When you get your first ticket'),30000);

    await go('/users/me');await until(el('profile-orders'));await wheel(145);await until(`${scroll}>50`);
    const savedScroll=await evaluate(scroll);await click('profile-orders');
    await until(el('invoice-'+id(203)),45000);
    assert.ok(await evaluate(shown('invoice-'+id(201),'Not issued yet')));
    assert.ok(await evaluate(shown('invoice-'+id(202),'QA 6')));
    assert.ok(await evaluate(shown('invoice-'+id(203),'Payment not confirmed')));
    assert.equal(await evaluate(shown('invoice-'+id(203),'Not issued yet')),false);
    assert.equal(await evaluate(`!!${el('invoice-'+id(204))}`),false);
    assert.ok(await evaluate(shown('invoice-'+id(201),id(201))));
    assert.ok(await evaluate(`${el('order-reference-'+id(201))}.getBoundingClientRect().right<=${el('order-copy-'+id(201))}.getBoundingClientRect().left+1`));
    await shot('orders');await click('order-copy-'+id(201));await until(`__accountQA.copied==='${id(201)}'`);
    await click('account-back');await until(`location.pathname==='/users/me' && ${el('profile-orders')}`);
    await until(`Math.abs(${scroll}-${savedScroll})<24`,12000);

    await go('/users/me');await ready('profile-details-toggle');await click('profile-details-toggle');
    await until(el('profile-details-editor'),45000);
    assert.equal(await evaluate('location.pathname'),'/users/me');
    const disabled=`(${el('profile-details-save')}.disabled||${el('profile-details-save')}.getAttribute('aria-disabled')==='true')`;
    assert.ok(await evaluate(disabled));await click('profile-edit-name');assert.ok(await evaluate(disabled));
    const typed='Alex updated',bio='First line\nSecond line';
    await input('profile-edit-name','A');assert.ok(await evaluate(disabled));
    await input('profile-edit-name',typed);await input('profile-edit-bio',bio+'!');
    await evaluate(`${el('profile-edit-bio')}.setSelectionRange(${bio.length},${bio.length+1})`);
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Backspace',code:'Backspace',windowsVirtualKeyCode:8});
    assert.equal(await evaluate(`${el('profile-edit-bio')}.value`),bio);
    assert.equal(await evaluate(`${el('profile-details-editor')}.querySelectorAll('input,textarea').length`),2);
    await evaluate(`${el('profile-details-editor')}.scrollIntoView({block:'center'})`);await shot('edit');
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:500,deviceScaleFactor:1,mobile:true});
    await ready('profile-details-save');await shot('edit-short');
    await evaluate('__accountQA.failEdit=true');await click('profile-details-save');
    await until(el('profile-details-feedback'));assert.equal(await evaluate(`${el('profile-edit-bio')}.value`),bio);
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await evaluate(`__accountQA.failEdit=false;${el('profile-details-save')}.click();${el('profile-details-save')}.click()`);
    await until(`location.pathname==='/users/me' && !${el('profile-details-editor')} && document.body.innerText.includes('${typed}')`,30000);
    assert.equal(await evaluate('__accountQA.edits'),2);

    await ready('profile-help-toggle');await click('profile-help-toggle');await until(el('profile-support-contact'));
    if(!native)assert.ok(await evaluate(`${el('profile-support-contact')}.getAttribute('href')==='mailto:contact@code-lab.ro'`));
    await wheel(-400);await delay(200);await ready('profile-transfers');await click('profile-transfers');await until(el('ticket-transfers-page'),30000);await until(el('account-back'));
    await click('account-back');await until(`location.pathname==='/users/me' && ${el('profile-orders')}`);
    for(const route of ['tickets','invoices']){
      await go('/users/me/'+route+'?qa=error');
      await until(`window.__accountQA?.${route==='tickets'?'ticketCalls':'orderCalls'}>0`,40000);
      assert.equal(await evaluate(`!!${el('tickets-empty-active')}||document.body?.textContent.includes('You have no orders yet.')`),false);
      await until(`document.body?.textContent.includes("couldn't load")||document.body?.textContent.includes('Try again')`,22000);
      assert.equal(await evaluate(`!!${el('tickets-empty-active')}`),false);
    }
    console.log('PASS',name,'saved limits/bookmark, ticket history/loading/error, orders and documents, edit focus/validation/retry');
  }
}).catch(error=>{console.error(error);process.exitCode=1;});

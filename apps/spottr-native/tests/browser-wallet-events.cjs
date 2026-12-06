const assert = require('node:assert/strict');
const fs = require('node:fs'),path=require('node:path');
const { withBrowser } = require('./browser-harness.cjs');
const id = n => '11111111-1111-4111-8111-' + String(n).padStart(12, '0');
const el = name => 'document.querySelector('+JSON.stringify('[data-testid="'+name+'"]')+')';
const portArg=process.argv.slice(2).find(arg=>/^\d+$/.test(arg));
const ports = [8083,8084].filter(p=>!portArg||String(p)===portArg);
const baseline = process.argv.includes('--before');
const record = process.argv.includes('--record');
const railOnly = process.argv.includes('--rail');
const desktopOnly = process.argv.includes('--rail-desktop');
const dismissOnly = process.argv.includes('--dismiss');
const surfacesOnly = process.argv.includes('--sheet-surfaces');

withBrowser(async ({call,evaluate,until,click,delay,capture,onCDPEvent})=>{
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+function fixture(){
    if(window.top!==window||location.hostname!=='localhost'||!['8083','8084'].includes(location.port))return;
    const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
    const user={id:id(2),username:'Alex QA',bio:'Profile fixture',email:'qa@example.invalid',role:'user',preferredLanguage:'en',hasPassword:true,showAttendancePublicly:false,createdAt:'2026-01-03T00:00:00Z'};
    localStorage.setItem('spottr-native.session.v1', JSON.stringify({version:1,token:'wallet-test-only',user}));
    localStorage.setItem('pulse_token','wallet-test-only');
    localStorage.setItem('i18nextLng','en');
    const hide=()=>{const style=document.createElement('style');style.textContent='nextjs-portal{display:none!important}';document.head.append(style)};
    if(document.head)hide();else document.addEventListener('DOMContentLoaded',hide,{once:true});
    const qa=window.__walletQA={used:'',removed:'',hideEvent:'',requests:0,fail:false,reverse:false};
    const item=(n,e,title,type,start,end)=>({id:id(n),eventId:id(e),ticketTypeName:type,eventTitle:title,locationName:'Control Club',startTime:start,endTime:end,validationHash:'synthetic-admission-'+n,isValidated:false,priceRon:40});
    const start='2026-12-25T20:00:00Z',end='2026-12-26T04:00:00Z';
    const future=Date.parse(start)>Date.now()? [start,end] : [new Date(Date.now()+604800000).toISOString(), new Date(Date.now()+633600000).toISOString()];
    const rooftop=Array.from({length:10},(_,i)=>item(100+i,10,'ROOF TOP',i<3?'General Access':i<7?'VIP Access':'Backstage',...future));
    const lost=item(200,20,'Lost Night','General Access',...future);
    const additional=Array.from({length:4},(_,i)=>item(800+i,40+i,'Event '+(i+3),'General Access',...future));
    const archived=Array.from({length:35},(_,i)=>item(300+i,30,'Past Event','General Access','2024-12-11T20:00:00Z','2024-12-12T04:00:00Z'));
    const mode=new URL(location.href).searchParams.get('qa');
    const saved={...rooftop[0],id:id(10),title:'ROOF TOP',organizerId:id(3),category:'TECHNO',city:'Bucuresti',bannerUrl:'/party-event.webp',
      description:'Sheet fixture',status:'published',stats:{isFavorited:true,goingCount:0},ticketTypes:[],lineup:[]};
    if(mode==='scanned')qa.used=id(100);
    const original=fetch.bind(window);
    window.fetch=async(input,init)=>{
      const req=new URL(typeof input==='string'?input:input.url,location.href);
      if(!req.pathname.includes('/api/v1'))return original(input,init);
      const p=req.pathname.split('/api/v1')[1],reply=(data,status=200)=>Response.json(data,{status});
      if(p==='/users/me')return reply(user);
      if(mode==='surfaces'){
        if(p==='/events'||p==='/users/me/saved-events')return reply([saved]);
        if(p==='/events/'+saved.id)return reply(saved);
        if(p.startsWith('/profiles/'))return reply({id:saved.organizerId,username:'Spottr QA',role:'organizer',relationship:'none'});
        if(p.endsWith('/social'))return reply({friends:[],goingCount:0,interestedCount:0});
      }
      if(p==='/users/me/tickets'){
        qa.requests++;
        if(qa.fail)return reply({error:'TEMPORARILY_UNAVAILABLE'},503);
        const tickets=mode==='single'?[lost]:mode==='equal'?[rooftop[0],lost]:mode==='empty'?archived:mode==='rail3'?[...rooftop,lost,additional[0]]:mode==='rail-many'?[...rooftop,lost,...additional]:[...rooftop,lost,...archived];
        const result=tickets.filter(row=>row.id!==qa.removed&&row.eventId!==qa.hideEvent).map(row=>row.id===qa.used?{...row,isValidated:true}:row);
        return reply(qa.reverse?result.reverse():result);
      }
      if(p==='/notifications')return reply({items:[],unreadCount:0});
      if(p==='/wardrobe/mine')return reply({deposits:[],staffAccess:mode==='scanned'});
      if(p==='/diagnostics/errors')return new Response(null,{status:204});
      return reply([]);
    };
  }.toString()+')()'});
  const screenshot=async(name)=>{await delay(400);await capture(name);};
  const startRecording=async()=>{
    if(!record)return async()=>{};
    const frames=[];
    const unsub=onCDPEvent(({method,params})=>{
      if(method!=='Page.screencastFrame')return;
      if(frames.length<180)frames.push([params.metadata.timestamp,params.data]);
      void call('Page.screencastFrameAck',{sessionId:params.sessionId});
    });
    await call('Page.startScreencast',{format:'jpeg',quality:68,maxWidth:390,maxHeight:700,everyNthFrame:2});
    return async name=>{
      await call('Page.stopScreencast');unsub();
      assert.ok(frames.length>=5);
      const binary=await evaluate(`(${async function renderFrames(frames){
        const canvas=document.createElement('canvas');canvas.width=390;canvas.height=700;
        const ctx=canvas.getContext('2d'),chunks=[];
        const recorder=new MediaRecorder(canvas.captureStream(25),{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:1100000});
        const output=new Promise(resolve=>{
          recorder.ondataavailable=event=>chunks.push(event.data);
          recorder.onstop=()=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(new Blob(chunks,{type:'video/webm'}));};
        });
        const images=await Promise.all(frames.map(async ([,image])=>{const img=new Image();img.src='data:image/jpeg;base64,'+image;await img.decode();return img;}));
        recorder.start();
        for(let i=0;i<images.length;i++){
          ctx.drawImage(images[i],0,0,390,700);
          const ms=i===images.length-1?500:Math.max(38,Math.min(220,(frames[i+1][0]-frames[i][0])*1000));
          await new Promise(resolve=>setTimeout(resolve,ms));
        }
        recorder.stop();
        return output;
      }.toString()})(${JSON.stringify(frames)})`);
      fs.writeFileSync(path.resolve(__dirname,'../artifacts',name+'.webm'),Buffer.from(binary,'base64'));
    };
  };
  for(const port of ports){
    const native=port===8083,name=native?'expo-web':'next';
    const go=path=>call('Page.navigate',{url:'http://localhost:'+port+path});
    const shot=part=>screenshot('wallet-dec06-'+name+'-'+(baseline?'before':'after')+'-'+part);
    const activeEvent=n=>`${el('profile-ticket-rail')}?.dataset.activeEvent==='${id(n)}'`;
    if(surfacesOnly){
      const sheet=name=>`document.querySelector(${JSON.stringify(name)})`;
      const color=element=>`(node=>node?getComputedStyle(node).backgroundColor:null)(${element})`;
      const surface=async(root,expected)=>{
        const element=native?`${root}?.querySelector('[data-testid="sheet-content-viewport"]')`:`${root}?.closest('[data-sheet-surface]')`;
        await until(element,20000);
        assert.equal(await evaluate(color(element)),expected,root);
      };
      const invisible='rgba(0, 0, 0, 0)',grey='rgb(28, 28, 30)';
      const profile=()=>go('/users/me?qa=surfaces');
      const settingsPanel=native?el('profile-account-settings'):`${el('profile-account-heading')}?.nextElementSibling`;
      const supportPanel=native?el('profile-support-settings'):`${el('profile-support-heading')}?.nextElementSibling`;
      const quick=native?el('profile-quick-connect'):`Array.from(document.querySelectorAll('button')).find(e=>e.getClientRects().length&&e.textContent.trim()==='My code')`;
      const quickSheet=native?el('quick-connect-sheet'):sheet('[data-connection-sheet]');
      await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
      await profile();await until(settingsPanel,60000);
      assert.equal(await evaluate(color(settingsPanel)),grey);
      await until(supportPanel);
      assert.equal(await evaluate(color(supportPanel)),grey);
      await click('tickets-qr-'+id(10));await until(el('ticket-qr'));
      await surface(el('ticket-preview'),grey);
      assert.equal(await evaluate(color(el('ticket-qr'))),'rgb(255, 255, 255)');
      assert.equal(await evaluate(color(el('ticket-pass'))),'rgb(20, 15, 18)');
      await delay(500);await click('ticket-picker-toggle');await until(el('ticket-picker'));
      await surface(el('ticket-preview'),grey);
      assert.equal(await evaluate(color(el('ticket-picker'))),invisible,'Picker does not paint a second background');
      await delay(350);await click('ticket-viewer-close');await until('!'+el('ticket-preview'));
      await until(quick);await evaluate(quick+'.click()');await until(quickSheet);
      await surface(quickSheet,grey);
      await profile();await until(settingsPanel,45000);
      const preferences=`Array.from(${settingsPanel}.querySelectorAll('button,[role=button]')).find(e=>e.textContent.includes('Event preferences'))`;
      await until(preferences);await evaluate(preferences+'.click()');
      await surface(native?el('preferences-sheet'):sheet('[data-preferences-sheet]'),grey);
      const openEvent=async()=>{
        if(!native){await go('/users/me?qa=surfaces&eventId='+id(10));return;}
        await profile();await until(el('saved-open-'+id(10)),45000);await click('saved-open-'+id(10));
      };
      await openEvent();
      const eventSurface=native?el('event-sheet')+`?.closest('[data-testid="sheet-content-viewport"]')`:sheet('[data-sheet-surface="event-details"]:has([data-event-sheet-actions])');
      await until(`${color(eventSurface)}==='rgb(0, 0, 0)'`,40000);
      assert.equal(await evaluate(color(eventSurface)),'rgb(0, 0, 0)');
      await go('/events?qa=surfaces');
      await until(`(() => {const button=${el('event-filters')};if(!button)return false;const r=button.getBoundingClientRect();return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`,45000);
      await click('event-filters');
      await surface(el('discovery-filters-sheet'),grey);
      if(!native){
        await call('Emulation.setDeviceMetricsOverride',{width:1150,height:850,deviceScaleFactor:1,mobile:false});
        await profile();await until(quick,45000);await evaluate(quick+'.click()');
        await surface(quickSheet,grey);
        await until(`${quickSheet}?.tagName==='SECTION'`); // Centered desktop counterpart, not the mobile drawer.
        await openEvent();
        await until(`${color(eventSurface)}==='rgb(0, 0, 0)'`,40000);
        assert.equal(await evaluate(color(eventSurface)),'rgb(0, 0, 0)');
      }
      console.log('PASS',name,'Profile, QR and picker, Quick connect, Preferences, black event details and Filters');
      continue;
    }
    if(dismissOnly){
      await call('Emulation.setDeviceMetricsOverride',{width:390,height:700,deviceScaleFactor:1,mobile:true});
      const viewer=el('ticket-preview'), qr=el('ticket-qr'),scroll=el('ticket-picker-scroll');
      await go('/users/me');await until(el('tickets-qr-'+id(10)),85000);
      const open=async()=>{await click('tickets-qr-'+id(10));await until(qr+'.getBoundingClientRect().width>100');await delay(600);};
      const touch=async(name,dx,dy,startY=30)=>{
        const r=await evaluate(el(name)+'.getBoundingClientRect().toJSON()');
        const x=dx>0?r.left+30:r.right-30,y=r.top+startY;
        await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
        await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        for(let i=1;i<=12;i++){
          await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/12,y:y+dy*i/12}]});
          await delay(12);
        }
        await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await call('Emulation.setTouchEmulationEnabled',{enabled:false});
      };
      await open();
      // Exceed the middle of the sheet after gesture activation slop, even
      // when the runner is busy and Chrome reports low release velocity.
      await touch('ticket-pass',0,420,60);
      await until('!'+viewer,5000);
      console.log('PASS',name,'dismiss by a downward swipe started inside the ticket');
      await open();
      await touch('ticket-pass',-120,0,180);
      await until(`${el('ticket-picker-toggle')}?.textContent.includes('Ticket 2 of 10')`,5000);
      await click('ticket-picker-toggle');await until(scroll);await delay(450);
      const scrolled=await evaluate(`(${scroll}.scrollTop=220,${scroll}.scrollTop)`);await delay(450);
      assert.ok(scrolled>12,'The test picker must have real overflow');
      await touch('ticket-picker-scroll',0,Math.min(70,scrolled*.75),90);await delay(500);
      assert.equal(await evaluate('Boolean('+viewer+')'),true,'A drag within a scrolled picker should scroll, not dismiss');
      assert.ok(await evaluate(`${scroll}.scrollTop<${scrolled}`),'The picker still scrolls toward its top');
      await evaluate(`${scroll}.scrollTop=0`);await delay(450);
      // Use over half of the sheet height so this assertion does not depend on
      // the release velocity Chrome gives a sequence of synthetic touch events.
      await touch('ticket-picker-scroll',0,425,20);
      await until('!'+viewer,5000);
      console.log('PASS',name,'horizontal ticket swipe, picker scroll and downward dismissal from its top');
      continue;
    }
    if(railOnly||desktopOnly){
      const rail=el('profile-ticket-rail'),order=el('profile-orders');
      const device=(width,height=820,mobile=true)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
      const card=n=>el('tickets-event-'+id(n));
      const numbers=nodes=>evaluate(`(()=>{
        const rail=${rail}, order=${order}, [a,b,c]=[${nodes.map(card)}].map(e=>e?.getBoundingClientRect().toJSON());
        return {rail:rail.getBoundingClientRect().toJSON(),order:order.getBoundingClientRect().toJSON(),a,b,c,
          scroll:rail.scrollLeft,max:rail.scrollWidth-rail.clientWidth,bodyWidth:document.documentElement.scrollWidth,
          viewport:document.documentElement.clientWidth,snap:getComputedStyle(rail).scrollSnapType};
      })()`);
      const almost=(actual,expected,description)=>assert.ok(Math.abs(actual-expected)<=2,`${name} ${description}: ${actual} vs ${expected}`);
      const swipe=async(direction,slow)=>{
        const r=await evaluate(rail+".getBoundingClientRect().toJSON()");
        const x=direction>0?r.right-40:r.left+40,y=r.top+Math.min(60,r.height/2),dist=r.width-75;
        await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        for(let i=1;i<=8;i++){
          await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-direction*dist*i/8,y}]});
          if(slow)await delay(55);
        }
        await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      };
      if(!desktopOnly){
      await device(390);
      await go('/users/me?qa=rail3');await until(`${activeEvent(10)}&&${card(40)}`,85000);
      await until(`${card(10)}.getBoundingClientRect().width>260`);
      const first=await numbers([10,20,40]);
      almost(first.rail.left,0,'viewport left');almost(first.rail.right,first.viewport,'viewport right');
      almost(first.a.left,first.order.left,'first gutter');
      assert.ok(first.rail.right-first.b.left>=12);
      assert.equal(first.bodyWidth,first.viewport);
      assert.equal(first.snap,'x mandatory');
      assert.equal(await evaluate(`Boolean(${el('profile-ticket-position')}||${el('profile-ticket-totals')})`),false);
      await shot('rail-first');
      await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
      await swipe(1,true);
      const settle=async(event)=>{await until(activeEvent(event),7500);await delay(460);};
      await settle(20);
      const middle=await numbers([10,20,40]);
      almost((middle.b.left+middle.b.right)/2,(middle.rail.left+middle.rail.right)/2,'middle center');
      almost(middle.a.right-middle.rail.left,14,'left peek');
      almost(middle.rail.right-middle.c.left,14,'right peek');
      almost(middle.b.width,first.a.width,'card width stays fixed');
      await shot('rail-middle');
      await swipe(1,false);await settle(40);
      const last=await numbers([10,20,40]);
      almost(last.c.right,last.order.right,'last gutter');
      almost(last.scroll,last.max,'no tail spacer');
      await shot('rail-last');
      await call('Page.reload');
      await until(`${card(40)}?.getBoundingClientRect().width>260`,30000);
      await settle(40);
      const restored=await numbers([40]);almost(restored.a.right,restored.order.right,'last selection after reload');
      await swipe(-1,true);await settle(20);
      await swipe(-1,false);await settle(10);
      await call('Emulation.setTouchEmulationEnabled',{enabled:false});
      await go('/users/me?qa=rail-many');await until(`${activeEvent(10)}&&${card(43)}?.getBoundingClientRect().width>260`,30000);
      for (const event of [20,40,41,42,43]) {
        await click('profile-ticket-next');
        await settle(event);
      }
      await device(430);
      await settle(43);
      await device(320,640);
      await settle(43);
      await evaluate("document.documentElement.style.fontSize='20px'");
      assert.ok(await evaluate('document.documentElement.scrollWidth===document.documentElement.clientWidth'));
      const small=await numbers([43]);almost(small.a.right,small.order.right,'last gutter after resize');
      await device(390);
      await go('/users/me?qa=equal');await until(`${activeEvent(10)}&&${card(20)}?.getBoundingClientRect().width>260`,30000);
      await click('profile-ticket-next');await settle(20);
      const twice=await numbers([20]);almost(twice.a.right,twice.order.right,'last gutter with two cards');
      await click('tickets-qr-'+id(20));await until(el('ticket-qr'));
      await evaluate(`__walletQA.hideEvent='${id(10)}'`);
      await until(`!${rail}&&${el('profile-featured-pass')}`,15000);
      await click('ticket-viewer-close');await until('!'+el('ticket-preview'));
      almost(await evaluate(`${el('profile-featured-pass')}.getBoundingClientRect().width`),await evaluate(`${order}.getBoundingClientRect().width`),'single card content width');
      await go('/users/me?qa=empty');await until(el('profile-empty-tickets'));assert.equal(await evaluate('Boolean('+rail+')'),false);
      }
      await device(1150,800,false);
      await go('/users/me?qa=rail3');await until(`${activeEvent(desktopOnly?10:20)}&&${card(40)}`,30000);
      if(!desktopOnly)await click('profile-ticket-prev');
      await until(activeEvent(10));
      await delay(500);
      const desktop=await numbers([10,20,40]);
      almost(desktop.a.left,desktop.order.left,'desktop content gutter');
      assert.ok(desktop.rail.width<desktop.viewport);
      console.log('PASS',name,'rail geometry, mobile slow and fast swipes, resize, 0/1/2/3/6 and desktop');
      continue;
    }
    if(!baseline){
      await call('Emulation.setDeviceMetricsOverride',{width:390,height:700,deviceScaleFactor:1,mobile:true});
      const viewer=el('ticket-preview'),picker=el('ticket-picker'),list=el('ticket-picker-scroll'),qr=el('ticket-qr');
      const visible=element=>`(${element}?.getBoundingClientRect().height>0&&!${element}?.closest('[aria-hidden=true]'))`;
      const text=(element,value)=>`(${element}?.textContent||'').includes(${JSON.stringify(value)})`;
      const decoded=async ticket=>{
        await until(`${qr}?.querySelector('img,svg')`,30000);
        const current=await evaluate(`(async()=>{
          const element=${qr}.querySelector('img,svg'), image=new Image();
          if(!element)return null;
          image.src=element.tagName.toLowerCase()==='img'?element.src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(element));
          await image.decode();
          const canvas=document.createElement('canvas');canvas.width=canvas.height=512;
          const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,512,512);context.drawImage(image,16,16,480,480);
          const pixels=context.getImageData(0,0,512,512);
          return jsQR(pixels.data,512,512)?.data??null;
        })()`);
        assert.equal(current,'synthetic-admission-'+ticket);
      };
      const loadDecoder=()=>evaluate(fs.readFileSync(require.resolve('jsqr',{paths:[path.resolve(__dirname,'../../pulse-app')]}),'utf8')+';true');
      const hittable=async name=>{
        await until(`(()=>{const node=${el(name)};const r=node?.getBoundingClientRect();return r&&node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`);
      };
      const close=async()=>{
        // A newly mounted sheet can be hittable before its spring has settled.
        // Do not sample its moving close button between CDP pointer commands.
        await delay(450);
        await hittable('ticket-viewer-close');
        await click('ticket-viewer-close');await until(`!${viewer}`,8000);
      };
      const viewport=()=>evaluate(`Math.round(${viewer}.getBoundingClientRect().height)`);
      const assertFixedPass=async(minQrWidth)=>{
        const layout=await evaluate(`(()=>{
          const sheet=${viewer},area=${el('ticket-fit-area')},pass=${el('ticket-pass')},qr=${el('ticket-qr')};
          const a=area.getBoundingClientRect(),p=pass.getBoundingClientRect(),q=qr.getBoundingClientRect();
          const scrollable=[];
          for(let node=qr;node&&sheet.contains(node);node=node.parentElement){
            if(/auto|scroll/.test(getComputedStyle(node).overflowY)&&node.scrollHeight>node.clientHeight+1)scrollable.push(node.dataset.testid||node.className);
          }
          const fullyVisible=(r,frame)=>r.top>=frame.top-1&&r.bottom<=frame.bottom+1&&r.left>=frame.left-1&&r.right<=frame.right+1;
          const buttons=['ticket-transfer','ticket-download'].map(id=>document.querySelector('[data-testid="'+id+'"]')?.getBoundingClientRect());
          return {scrollable,qrWidth:q.width,passFits:fullyVisible(p,a),qrFits:fullyVisible(q,a),actionsFit:buttons.every(r=>r&&r.top>=a.bottom-1&&r.bottom<=innerHeight+1)};
        })()`);
        assert.deepEqual(layout.scrollable,[],name+' QR mode has no scrollable ancestor');
        assert.ok(layout.qrWidth>=minQrWidth&&layout.passFits&&layout.qrFits&&layout.actionsFit,JSON.stringify(layout));
      };
      await go('/users/me?qa=scanned');await until(el('wardrobe-card'),85000);await until(el('tickets-event-'+id(10)));
      assert.equal(await evaluate(`Boolean(${el('profile-event-night')}||document.querySelector('a[href*="/night"]'))||document.body.innerText.includes('You are at ROOF TOP')`),false);
      await click('wardrobe-card');await until("location.pathname==='/wardrobe'");
      console.log('PASS',name,'no event-night entry and separate cloakroom');
      await go('/users/me');await until(`${text(el('tickets-event-'+id(10)),'10 tickets')}&&${text(el('tickets-event-'+id(20)),'1 ticket')}`,85000);
      await until(el('profile-ticket-next'));await shot('profile');
      await click('profile-ticket-next');await until(activeEvent(20));
      await click('tickets-qr-'+id(20));await until(viewer);await loadDecoder();await decoded(200);
      assert.equal(await evaluate('Boolean('+el('ticket-paging')+')'),false);
      await close();await until(activeEvent(20));
      await click('profile-ticket-prev');await until(activeEvent(10));
      await click('tickets-event-'+id(10)+'-count');await until(visible(picker));await delay(400);
      assert.equal(await evaluate(`Boolean(${qr}||${el('ticket-picker-back')}||${el('ticket-download')})`),false);
      assert.ok(await evaluate(text(picker,'ROOF TOP')));
      await close();
      await click('profile-tickets-all');await until(`location.pathname==='/users/me/tickets' && ${el('tickets-event-'+id(20))}`,30000);
      await shot('inventory');
      assert.ok(await evaluate(text(el('tickets-tab-active'),'11')));
      assert.equal(await evaluate(`Boolean(${el('tickets-open-'+id(103))})`),false);
      const finishRecording=await startRecording();
      await click('tickets-qr-'+id(10));await until(text(el('ticket-picker-toggle'),'Ticket 1 of 10'));await delay(500);
      await decoded(100);await shot('qr');const height=await viewport();
      assert.ok(await evaluate(`${text(viewer,'Show it at the door.')} && ${el('ticket-pass')}.textContent.toLowerCase().includes('ticket code')`));
      assert.ok(await evaluate(text(el('ticket-code'),id(100))));
      await assertFixedPass(150);
      assert.equal(await evaluate(`(${el('ticket-previous')}.disabled||${el('ticket-previous')}.getAttribute('aria-disabled')==='true')`),true);
      await click('ticket-picker-toggle');await until(visible(picker));
      assert.equal(await viewport(),height);
      assert.equal(await evaluate(`Boolean(${el('ticket-paging')}||${el('ticket-download')}||${el('ticket-brightness-hint')})`),false);
      await click('ticket-picker-'+id(103));await until(text(el('ticket-picker-toggle'),'Ticket 4 of 10'));await decoded(103);
      await click('ticket-picker-toggle');await until(visible(picker));await delay(260);
      const selected=el('ticket-picker-'+id(103));
      const before=await evaluate(`${list}.getBoundingClientRect().top`);
      const point=await evaluate(`{const r=${list}.getBoundingClientRect();({x:r.x+r.width/2,y:r.y+r.height-65})}`);
      await call('Input.dispatchMouseEvent',{type:'mouseWheel',...point,deltaX:0,deltaY:500});
      await until(`${list}.scrollTop>20`);
      const offset=await evaluate(`${list}.scrollTop`);
      await evaluate(`__walletQA.used='${id(103)}';__walletQA.reverse=true`);
      await until(text(selected,'Used'),9000);
      assert.ok(Math.abs((await evaluate(`${list}.scrollTop`))-offset)<8);
      assert.ok(Math.abs((await evaluate(`${list}.getBoundingClientRect().top`))-before)<2);
      await shot('picker');
      await click('ticket-picker-'+id(109));await until(text(el('ticket-picker-toggle'),'Ticket 10 of 10'));await decoded(109);
      assert.equal(await evaluate(`(${el('ticket-next')}.disabled||${el('ticket-next')}.getAttribute('aria-disabled')==='true')`),true);
      if(record){await delay(300);await close();await finishRecording('wallet-dec06-'+name+'-flow');await click('tickets-qr-'+id(10));await decoded(109);await delay(450);}
      await hittable('ticket-download');
      assert.ok(await evaluate(text(el('ticket-download'),'Download PDF')));
      assert.ok(await evaluate(text(el('ticket-code'),id(109))));
      assert.equal(await evaluate(`Boolean(${el('ticket-options')})||/ticket details|my event night/i.test(${viewer}.textContent)`),false);
      await evaluate(`(${function watchPdf(){
        const result=window.__walletPdf={};
        const create=URL.createObjectURL.bind(URL), click=HTMLAnchorElement.prototype.click, insert=Node.prototype.appendChild;
        URL.createObjectURL=blob=>{const url=create(blob);if(blob.type==='application/pdf')Object.assign(result,{url,blob});return url;};
        HTMLAnchorElement.prototype.click=function(){if(this.href===result.url)result.filename=this.download;else click.call(this);};
        Node.prototype.appendChild=function(node){
          const added=insert.call(this,node);
          if(node.tagName==='IFRAME'&&node.contentDocument){
            const write=node.contentDocument.write.bind(node.contentDocument);
            node.contentDocument.write=(...parts)=>{const html=parts.join('');if(html.includes('data-ticket-pdf'))result.markup=html;return write(...parts);};
          }
          return added;
        };
      }.toString()})()`);
      await click('ticket-download');
      await until('__walletPdf.filename&&__walletPdf.markup',22000);
      const pdf=await evaluate(`(async()=>{
        const {blob,filename,markup}=__walletPdf;
        const doc=new DOMParser().parseFromString(markup,'text/html'),image=new Image();
        image.src=doc.querySelector('img').src;
        await image.decode();
        const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
        const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
        const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
        return {filename,header:await blob.slice(0,5).text(),qr:window.jsQR(pixels.data,pixels.width,pixels.height)?.data};
      })()`);
      assert.deepEqual(pdf,{filename:'ROOF-TOP-Backstage-11111111.pdf',header:'%PDF-',qr:'synthetic-admission-109'});
      await evaluate(`__walletQA.removed='${id(109)}'`);
      await until(text(viewer,'Ticket unavailable'),9000);
      assert.equal(await evaluate(`Boolean(${qr})`),false,'No old or substituted admission remains after the selected ticket disappears');
      await close();
      await click('tickets-tab-history');await until(text(el('tickets-history-list'),'Past Event'));
      await call('Emulation.setDeviceMetricsOverride',{width:320,height:640,deviceScaleFactor:1,mobile:true});
      await go('/users/me?qa=equal');await until(`${text(el('tickets-event-'+id(10)),'1 ticket')}&&${text(el('tickets-event-'+id(20)),'1 ticket')}`,30000);
      await evaluate("document.documentElement.style.fontSize='20px'");
      assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
      await shot('small');
      await go('/users/me?qa=single');await until(text(el('profile-featured-pass'),'1 ticket'),30000);
      assert.equal(await evaluate(`Boolean(${el('profile-ticket-rail')})`),false);
      await click('profile-featured-pass-count');await until(qr);assert.equal(await evaluate(`Boolean(${picker}||${el('ticket-paging')})`),false);
      await delay(500);
      await assertFixedPass(120);
      await shot('qr-small');
      await close();
      await go('/users/me?qa=empty');await until(el('profile-empty-tickets'));await until(el('profile-tickets-all'));
      console.log('PASS',name,'ticket appearance, stable picker, exact QR/PDF and mobile archive');
      continue;
    }
    await go('/users/me');
    const card=native?el('profile-featured-pass'):"[...document.querySelectorAll('button')].find(e=>e.textContent.includes('General Access'))";
    await until(card,60000);
    await evaluate(card+".scrollIntoView({block:'center'})");await shot('profile');
    await click('profile-tickets-all');
    await until("location.pathname==='/users/me/tickets' && document.body.innerText.includes('Lost Night')",40000);
    await shot('inventory');
    if(native){
      await click('tickets-qr-'+id(10));await until(el('ticket-picker-toggle'));
      await shot('qr');
      await click('ticket-picker-toggle');await until(el('ticket-picker-'+id(103)));
      await click('ticket-picker-'+id(103));await until("document.body.innerText.includes('Ticket 4 of 10')");
      await click('ticket-picker-toggle');await until(el('ticket-picker'));
      await shot('picker');
      console.log('BASELINE native picker still inside QR frame; pager visible:',await evaluate('Boolean('+el('ticket-paging')+')'));
    }else{
      await evaluate("Array.from(document.querySelectorAll('button')).find(node=>node.textContent.includes('Show QR')).click()");
      await until("document.querySelector('[data-ticket-qr]')",20000);
      await shot('qr');
      console.log('BASELINE Next has no picker:',await evaluate('!'+el('ticket-picker-toggle')));
    }
  }
}).catch(error=>{console.error(error);process.exitCode=1;});

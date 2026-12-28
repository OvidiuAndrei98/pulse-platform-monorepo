// Simulated accounts, tickets, transport, decoder and a deterministic canvas camera stream.
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser-harness.cjs');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

withBrowser(async ({ base, call, evaluate, until, click, input, delay, capture, errors }) => {
  await call('Network.enable');
  await call('Network.setBlockedURLs',{urls:['https://*','http://localhost:8080/*','http://127.0.0.1:8080/*']});
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${function mock() {
    const original = window.fetch.bind(window), id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const query = new URL(location.href).searchParams;
    if(query.has("noLock")) Object.defineProperty(navigator,"locks",{value:undefined});
    if(query.has("noStore")) Object.defineProperty(window,"indexedDB",{value:undefined});
    if (!query.has('resume')) localStorage.clear();
    const qa = window.__qa = { offline: query.has('offline'), snapshotFailure: true, qr: '', requests: [], reports: [], unexpected: [], sounds: [], awake: 0 };
    qa.count=184; qa.cameraErrors = []; qa.tracks=[]; qa.events=[]; qa.replies=[];
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas=document.createElement('canvas');canvas.width=360;canvas.height=640;
      const draw=()=>{const context=canvas.getContext('2d');context.fillStyle='#121212';context.fillRect(0,0,360,640);context.fillStyle='#fff';context.fillRect(20,20,20,20);};
      draw();const stream=canvas.captureStream(30),timer=setInterval(draw,33);
      for(const track of stream.getTracks()){const stop=track.stop.bind(track);track.stop=()=>{clearInterval(timer);stop();};}
      qa.tracks.push(...stream.getTracks()); return stream;
    };
    const originalPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { if (this instanceof HTMLAudioElement) { qa.sounds.push(this.src); return Promise.resolve(); } return originalPlay.call(this); };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
      qa.awake++; let released = false;
      return { release: async () => { if (!released) qa.awake--; released = true; } };
    } } });
    window.BarcodeDetector = class { async detect() { if (qa.sample && qa.qr) qa.sample.detected ??= performance.now(); return [qa.qr,qa.secondary].filter(Boolean).map(rawValue=>({rawValue,format:"qr_code",boundingBox:{x:120,y:220,width:100,height:100},cornerPoints:[]})); } };
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !qa.offline });
    const user = { id: id(2), username: 'Scanner QA', email: 'qa@example.test', role: query.has("staff")?"user":"organizer", hasPassword: true, preferredLanguage: query.has("ro")?"ro":"en", createdAt: '2026-01-01T00:00:00Z' };
    const event = { id: id(1), organizerId: user.id, title: 'After Dark', description: 'Isolated scanner regression', category: 'TECHNO', city: 'Bucuresti', locationName: 'QA Club', startTime: '2020-01-01T20:00:00Z', endTime: '2035-10-11T04:00:00Z', status: 'published', latitude: 44.43, longitude: 26.1, ticketTypes: [{id:id(70),name:"General"},{id:id(71),name:"VIP"}], lineup: [], canManage: !query.has("staff") };
    localStorage.setItem("spottr-native.session.v1",JSON.stringify({token:"local-test-only",user}));
    const soon={...event,id:id(5),title:"Sunrise",startTime:new Date(Date.now()+7200000).toISOString(),
      accessStartsAt:new Date(Date.now()+3600000).toISOString()};
    if (query.has("quick"))localStorage.removeItem("spottr-native.session.v1");
    const seen=new Set(), attempts=new Set();
    qa.events=[event,soon];
    window.fetch = async (url, options = {}) => {
      const parsed = new URL(String(url), location.origin);
      if (!parsed.pathname.includes('/api/v1/')) { if (parsed.origin === location.origin) return original(url, options); throw Error('Unexpected external fetch'); }
      const route = parsed.pathname.split('/api/v1')[1], method = options.method || 'GET', body = options.body ? JSON.parse(options.body) : undefined;
      qa.requests.push({ route, method, body });
      if (qa.offline) throw new TypeError('Network request failed');
      const reply = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
      if (route === '/diagnostics/errors' && method === 'POST') {
        qa.reports.push({ ...body, auth: new Headers(options.headers).get('Authorization') });
        return new Response(null, { status: 204 });
      }
      if (route === "/wardrobe/events") return reply([]);
      if (route === "/wardrobe/mine") return reply({deposits:[],staffAccess:query.has("staff")});
      if (route.endsWith("/presence")) return reply({});
      if (route === "/ticket-validation/quick-access/session") return reply({
        sessionToken:"test-session-only-"+body.token,label:"Side door",eventTitle:event.title,locationName:event.locationName,
        expiresAt:query.has("expired")?"2000-01-01T04:00:00Z":event.endTime,
        accessStartsAt:event.startTime,accessEndsAt:event.endTime,
      });
      if (route.startsWith("/ticket-validation/quick-access/validate")) {
        if(qa.revoked)return reply({code:"SCANNER_EXPIRED"},403);
        if(new Headers(options.headers).get("Authorization")!=="Bearer test-session-only-"+"a".repeat(64))return reply({},401);
        return reply({status:"valid",ticketId:id(100),ticketType:"VIP",eventTitle:event.title,validatedAt:new Date().toISOString()});
      }
      if (route === '/auth/login') return reply({ token: 'scanner-qa-only' });
      if (route === '/users/me') return reply(user);
      if (route === '/events' || route === '/dashboard/events' || route === '/dashboard/ticket-validation/events') return reply(qa.events);
      if (route.startsWith('/dashboard/organizer/profile/') || route === '/dashboard/stripe/status') return reply({ userId: user.id, companyName: 'QA Club SRL', cui: '123456', fiscalAddress: 'QA Address', isVerified: true, verificationStatus: 'approved' });
      if (route.endsWith("/tickets/stream")) return reply({},503);
      if (route.endsWith("/operations")) return reply({eventId:event.id,asOf:new Date().toISOString(),totalTicketsSold:304,
        totalRevenueBani:3040000,scans:{totalTickets:324,totalScanned:184,minutes:[2,1,4,2,3,1,2,5,3,2,1,4,6,3,3],duplicates:0,refusals:0,staff:1,
        byType:[{ticketTypeId:id(70),sold:260,validated:150},{ticketTypeId:id(71),sold:44,validated:24}],invitations:{issued:20,used:10}},
        cloakroom:{capacity:100,occupied:16,reserved:0,storedItems:2,zones:1,staff:0},social:{attributedTickets:1,shares:3,groups:2,confirmations:2,attributedRevenueBani:5000}});
      if (route.endsWith("/scans")) return reply({totalScans:184,scans:[0,1,2].map(n=>({ticketId:id(200+n),ticketType:n?"General":"VIP",validatedAt:new Date(Date.now()-n*30000).toISOString(),scannedBy:{kind:"unknown",name:""}}))});
      if (route.endsWith("/tickets/validate") || route.endsWith("/tickets/validate-code")) {
        if(qa.sample)qa.sample.sent=performance.now();
        const value=body.code||body.validationHash;
        const replayed=attempts.has(body.attemptId);
        attempts.add(body.attemptId);
        const duplicate=seen.has(value)&&!replayed;
        seen.add(value);
        if(qa.timeout){qa.timeout=false;throw new TypeError("Network request failed");}
        if(qa.invalid){qa.invalid=false;return reply({code:"TICKET_WRONG_EVENT"},404);}
        if (!replayed&&!duplicate) qa.count++;
        qa.replies.push(performance.now());
        return reply({status:duplicate?"already_validated":"valid",ticketId:id(100+seen.size),ticketType:qa.sample?"VIP "+seen.size:"VIP",gateLabel:"Gate A",
          eventTitle:event.title,validatedAt:new Date().toISOString(),replayed});
      }
      const fingerprint=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),value=>value.toString(16).padStart(2,"0")).join("");
      if (route.endsWith('/offline-snapshot')) return qa.snapshotFailure ? reply({}, 503) : reply({ ...(parsed.searchParams.has("deviceId") && {formatVersion:3,deviceId:parsed.searchParams.get("deviceId")}), snapshotId: id(80), eventId: event.id, eventTitle: event.title, generatedAt: new Date(Date.now() - 1000).toISOString(), expiresAt: event.endTime, ticketCount: 3, tickets: await Promise.all(['a', 'b', '9'].map(async (char, index) => ({ ticketId: id(90 + index), kind:"ticket",windows:[{startsAt:event.startTime,endsAt:event.endTime}],ticketType: 'General', validationHash: await fingerprint(char.repeat(64)) }))) });
      if (route.endsWith('/offline-sync')) return reply({ results: body.scans.map(scan => ({ clientScanId: scan.clientScanId, status: qa.conflict?'already_validated':'accepted' })) });
      if (route.endsWith('/my-scans')) return reply({ totalScans: 0, scans: [] });
      if (route.endsWith('/tickets/search')) {
        const tickets=[
          {ticketId:id(120),holder:"Alex D.",ticketType:"VIP",kind:"ticket",validatedAt:new Date().toISOString()},
          {ticketId:id(121),holder:"Mara M.",ticketType:"Guest",kind:"invitation"},
          {ticketId:id(122),holder:"Victor S.",ticketType:"General",kind:"ticket"},
        ].filter(row=>(!body?.kind||row.kind===body.kind)&&(!body?.query||row.holder.includes(body.query)));
        return reply({totalTickets:324,totalScanned:qa.count,matchedTickets:tickets.length,tickets,gates:[{id:id(87),name:'Gate A'}]});
      }
      if (route === '/notifications') return reply({ items: [], unreadCount: 0 });
      if (route.endsWith('/social')) return reply({ goingCount: 0, interestedCount: 0 });
      if (/^\/(users\/me\/(saved-events|tickets|orders|hidden-categories)|promotions\/active|friends|feed|profiles\/search)$/.test(route) || route.endsWith('/updates') || route.endsWith('/attendees')) return reply([]);
      qa.unexpected.push({ route, method }); return reply({}, 404);
    };
  }.toString()})();` });
  const el=id=>'[...document.querySelectorAll(\'[data-testid="'+id+'"]\')].find(el=>el.offsetWidth)';
  const wait=id=>until(el(id));
  const open=async path=>{await call('Page.navigate',{url:base+path});};
  const text=value=>until("document.body.innerText.includes("+JSON.stringify(value)+")");
  const frame=el('scanner-camera-frame'), line=el('scanner-scan-line');
  const validations='window.__qa.requests.filter(row=>row.route.includes("/tickets/validate"))';
  const camera=async()=>{
    await until(el("flow-camera-allow")+"||"+frame);
    if(await evaluate("!!"+el("flow-camera-allow")))await click("flow-camera-allow");
    await wait("scanner-camera-frame");
    await until("document.querySelector('video')?.readyState===4");
  };
  const setQR=value=>evaluate("window.__qa.qr="+JSON.stringify(value));
  const size=async(width,height)=>{
    await call('Emulation.setDeviceMetricsOverride',{width,height,mobile:width<1024,deviceScaleFactor:1});
    await delay(350);
  };
  const checkFrame=async()=>{
    const r=await evaluate(`{ const r=${frame}.getBoundingClientRect(); ({x:r.x,y:r.y,w:r.width,h:r.height,width:innerWidth,height:innerHeight}) }`);
    assert.ok(r.w>0 && Math.abs(r.w-r.h)<1 && r.y>=0 && r.y+r.h<=r.height && r.x>=0 && r.x+r.w<=r.width, JSON.stringify(r));
  };
  if (process.env.SCANNER_JOURNAL==="1") {
    const cameraForEvent=async()=>{
      await wait("gate-event-"+id(1)); await click("gate-event-"+id(1));
      await camera(); await delay(500);
    };
    const mode=async offline=>{
      await evaluate("window.__qa.offline="+offline+";window.dispatchEvent(new Event('"+(offline?"offline":"online")+"'))");
      await until(el("flow-camera-connection")+'.textContent.includes("'+(offline?"Offline":"Online")+'")');
    };
    await open("/studio/scanner");
    await wait("gate-offline-"+id(1));
    await click("gate-offline-"+id(1));
    await wait("flow-prepare"); await delay(400);
    await click("flow-prepare"); await wait("flow-prepare-confirm"); await delay(620);
    await evaluate("window.__qa.snapshotFailure=false");
    await click("flow-prepare-confirm");
    await wait("scanner-prepared"); await delay(750);
    await capture("scanner-prepared");
    await click("flow-back");
    await cameraForEvent();
    await mode(true);
    assert.equal(await evaluate("!!"+el("flow-camera-find")),false);
    await setQR("9".repeat(64)); await text("Accepted offline");
    await wait("scanner-gate-pending"); await capture("scanner-provisional");
    await setQR(""); await click("flow-camera-next");
    await setQR("8".repeat(64)); await text("Missing from the saved list");
    assert.equal(await evaluate(validations+".length"),0);
    await setQR(""); await click("flow-camera-next");
    await evaluate("window.__qa.conflict=true"); await mode(false);
    await text("1 conflict"); await capture("scanner-conflict");
    const sync=await evaluate("window.__qa.requests.filter(row=>row.route.endsWith('/offline-sync')).map(row=>row.body.scans.length)");
    assert.deepEqual(sync,[1]);
    await click("scanner-gate-pending");
    await wait("flow-prepare");await delay(450); await click("flow-prepare"); await text("Already scanned");
    await capture("scanner-conflict-review");
    console.log("PASS V3 device binding, successful preparation, offline provisional, unknown ticket and conflict on reconnect");
    for(const unavailable of ["noLock","noStore"]){
      await open("/studio/scanner?"+unavailable);
      await cameraForEvent(); await text("Online only"); await setQR("7".repeat(64));
      await text("Access granted");
      assert.equal(await evaluate(validations+".length"),1);
      await mode(true);
      await text("Reconnect to check tickets");
      await setQR("a".repeat(64)); await delay(1250);
      assert.equal(await evaluate(validations+".length"),1);
      assert.equal(await evaluate("document.body.innerText.includes('Accepted offline')"),false);
      await capture("scanner-"+unavailable);
    }
    await open("/studio/scanner?resume");
    await cameraForEvent(); await text("Online only");
    await mode(true); await text("Reconnect to check tickets");
    assert.deepEqual(errors,[]);
    console.log("PASS online admission with no lock or storage, no local admission after reconnect or restart before a fresh list");
    return;
  }
  if (process.env.SCANNER_MEASURE==="1") {
    await open("/studio/scanner");
    await wait("gate-event-"+id(1));
    await click("gate-event-"+id(1));
    await camera(); await delay(700);
    // Each batch stays within the browser harness's CDP timeout. Timing
    // starts in page context, excluding the command transport.
    const measure=async function(batch) {
      const qa=window.__qa, now=()=>performance.now();
      const untilFrame=async condition=>{
        const start=now();
        while(!condition()) {
          if(now()-start>4500) throw Error("No matching state within 4.5s, replies="+qa.replies.length);
          await new Promise(resolve=>requestAnimationFrame(resolve));
        }
      };
      const ready=()=>document.querySelector('[data-testid="scanner-scan-line"]');
      const rows=[];
      for(let i=0;i<5;i++){
        const n=batch*5+i+1;
        await untilFrame(ready);
        qa.sample={};
        const shown=now();
        qa.qr=n.toString(16).padStart(64,"0");
        await untilFrame(()=>document.querySelector('[data-testid="scanner-result"]')?.textContent.includes("VIP "+n+" ·"));
        const rendered=now();
        qa.qr="";
        await untilFrame(ready);
        const armed=now(), reply=qa.replies.at(-1);
        rows.push({presentationToDecoder:qa.sample.detected-shown,decoderToPost:qa.sample.sent-qa.sample.detected,
          mockPostToReply:reply-qa.sample.sent,replyToVisibleDOM:rendered-reply,replyToReady:armed-reply,cycle:armed-shown});
      }
      return rows;
    };
    const start=await evaluate("({time:performance.now(),requests:window.__qa.requests.length,heap:performance.memory?.usedJSHeapSize,agent:navigator.userAgent})");
    const rows=[];
    for(let i=0;i<20;i++) rows.push(...await evaluate("("+measure.toString()+")("+i+")"));
    const end=await evaluate("({time:performance.now(),requests:window.__qa.requests.length,heap:performance.memory?.usedJSHeapSize,sounds:window.__qa.sounds.length})");
    assert.equal(end.sounds,100);
    assert.equal(await evaluate(validations+".length"),100);
    assert.equal(await evaluate("new Set("+validations+".map(row=>row.body.attemptId)).size"),100);
    assert.equal(await evaluate("new Set("+validations+".map(row=>row.body.validationHash)).size"),100);
    const summary={};
    for (const key of Object.keys(rows[0])){
      const values=rows.map(row=>row[key]).sort((a,b)=>a-b);
      assert.ok(values.every(value=>Number.isFinite(value)&&value>=0),key);
      summary[key]={p50:values[49].toFixed(1),p95:values[94].toFixed(1)};
    }
    const duration=end.time-start.time;
    console.log("Expo Web simulated decoder and API, 390x844, elapsed in ms, nearest-rank percentiles",JSON.stringify({
      agent:start.agent,n:rows.length,duration,summary,requestsPerMinute:(end.requests-start.requests)*60000/duration,
      otherAPIRequests:end.requests-start.requests-100,heapBytes:[start.heap,end.heap],errors:errors.length}));
    assert.deepEqual(errors,[]);
    return;
  }
  if (!process.env.SCANNER_STAFF_ONLY) {
  await open('/studio');
  await wait("flow-tab-scan");
  await delay(1200); await click("flow-tab-scan");
  await text("Doors open");
  await text("Coming up");
  await delay(800); await capture("scanner-selector");
  await click("gate-event-"+id(5));
  await camera();
  await wait("gate-test-mode");
  await setQR("SPOTTR:CAMERA:TEST");
  await text("Test QR detected");
  await setQR("a".repeat(64));
  await text("Only the test code works here");
  assert.equal(await evaluate(validations+".length"),0);
  await setQR(""); await delay(700);
  await capture("scanner-test-early");
  await click("flow-camera-back");
  await wait("gate-selector");
  await click("gate-event-"+id(1));
  await camera();
  await evaluate("history.back()");
  await wait("gate-selector");
  await until("window.__qa.tracks.every(track=>track.readyState==='ended')");
  await evaluate("history.forward()");
  await camera();
  console.log("PASS browser Back releases camera, Forward reopens the selected edition");
  await capture("scanner-camera");
  const frames=[];
  const frameTime=async name=>{
    const time=await evaluate("performance.now()");
    frames.push({name,ms:Math.round(time-(frames[0]?.time ?? time)),time});
    await capture("scanner-"+name);
  };
  if(process.env.SCANNER_FRAMES==="1") {
    const samples=[];
    for(let i=0;i<16;i++){
      const y=await evaluate(line+".getBoundingClientRect().top");
      await frameTime("sweep-"+String(i).padStart(2,"0"));
      samples.push([frames.at(-1).ms,Math.round(y)]);
      await delay(165);
    }
    console.log("Sweep [elapsed ms, top px]",JSON.stringify(samples));
  }
  const range=await evaluate(`new Promise(resolve=>{
    let min=1,max=0,start=performance.now();
    function sample(){
      const frame=${frame}.getBoundingClientRect(),line=${line}.getBoundingClientRect();
      const p=(line.top-frame.top)/frame.height;
      min=Math.min(min,p);max=Math.max(max,p);
      if(performance.now()-start>3300) resolve({min,max}); else requestAnimationFrame(sample);
    }
    sample();
  })`);
  assert.ok(range.max-range.min>=.8,JSON.stringify(range));
  console.log("PASS scanner sweep",range);
  await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await delay(500);
  const position=()=>evaluate(line+".getBoundingClientRect().top");
  const fixed=await position();
  await delay(480);
  assert.ok(Math.abs((await position())-fixed)<1,"Static reduced motion");
  await call("Emulation.setEmulatedMedia",{features:[]});
  for(const [w,h] of [[320,568],[360,800],[375,667],[430,932],[768,1024],[1024,768],[1280,720],[1440,900],[1920,1080],[390,844]]){
    await size(w,h); await checkFrame();
    await capture("scanner-camera-"+w);
  }
  await evaluate("window.__qa.video=document.querySelector('video');window.__qa.secondary='b'.repeat(64);window.__qa.qr='a'.repeat(64)");
  await text("Show one ticket");
  assert.equal(await evaluate(validations+".length"),0);
  await evaluate("window.__qa.secondary='';window.__qa.qr=''");
  await click("flow-camera-back");
  await setQR("a".repeat(64));
  await text("Access granted");
  await frameTime("success");
  await delay(10000);
  assert.equal(await evaluate(validations+".length"),1);
  assert.equal(await evaluate("window.__qa.sounds.length"),1);
  await setQR("b".repeat(64));
  await until(validations+".length===2");
  await until("window.__qa.sounds.length===2"); await frameTime("success-next");
  await setQR("a".repeat(64));
  await text("Already used");
  assert.equal(await evaluate("window.__qa.video===document.querySelector('video')"),true);
  await frameTime("duplicate");
  await setQR("c".repeat(64)); await delay(1300);
  assert.equal(await evaluate(validations+".length"),3);
  await evaluate("window.__qa.invalid=true");
  await click("flow-camera-next");
  await text("Ticket for a different event");
  await capture("scanner-wrong-event");
  await setQR("");
  await click("flow-camera-next");
  await wait("flow-manual-code");
  await input("flow-manual-code","123456789012");
  assert.equal(await evaluate(el("flow-manual-code")+".value"),"1234 5678 9012");
  await delay(350); await frameTime("manual");
  await click("flow-hide-keyboard"); await delay(320);
  await frameTime("keyboard-dismissed"); await click("flow-manual-code");
  await evaluate("window.__qa.timeout=true");
  await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});
  await call("Input.dispatchKeyEvent",{type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});
  await wait("flow-camera-reconcile");
  await capture("scanner-uncertain");
  await evaluate("window.__qa.offline=true;window.dispatchEvent(new Event('offline'))");
  await text("Reconnect to verify");
  await delay(350);
  await evaluate("window.__qa.offline=false;window.dispatchEvent(new Event('online'))");
  await until(el("flow-camera-connection")+'.textContent.includes("Online")');
  const sounds=await evaluate("window.__qa.sounds.length");
  await click("flow-camera-reconcile");
  await text("Access granted");
  assert.equal(await evaluate(validations+".at(-1).body.attemptId==="+validations+".at(-2).body.attemptId"),true);
  assert.equal(await evaluate("window.__qa.sounds.length"),sounds);
  await click("flow-camera-next");
  await click("flow-camera-find");
  await wait("flow-roster");
  await text("Mara M."); await delay(300); await frameTime("registry");
  await until("document.activeElement?.dataset.testid==='studio-search'");
  await call("Input.insertText",{text:"Mara"});
  await until("window.__qa.requests.some(row=>row.route.endsWith('/tickets/search') && row.body?.query==='Mara')");
  await click("studio-filters");
  await wait("studio-choice-kind-invitation"); await delay(520); await click("studio-choice-kind-invitation");
  await delay(320); await frameTime("filter");
  await click("studio-apply-filters");
  await until("window.__qa.requests.some(row=>row.route.endsWith('/tickets/search') && row.body?.kind==='invitation' && row.body?.query==='Mara')");
  await wait("studio-remove-kind"); await delay(600); await frameTime("search");
  assert.equal(await evaluate(validations+".length"),6);
  await click("flow-back");
  await camera(); await frameTime("registry-back");
  console.log("DOM actions [ms]",JSON.stringify(frames.filter(row=>!row.name.startsWith("sweep")).map(({name,ms})=>[name,ms])));
  await click("flow-camera-settings");
  await wait("scanner-continuous");
  await delay(800); await capture("scanner-settings");
  await click("scanner-continuous");
  await until("JSON.parse(localStorage.getItem('spottr-native.scanner-feedback.v1'))?.continuous===false");
  await call("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await call("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await delay(600); await setQR("d".repeat(64));
  await wait("flow-camera-next");
  await setQR("e".repeat(64)); await delay(1200);
  assert.equal(await evaluate(validations+".length"),7);
  await setQR(""); await click("flow-camera-next");
  await click("flow-camera-back");
  await until("window.__qa.tracks.every(t=>t.readyState==='ended')");
  await wait("gate-selector");
  console.log("PASS camera, held and duplicate QR, simultaneous codes, manual Enter, uncertain replay, lookup, step mode and media cleanup");
  await click("gate-offline-"+id(1));
  await wait("flow-prepare");
  assert.equal(await evaluate("window.__qa.requests.some(r=>r.route.endsWith('/offline-snapshot'))"),false);
  await capture("scanner-offline");
  await click("flow-prepare"); await wait("flow-prepare-confirm"); await delay(700);
  await capture("scanner-offline-warning");
  assert.equal(await evaluate("window.__qa.requests.some(r=>r.route.endsWith('/offline-snapshot'))"),false);
  await open('/studio/scanner?ro');
  await text("Acces deschis");
  await capture("scanner-selector-ro");
  }
  await open('/ticket-validation?staff');
  await wait("flow-shift-scanner-"+id(1)); await delay(550);
  await capture("scanner-staff-selector");
  await click("flow-shift-scanner-"+id(1)); await camera();
  assert.equal(await evaluate("window.__qa.requests.some(r=>r.route.endsWith('/quick-access')||r.route.endsWith('/staff'))"),false);
  await setQR("a".repeat(64)); await text("Access granted");
  await open('/scan?quick#token='+'a'.repeat(64)); await text("Side door"); await camera();
  await delay(500); await capture("scanner-temporary");
  assert.equal(await evaluate('location.href.includes("token=")'),false);
  assert.equal(await evaluate('window.__qa.requests.filter(r=>r.route.endsWith("/quick-access/session")).length'),1);
  assert.equal(await evaluate('!!document.querySelector("[data-testid=flow-camera-find],[data-testid=flow-camera-count]")'),false);
  await evaluate("window.__qa.offline=true;window.dispatchEvent(new Event('offline'))");
  await text("Reconnect to check tickets"); await setQR("a".repeat(64)); await delay(1500);
  assert.equal(await evaluate('window.__qa.requests.some(r=>r.route.includes("/quick-access/validate"))'),false);
  await setQR(""); await evaluate("window.__qa.offline=false;window.dispatchEvent(new Event('online'))");
  await text("Online only"); await input("flow-manual-code","123456789012"); await delay(250); await click("flow-verify");
  await text("Access granted");
  assert.equal(await evaluate('window.__qa.requests.some(r=>r.route.endsWith("/quick-access/validate-code")&&r.body.code==="123456789012"&&r.body.attemptId)'),true);
  await click("flow-camera-next"); await evaluate('window.__qa.revoked=true'); await setQR("b".repeat(64));
  await text("Scanner access unavailable");
  await until("window.__qa.tracks.every(t=>t.readyState==='ended')");
  assert.equal(await evaluate('JSON.stringify(localStorage).includes("test-session-only")'),false);
  await open('/scan?quick&expired&token='+'a'.repeat(64));
  await until("window.__qa.requests.some(r=>r.route.endsWith('/quick-access/session'))");
  await text("Scanner access unavailable");
  assert.equal(await evaluate('!!document.querySelector("video")'),false);
  console.log("PASS assigned and temporary access, scrubbed single exchange, online-only manual code, expiry and revocation");
  assert.deepEqual(errors,[]);
}, {fakeCamera:true}).catch(error=>{console.error(error);process.exitCode=1;});

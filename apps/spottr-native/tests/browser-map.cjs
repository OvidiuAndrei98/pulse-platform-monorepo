const assert = require('node:assert/strict');
const { withBrowser } = require('./browser-harness.cjs');

withBrowser(async ({ base, call, evaluate, until, click, delay, capture, errors, onCDPEvent }) => {
  const next=!!process.env.MAP_TEST_URL,origin=process.env.MAP_TEST_URL||base;
  const desktopQA = process.env.MAP_DESKTOP_QA === '1';
  const groundQA = desktopQA || process.env.MAP_GROUND_QA === '1';
  if (desktopQA) await call('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  const hasScaledContent = process.env.MAP_BASELINE !== '1';
  const coverQA = process.env.MAP_COVER_QA === '1';
  assert.ok(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
  if (coverQA) {
    await call('Emulation.setDeviceMetricsOverride', { width: 740, height: 900, deviceScaleFactor: 1, mobile: true });
    onCDPEvent(({ method, params }) => {
      if (method !== 'Fetch.requestPaused') return;
      const wide = params.request.url.endsWith('/qa-map-cover-wide.svg');
      const width = wide ? 640 : 240, height = wide ? 240 : 640;
      const body = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${wide ? '#008895' : '#9a416a'}"/><circle cx="50%" cy="50%" r="85" fill="#d7e3db"/></svg>`;
      void call('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 200,
        responseHeaders: [{name:'Content-Type', value:'image/svg+xml'}], body: Buffer.from(body).toString('base64') });
    });
    await call('Fetch.enable', {patterns:[{urlPattern:'*/qa-map-cover-*.svg'}]});
  }
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'prefers-reduced-transparency',value:'no-preference'}]});
  if (process.env.MAP_RENDERING_QA === '1' || process.env.MAP_SHADOW_IPHONE === '1') await call('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1' });
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${function mock(isNext, coverQA, localQA, pageQA, groundQA) {
    const original = window.fetch.bind(window), qa = window.__qa = { requests: [], positions: 0, denyLocation: false };
    qa.windowErrors = [];
    // ResizeObserver's ErrorEvent has no exception object, so CDP's usual
    // exception/console listeners alone do not catch a runaway layout loop.
    window.addEventListener('error', event => qa.windowErrors.push(event.message));
    const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    localStorage.removeItem('spottr-native.session.v1');
    localStorage.removeItem('pulse_token');localStorage.setItem('i18nextLng','en');
    const position = { coords: { latitude: groundQA ? 44.4256454 : 44.4323, longitude: groundQA ? 26.1036792 : 26.1063, accuracy: 5, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(success, failure) { qa.positions++; qa.denyLocation ? failure({ code: 1, message: 'Denied' }) : success(position); }, watchPosition(success) { success(position); return 1; }, clearWatch() {} } });
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: qa.denyLocation ? 'denied' : 'granted', addEventListener() {}, removeEventListener() {} }) } });
    const cover = n => (isNext ? '' : location.origin) + (coverQA ? (n === 1 ? '/qa-map-cover-wide.svg' : '/qa-map-cover-tall.svg') : '/party-event.webp');
    const event = n => ({ id: id(n), organizerId:id(3), title: 'Map event ' + n, category: 'TECHNO', locationName: 'QA Club', city: 'Bucuresti', description: 'Map event test description', latitude: 44.4323, longitude: n===3?26.1663:26.1063+(n-1)*.0015, startTime: '2020-01-01T20:00:00Z', endTime: '2035-10-11T04:00:00Z', bannerUrl: n !== 2 || coverQA ? cover(n) : undefined, ticketTypes: [], lineup: [] });
    const localEvent = n => ({
      ...event(n), googlePlaceId:['A','A','B','C','D','E'][n-1],
      locationName:'Club '+['A','A','B','C','D','E'][n-1],
      category: n===4 || n===6 ? 'HOUSE' : 'TECHNO',
      ticketTypes: [{ id:id(100+n), name:'Entry for event '+n, priceRon:40+n*7, capacity:100, ticketsSold:0, startSales:'2020-01-01T00:00:00Z', endSales:'2035-10-11T04:00:00Z' }],
      longitude:[26.1063,26.1063,26.10687,26.10574,26.10574,26.10574][n-1],
      latitude:[44.4323,44.4323,44.4323,44.4323,44.4323,44.4323][n-1],
      startTime: n===2?'2019-01-01T20:00:00Z':'2035-09-11T04:00:00Z',
    });
    const ground = [1,2].map(n => ({
      ...localEvent(n), latitude:position.coords.latitude, longitude:position.coords.longitude,
      title:n===1?'POOL PARTY':'AFTER DARK',
      id:n===1?'88f279ab-23e5-495c-add2-21af2b59cac1':'aafb7098-db23-43ac-b91e-2ec6772179e9',
    }));
    window.fetch = async (url, options = {}) => {
      const parsed = new URL(String(url), location.origin);
      if (!parsed.pathname.includes('/api/v1/')) { if (parsed.origin === location.origin || parsed.hostname === 'tiles.openfreemap.org') return original(url, options); throw new Error('Unexpected external fetch'); }
      const route = parsed.pathname.split('/api/v1')[1]; qa.requests.push(route);
      const reply = value => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
      if (route === '/events') {
        if (groundQA) return reply(ground);
        if(pageQA){
          const n=Number(parsed.searchParams.get('page')||1);
          const paged=i=>({...event(i),googlePlaceId:i===22?'place-b':'place-a',locationName:i===22?'Second club':'Paged club',
            longitude:i===22?26.18:26.1063,latitude:44.4323,startTime:i===21?'2015-01-01T20:00:00Z':'2020-01-01T20:00:00Z'});
          if(n===2){
            qa.pageTwoRequested=true;
            if(!qa.pagesReleased)await new Promise(resolve=>(qa.pendingPages??=[]).push(resolve));
            return reply([20,21,22].map(paged));
          }
          return reply(n===1?Array.from({length:20},(_,i)=>paged(i+1)):[]);
        }
        if(localQA) {
          const categories=(parsed.searchParams.get('category') || '').toUpperCase().split(',').filter(Boolean);
          return reply([1,2,3,4,5,6].map(localEvent).filter(row=>!categories.length || categories.includes(row.category)));
        }
        const results = new URLSearchParams(location.search).get('qaResults');
        return reply(Array.from({ length: results === null ? 3 : Number(results) }, (_, index) => event(index + 1)));
      }
      if (route.startsWith('/profiles/')) return reply({id:id(3),username:'QA organizer',companyName:'QA Events',followersCount:0});
      if (route.endsWith('/social')) return reply({
        goingCount: 0, interestedCount: 0, ticketHolderCount: 0, ticketsSoldCount: 0,
        manualGoingCount: 0, currentUserStatus: 'none', friends: [],
      });
      if (route.endsWith('/updates') || route === '/promotions/active' || route.endsWith('/attendees')) return reply([]);
      if (route.startsWith('/events/')) return reply(groundQA ? ground.find(item=>route.endsWith(item.id)) : (localQA ? localEvent : event)(Number(route.slice(-1))));
      return reply([]);
    };
  }.toString()})(${next},${coverQA},${process.env.MAP_LOCAL_QA==='1'},${process.env.MAP_PAGE_QA==='1'},${groundQA});` });
  await call('Page.navigate', { url: origin + '/events' + (next?'?view=map':'') });
  if(!next){await until(`document.querySelector('[data-testid="events-map-toggle"]')`);await evaluate(`document.querySelector('[data-testid="events-map-toggle"]').click()`);}
  if (groundQA) {
    const id = n => n===1?'88f279ab-23e5-495c-add2-21af2b59cac1':'aafb7098-db23-43ac-b91e-2ec6772179e9';
    const pin = n => `document.querySelector('[data-testid="map-pin-${id(n)}"]')`;
    await until("document.querySelector('.spottr-map-location') && !!document.querySelector('.maplibregl-ctrl-attrib-inner a')");
    await click('map-cluster-2');
    await until(`${pin(1)} && ${pin(2)}`);
    const zoom = await evaluate("Number(document.querySelector('[data-testid=event-map]').dataset.zoom)");
    for (const n of [2,1]) {
      await until(`(() => {const e=${pin(n)}, r=e?.getBoundingClientRect();return r &&
        e.contains(document.elementFromPoint(r.left+r.width/2, r.top+r.height/2));})()`);
      await click('map-pin-' + id(n));
      await until(`document.querySelector('[data-testid="map-event-card-${id(n)}"]')?.tabIndex===0 &&
        ${pin(n)}?.getAttribute('aria-pressed')==='true'`);
      assert.equal(await evaluate(`${pin(n)}.dataset.live`), n === 2 ? 'true' : 'false');
      assert.match(await evaluate(`document.querySelector('[data-testid="map-event-card-${id(n)}"]').getAttribute('aria-label')`), n===2?/AFTER DARK/:/POOL PARTY/);
    }
    const tipPositions = `[1,2].map(n=>{
      const el=n===1?${pin(1)}:${pin(2)};
      const p=new DOMPoint(16,32.5).matrixTransform(el.querySelector('.spottr-ios-pin-body').getScreenCTM());
      return [p.x,p.y];
    })`;
    const before = await evaluate(tipPositions);
    await evaluate(`document.querySelector('[data-testid="map-event-card-${id(1)}"]')
      .dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}))`);
    await until(`${pin(2)}?.dataset.selected==='true' && document.querySelector('[data-testid="map-event-card-${id(2)}"]')?.tabIndex===0`);
    const after = await evaluate(tipPositions);
    assert.ok(after.every(([x,y],i)=>Math.hypot(x-before[i][0],y-before[i][1])<.2), 'Changing the card leaves both pin tips at their ground positions');
    assert.equal(await evaluate("document.querySelectorAll('.spottr-map-connectors').length"),0);
    await capture((next ? 'next' : 'expo-web') + '-map-v6-' + (desktopQA ? 'desktop' : 'mobile'));
    assert.deepEqual(errors, []);
    await call('Page.navigate', {url:'about:blank'});
    await until("location.href === 'about:blank' && document.readyState === 'complete'");
    console.log('PASS '+ (next?'Next':'Expo Web') + (desktopQA?' desktop':' mobile') +
      ': geographic cluster opens near zoom '+zoom+', both real pins open their own card and retain LIVE/selection');
    return;
  }
  if(process.env.MAP_PAGE_QA==='1'){
    const byId=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
    await until('window.__qa.pageTwoRequested');
    assert.equal(await evaluate('!!document.querySelector("[data-testid=map-carousel-toggle],.spottr-map-pin,.spottr-map-cluster")'),false,'No partial map before the last page arrives');
    await evaluate('window.__qa.pagesReleased=true;window.__qa.pendingPages.splice(0).forEach(release=>release())');
    const density='document.querySelector(\'[data-testid="map-cluster-21"]\')';
    const firstPin=`document.querySelector('[data-testid="map-pin-${byId(1)}"]')`;
    await until(`${density} || ${firstPin}`);
    assert.equal(await evaluate("document.querySelector('.spottr-ios-pin-stack-back')"), null);
    assert.equal(await evaluate("!!document.querySelector('.spottr-map-venue-count')"), false);
    const toggle='document.querySelector("[data-testid=map-carousel-toggle]")';
    assert.match(await evaluate(toggle+'.textContent'),/22 events/);
    if (await evaluate(`Boolean(${density})`)) await click('map-cluster-21');
    else await click('map-pin-'+byId(1));
    const selected=n=>`document.querySelector('[data-testid="map-event-card-${byId(n)}"]')?.tabIndex===0`;
    if (await evaluate(`Boolean(${firstPin})`)) await until(selected(1));
    const card21='map-event-card-'+byId(21);
    await until(`document.querySelector('[data-testid="${card21}"]')`);
    await evaluate(`document.querySelector('[data-testid="map-event-card-${byId(1)}"]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}))`);
    await until(selected(21));
    await evaluate(`document.querySelector('[data-testid="map-pin-${byId(22)}"]').click()`);
    await until(selected(22));
    assert.deepEqual(errors,[]);
    await call('Page.close');
    console.log('PASS '+(next?'Next':'Expo Web')+' 20 rows + delayed page [20,21,22], no partial count, 22 unique events, 21 at venue, and both last-page events selectable');
    return;
  }
  const localQA=process.env.MAP_LOCAL_QA==='1';
  const initialPin='[data-testid="map-pin-00000000-0000-4000-8000-000000000001"]';
  await until(`document.querySelector('[data-testid="event-map"] .spottr-map-cluster') ${localQA ? "||document.querySelector('"+initialPin+"')" : ''}`);
  if(!next){assert.equal(await evaluate(`Math.round(document.querySelector('[data-testid="event-map"]').getBoundingClientRect().top)`),0);assert.ok(await evaluate(`document.querySelector('[data-testid="event-map"]').getBoundingClientRect().height>=innerHeight-1`));}
  if(!localQA)assert.equal(await evaluate(`document.querySelector('.spottr-map-cluster-count').textContent`), '2');
  if(process.env.MAP_DESIGN_ONLY==='1'){
    await until(`document.querySelector('[data-testid="map-card-live"]')`);
    assert.ok(await evaluate(`document.querySelector('[data-testid="map-card-live"]').textContent.includes('\u00b7')`));
    assert.equal(await evaluate(`document.querySelector('.spottr-map-cluster .spottr-map-live-badge').textContent`),'2 LIVE');
    await capture((next?'next-':'')+'map-live-current');
    assert.deepEqual(errors,[]);
    console.log('PASS '+(next?'Next':'Expo Web')+' live marker design, counts and carousel time label');
    return;
  }
  assert.equal(await evaluate(`document.querySelector('.maplibregl-canvas').getBoundingClientRect().width>0`),true,'MapLibre WebGL canvas is present');
  await until(`document.querySelector('.maplibregl-ctrl-attrib').textContent.includes('OpenFreeMap')&&document.querySelector('.maplibregl-ctrl-attrib').textContent.includes('OpenMapTiles')&&document.querySelector('.maplibregl-ctrl-attrib').textContent.includes('OpenStreetMap')`);
  assert.equal(await evaluate(`document.querySelector('.maplibregl-ctrl-attrib').textContent.includes('Â')`),false);
  if(localQA)await evaluate(`window.mapFrames={};window.mapFramesSince=phase=>{
    const values=mapFrames[phase]=[], start=performance.now();let previous;
    function frame(t){if(previous!==undefined && previous<t)values.push(t-previous);previous=t;if(t-start<700)requestAnimationFrame(frame);}
    requestAnimationFrame(frame);
  };`);
  const initialCluster = localQA ? '[data-testid="map-cluster-6"]' : '.spottr-map-cluster';
  await until(`document.querySelector('[data-testid="map-event-card-00000000-0000-4000-8000-000000000001"]')?.getBoundingClientRect().height>155 && document.querySelector('.spottr-map-location')`);
  if(localQA)await evaluate("mapFramesSince('cluster')");
  if (!localQA || await evaluate(`!!document.querySelector('${initialCluster}') && !document.querySelector('${initialPin}')`)) {
    await evaluate(`document.querySelector('${initialCluster}').focus()`);
    await until(`document.activeElement===document.querySelector('${initialCluster}')`);
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  }
  if (!localQA) await until(`document.querySelectorAll('.spottr-map-pin').length>=1`);
  const first='map-event-card-00000000-0000-4000-8000-000000000001',second='map-event-card-00000000-0000-4000-8000-000000000002';
  await until(`document.querySelector('[data-testid="map-events-carousel"]')`);
  const third = 'map-event-card-00000000-0000-4000-8000-000000000003';
  const selector = id => `document.querySelector('[data-testid="${id}"]')`;
  const height = id => `${selector(id)}?.getBoundingClientRect().height`;
  const toggle = selector('map-carousel-toggle');
  const dialog = next ? `document.querySelector('[role="dialog"]')` : selector('event-sheet');
  const attribution = `document.querySelector('.maplibregl-ctrl-attrib')`;
  const centred = id => `(() => {
    const card = ${selector(id)}?.getBoundingClientRect();
    const tray = ${selector('map-events-tray')}?.getBoundingClientRect();
    return card && tray && Math.abs(card.left + card.width/2 - (tray.left + tray.width/2)) < 1;
  })()`;
  const pin = n => selector('map-pin-00000000-0000-4000-8000-' + String(n).padStart(12, '0'));
  const closeDetails = async () => {
    if (next) {
      await call('Input.dispatchKeyEvent', {type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27});
      await call('Input.dispatchKeyEvent', {type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27});
    } else await click('sheet-handle');
    await until(`!${dialog}`);
  };
  const drag = async (id, dx, dy, {steps=10, interval=18, hold=0, mid, onStep, cancel=false}={}) => {
    const point = await evaluate(`(() => {
      const r=${selector(id)}.getBoundingClientRect(), left=Math.max(0,r.left), right=Math.min(innerWidth,r.right);
      return {x:left+(right-left)*${dx>0?.18:dx<0?.82:.5},y:r.top+r.height*.46};
    })()`);
    await call('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{...point,id:1}]});
    for (let step=1;step<=steps;step++) {
      await call('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:point.x+dx*step/steps,y:point.y+dy*step/steps,id:1}]});
      if (interval) await delay(interval);
      if (onStep) await onStep(step);
    }
    if (mid) await mid();
    if (hold) await delay(hold);
    await call('Input.dispatchTouchEvent', {type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
  };
  const waitOpen = async id => { await until(`${toggle}?.getAttribute('aria-expanded')==='true' && Math.abs(${height(id)} - 160) < .15 && ${centred(id)}`); };
  const material = selector('map-carousel-material');
  const waitClosed = async id => { await until(`${toggle}?.getAttribute('aria-expanded')==='false' && ${height(id)} <= (${material} ? 44.75 : 49)`); };
  const collapseFromKeyboard = `document.querySelector('[data-testid^="map-event-card-"][tabindex="0"]')?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`;
  const pressToggle = async () => {
    if (await evaluate(`${toggle}.getAttribute('aria-expanded') === 'true'`)) await evaluate(collapseFromKeyboard);
    else await click('map-carousel-toggle');
  };
  const stateGeometry = async id => {
    const g = await evaluate(`(() => {
      const c=${selector(id)}.getBoundingClientRect(), tray=${selector('map-events-tray')}.getBoundingClientRect();
      const nav=(document.querySelector('[data-bottom-nav-glass]') || ${selector('tab-bar')})?.getBoundingClientRect();
      const a=${attribution}.getBoundingClientRect();
      return {width:c.width,height:c.height,bottom:c.bottom,viewport:tray.width,inset:c.left-tray.left,navGap:nav?.top-c.bottom,creditGap:c.top-a.bottom};
    })()`);
    assert.ok(Math.abs(g.width-(g.viewport-60))<1 && Math.abs(g.inset-30)<1 && Math.abs(g.height-160)<1, JSON.stringify(g));
    assert.ok(g.creditGap>=4 && Math.abs(g.navGap-12)<2, JSON.stringify(g));
    return g;
  };
  await waitOpen(first);
  if (localQA) {
    await require('./browser-map-local-flow.cjs')({next, call, evaluate, until, click, capture, delay, errors, drag, selector, pin,
      first, second, third, toggle, closeDetails, dialog, pressToggle, collapseFromKeyboard, waitOpen, waitClosed});
    return;
  }
  if (process.env.MAP_SHADOW_QA === '1') {
    await require('./map-shadow-transition.cjs')({ next, call, evaluate, until, capture, delay,
      first, second, selector, drag, pressToggle, waitOpen, waitClosed, stateGeometry, errors, toggle, collapseFromKeyboard });
    return;
  }
  if (process.env.MAP_RENDERING_QA === '1') {
    await require('./map-card-rendering.cjs')({ next, call, evaluate, until, capture, delay,
      first, second, selector, drag, pressToggle, waitOpen, waitClosed, stateGeometry, errors });
    return;
  }
  if (coverQA) {
    await require('./map-cover-frames.cjs')({ next, call, evaluate, until, capture, delay,
      first, second, selector, height, toggle, drag, collapseFromKeyboard, pressToggle, waitOpen, waitClosed });
    return;
  }
  const original = await stateGeometry(first);
  await capture((next?'next-':'')+'map-mobile-carousel');
  assert.equal(await evaluate(`getComputedStyle(${selector(first)}.parentElement).clipPath`),'none','Standard browser uses rounded corners');
  assert.equal(await evaluate(`${toggle}.getAttribute('aria-hidden')`), 'true');
  assert.equal(await evaluate(`(() => {
    const r = ${selector(first)}.getBoundingClientRect();
    return document.elementFromPoint(r.right - 27, r.top + 26)?.closest('[data-testid]')?.dataset.testid;
  })()`), first, 'The previous close-button area belongs to the event card');
  await drag(first,0,68); await waitClosed(first);
  assert.match(await evaluate(`${toggle}.textContent`),/3 events/);
  assert.equal(await evaluate(`${selector(first)}.tabIndex`),-1);
  assert.ok(await evaluate(`(() => {const r=(${selector('map-events-stage')}||${selector('map-events-tray')}).getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+20)?.classList.contains('maplibregl-canvas')})()`),'Collapsed cards leave the map interactive');
  await capture((next?'next-':'')+'map-collapsed-tray');
  await pressToggle(); await waitOpen(first);
  const peekPoint = (id, side) => evaluate(`(() => {
    const r=${selector(id)}.getBoundingClientRect();
    return {x:${side === 'right' ? 'r.left+8' : 'r.right-8'},y:r.top+80};
  })()`);
  const tapPoint = async point => {
    await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
  };
  const rightPeek = await peekPoint(second, 'right');
  assert.ok(Math.abs(original.viewport-rightPeek.x+8-20)<1, JSON.stringify(rightPeek));
  await tapPoint(rightPeek);
  await until(`${centred(second)} || ${dialog}`);
  assert.equal(await evaluate(`Boolean(${dialog})`),false,'The right peek selects its card instead of opening details');
  await waitOpen(second);
  await until(`${pin(2)}?.getAttribute('aria-pressed')==='true'`);
  await click(second);
  await until(`${dialog}?.textContent.includes('Map event 2')`);
  await delay(650);
  await closeDetails();
  await waitOpen(second);
  await tapPoint(await peekPoint(first, 'left'));
  await until(`${centred(first)} || ${dialog}`);
  assert.equal(await evaluate(`Boolean(${dialog})`),false,'The left peek selects its card instead of opening details');
  await waitOpen(first);
  await until(`${pin(1)}?.getAttribute('aria-pressed')==='true'`);
  await delay(350);
  await call('Emulation.setTouchEmulationEnabled', {enabled:true});
  const panSamples = [];
  const samplePan = async () => panSamples.push(await evaluate(`[...${selector('map-events-carousel')}.querySelectorAll('[data-testid^="map-event-card"]')].map(e=>[e.getAttribute('data-testid').slice(-1),Math.round(e.getBoundingClientRect().left), Math.round(e.getBoundingClientRect().height)])`));
  await drag(first,-210,20,{mid:samplePan});
  try { await waitOpen(second); } catch (error) { await samplePan(); console.log(panSamples); throw error; }
  await until(`${pin(2)}?.getAttribute('aria-pressed')==='true'`);
  await stateGeometry(second);
  await drag(second,-210,0,{mid:samplePan});
  try { await waitOpen(third); } catch (error) { await samplePan(); console.log(panSamples); throw error; }
  await until(`${pin(3)}?.getAttribute('aria-pressed')==='true'`);
  await stateGeometry(third);
  const content = id => selector(id.replace('map-event-card-', 'map-card-content-'));
  assert.equal(await evaluate(`Boolean(${content(third)})`), hasScaledContent);
  const sampleScale = id => evaluate(`(() => {
    const surface = ${selector(id)}.getBoundingClientRect();
    const group = ${content(id)};
    const bounds = group.getBoundingClientRect();
    const title = [...group.querySelectorAll('strong, div')].find(node => node.textContent === 'Map event ' + '${id.slice(-1)}');
    return { width: bounds.width, height: bounds.height, baseWidth: group.offsetWidth, baseHeight: group.offsetHeight,
      bottom: bounds.bottom, surfaceWidth: surface.width, surfaceHeight: surface.height, surfaceBottom: surface.bottom,
      titleHeight: title?.getBoundingClientRect().height, titleLayout: title?.offsetHeight,
      opacity: Number(getComputedStyle(group).opacity) };
  })()`);
  const expanded = hasScaledContent ? await sampleScale(third) : null;
  const pillHeight = hasScaledContent ? 44 : 48;
  const prefix = next ? 'next-' : '';
  await capture(prefix + 'map-scale-open');
  await drag(third, 0, original.height - pillHeight, {
    steps: 12, interval: 45,
    onStep: async step => {
      if (![3, 6, 9].includes(step)) return;
      await delay(110);
      const progress = 1 - step / 12;
      if (hasScaledContent) {
        const frame = await sampleScale(third);
        const neighbor = await sampleScale(second);
        assert.ok(frame.width < expanded.width && Math.abs(frame.width - frame.surfaceWidth) < 1, JSON.stringify(frame));
        assert.ok(Math.abs(frame.surfaceHeight - (pillHeight + (original.height - pillHeight) * progress)) < 1.5, JSON.stringify(frame));
        assert.ok(Math.abs(frame.height / expanded.height - frame.width / expanded.width) < .01, JSON.stringify(frame));
        assert.ok(Math.abs(frame.bottom - expanded.bottom) < 1 && Math.abs(frame.surfaceBottom - expanded.bottom) < 1, JSON.stringify(frame));
        assert.equal(frame.baseWidth, expanded.baseWidth);
        assert.equal(frame.baseHeight, expanded.baseHeight);
        assert.equal(frame.titleLayout, expanded.titleLayout);
        assert.ok(Math.abs(frame.titleHeight / expanded.titleHeight - frame.width / expanded.width) < .015, JSON.stringify(frame));
        assert.ok(Math.abs(neighbor.width / expanded.width - frame.width / expanded.width) < .01, JSON.stringify(neighbor));
        assert.ok(frame.opacity > 0, 'Artwork is still visible during the handoff');
        console.log('Card at', progress, JSON.stringify({ width: frame.width, height: frame.height, title: frame.titleHeight, opacity: frame.opacity }));
      }
      await capture(prefix + 'map-scale-' + progress * 100);
    },
  });
  await waitClosed(third);
  if (hasScaledContent) {
    assert.equal((await sampleScale(third)).opacity, 0, 'The image and its placeholder do not tint the collapsed pill');
    assert.equal(await evaluate(`getComputedStyle(${material}).backdropFilter`), 'blur(16px)', await evaluate(`JSON.stringify({media:matchMedia('(prefers-reduced-transparency: reduce)').matches, css:${material}.getAttribute('style'), blur:getComputedStyle(${material}).getPropertyValue('--bottom-nav-blur')})`));
    assert.ok(await evaluate(`Math.abs(${material}.getBoundingClientRect().height - 44)<1`));
  }
  await capture(prefix + 'map-scale-closed');
  await click('map-zoom-out');
  await delay(320);
  await capture(prefix + 'map-scale-map-moved');
  await pressToggle(); await waitOpen(third);
  await capture(prefix + 'map-scale-reopened');
  await pressToggle(); await waitClosed(third);
  const restored = await evaluate(`new Promise(resolve=>{
    const button=${toggle},samples=[];const start=performance.now();button.click();
    const read=()=>{const c=${selector(third)}.getBoundingClientRect(),a=${selector(first)}.getBoundingClientRect(),n=${selector(second)}.getBoundingClientRect();
      samples.push({h:c.height,cx:c.left+c.width/2,a:a.right,peek:n.right,credit:${attribution}.getBoundingClientRect().bottom-c.top});
      if(performance.now()-start<550)requestAnimationFrame(read);else resolve(samples);};
    requestAnimationFrame(read);
  })`);
  await waitOpen(third);
  assert.ok(restored.some(f=>f.h>58&&f.h<150), 'The selected card visibly morphs from the pill');
  assert.ok(restored.some(f=>f.h>48&&f.h<159&&f.peek>0), 'Neighbor is visible before the selected card is fully open');
  assert.ok(restored.every(f=>f.a<0&&Math.abs(f.cx-original.viewport/2)<1&&f.credit<=-4), 'No first-card flash or attribution overlap');
  const interrupted = await evaluate(`new Promise(resolve=>{
    const button=${toggle},samples=[];${collapseFromKeyboard};
    const start=performance.now();let reversed=false;
    const read=()=>{const h=${height(third)};samples.push(h);
      if(!reversed&&h<148&&h>55){reversed=true;button.click();}
      if(performance.now()-start<550)requestAnimationFrame(read);else resolve(samples);};
    requestAnimationFrame(read);
  })`);
  assert.ok(Math.min(...interrupted)>49&&Math.min(...interrupted)<148, 'Reversing mid-flight does not jump to the collapsed end');
  await waitOpen(third);
  await pressToggle(); await waitClosed(third);
  const interruptedOpening = await evaluate(`new Promise(resolve=>{
    const button=${toggle},samples=[];button.click();
    const start=performance.now();let reversed=false;
    const read=()=>{const h=${height(third)};samples.push(h);
      if(!reversed&&h>58&&h<148){reversed=true;${collapseFromKeyboard};}
      if(performance.now()-start<550)requestAnimationFrame(read);else resolve(samples);};
    requestAnimationFrame(read);
  })`);
  assert.ok(Math.max(...interruptedOpening)>58&&Math.max(...interruptedOpening)<159, 'Interrupted opening returns without flashing the full card');
  await waitClosed(third);
  await pressToggle(); await waitOpen(third);
  await drag(third,0,24,{hold:110,mid:async()=>{
    const h=await evaluate(height(third));
    assert.ok(h>90&&h<150, 'Downward drag changes geometry before release: '+h);
    await capture((next?'next-':'')+'map-interactive-morph');
  }});
  await waitOpen(third);
  await drag(third,0,68);
  await waitClosed(third);
  assert.equal(await evaluate(`!!${dialog}`),false,'Drag never opens the event');
  await drag('map-carousel-toggle',0,-66);
  await waitOpen(third);
  await drag(third,214,3,{steps:5,interval:0});
  await drag('map-events-tray',0,68);
  await waitClosed(second);
  await pressToggle(); await waitOpen(second);
  await until(`${pin(2)}?.getAttribute('aria-pressed')==='true'`);
  await drag(second,-180,0);
  await waitOpen(third);
  await until(`Math.abs(Number(${selector('event-map')}.dataset.longitude)-26.1663)<.001`);
  await capture((next?'next-':'')+'map-last-card');
  console.log('PASS '+(next?'Next':'Expo Web')+' centre, neighbor tap, diagonal axis lock, frame-by-frame restoration, drag cancellation and horizontal-to-vertical handoff');

  if (hasScaledContent) {
    const record = !!process.env.RECORD_MAP_TRIGGER;
    await delay(350);
    await evaluate(`(${function setup(record) {
      const byId = id => document.querySelector('[data-testid="' + id + '"]');
      const get = name => document.querySelector(name);
      const tray = byId('map-events-tray'), map = byId('event-map');
      const button = byId('map-carousel-toggle');
      const opacity = node => node ? Number(getComputedStyle(node).opacity) : 0;
      const marks = [], frames = [];
      let step = '', origin, phase = '', marking, lastFrame;
      const cleanups = [];
      const time = () => performance.now();
      const mark = (type, reason = '', eventTime = time()) => marks.push({ type, reason, step, t: eventTime });
      if (record) {
        marking = document.createElement('div');
        marking.style.cssText = 'position:fixed;z-index:9999;inset:0;pointer-events:none;color:white;font:600 12px monospace';
        marking.innerHTML = '<div style="position:absolute;top:104px;left:8px;padding:8px 10px;background:#111e;border-radius:8px"></div><i style="position:absolute;display:none;width:24px;height:24px;margin:-12px;border:2px solid #ff0055;border-radius:50%;box-sizing:border-box"></i>';
        document.body.append(marking);
      }
      const sample = t => {
        const area = tray.getBoundingClientRect();
        const card = [...tray.querySelectorAll('[data-testid^="map-event-card-"]')].sort((a,b) => {
          const offset = el => { const r = el.getBoundingClientRect(); return Math.abs(r.x + r.width / 2 - area.x - area.width / 2); };
          return offset(a) - offset(b);
        })[0];
        const id = card?.dataset.testid.replace('map-event-card-', '');
        const h = byId('map-carousel-material').getBoundingClientRect().height;
        const target = button.getAttribute('aria-expanded');
        const art = opacity(byId('map-card-content-' + id));
        const copy = art * opacity(byId('map-card-copy-' + id));
        const selected = get('.spottr-map-pin[aria-pressed="true"]')?.dataset.testid.slice(-1);
        const point = [map.dataset.latitude, map.dataset.longitude, map.dataset.zoom].join('/');
        const p = (h - 44) / 116;
        const velocity = lastFrame && t > lastFrame.t ? (p - lastFrame.p) / ((t - lastFrame.t) / 1000) : 0;
        if (lastFrame?.target !== target) mark('target', target, t);
        if (lastFrame?.selected !== selected) mark('selectedPin', selected, t);
        const offsets = Object.fromEntries([...tray.querySelectorAll('[data-testid^="map-event-card-"]')].map(node => {
          const r = node.getBoundingClientRect();
          return [node.dataset.testid.slice(-1), r.x + r.width / 2 - area.x - area.width / 2];
        }));
        lastFrame = { t, h, p, velocity, target, art, copy, id: id?.slice(-1), selected, point, step, offsets };
        frames.push(lastFrame);
        if (marking) marking.firstElementChild.textContent = step + ' · ' + (phase || 'repaus') + ' · ' + Math.round(h) + ' px';
        raf = requestAnimationFrame(sample);
      };
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click']) {
        const callback = e => {
          const hit = e.target.closest?.('[data-testid]');
          if (type === 'pointerdown') {
            if (!hit || !/map-(event-card|carousel-toggle|pin)-?/.test(hit.dataset.testid)) return;
            origin = { x: e.clientX, y: e.clientY, axis: '' };
            phase = 'atingere';
            mark(type, hit.dataset.testid);
          } else if (type === 'pointermove') {
            if (!origin) return;
            const dx = Math.abs(e.clientX - origin.x), dy = Math.abs(e.clientY - origin.y);
            if (!origin.axis && Math.hypot(dx, dy) >= 8) {
              origin.axis = dy > dx * 1.15 ? 'vertical' : 'orizontal';
              mark('axis', origin.axis);
              phase = 'drag ' + origin.axis;
            }
          } else if (type === 'click') {
            if (!hit || !/map-(event-card|carousel-toggle|pin)-?/.test(hit.dataset.testid)) return;
            mark(type, hit.dataset.testid);
            phase = 'tap';
          } else {
            if (!origin) return;
            mark(type, origin.axis);
            phase = type === 'pointercancel' ? 'anulat' : 'eliberat';
            origin = null;
          }
          if (marking && type !== 'click') {
            const dot = marking.lastElementChild;
            dot.style.display = origin ? 'block' : 'none';
            dot.style.left = e.clientX + 'px';
            dot.style.top = e.clientY + 'px';
          }
        };
        document.addEventListener(type, callback, true);
        cleanups.push(() => document.removeEventListener(type, callback, true));
      }
      let raf = requestAnimationFrame(sample);
      window.__mapTrigger = {
        step(name) { step = name; phase = ''; mark('test'); },
        finish() { cancelAnimationFrame(raf); marking?.remove(); cleanups.forEach(fn => fn()); return { marks, frames }; },
      };
    }.toString()})(${record})`);
    const setStep = name => evaluate(`window.__mapTrigger.step(${JSON.stringify(name)})`);
    await capture(prefix + 'map-trigger-start');
    await setStep('Închidere');
    await drag(third,0,68);
    await waitClosed(third);
    await setStep('Deschidere din pastilă');
    await pressToggle();
    await waitOpen(third);
    await delay(300);
    await setStep('Drag anulat');
    await drag(third,0,29,{steps:5,interval:40,cancel:true});
    await waitOpen(third);
    await delay(300);
    await setStep('Eliberare la capăt');
    await drag(third,0,-36,{steps:2,interval:0});
    await delay(360);
    await setStep('Eliberare rapidă');
    await drag(third,0,66,{steps:2,interval:0});
    await waitClosed(third);
    await setStep('Pin cu pastila închisă');
    // The locate/zoom checks above can re-group the two nearby venues.
    if(!await evaluate(`Boolean(${pin(2)})`)){
      await evaluate(`document.querySelector('[data-testid="map-cluster-2"]').click()`);
      await until(pin(2));
    }
    await evaluate(`${pin(2)}.click()`);
    await waitOpen(second);
    await delay(300);
    await setStep('Alt pin cu cardul deschis');
    await evaluate(`${pin(3)}.click()`);
    await waitOpen(third);
    await delay(320);
    await setStep('Atingeri rapide pe pini');
    await evaluate(`new Promise(resolve => {
      ${pin(2)}.click();
      setTimeout(() => { ${pin(1)}.click(); resolve(); }, 95);
    })`);
    await waitOpen(first);
    await delay(250);
    await until(`${pin(1)}?.getAttribute('aria-pressed')==='true'`);
    await setStep('Inversare către pinul inițial');
    await evaluate(`new Promise(resolve => {
      ${pin(3)}.click();
      setTimeout(() => { ${pin(1)}.click(); ${pin(1)}.click(); resolve(); }, 95);
    })`);
    await waitOpen(first);
    await delay(250);
    await setStep('Un pin preia controlul de la drag');
    await evaluate(`${pin(3)}.click()`);
    await drag(third,-76,0,{steps:4,interval:21,mid:async()=>{ await evaluate(`${pin(3)}.click()`); }});
    await waitOpen(third);
    await evaluate(`${pin(1)}.click()`);
    await waitOpen(first);
    await delay(250);
    await setStep('Închidere în timpul slide-ului');
    await evaluate(`new Promise(resolve => {
      ${pin(3)}.click();
      setTimeout(() => { ${collapseFromKeyboard}; resolve(); }, 90);
    })`);
    await until(`${toggle}?.getAttribute('aria-expanded')==='false' && ${height('map-carousel-material')}<44.75`);
    await delay(140);
    assert.equal(await evaluate(`${toggle}.getAttribute('aria-expanded')`), 'false', 'A superseded slide cannot reopen the tray');
    await setStep('Aceeași selecție, redeschisă');
    await pressToggle();
    await waitOpen(third);
    await delay(330);
    const trace = await evaluate('window.__mapTrigger.finish()');
    if (record) require('node:fs').writeFileSync(process.env.RECORD_MAP_TRIGGER, JSON.stringify(trace, null, 2));
    await capture(prefix + 'map-trigger-end');
    const frames = name => trace.frames.filter(f => f.step === name);
    const marks = (name, type) => trace.marks.filter(m => m.step === name && m.type === type);
    const closeFirst = frames('Închidere').find(f => f.h < 158);
    assert.ok(closeFirst, 'The downward gesture starts compressing the card');
    const open = frames('Deschidere din pastilă');
    assert.ok(open.some(f => f.p > 0 && f.p < .29 && f.art > 0 && f.copy === 0), 'Photo begins before the type comes in');
    const firstNearOpen = open.findIndex(f => f.h >= 158);
    assert.ok(firstNearOpen >= 0 && open.slice(firstNearOpen).every(f => f.h >= 158),
      'After reaching the open geometry, its settle does not compress the card again');
    assert.ok(frames('Drag anulat').some(f => f.h < 144), 'Cancelled drag exercised the actual morph');
    assert.equal(marks('Drag anulat', 'pointercancel').length, 1);
    assert.equal(marks('Drag anulat', 'target').length, 0);
    const endpoint = frames('Eliberare la capăt').map(f => f.h);
    assert.ok(endpoint.every(h => Math.abs(h - 160) < .6), 'Release at the end cannot start a second bounce: ' + JSON.stringify(endpoint));
    const pinArtwork = frames('Pin cu pastila închisă').filter(f => f.art > .04);
    assert.ok(pinArtwork.length && pinArtwork.every(f => f.id === '2'), 'Only the requested card is shown during pin opening');
    assert.ok(frames('Alt pin cu cardul deschis').every(f => Math.abs(f.h - 160) < 1), 'Changing pins does not restart the morph');
    assert.ok(frames('Alt pin cu cardul deschis').some(f =>
      f.offsets[2] < -18 && f.offsets[2] > -305 && f.offsets[3] > 18 && f.offsets[3] < 305),
    'An open pin selection moves the outgoing and incoming cards through real intermediate positions');
    assert.equal(new Set(frames('Alt pin cu cardul deschis').map(f => f.point)).size, 1, 'The map camera stays still during the pin-triggered slide');
    assert.equal(frames('Atingeri rapide pe pini').at(-1).id, '1', 'A → B → C keeps the last requested card');
    assert.ok(frames('Inversare către pinul inițial').some(f => Math.abs(f.offsets[1] ?? 0) > 5),
      'The first tap gets the rail moving before it reverses');
    assert.equal(frames('Inversare către pinul inițial').at(-1).id, '1', 'Returning to the initial pin interrupts an in-flight slide');
    assert.ok(frames('Aceeași selecție, redeschisă').filter(f => f.art > .04).every(f => f.id === '3'));
    console.log('PASS confirmed taps, no press tint, first artwork after pin selection, no endpoint bounce, pointer cancellation and rapid release', JSON.stringify({
      sampledFrames: trace.frames.length,
      minimumCancelledHeight: Math.round(Math.min(...frames('Drag anulat').map(f => f.h))),
    }));
  }

  await click('map-zoom-out'); await delay(300);
  await click('map-zoom-in'); await delay(300);
  await until(`document.querySelectorAll('.spottr-map-pin').length>=1`);
  await evaluate(`document.querySelector('[data-testid="event-map"]').dispatchEvent(new WheelEvent('wheel',{deltaY:120,clientX:190,clientY:440,bubbles:true,cancelable:true}))`); await delay(400);
  await click('map-zoom-in'); await delay(350);
  await until(`document.querySelectorAll('.spottr-map-pin').length>=1`);
  console.log('PASS zoom controls remain consistent after map gesture zoom');
  if(!next)await evaluate(`window.__retainedMap=document.querySelector('[data-testid="event-map"]');window.__retainedCanvas=document.querySelector('.maplibregl-canvas');window.__locationReads=window.__qa.positions;`);
  await evaluate(`document.querySelector('[data-testid="events-list-toggle"]').click()`);
  await until(next?`!document.querySelector('[data-testid="event-map"]')`:`document.querySelector('[data-testid="discovery-map-scene"]').getAttribute('aria-hidden')==='true'`);
  await until(`(() => {const button=${selector('events-map-toggle')};if(!button)return false;button.click();return true})()`);
  await until(next?`document.querySelector('[data-testid="map-events-carousel"]')`:`document.querySelector('[data-testid="discovery-map-scene"]').getAttribute('aria-hidden')!=='true'`);
  if(!next){
    assert.equal(await evaluate(`window.__retainedMap===document.querySelector('[data-testid="event-map"]')&&window.__retainedCanvas===document.querySelector('.maplibregl-canvas')`),true,'Switching List/Map preserves the same renderer and canvas');
    assert.equal(await evaluate(`window.__qa.positions`),await evaluate(`window.__locationReads`),'Returning to map does not initialize location again');
    assert.equal(await evaluate(`document.querySelector('[data-testid="map-pin-00000000-0000-4000-8000-000000000003"]').getAttribute('aria-pressed')`),'true','Returning preserves the selected event rather than resetting to the first');
  }
  await call('Emulation.setDeviceMetricsOverride',{width:320,height:740,deviceScaleFactor:1,mobile:true});
  const retainedCard=next?first:third;
  await until(`(()=>{const r=document.querySelector('[data-testid="${retainedCard}"]')?.getBoundingClientRect();return r&&r.left>=0&&r.right<=320})()`);
  assert.equal(await evaluate(`document.documentElement.scrollWidth<=320`),true,'A 320px viewport has no horizontal page overflow');
  assert.equal(await evaluate(`document.querySelector('.maplibregl-ctrl-attrib').getBoundingClientRect().bottom<=document.querySelector('[data-testid="map-events-carousel"]').getBoundingClientRect().top-4`),true,'Attribution remains above cards at 320px');
  await capture((next?'next-':'')+'map-narrow-carousel');
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }); await delay(350);
  assert.equal(await evaluate(`{const e=document.querySelector('[data-testid="map-events-carousel"]');!!e&&e.getBoundingClientRect().height>0}`),false,'Desktop retains its existing map layout');
  if(!next)assert.equal(await evaluate(`Math.round(document.querySelector('[data-testid="event-map"]').getBoundingClientRect().top)`),0);
  await capture((next?'next-':'')+'map-desktop');
  await delay(300);
  assert.equal(await evaluate(`(()=>{const host=document.querySelector('[data-testid="event-map"]'),canvas=host.querySelector('canvas'),parent=host.parentElement;return host.clientHeight<=parent.clientHeight+1&&Math.abs(host.clientHeight-canvas.clientHeight)<=1&&Math.abs(host.clientWidth-canvas.clientWidth)<=1})()`),true,'Canvas stays bounded and follows its container after responsive layout changes');
  assert.deepEqual(await evaluate('window.__qa.windowErrors'),[],'No global browser errors, including ResizeObserver delivery loops');
  console.log('PASS map/list lifecycle and desktop responsive viewport');
  assert.deepEqual(errors, [], 'No unhandled browser exceptions');

  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await call('Network.setUserAgentOverride',{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'});
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'prefers-reduced-transparency',value:'reduce'}]});
  const openWithResults = async count => {
    await call('Page.navigate',{url:origin+'/events?'+(next?'view=map&':'')+'qaResults='+count});
    if(!next){await until(selector('events-map-toggle'));await evaluate(`${selector('events-map-toggle')}.click()`);}
  };
  await openWithResults(1);
  await waitOpen(first);
  await until(`getComputedStyle(${selector(first)}.parentElement).clipPath.startsWith('path(')`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-testid^="map-event-card-"]').length`),1);
  await pressToggle(); await waitClosed(first);
  assert.match(await evaluate(`${toggle}.textContent`),/1 event/);
  if (hasScaledContent) {
    assert.equal(await evaluate(`getComputedStyle(${material}).backdropFilter`), 'none');
    assert.equal(await evaluate(`getComputedStyle(${material}).backgroundColor`), 'rgb(28, 28, 30)');
    assert.match(await evaluate(`getComputedStyle(${material}).clipPath`), /^path\(/);
  }
  await pressToggle(); await waitOpen(first);
  await capture((next?'next-':'')+'map-iphone-web-mask');
  await openWithResults(0);
  await until(`${selector('event-map')} && !${toggle} && !${selector(first)} && /No events/i.test(document.body.innerText)`);
  if (hasScaledContent) {
    const pending = new Set();
    const off = onCDPEvent(({ method, params }) => {
      if (method === 'Fetch.requestPaused') pending.add(params.requestId);
    });
    try {
      await call('Network.enable');
      await call('Network.setCacheDisabled', { cacheDisabled: true });
      await call('Fetch.enable', { patterns: [{ urlPattern: '*party-event.webp*' }] });
      await openWithResults(1);
      await waitOpen(first);
      await pressToggle(); await waitClosed(first);
      assert.ok(pending.size > 0, 'The fixture cover is still in flight when the card closes');
      await pressToggle(); await waitOpen(first);
      assert.equal((await sampleScale(first)).opacity, 1, 'Opening does not wait for the real cover');
      await pressToggle(); await waitClosed(first);
      await Promise.all([...pending].map(requestId => call('Fetch.continueRequest', { requestId })));
      await call('Fetch.disable');
      await until(`${content(first)}.querySelector('img')?.naturalWidth > 0`);
      assert.equal((await sampleScale(first)).opacity, 0, 'A late cover cannot show through the closed pill');
      await pressToggle(); await waitOpen(first);
      assert.equal((await sampleScale(first)).opacity, 1);
    } finally { off(); }
  }
  assert.deepEqual(errors, [], 'No browser exceptions after iPhone and empty root changes');
  console.log('PASS iPhone web mask under emulated user agent, reduced-motion toggle, one result and empty results');
  if (process.env.MAP_PIN_STRESS === '1') {
    await call('Emulation.setEmulatedMedia', { features:[{name:'prefers-reduced-motion',value:'no-preference'}] });
    await openWithResults(12);
    await waitOpen(first);
    await until(`${pin(12)} || document.querySelector('.spottr-map-cluster')`);
    if (!await evaluate(`Boolean(${pin(12)})`)) {
      await evaluate(`document.querySelector('.spottr-map-cluster')?.click()`);
    }
    await until(pin(12));
    const far = 'map-event-card-00000000-0000-4000-8000-000000000012';
    const samples = await evaluate(`new Promise(resolve => {
      const start = performance.now(), values = [];
      ${pin(12)}.click();
      const read = t => {
        const cards = [...document.querySelectorAll('[data-testid^="map-event-card-"]')];
        const tray = ${selector('map-events-tray')}.getBoundingClientRect();
        const centre = tray.x + tray.width / 2;
        values.push({ count: cards.length, intermediate: cards.some(card => {
          const r = card.getBoundingClientRect();
          return Number(card.dataset.testid.slice(-2)) > 3 && Number(card.dataset.testid.slice(-2)) < 10 && r.left < centre && r.right > centre;
        }) });
        if (t-start < 450) requestAnimationFrame(read); else resolve(values);
      };
      requestAnimationFrame(read);
    })`);
    await waitOpen(far);
    assert.ok(samples.every(f => f.count <= 10), 'A long slide does not mount the entire deck');
    assert.ok(samples.some(f => f.intermediate), 'A long slide shows intermediate cards as it crosses the rail');
    await evaluate(`(async () => {
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      for (let cycle = 0; cycle < 24; cycle++) {
        ${collapseFromKeyboard};
        await wait(cycle % 3 === 0 ? 240 : 65);
        document.querySelectorAll('.spottr-map-pin')[cycle % 12]?.click();
        await wait(90);
      }
      ${pin(12)}.click();
    })()`);
    await waitOpen(far);
    await until(`${pin(12)}?.getAttribute('aria-pressed')==='true'`);
    assert.deepEqual(await evaluate('window.__qa.windowErrors'), [], 'No browser exceptions across 24 repeated transitions');
    assert.deepEqual(errors, [], 'No uncaught errors across the long slide or repeated transitions');
    console.log('PASS 12-card virtualized slide and 24 interrupted open/close cycles');
  }
  await call('Page.close');
}).catch(error => { console.error(error); process.exitCode = 1; });

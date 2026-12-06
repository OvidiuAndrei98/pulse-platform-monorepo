const assert=require('node:assert/strict');
const {withBrowser}=require('./browser-harness.cjs');

withBrowser(async({base,call,evaluate,until,click,input,delay,capture,errors})=>{
  const next=!!process.env.MAP_TEST_URL,origin=process.env.MAP_TEST_URL||base;
  const recording = Boolean(process.env.RECORD_DISCOVER_FILTERS);
  assert.ok(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
  await call('Emulation.setDeviceMetricsOverride', recording
    ? {width:320,height:680,deviceScaleFactor:1,mobile:true}
    : {width:1152,height:900,deviceScaleFactor:1,mobile:false});
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:process.env.RECORD_DISCOVER_FILTERS?'no-preference':'reduce'}]});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`(${function mock(){
    localStorage.removeItem('spottr-native.session.v1');localStorage.removeItem('pulse_token');localStorage.setItem('i18nextLng','en');
    const original=fetch.bind(window);window.__discovery={requests:[]};
    const event=n=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),organizerId:'00000000-0000-4000-8000-000000000099',title:(n%2?'House':'Rock')+' event '+n,category:'HOUSE',vibe:'Indoor',city:'Bucuresti',locationName:'QA Club',description:'QA event',latitude:44.4268,longitude:26.1025,startTime:'2030-11-01T20:00:00Z',endTime:'2030-11-02T04:00:00Z',ticketTypes:[],lineup:[]});
    window.fetch=async(url,options)=>{const parsed=new URL(String(url),location.origin);if(!parsed.pathname.includes('/api/v1/')){if(parsed.origin===location.origin||parsed.hostname==='tiles.openfreemap.org')return original(url,options);throw Error('Unexpected external request');}
      const route=parsed.pathname.split('/api/v1')[1],reply=data=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
      if(route==='/events'){window.__discovery.requests.push(Object.fromEntries(parsed.searchParams));const q=(parsed.searchParams.get('q')||'').toLowerCase();return reply([1,2,3,4,5].map(event).filter(row=>row.title.toLowerCase().includes(q)));}
      if(route.endsWith('/social'))return reply({friends:[],goingCount:0,interestedCount:0,manualGoingCount:0,ticketsSoldCount:0});
      if(route==='/promotions/active')return reply([]);return reply([]);
    };
  }.toString()})();`});
  await evaluate(`location.href=${JSON.stringify(origin+'/events')}`);
  await until(`document.body?.innerText.includes('House event 1')`, 55000);
  const centeredFilter=await evaluate(`(()=>{const button=document.querySelector('[data-testid="event-filters"]'),icon=button.querySelector('svg'),r=button.getBoundingClientRect(),s=icon.getBoundingClientRect();return Math.abs(r.x+r.width/2-s.x-s.width/2)<1&&Math.abs(r.y+r.height/2-s.y-s.height/2)<1;})()`);
  assert.equal(centeredFilter,true,'Filter icon stays centered in the Glass fallback');
  if (!recording) {
    await input('discovery-search','House');
    await until(`window.__discovery.requests.some(q=>q.q==='House')`);
    await until(`document.body.innerText.includes('House event 1')&&!document.body.innerText.includes('Rock event 2')`);
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    assert.equal(await evaluate(`document.activeElement?.getAttribute('data-testid')`),'discovery-search');
    await until(`document.querySelector('[data-testid="discovery-search"]').value===''&&document.body.innerText.includes('Rock event 2')`);
  }
  const pressText=async(text)=>{await evaluate(`(()=>{const root=document.querySelector('dialog[open]')||[...document.querySelectorAll('[aria-modal="true"]')].at(-1)||document;const el=[...root.querySelectorAll('button,[role="button"],[role="radio"]')].find(el=>el.textContent.trim()===${JSON.stringify(text)});if(!el)throw Error('Missing button '+${JSON.stringify(text)}+' in '+root.innerText);el.click();})()`);};
  const sheet = '[data-testid="discovery-filters-sheet"]';
  const openFilters = async () => {
    await until(`(()=>{const e=${button('event-filters')};if(!e)return false;const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`);
    await click('event-filters');
    await until('document.querySelector('+JSON.stringify(sheet)+')');
    await delay(550);
  };
  const waitClosed = async () => until('!document.querySelector('+JSON.stringify(sheet)+')');
  const filter = text => '([...document.querySelectorAll('+JSON.stringify(sheet)+' + " button," + '+JSON.stringify(sheet)+' + " [role=button]")].find(node=>node.getClientRects().length&&node.textContent.trim()==='+JSON.stringify(text)+'))';
  const tap = async label => {
    await until(filter(label));
    await evaluate(filter(label)+'.click()');
  };
  const pressed = label => evaluate(filter(label)+'.getAttribute("aria-pressed")');
  const button = id => 'document.querySelector('+JSON.stringify('[data-testid="'+id+'"]')+')';
  const applied = async () => evaluate(button('applied-filter-count')+'?.textContent || ""');
  const expectCount = count => until(button('applied-filter-count')+'?.textContent==='+JSON.stringify(String(count)));
  const drag = async distance => {
    const handle = await evaluate(`(()=>{const r=${button('sheet-handle')}.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    await call('Emulation.setTouchEmulationEnabled', { enabled: true });
    await call('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{ ...handle, id:1 }] });
    for(let i=1;i<=8;i++){
      await delay(35);
      await call('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{ x:handle.x,y:handle.y+distance*i/8,id:1 }] });
    }
    await call('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    await call('Emulation.setTouchEmulationEnabled', { enabled: false });
  };

  if (next && !recording) {
    assert.equal(await evaluate('!!'+button('discovery-calendar-toggle')), false, 'Next desktop has no separate calendar button');
    await openFilters();
    const geometry = await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(sheet)}),r=e.getBoundingClientRect();return {tag:e.tagName,top:r.top,bottom:r.bottom,center:r.y+r.height/2,handle:!!e.querySelector('[data-testid="sheet-handle"]')};})()`);
    assert.equal(geometry.tag, 'DIALOG', 'Desktop filters use the shared modal frame');
    assert.ok(geometry.top >= 16 && geometry.bottom <= 884, 'Desktop modal is inset from both viewport edges');
    assert.ok(Math.abs(geometry.center - 450) < 2, 'Desktop filters are vertically centered');
    assert.equal(geometry.handle, false, 'Desktop modal has no sheet grabber');
    await tap('House');
    await click('filters-close');
    await waitClosed();
    assert.equal(await applied(), '', 'Closing the desktop modal discards its draft');
    await openFilters();
    assert.equal(await pressed('House'), 'false');
    await click('filters-calendar-toggle');
    await tap('All genres');
    await evaluate(button('filters-scroll')+'.scrollTop=9999');
    assert.ok(await evaluate(`(() => {const body=${button('filters-scroll')},footer=${button('apply-filters')},panel=document.querySelector(${JSON.stringify(sheet)});return body.scrollHeight>body.clientHeight&&panel.scrollHeight<=panel.clientHeight+1&&footer.getBoundingClientRect().bottom<=innerHeight-16&&document.documentElement.scrollWidth<=innerWidth+1;})()`), 'Expanded desktop content scrolls inside the modal and keeps its footer visible');
    await capture('next-discover-filters-desktop-modal');
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
    await waitClosed();
    assert.equal(await evaluate('document.activeElement?.getAttribute("data-testid")'), 'event-filters', 'Modal returns focus to its trigger');
    await openFilters();
    await call('Input.dispatchMouseEvent',{type:'mousePressed',x:10,y:100,button:'left',clickCount:1});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:10,y:100,button:'left',clickCount:1});
    await waitClosed();
    await openFilters();
    await tap('House');
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await until(`document.querySelector(${JSON.stringify(sheet)})?.tagName==='DIV'&&${button('sheet-handle')}`);
    await delay(550);
    assert.equal(await pressed('House'), 'true', 'Resizing into the mobile sheet retains the uncommitted draft');
    await call('Emulation.setDeviceMetricsOverride',{width:1152,height:540,deviceScaleFactor:1,mobile:false});
    await until(`document.querySelector(${JSON.stringify(sheet)})?.tagName==='DIALOG'`);
    assert.equal(await pressed('House'), 'true');
    assert.ok(await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(sheet)}),r=e.getBoundingClientRect();return r.top>=16&&r.bottom<=innerHeight-16&&${button('apply-filters')}.getBoundingClientRect().bottom<=r.bottom;})()`), 'Short desktop viewports retain an inset modal and visible footer');
    await click('filters-close');
    await waitClosed();
  }
  await call('Emulation.setDeviceMetricsOverride',{width:320,height:680,deviceScaleFactor:1,mobile:true});
  await delay(300);
  if (!next && await evaluate(`(() => {const e=${button('discovery-search-back')};if(!e)return false;const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`)) {
    await click('discovery-search-back');
  }
  if (process.env.RECORD_DISCOVER_FILTERS) await capture('discover-filters-start');
  await openFilters();
  assert.equal(await applied(), '');
  assert.equal(await pressed('Any date'), 'true');
  await tap('House');
  assert.equal(await pressed('House'), 'true');
  assert.equal(await applied(), '', 'The indicator describes the applied filters, not the draft');
  await click('apply-filters');
  await waitClosed();
  await expectCount(1);
  await until('window.__discovery.requests.some(q=>q.category==="HOUSE")');

  await openFilters();
  assert.equal(await pressed('House'), 'true');
  await tap('Tonight');
  await tap('Techno');
  await drag(36);
  await delay(550);
  assert.equal(await pressed('Tonight'), 'true', 'A short drag keeps the draft');
  assert.equal(await pressed('Techno'), 'true');
  await drag(440);
  await waitClosed();
  await openFilters();
  assert.equal(await pressed('House'), 'true');
  assert.equal(await pressed('Tonight'), 'false', 'A completed dismiss discards the draft');
  assert.equal(await pressed('Techno'), 'false');
  await tap('Techno');
  await tap('Reset');
  assert.equal(await pressed('House'), 'false');
  await click('filters-close');
  await waitClosed();
  assert.equal(await applied(), '1', 'Closing after Reset preserves House');
  await openFilters();
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await waitClosed();
  assert.equal(await applied(), '1', 'Escape discarded Reset and preserved House');

  await openFilters();
  assert.equal(await pressed('House'), 'true');
  await tap('All genres');
  await tap('Trance');
  await tap('All genres · 1 selected');
  await tap('Event typeAny');
  await tap('Concert');
  await tap('More filtersAny');
  await tap('Chill');
  await tap('Indoor');
  await tap('Outdoor');
  assert.equal(await pressed('Indoor'), 'false');
  assert.equal(await pressed('Outdoor'), 'true');
  await click('discovery-city-field');
  await tap('Bucuresti');
  const radius = button('filter-distance');
  await until(radius);
  await evaluate('(()=>{const e='+radius+';e.focus()})()');
  for(let i=0;i<5;i++){
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  }
  await evaluate(button('filters-scroll')+'.scrollTop=9999');
  assert.ok(await evaluate('(()=>{const body='+button('filters-scroll')+',footer='+button('apply-filters')+';return body.scrollWidth<=body.clientWidth+1&&footer.getBoundingClientRect().bottom<=innerHeight+1&&footer.getBoundingClientRect().top>=body.getBoundingClientRect().bottom-1})()'),'320px sheet scrolls without clipping or moving the footer');
  await capture((next?'next-':'native-web-')+'discover-filters-expanded');
  await click('apply-filters');
  await waitClosed();
  await expectCount(5);
  await until('window.__discovery.requests.some(q=>q.category==="HOUSE,TRANCE,CONCERT"&&q.vibe==="Chill,Outdoor"&&q.latMin&&q.lonMax&&!q.city)');

  await openFilters();
  await click('filters-calendar-toggle');
  await until(button('discovery-calendar'));
  const day = await evaluate('[...document.querySelectorAll("[data-testid^=discovery-day-]")].filter(el=>el.getAttribute("aria-disabled")!=="true"&&!el.disabled).at(-3)?.dataset.testid');
  await click(day);
  await click('apply-filters');
  await until('document.querySelector("[role=alert]")?.textContent.includes("last day")');
  assert.equal(await applied(), '5', 'Incomplete ranges do not apply');
  await click(day);
  await click('apply-filters');
  await waitClosed();
  await expectCount(6);
  await until('window.__discovery.requests.some(q=>q.startsBefore&&q.category==="HOUSE,TRANCE,CONCERT")');

  await click('discovery-calendar-toggle');
  const ribbonDay = button(day.replace('discovery-day-','ribbon-day-'));
  await until(ribbonDay+'?.getAttribute("aria-pressed")==="true"');
  await click('discovery-calendar-close');
  await delay(350);
  await openFilters();
  await tap('Reset');
  await click('apply-filters');
  await waitClosed();
  await until('!'+button('applied-filter-count'));
  await openFilters();
  assert.equal(await pressed('Any date'), 'true');
  assert.ok(await evaluate('!'+radius), 'No radius control for All cities');
  await capture((next?'next-':'native-web-')+'discover-filters-default');
  if (process.env.RECORD_DISCOVER_FILTERS) await capture('discover-filters-end');
  if (next && !recording) {
    await click('filters-close');
    await waitClosed();
    await click('discovery-calendar-toggle');
    await until(button('discovery-date-ribbon'));
    await call('Emulation.setDeviceMetricsOverride',{width:1152,height:900,deviceScaleFactor:1,mobile:false});
    await until('!'+button('discovery-calendar-toggle'));
    await until(`${button('discovery-toolbar')}?.inert===false&&Number(getComputedStyle(${button('discovery-toolbar')}).opacity)>.99`);
    assert.equal(await evaluate('!!'+button('discovery-calendar-anchor')), false, 'Desktop reserves no empty calendar slot');
    await capture('next-discover-desktop-no-calendar');
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:680,deviceScaleFactor:1,mobile:true});
    await until(button('discovery-calendar-toggle'));
    assert.equal(await evaluate('!!'+button('discovery-date-ribbon')), false, 'Returning to mobile leaves the calendar closed');
  }
  assert.deepEqual(errors,[]);
  console.log((next?'Next':'Native web')+' Discover search, draft/discard, OR filters, radius and active calendar: PASS');

}).catch(error=>{console.error(error);process.exitCode=1;});

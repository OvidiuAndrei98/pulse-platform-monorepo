// Real application and isolated QA API; no intercepted app responses.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { withBrowser } = require('../apps/spottr-native/tests/browser-harness.cjs');
const state = path.join(__dirname, '../api/.tmp/night-simulator/critical-diagnostics');
const session = JSON.parse(fs.readFileSync(path.join(state, 'qa-server/session.json'), 'utf8'));
const base = 'http://localhost:8083';
const scrub = text => String(text).replace(/https?:\/\/[^\s)]+/g, '[url]').replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email]').replace(/(?:Bearer\s+\S+|eyJ[A-Za-z0-9_.-]+|[a-f0-9]{64})/g, '[private]');
(async () => {
  const credentials = await (await fetch(session.controlURL + '/control/credentials', { headers: { Authorization: 'Bearer ' + session.token } })).json();
  if (!credentials.operator || !credentials.password) throw Error('Fresh private QA fixture required');
  const evidence = { events: [], console: [], stages: [] };
  await withBrowser(async ({ call, evaluate, until, click, input, delay, capture, onCDPEvent }) => {
    let pausedStylesheet;
    await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await call('Fetch.enable', { patterns: [{ urlPattern: '*spottr-map.css', requestStage: 'Request' }] });
    await call('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.__criticalEvents=[];
      window.addEventListener('error', e=>window.__criticalEvents.push({kind:'error',message:String(e.message||''),name:e.error?.name,file:String(e.filename||'').split('?')[0].split('/').pop(),line:e.lineno,column:e.colno,stack:e.error?.stack}));
      window.addEventListener('unhandledrejection', e=>window.__criticalEvents.push({kind:'rejection',message:String(e.reason?.message||e.reason||''),name:e.reason?.name,stack:e.reason?.stack}));
    ` });
    onCDPEvent(event => {
      if (event.method === 'Fetch.requestPaused') pausedStylesheet = event.params.requestId;
      if (event.method === 'Runtime.consoleAPICalled' && event.params.type === 'error') evidence.console.push(scrub(event.params.args.map(x => x.value || x.description || '').join(' ')));
      if (event.method === 'Runtime.exceptionThrown') evidence.console.push(scrub(event.params.exceptionDetails.exception?.description || event.params.exceptionDetails.text));
    });
    const stage = async name => {
      const events = await evaluate('window.__criticalEvents || []');
      evidence.events = events.map(e => ({ ...e, message: scrub(e.message), stack: e.stack ? scrub(e.stack) : undefined }));
      evidence.stages.push({ name, title: await evaluate('document.title'), eventCount: events.length });
      fs.writeFileSync(path.join(state, 'browser-evidence.json'), JSON.stringify(evidence, null, 2));
      console.log(JSON.stringify(evidence.stages.at(-1)));
    };
    try {
      await call('Page.navigate', { url: base + '/login' });
      await until("document.querySelector('[data-testid=auth-email-choice]')", 120000);
      await click('auth-email-choice');
      await input('auth-email', credentials.operator.email);
      await input('auth-password', credentials.password);
      await click('auth-submit');
      await until("!document.querySelector('[data-testid=auth-screen]') && document.querySelector('[data-testid=tab-Home]')", 30000);
      await stage('signed-in');
      console.log(JSON.stringify({ tabs:await evaluate("[...document.querySelectorAll('[data-testid]')].map(e=>e.getAttribute('data-testid')).filter(x=>/^tab-/.test(x)).slice(0,20)") }));
      for (const tab of ['Explore', 'Friends', 'Feed', 'Profile', 'Home', 'Friends', 'Explore']) {
        await click('tab-' + tab);
        await delay(500);
      }
      await stage('first-tab-cycle');
      console.log(JSON.stringify({ controls: await evaluate("[...document.querySelectorAll('[data-testid]')].map(e=>e.getAttribute('data-testid')).filter(x=>/view|map|list|switch|discover/.test(x)).slice(0,35)") }));
      // View switch IDs are discovered from the existing component, not guessed.
      const mapToggle = await evaluate("[...document.querySelectorAll('[data-testid]')].map(e=>e.getAttribute('data-testid')).find(x=>x==='events-map-toggle'||/view.*map|map.*view/.test(x))");
      assert.equal(mapToggle,'events-map-toggle');
      await click(mapToggle);
      for(let n=0;!pausedStylesheet&&n<100;n++)await delay(50);
      assert.ok(pausedStylesheet,'The pinned local map stylesheet is requested');
      await delay(500);
      assert.equal(await evaluate("!!document.querySelector('[data-testid=event-map] canvas')"),false,'A slow stylesheet must not create an unstyled canvas and start a layout feedback loop');
      await call('Fetch.continueRequest',{requestId:pausedStylesheet});
      await call('Fetch.disable');
      await delay(5000); await stage('map-open');
      console.log(JSON.stringify({mapLayout:await evaluate("(()=>{let n=document.querySelector('[data-testid=event-map]');const rows=[];for(let i=0;n&&i<5;i++,n=n.parentElement){const s=getComputedStyle(n),r=n.getBoundingClientRect();rows.push({testId:n.getAttribute('data-testid'),position:s.position,height:r.height,minHeight:s.minHeight,overflow:s.overflow,className:n.className})}return rows})()") }));
      console.log(JSON.stringify({mapStyleSheets:await evaluate("[...document.styleSheets].map(s=>{let rules=[];try{rules=[...s.cssRules].filter(r=>/spottr-vector-map|maplibregl-map/.test(r.selectorText||'')).map(r=>r.selectorText)}catch{}return{href:s.href?new URL(s.href).pathname:null,id:s.ownerNode?.id,rules}})") }));
      for (const [width, height] of [[390,844],[600,900],[1280,900],[420,820],[390,844]]) {
        await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
        for (const tab of ['Friends','Explore','Home','Friends','Explore']) { await click('tab-'+tab); await delay(120); }
        await delay(350);
        const dimensions=await evaluate("(()=>{const host=document.querySelector('[data-testid=event-map]'),canvas=host?.querySelector('canvas');return host&&canvas?{hostWidth:host.clientWidth,hostHeight:host.clientHeight,canvasWidth:canvas.clientWidth,canvasHeight:canvas.clientHeight}:null})()");
        console.log(JSON.stringify({viewport:width,mapDimensions:dimensions}));
        assert.ok(dimensions&&dimensions.hostWidth>0&&dimensions.hostHeight>0,'Real map canvas must retain nonzero size');
        assert.ok(dimensions.hostHeight<=height+1,'Map must remain bounded by the screen, not grow after every observer delivery');
        assert.ok(Math.abs(dimensions.canvasWidth-dimensions.hostWidth)<=1&&Math.abs(dimensions.canvasHeight-dimensions.hostHeight)<=1,'MapLibre must keep the canvas aligned after resize');
        await stage('resize-'+width);
      }
      await click('tab-Friends');
      await until("document.querySelector('[data-testid^=group-row-]')",15000);
      const row=await evaluate("document.querySelector('[data-testid^=group-row-]').getAttribute('data-testid')");
      for(let n=0;n<3;n++){
        await click(row);await until("document.querySelector('[data-testid=friend-group]')",15000);
        if(await evaluate("!!document.querySelector('[data-testid=group-accept]')"))await click('group-accept');
        await until("document.querySelector('[data-testid=group-messages]')",15000);
        const back=await evaluate("(()=>{const root=document.querySelector('[data-testid=friend-group]'),b=root?.querySelector('[aria-label=Back]');if(!b)return null;const r=b.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()");
        assert.ok(back,'Existing Group Back must be available');
        await call('Input.dispatchMouseEvent',{type:'mousePressed',...back,button:'left',clickCount:1});
        await call('Input.dispatchMouseEvent',{type:'mouseReleased',...back,button:'left',clickCount:1});
        await until("!document.querySelector('[data-testid=friend-group]')",15000);
      }
      await stage('group-back-cycles');
      await click('tab-Explore');
      await delay(600);
      await capture('simulator-critical-discover');
    } finally {
      await stage('final');
      console.log(JSON.stringify({ eventCount:evidence.events.length, distinctEvents:[...new Set(evidence.events.map(e=>e.message))], examples:evidence.events.slice(0,3), console: evidence.console.slice(-8) }, null, 2));
    }
    assert.equal(evidence.events.length,0,'Browser errors must not continue after opening and parking the map');
    assert.deepEqual(evidence.console,[],'Application must produce no console errors on the exercised routes');
  });
})().catch(error => { console.error(scrub(error.stack || error.message)); process.exitCode=1; });

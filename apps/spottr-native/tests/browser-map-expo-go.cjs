const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { withBrowser } = require('./browser-harness.cjs');
const documentPath = path.resolve(__dirname, '../dist/__qa-map-expo-go.html');
fs.mkdirSync(path.dirname(documentPath), { recursive: true });
fs.copyFileSync(path.resolve(__dirname, '../src/map/webview/event-map.html'), documentPath);

withBrowser(async ({ base, call, evaluate, until, capture, delay, errors }) => {
  await call('Network.enable'); await call('Log.enable');
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__qa = { messages: [], state: null };
    window.ReactNativeWebView = { postMessage(raw) {
      const message = JSON.parse(raw); window.__qa.messages.push(message);
      if (message.type === 'viewport' && window.__qa.state) {
        Object.assign(window.__qa.state, {center:message.center,zoom:message.zoom});
        window.postMessage(JSON.stringify(window.__qa.state), '*');
      }
    }};
  ` });
  await call('Page.navigate', { url: base + '/__qa-map-expo-go.html' });
  await until(`window.__qa.messages.some(message => message.type === 'ready')`);
  const maliciousTitle = '</script><img src=x onerror="window.__injected=true">';
  const state = { events: [
    { id: 'one', title: 'Map event one', latitude: 44.4323, longitude: 26.1063, live: true },
    { id: 'two', title: maliciousTitle, latitude: 44.4323, longitude: 26.1083, live: false },
    { id: 'three', title: 'Map event three', latitude: 44.4723, longitude: 26.1663, live: false },
  ], center: { latitude: 44.4323, longitude: 26.1063 }, zoom: 13,
    scope:'visible', dataRevision:1, selected: null, location: null, focus: null, attributionBottom: 240, reducedMotion: false,
    label: 'Events map', clusterLabel: '{count} events' };
  await evaluate(`window.__qa.state=${JSON.stringify(state)};window.postMessage(JSON.stringify(window.__qa.state),'*')`);
  await until(`document.querySelector('.spottr-map-cluster-count')?.textContent==='2'`);
  await until(`document.querySelector('.maplibregl-ctrl-attrib')?.textContent.includes('OpenFreeMap')`, 30000);
  await until(`window.__qa.messages.some(message=>message.type==='error'&&message.failed===false)`, 45000);
  assert.equal(await evaluate(`document.querySelector('.maplibregl-ctrl-bottom-right').style.bottom`), '240px');
  await evaluate(`document.querySelector('.spottr-map-cluster').click()`);
  await until(`document.querySelectorAll('.spottr-map-pin').length===3&&Number(document.getElementById('map').dataset.zoom)>13`);
  assert.equal(await evaluate(`document.querySelector('[data-testid="map-pin-two"]').title`), maliciousTitle);
  assert.equal(await evaluate(`!!window.__injected`), false);
  await evaluate(`window.__qa.messages=[];document.querySelector('[data-testid="map-pin-two"]').click()`);
  assert.deepEqual(await evaluate(`window.__qa.messages.filter(message=>message.type==='select')`), [{ type: 'select', id: 'two', scope: 'visible', dataRevision: 1 }]);
  await evaluate(`window.__qa.state.selected='two';window.postMessage(JSON.stringify(window.__qa.state),'*')`);
  await until(`document.querySelector('[data-testid="map-pin-two"]').dataset.selected==='true'`);
  assert.equal(await evaluate(`window.__qa.messages.some(message=>message.type==='point'&&message.point&&Number.isFinite(message.point.x)&&Number.isFinite(message.point.y))`), true);
  await evaluate(`window.__qa.state.focus={id:'three',revision:1};window.__qa.state.selected='three';window.postMessage(JSON.stringify(window.__qa.state),'*')`);
  await until(`Math.abs(Number(document.getElementById('map').dataset.latitude)-44.4723)<.001&&Number(document.getElementById('map').dataset.pitch)>=49`);
  await delay(2000);
  await capture('map-expo-go-focus');
  await evaluate(`Object.assign(window.__qa.state,{center:{latitude:44.4323,longitude:26.1063},zoom:14,location:{latitude:44.4323,longitude:26.1063}});window.postMessage(JSON.stringify(window.__qa.state),'*')`);
  await until(`document.querySelector('.spottr-map-location')&&Math.abs(Number(document.getElementById('map').dataset.zoom)-14)<.01`);
  await evaluate(`window.__qa.state.dataRevision=2;window.__qa.state.events=window.__qa.state.events.filter(event=>event.id!=='two');window.__qa.state.location=null;window.__qa.state.reducedMotion=true;window.__qa.state.focus={id:'one',revision:2};window.postMessage(JSON.stringify(window.__qa.state),'*')`);
  await until(`document.querySelector('[data-testid="map-pin-one"]')&&!document.querySelector('[data-testid="map-pin-two"]')&&!document.querySelector('.spottr-map-location')&&Number(document.getElementById('map').dataset.zoom)>=18`);
  await evaluate(`window.postMessage(JSON.stringify({...window.__qa.state,dataRevision:1,events:${JSON.stringify(state.events)}}),'*')`);
  await delay(150);
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="map-pin-two"]')`), false, 'Late catalogue snapshots cannot restore removed events');
  await evaluate(`{const {events,...patch}=window.__qa.state;window.postMessage(JSON.stringify({...patch,selected:'one'}),'*');}`);
  await until(`document.querySelector('[data-testid="map-pin-one"]').dataset.selected==='true'`);
  await evaluate(`{const p=window.__qa.state; p.dataRevision=3;p.focus=null;
    p.events=[p.events.find(row=>row.id==='one'),{...p.events.find(row=>row.id==='one'),id:'same',title:'Second party',live:false}];
    window.postMessage(JSON.stringify(p),'*');}`);
  await until(`document.querySelector('[data-testid="map-pin-same"]') && document.querySelector('[data-testid="map-pin-one"]')`);
  assert.equal(await evaluate(`document.querySelectorAll('.spottr-map-connectors').length`),0);
  const buttons=await evaluate(`['one','same'].map(id=>{const el=document.querySelector('[data-testid="map-pin-'+id+'"]'),r=el.getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2,label:el.getAttribute('aria-label')};})`);
  assert.ok(Math.hypot(buttons[1].x-buttons[0].x,buttons[1].y-buttons[0].y)>=44);
  assert.match(buttons[0].label,/live/i);assert.equal(buttons[1].label,'Second party');
  for(const [index,id] of ['same','one'].entries()){
    const {x,y}=buttons[1-index];
    await call('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
    await until(`window.__qa.messages.some(m=>m.type==='group' && m.dataRevision===3 && m.frontId==='${id}' && m.ids.length===2)`);
  }
  await capture('map-expo-go-colocated-pins');
  assert.equal(await evaluate(`document.querySelectorAll('.maplibregl-canvas').length`), 1);
  assert.deepEqual(errors, []);
  await call('Page.navigate',{url:'about:blank'});
  await until(`location.href==='about:blank' && document.readyState==='complete'`);
  await call('Page.close');
  console.log('PASS Expo Go document: clusters, two individually tapped ground slots, LIVE, selection bridge, focus, late data and reduced motion');
}).catch(error => { console.error(error); process.exitCode = 1; });

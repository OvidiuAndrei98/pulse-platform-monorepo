const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./browser-harness.cjs');

// Coordinates and IDs from the public staging catalogue, with a controlled LIVE clock.
const center = { latitude: 44.4256454, longitude: 26.1036792 };
const pair = [
  { ...center, id: 'aafb7098-db23-43ac-b91e-2ec6772179e9', title: 'AFTER DARK', live: true },
  { ...center, id: '88f279ab-23e5-495c-add2-21af2b59cac1', title: 'POOL PARTY', live: false },
];
const reference = { ...center, longitude: center.longitude + .0007, id: 'reference', title: 'Reference', live: false };
const root = path.resolve(__dirname, '../../../.dev/map-ground-slots');
fs.mkdirSync(root, { recursive: true });
fs.copyFileSync(path.resolve(__dirname, '../src/map/webview/event-map.html'), path.join(root, 'map.html'));
process.env.SPOTTR_WEB_DIST = root;

withBrowser(async ({ base, call, evaluate, until, delay, capture, errors }) => {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.messages=[];window.ReactNativeWebView={postMessage:s=>messages.push(JSON.parse(s))};
    window.setMap=patch=>{Object.assign(window.state,patch);window.postMessage(JSON.stringify(state),'*');};
    window.pin=id=>document.querySelector('[data-testid="map-pin-'+id+'"]');
    window.tip=id=>new DOMPoint(16,32.5).matrixTransform(pin(id).querySelector('.spottr-ios-pin-body').getScreenCTM());
  ` });
  await call('Page.navigate', {url:base+'/map.html'});
  await until('messages.some(m=>m.type==="ready")');
  const [after,pool] = pair.map(e => e.id);
  const ids = JSON.stringify([after,pool]);
  const state = { events:[...pair, reference], center, zoom:17.5, location:center, selected:after, focus:null,
    attributionBottom:12, pinMotionActive:true, reducedMotion:true, label:'Events map', clusterLabel:'{count} events' };
  await evaluate(`window.state=${JSON.stringify(state)};setMap({});window.pairIds=${ids};`);
  const pins = 'pairIds.every(id=>pin(id))';
  await until(pins);
  const gaps = [];
  for (const zoom of [17.5,18.5,17.5]) {
    await evaluate(`setMap({zoom:${zoom}})`);
    await until(`Number(document.querySelector('#map').dataset.zoom)===${zoom} && ${pins}`);
    gaps.push(await evaluate('Math.abs(tip(pairIds[0]).x-tip(pairIds[1]).x)'));
  }
  console.log('AFTER DARK / POOL PARTY separation at zoom 17.5 → 18.5 → 17.5', gaps);
  assert.ok(Math.abs(gaps[1]/gaps[0]-2)<.05, 'Distance between ground positions scales with zoom');
  assert.ok(Math.abs(gaps[0]-gaps[2])<.1, 'Round trip restores the projected separation');
  assert.equal(await evaluate('document.querySelector(".spottr-map-connectors")'), null);
  // MapLibre projects this GPS test marker independently from the discovery
  // renderer. East/west are true map directions, also after rotation and pitch.
  const markerLocations = pair.map(event => {
    const rad = Math.PI / 180, distance = 12 / 6371008.8;
    const lat = center.latitude * rad;
    const delta = Math.atan2(Math.sin(distance) * Math.cos(lat), Math.cos(distance) - Math.sin(lat) ** 2 * Math.cos(distance)) / rad;
    return {latitude:Math.asin(Math.sin(lat)*Math.cos(distance))/rad, longitude:center.longitude + (event.live ? delta : -delta)};
  });
  const checkProjectedTips = async () => {
    for (let i=0; i<pair.length; i++) {
      await evaluate(`setMap({location:${JSON.stringify(markerLocations[i])}})`);
      await until(`(() => {
        const p=pin(pairIds[${i}]) && tip(pairIds[${i}]);
        const r=document.querySelector('.spottr-map-location')?.getBoundingClientRect();
        return p && r && Math.hypot(p.x-r.x-r.width/2,p.y-r.y-r.height/2)<1.25;
      })()`);
    }
  };
  await checkProjectedTips();
  for (const event of pair) {
    const id = JSON.stringify(event.id);
    const point = await evaluate(`(()=>{const r=pin(${id}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
    await until(`messages.filter(m=>m.type==='group').at(-1)?.frontId===${id}`);
    assert.equal(await evaluate(`pin(${id}).dataset.live`), String(event.live));
  }
  const readTips = () => evaluate('pairIds.map(id=>[tip(id).x,tip(id).y])');
  const before = await readTips();
  await evaluate(`setMap({events:${JSON.stringify([pair[0]])},scope:'one'})`);
  await until(`pin(${JSON.stringify(after)})&&!pin(${JSON.stringify(pool)})`);
  assert.deepEqual(await evaluate('pairIds.slice(0,1).map(id=>[tip(id).x,tip(id).y])'), before.slice(0,1));
  await evaluate(`setMap({events:${JSON.stringify([...pair].reverse())},scope:'both',location:null})`);
  await until(pins);
  assert.deepEqual(await readTips(), before);
  await capture('map-v6-after-dark-pool-party');
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:200,y:300,button:'right',buttons:2,clickCount:1});
  for(let i=1;i<=5;i++) await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:200+i*4,y:300-i*5,button:'right',buttons:2});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:220,y:275,button:'right',clickCount:1});
  await until("Math.abs(Number(document.querySelector('#map').dataset.pitch)-45)>1");
  await checkProjectedTips();
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:140,y:340,button:'left',buttons:1,clickCount:1});
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:176,y:360,button:'left',buttons:1});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:176,y:360,button:'left',clickCount:1});
  await delay(350);
  await evaluate("Object.assign(state, {center:messages.filter(m=>m.type==='viewport').at(-1).center});");
  await checkProjectedTips();
  await evaluate('setMap({zoom:15.5})');
  await until('document.querySelector("[data-testid=map-cluster-2]") && !pairIds.some(id=>pin(id))').catch(async error => {
    console.log(await evaluate('Array.from(document.querySelectorAll(".spottr-map-cluster,.spottr-map-pin"),e=>[e.dataset.testid,e.title])'));
    throw error;
  });
  assert.deepEqual(errors, []);
  await call('Page.navigate',{url:'about:blank'});
  await until("location.href === 'about:blank' && document.readyState === 'complete'");
  console.log('PASS real colocated event fixture: ground projection through zoom, pan, pitch/rotation; per-event tap/LIVE, retained slots and density cluster');
}).catch(error=>{console.error(error);process.exitCode=1;});

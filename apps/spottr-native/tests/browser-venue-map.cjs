// WebView document regression. The map, camera, shaders, input and bridge are
// the app's. Only the API payloads and React Native message receiver are fixtures.
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const { withBrowser } = require('./browser-harness.cjs');
const design = require('../../../api/internal/venues/testdata/venue_v2.json');
const artifacts = path.resolve(__dirname, '../artifacts');
const folder = path.join(artifacts, 'venue-document');
fs.mkdirSync(folder, { recursive: true });
process.env.SPOTTR_WEB_DIST = folder;
fs.copyFileSync(
  path.resolve(__dirname, '../src/map/webview/event-map.html'),
  path.join(folder, 'index.html'),
);

const anchor = design.anchor;
const rad = Math.PI / 180,
  phi = anchor.latitude * rad,
  e = 0.0066943799901413165,
  q = 1 - e * Math.sin(phi) ** 2;
const n = (6378137 * rad) / Math.sqrt(q);
const at = (x, y) => ({
  longitude: anchor.longitude + x / (n * Math.cos(phi)),
  latitude: anchor.latitude + y / ((n * (1 - e)) / q),
});
const now = Date.now();
function edition(i, point, venueDesign) {
  return {
    ...point,
    id: 'edition-' + i,
    venueId: 'club-' + i,
    title: 'Fixture ' + i,
    status: 'published',
    venueDesign,
    live: i % 3 === 0,
    startTime: new Date(now + (i % 3 === 0 ? -1 : 1) * 3600000).toISOString(),
    endTime: new Date(now + 7200000).toISOString(),
  };
}

withBrowser(async ({ base, call, evaluate, until, delay, capture, errors, onCDPEvent }) => {
  const results = {
    browser: (await call('Browser.getVersion')).product,
    viewport: [390, 844],
    metrics: [],
    tileResponses: 0,
    tileTypes: {},
  };
  const save = () =>
    fs.writeFileSync(path.join(artifacts, 'venue-map.json'), JSON.stringify({ ...results, errors }, null, 2));
  await call('Network.enable');
  onCDPEvent(({ method, params }) => {
    if (
      method === 'Network.responseReceived' &&
      params.response.url.startsWith('https://tiles.openfreemap.org/') &&
      params.response.status === 200
    ) {
      results.tileResponses++;
      const type = params.response.mimeType;
      results.tileTypes[type] = (results.tileTypes[type] ?? 0) + 1;
    }
  });
  await call('Page.addScriptToEvaluateOnNewDocument', {
    source: `
 const qa=window.qa={messages:[],uploads:0,triangles:0,draws:0,meshes:new Set()};
 const canvas=CanvasRenderingContext2D.prototype,drawImage=canvas.drawImage;
 canvas.drawImage=function(image){
   if(this.canvas.width===1024&&image?.src?.startsWith('data:image/jpeg;base64,'))qa.localLogo=true;
   return drawImage.apply(this,arguments)
 };
 window.ReactNativeWebView={postMessage:s=>qa.messages.push(JSON.parse(s))};
 const gl=WebGL2RenderingContext.prototype,source=gl.shaderSource,attach=gl.attachShader,use=gl.useProgram,draw=gl.drawArrays,upload=gl.texImage2D;
 const shaders=new WeakSet(), programs=new WeakSet(), active=new WeakSet();
 const find=gl.getUniformLocation,set=gl.uniformMatrix4fv,projections=new WeakSet();
 gl.getUniformLocation=function(program,name){
  const u=find.apply(this,arguments);
  if(name==="projection"&&u&&programs.has(program))projections.add(u);
  return u;
 };
 gl.uniformMatrix4fv=function(u,transpose,m){
  if(qa.room&&projections.has(u))qa.matrix=Array.from(m);
  return set.apply(this,arguments)
 };
 const bind=gl.bindVertexArray,dispose=gl.deleteVertexArray;
 gl.bindVertexArray=function(vao){if(vao&&active.has(this))qa.meshes.add(vao);return bind.apply(this,arguments)};
 gl.deleteVertexArray=function(vao){qa.meshes.delete(vao);return dispose.apply(this,arguments)};
 window.addEventListener('webglcontextlost',()=>qa.meshes.clear(),true);
 gl.shaderSource=function(s,t){if(t.includes('sampler2D atlas')&&t.includes('in vec3 tint'))shaders.add(s);return source.apply(this,arguments)};
 gl.attachShader=function(p,s){if(shaders.has(s))programs.add(p);return attach.apply(this,arguments)};
 gl.useProgram=function(p){if(programs.has(p))active.add(this);else active.delete(this);return use.apply(this,arguments)};
 gl.drawArrays=function(type,start,count){if(active.has(this)&&type===this.TRIANGLES&&count){
  qa.draws++;qa.triangles+=count/3;qa.first??=performance.now();
 }return draw.apply(this,arguments)};
 gl.texImage2D=function(){if(arguments[5] instanceof HTMLCanvasElement&&arguments[5].width===1024)qa.uploads++;return upload.apply(this,arguments)};
 qa.patch=patch=>{qa.state={...qa.state,...patch,dataRevision:(qa.state?.dataRevision??0)+1};qa.sent=performance.now();qa.first=null;
  window.postMessage(JSON.stringify(qa.state),'*')};
 qa.start=()=>{qa.samples=[];qa.triangles=0;qa.measuring=true;qa.last=performance.now();
  function frame(t){if(!qa.measuring)return;if(t>qa.last)qa.samples.push(t-qa.last);qa.last=t;requestAnimationFrame(frame)}
  requestAnimationFrame(frame)};
 qa.stop=()=>{qa.measuring=false;const values=qa.samples.sort((a,b)=>a-b),p=x=>values[Math.min(values.length-1,Math.floor(values.length*x))];
 return {frames:values.length,slow:values.filter(t=>t>17).length,p50:p(.5),p95:p(.95),p99:p(.99),over33:values.filter(t=>t>33.3).length,
 over50:values.filter(t=>t>50).length,triangles:qa.triangles,heap:performance.memory?.usedJSHeapSize,
 firstDrawMs:qa.first?qa.first-qa.sent:null,detailUploads:qa.uploads,drawCalls:qa.draws,modelCount:qa.meshes.size,elapsed:performance.now()-qa.sent}};
 `,
  });
  await call('Page.navigate', { url: base });
  await until('window.qa?.messages.some(m=>m.type==="ready")', 30000);
  const patch = (next) => evaluate('qa.patch(' + JSON.stringify(next) + ')');
  const first = edition(0, at(0, 0), design);
  const center = at(12, 10);
  const pin = 'document.querySelector(\'[data-testid="map-pin-edition-0"]\')';
  const click = async (x, y) => {
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  try {
    await patch({
      scope: 'single',
      events: [first],
      center,
      zoom: 13,
      selected: null,
      location: null,
      focus: null,
      attributionBottom: 20,
      reducedMotion: true,
      label: 'Map',
      clusterLabel: '{count} events',
    });
    await until(pin, 30000);
    await patch({ zoom: 18.5 });
    await until('qa.draws>0 && !' + pin, 45000);
    await until('qa.messages.some(m=>m.type==="error"&&m.failed===false)', 45000);
    await delay(4500);
    await capture('venue-public-active');
    await click(195, 422);
    await until('qa.messages.some(m=>m.type==="select"&&m.id==="edition-0")');
    results.hit = true;
    const before = await evaluate('qa.uploads');
    await patch({
      events: [
        { ...first, venueDesign: { ...design, geometryRevision: 2, facade: '#14cfa6', sign: 'Fațadă' } },
      ],
    });
    await until('qa.uploads>' + before);
    await delay(1100);
    await capture('venue-public-revised');
    results.rebuilt = true;
    const logoEventId = 'facade00-13c4-435a-8708-c50ff994f6d1';
    const bannerUrl = await evaluate(`(()=>{
      const tile=document.createElement('canvas'),c=tile.getContext('2d');
      tile.width=200;tile.height=80;c.fillStyle='#ffae54';c.fillRect(0,0,200,80);
      return tile.toDataURL('image/jpeg');
    })()`);
    await patch({
      events: [
        {
          ...first,
          id: logoEventId,
          bannerUrl,
          venueDesign: { ...design, appearance: { ...design.appearance, logoEventId } },
        },
      ],
    });
    await until('qa.localLogo');
    results.localLogo = true;
    const terrace = edition(1, at(0, 0), {
      ...design,
      placement: 'roof',
      zones: [{ id: 'P', kind: 'roof', level: 3, whole: true, polygons: [] }],
      roof: '#498773',
      sign: 'Terasă',
      decor: [],
    });
    await patch({ events: [first, terrace] });
    await until('qa.first');
    await delay(800);
    await capture('venue-public-shared');
    const tap = async (x, y) => {
      await evaluate('qa.messages=[]');
      await click(x, y);
      await until('qa.messages.some(m=>m.type==="select"||m.type==="group")');
      const hit = await evaluate('qa.messages.find(m=>m.type==="select"||m.type==="group")');
      return hit.type === 'group' ? hit.ids.sort() : [hit.id];
    };
    results.terrace = await tap(160, 350);
    results.shopfront = await tap(132, 464);
    results.common = await tap(258, 434);
    assert.deepEqual(results.terrace, ['edition-1']);
    assert.deepEqual(results.shopfront, ['edition-0']);
    assert.deepEqual(results.common, ['edition-0', 'edition-1']);
    await patch({ events: [{ ...first, locationDisputed: true }] });
    await delay(200);
    assert.equal(await evaluate('Boolean(' + pin + ')'), false);
    await evaluate('qa.messages=[]');
    await click(195, 422);
    await until('qa.messages.some(m=>m.type==="select"&&m.id===null)');
    assert.equal(await evaluate('qa.messages.some(m=>m.id==="edition-0")'), false);
    await patch({ events: [first], zoom: 12 });
    await until(pin);
    await delay(2600);
    await capture('venue-public-pin');
    await patch({ zoom: 18.5 });
    await until('qa.first && !' + pin);
    await delay(1500);
    results.zoomRestored = true;
    const context =
      await evaluate(`(()=>{const canvas=document.querySelector('canvas.maplibregl-canvas'),gl=canvas.getContext('webgl2');
    const info=gl.getExtension('WEBGL_debug_renderer_info');
    qa.extension=gl.getExtension('WEBGL_lose_context');
    return {gpu:info&&gl.getParameter(info.UNMASKED_RENDERER_WEBGL),lose:!!qa.extension};
  })()`);
    results.gpu = context.gpu;
    if (context.lose) {
      await evaluate('qa.first=null;qa.extension.loseContext()');
      await delay(400);
      await evaluate('qa.extension.restoreContext()');
      await until('qa.first && !' + pin, 30000);
      results.contextRestored = true;
      await delay(2500);
    }
    save();
    if (process.env.SPOTTR_PROFILE_VENUES === '1') {
      // Exercise actual add/remove hooks and count only VAOs bound by the
      // venue shader. Context loss invalidates all handles at once.
      for (let cycle = 0; cycle < 20; cycle++) {
        await patch({ events: [] });
        await until('qa.meshes.size===0');
        await patch({ events: [first] });
        await until('qa.meshes.size===1');
      }
      results.reopenCycles = 20;
      // Compact footprints keep the full 10x10 grid inside this one city block.
      const ring = [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5, y: 5 },
        { x: 0, y: 5 },
      ];
      const silhouettes = Array.from({ length: 100 }, (_, i) => {
        const point = at(12 + ((i % 10) - 5) * 6, 10 + (Math.floor(i / 10) - 5) * 6);
        const gate = { x: 2.5, y: 0 },
          segment = '0,0:5000,0';
        const longitude = point.longitude + 2.5 / (n * Math.cos(phi));
        return edition(i, point, {
          ...design,
          anchor: { ...anchor, ...point },
          footprint: ring,
          host: {
            ...design.host,
            id: 'parcel-' + i,
            levelHeights: [4],
            polygons: [{ outer: ring, holes: [] }],
          },
          zones: [{ id: 'P', kind: 'indoor', whole: true, level: 0, polygons: [] }],
          levels: 1,
          decor: [],
          door: gate,
          segment,
          appearance: { signSegment: segment },
          entrance: {
            ...design.entrance,
            point: gate,
            segment,
            start: ring[0],
            end: ring[1],
            latitude: point.latitude,
            longitude,
          },
        });
      });
      for (const count of [1, 8, 24, 30, 100])
        for (const enabled of [false, true]) {
          const events = silhouettes
            .slice(0, count)
            .map((row) => (enabled ? row : { ...row, venueDesign: undefined }));
          await evaluate('qa.draws=qa.uploads=0');
          await patch({ events, zoom: 18, center, scope: 'batch-' + count + enabled });
          await until('qa.meshes.size===' + (enabled ? Math.min(count, 24) : 0), 20000);
          await delay(550);
          await evaluate('qa.draws=0;' + (enabled ? '' : 'qa.first=null;') + 'qa.start()');
          const drag = (type, x) =>
            call('Input.dispatchMouseEvent', {
              type,
              x,
              y: 260,
              button: 'left',
              buttons: type === 'mouseReleased' ? 0 : 1,
              clickCount: 1,
            });
          await drag('mousePressed', 180);
          for (let i = 0; i < 32; i++) {
            await drag('mouseMoved', 180 + Math.round(Math.sin((i * Math.PI) / 16) * 18));
            await delay(25);
          }
          await drag('mouseReleased', 180);
          const data = await evaluate('qa.stop()');
          results.metrics.push({ count, enabled, bytes: Buffer.byteLength(JSON.stringify(events)), ...data });
          assert.ok(data.frames > 0);
          assert.equal(data.modelCount, enabled ? Math.min(count, 24) : 0);
          if (!enabled) assert.equal(data.drawCalls, 0);
          save();
        }
    }
    // Use the same v3 snapshot accepted by the API and reopened in Studio.
    // Aim at the skylight in the actual shader projection, not the street pin.
    const room = require('../../../api/internal/venues/testdata/venue_room_v3.json');
    const focus = { latitude: room.anchor.latitude + 9 / 111111, longitude: room.anchor.longitude + 11 / 79500 };
    const published = edition(3, {latitude:room.anchor.latitude,longitude:room.anchor.longitude},room);
    await evaluate('qa.room=true');
    await patch({ events: [published], center: focus, zoom: 19, selected: null });
    await until('qa.matrix && qa.first && qa.meshes.size === 1');
    await delay(1900);
    const matrix = await evaluate('qa.matrix');
    const project = i => matrix[i]*15 + matrix[i+4]*14.4 + matrix[i+8]*25.7 + matrix[i+12];
    const x = 195 * (1 + project(0)/project(3));
    const y = 422 * (1 - project(1)/project(3));
    await capture('venue-public-room');
    assert.ok(x > 0 && x < 390 && y > 0 && y < 844, 'room in view ' + [x,y]);
    results.room = await tap(x,y);
    assert.deepEqual(results.room, ['edition-3']);
    assert.deepEqual(errors, []);
    console.log('PASS public venue WebView document', JSON.stringify(results));
  } finally {
    save();
    if (errors.length) console.error(errors);
    await capture('venue-public-last');
    // Drop the worker and compositor surfaces before Chrome flushes the
    // isolated profile, which can take longer on a busy Windows host.
    await call('Page.close');
    await delay(1200);
  }
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

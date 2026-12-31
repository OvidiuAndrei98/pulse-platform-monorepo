// Run sync-map-assets first. Exercise the exact HTML shipped in WebView in
// Chromium. Tile traffic is deliberately blocked, including worker requests.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser-harness.cjs');

withBrowser(async ({ call, evaluate, until, capture, errors }) => {
  const page = readFileSync(join(__dirname, '../src/map/webview/venue-map.html'), 'utf8');
  await call('Network.enable');
  await call('Network.setBlockedURLs', { urls: ['https://*', 'http://*'] });
  const { frameTree } = await call('Page.getFrameTree');
  const html = page.replace('<body>', `<body><script>
    window.inbox = [];
    window.workers = [];
    window.Worker = new Proxy(Worker, { construct(target, args) {
      workers.push(String(args[0])); return Reflect.construct(target, args);
    } });
    window.ReactNativeWebView = {postMessage: raw => inbox.push(raw === 'ready' ? raw : JSON.parse(raw))};
    </script>`);
  await call('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
  await until('inbox[0] === "ready"');
  const anchor = { latitude: 44.4321, longitude: 26.1061, locationRevision: 1, axes: 'ENU', units: 'm' };
  async function render(revision, ro, target = 'window') {
    const spec = { anchor, mode: 'draw', plan: true, live: false, ro, draft: [{ x: 0, y: 0 }, { x: 9, y: 7 }] };
    const envelope = JSON.stringify(JSON.stringify({ revision, spec }));
    await evaluate(target + '.dispatchEvent(new MessageEvent("message",{data:' + envelope + '}))');
  }
  await render(1, false);
  await until('document.querySelector("#map canvas.maplibregl-canvas")?.clientHeight > 240');
  await until('workers.length > 0');
  assert.ok(await evaluate('workers.every(url=>url.startsWith("blob:"))'));
  await evaluate('document.querySelector("[aria-label=Expand]")?.click()');
  await until('inbox.some(m=>m.revision === 1 && m.action?.control === "expand")');
  await render(2, true, 'document');
  await render(1, false);
  assert.equal(await evaluate('document.getElementById("map").getAttribute("aria-label")'), 'Harta clubului');
  assert.equal(await evaluate('document.querySelectorAll("canvas.maplibregl-canvas").length'), 1);
  await capture('club-webview-map-offline');
  for (const type of ['mousePressed', 'mouseReleased']) {
    await call('Input.dispatchMouseEvent', { type, x: 201, y: 423, button: 'left', clickCount: 1 });
  }
  await until('inbox.some(m=>m.revision === 2 && m.action?.kind === "point")');
  await evaluate('dispatchEvent(new Event("pagehide"))');
  assert.equal(await evaluate('document.querySelectorAll("#map canvas").length'), 0);
  assert.deepEqual(errors.filter(e => !/network|fetch|ERR_BLOCKED_BY_CLIENT|Failed to load/i.test(e)), []);
  console.log('PASS isolated WebView map HTML, blob workers, controls, touch point, disposal');
}).catch(error => { console.error(error); process.exitCode = 1; });

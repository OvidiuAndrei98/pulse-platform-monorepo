// Run after tools/sync-map-assets.cjs. Exercise actual WebView input/GL on a
// synthetic project. Read the matrix from GL only to locate the test targets.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { withBrowser } = require('./browser-harness.cjs');
const design = require('../../../api/internal/venues/testdata/venue_v2.json');
const folder = path.resolve(__dirname, '../artifacts/room-document');
fs.mkdirSync(folder, { recursive: true });
process.env.SPOTTR_WEB_DIST = folder;
fs.copyFileSync(
  path.resolve(__dirname, '../src/map/webview/venue-map.html'),
  path.join(folder, 'index.html'),
);
const setup = () => {
  window.inbox = [];
  window.ReactNativeWebView = { postMessage: (s) => inbox.push(s === 'ready' ? s : JSON.parse(s)) };
  // Read the selected footprint in CSS pixels from the plan overlay.
  const canvas = CanvasRenderingContext2D.prototype;
  for (const key of ['beginPath', 'moveTo', 'lineTo', 'fill']) {
    const original = canvas[key];
    canvas[key] = function (...args) {
      if (key === 'beginPath') this.selectionPath = [];
      if (key === 'moveTo' || key === 'lineTo') this.selectionPath?.push(args);
      if (key === 'fill' && this.selectionPath?.length === 4 && this.fillStyle === '#a82b57') {
        window.selectedCenter = [0, 1].map((axis) =>
          this.selectionPath.reduce((sum, p) => sum + p[axis] / 4, 0),
        );
      }
      return original.apply(this, args);
    };
  }
  const gl = WebGL2RenderingContext.prototype,
    uniform = gl.uniformMatrix4fv,
    find = gl.getUniformLocation;
  const keys = new WeakSet();
  gl.getUniformLocation = function (program, name) {
    const u = find.apply(this, arguments);
    if (name === 'projection' && u) keys.add(u);
    return u;
  };
  gl.uniformMatrix4fv = function (u, transpose, m) {
    if (keys.has(u)) window.matrix = Array.from(m);
    return uniform.apply(this, arguments);
  };
};
withBrowser(async ({ call, base, evaluate, until, capture, errors, delay }) => {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: '(' + setup.toString() + ')()' });
  await call('Emulation.setDeviceMetricsOverride', {
    width: 960,
    height: 680,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await call('Page.navigate', { url: base });
  await until('window.inbox?.[0]==="ready"');
  const anchor = design.anchor;
  const area = {
    kind: 'roof',
    level: 3,
    id: 'roof',
    whole: true,
    polygons: [],
    spaces: [
      {
        id: 'salon',
        enclosure: 'closed',
        clearHeight: 3.2,
        roof: 'skylight',
        walls: [],
        door: { segment: '3000,15000:3000,5000', width: 2.3, type: 'sliding', fraction: 0.5 },
        footprint: {
          outer: [
            { x: 3, y: 5 },
            { x: 21, y: 5 },
            { x: 21, y: 15 },
            { x: 3, y: 15 },
          ],
          holes: [],
        },
      },
    ],
  };
  const objects = [7, 12, 17].map((x, i) => ({
    kind: 'tables',
    zoneId: 'roof',
    point: { x, y: 10 },
    rotation: 0,
    scale: 1,
    id: 'item-' + i,
  }));
  const scene = { ...design, schemaVersion: 3, zones: [area], appearance: { objects } };
  let revision = 0;
  const draw = async (params = {}) => {
    const spec = {
      anchor,
      design: scene,
      mode: 'inspect',
      plan: false,
      zone: 'roof',
      roomId: 'salon',
      interior: true,
      live: true,
      ro: false,
      session: 'atelier.' + revision,
      ...params,
    };
    const message = JSON.stringify(JSON.stringify({ spec, revision: ++revision }));
    await evaluate('window.dispatchEvent(new MessageEvent("message",{data:' + message + '}))');
    await delay(300);
  };
  const mouse = (type, x, y) =>
    call('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
    });
  await draw();
  await until('window.matrix&&inbox.some(m=>m.action?.status==="ready")', 30000);
  await delay(900);
  const project = async (x, y, z) => {
    const m = await evaluate('matrix');
    const at = (i) => m[i] * x + m[i + 4] * y + m[i + 8] * z + m[i + 12];
    return [480 * (1 + at(0) / at(3)), 340 * (1 - at(1) / at(3))];
  };
  for (const [i, obj] of objects.entries()) {
    const [x, y] = await project(obj.point.x, obj.point.y, 12.02);
    await mouse('mousePressed', x, y);
    await mouse('mouseReleased', x, y);
    await delay(180);
    const a = await evaluate('inbox.filter(m=>m.action?.kind==="object").at(-1)?.action');
    assert.equal(a?.id, obj.id, 'visible table ' + i + ' at ' + [x, y]);
    await draw({ objectIds: [obj.id] });
    await evaluate('inbox.length=0');
    await mouse('mousePressed', x, y);
    for (let n = 1; n <= 10; n++) await mouse('mouseMoved', x + n * 2, y + 2 * n);
    assert.equal(await evaluate('inbox.filter(m=>m.action?.kind==="object").length'), 0);
    await mouse('mouseReleased', x + 20, y + 20);
    await delay(200);
    const moves = await evaluate('inbox.filter(m=>m.action?.kind==="object")');
    assert.equal(moves.length, 1);
    const move = moves[0].action;
    assert.equal(move.id, obj.id);
    const [startX, startY] = await project(obj.point.x, obj.point.y, 11.35);
    const [endX, endY] = await project(move.point.x, move.point.y, 11.35);
    assert.ok(Math.abs(endX - startX - 20) < 2 && Math.abs(endY - startY - 20) < 2);
    obj.point = move.point;
    await draw({ objectIds: [obj.id] });
    await capture('club-room-drag-' + i);
  }
  await evaluate('document.querySelector("[aria-label=Rotate]").click()');
  await delay(740);
  const [rx, ry] = await project(12, 10, 12.15);
  assert.ok(Math.hypot(rx - 480, ry - 340) < 14, 'keep the room centred during rotation ' + [rx, ry]);
  await draw({ mode: 'visit' });
  await delay(540);
  for (const point of design.host.polygons[0].outer) {
    const [x, y] = await project(point.x, point.y, 0);
    assert.ok(x > 0 && x < 960 && y > 0 && y < 680, 'preview should include the host ' + [x, y]);
  }
  await draw({ plan: true, objectIds: ['item-0'] });
  await delay(650);
  await until('window.selectedCenter');
  const [x, y] = await evaluate('selectedCenter');
  await evaluate('inbox.length=0');
  await call('Emulation.setTouchEmulationEnabled', { enabled: true });
  for (const end of ['touchCancel', 'touchEnd']) {
    await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await call('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 21, y: y + 15 }] });
    await delay(110);
    await call('Input.dispatchTouchEvent', { type: end, touchPoints: [] });
    await delay(150);
    const moves = await evaluate('inbox.filter(m=>m.action?.kind==="object")');
    assert.equal(moves.length, end === 'touchEnd' ? 1 : 0, end);
    if (moves.length) {
      assert.equal(moves[0].action.id, objects[0].id);
      assert.notDeepEqual(moves[0].action.point, objects[0].point);
      objects[0].point = moves[0].action.point;
    }
  }
  await draw({ plan: true, objectIds: ['item-0'] });
  await capture('club-room-plan');
  assert.deepEqual(errors, []);
  console.log(
    'PASS three distinct selections, 3D drag at 11.35m, one bridge commit each, DPR 2, rotate, preview, touchCancel and Plan drag',
  );
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

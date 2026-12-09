const assert = require('node:assert/strict');
const { withBrowser } = require('../../spottr-native/tests/browser-harness.cjs');
const origin = process.env.MAP_TEST_URL || 'http://127.0.0.1:8084';
if (!['localhost', '127.0.0.1'].includes(new URL(origin).hostname)) throw Error('Local preview required');

withBrowser(async ({ call, evaluate, until, delay, capture, errors }) => {
  await call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${function fixture() {
    localStorage.removeItem('pulse_token');
    localStorage.setItem('i18nextLng', 'en');
    const position = { coords: { latitude: 44.4323, longitude: 26.1063, accuracy: 5 } };
    const pending = [], holdGPS = new URLSearchParams(location.search).has('holdGPS');
    window.__mapQA = { releaseLocation: () => pending.splice(0).forEach(success => success(position)) };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: success => holdGPS ? pending.push(success) : success(position) } });
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'granted' }) } });
    const coordinates = [[44.4323, 26.1063], [44.4723, 26.1663], [44.4, 26.08]];
    const events = coordinates.map(([latitude, longitude], n) => ({
      id: '00000000-0000-4000-8000-' + String(n + 1).padStart(12, '0'),
      organizerId: '00000000-0000-4000-8000-000000000099', title: 'Overview ' + String.fromCharCode(65 + n),
      latitude, longitude, category: 'TECHNO', vibe: 'Indoor', city: 'Bucuresti', locationName: 'QA Venue',
      description: 'Synthetic map fixture', startTime: '2020-01-01T20:00:00Z', endTime: '2099-01-02T04:00:00Z',
      ticketTypes: [], lineup: [],
    }));
    const original = window.fetch.bind(window);
    window.fetch = async (input, options) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.href);
      if (!url.pathname.includes('/api/v1/')) return original(input, options);
      const route = url.pathname.split('/api/v1')[1];
      const reply = value => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
      if (route === '/events') return reply(events);
      if (route.endsWith('/social')) return reply({ friends: [], goingCount: 0, interestedCount: 0 });
      if (route === '/promotions/active') return reply([]);
      return reply(events.find(event => route === '/events/' + event.id) || []);
    };
  }.toString()})();` });
  await call('Page.navigate', { url: origin + '/events?view=map' });
  const map = 'document.querySelector("[data-testid=event-map]")';
  const list = 'document.querySelectorAll("[data-nav-scroll=events-map-list] button")';
  const popup = 'document.querySelector(".event-preview-popup")';
  await until(`${map}?.dataset.zoom && ${list}.length===3`, 45_000);
  await delay(500);
  const camera = () => evaluate(`(()=>{const d=${map}.dataset;return {zoom:Number(d.zoom),latitude:Number(d.latitude),longitude:Number(d.longitude),pitch:Number(d.pitch)}})()`);
  const overview = await camera();
  const select = () => evaluate(`${list}[0].click()`);
  const restored = async (expected = overview) => {
    await until(`!${popup} && Math.abs(Number(${map}.dataset.zoom)-${expected.zoom})<.001`, 7000);
    await until(`${list}.length===3`);
    const actual = await camera();
    for (const key of ['latitude', 'longitude', 'pitch']) assert.ok(Math.abs(actual[key] - expected[key]) < .001, key + ' returns to the previous camera');
  };
  await select();
  await until(`${popup} && Number(${map}.dataset.zoom)>17.99 && ${list}.length===1`);
  await capture('next-map-event-focused');
  await evaluate(`${popup}.querySelector('button[aria-label=Close]').click()`);
  await restored();
  await capture('next-map-overview-restored');
  await select();
  await until(`${popup} && Number(${map}.dataset.zoom)>17.99`);
  const blank = await evaluate(`(()=>{const r=${map}.getBoundingClientRect();return {x:r.left+30,y:r.bottom-45}})()`);
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...blank, button: 'left', clickCount: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...blank, button: 'left', clickCount: 1 });
  await restored();
  await select();
  await until(`${popup} && Number(${map}.dataset.zoom)>${overview.zoom + .2}`);
  await evaluate(`${popup}.querySelector('button[aria-label=Close]').click()`);
  await restored();
  await delay(700);
  assert.ok(Math.abs((await camera()).zoom - overview.zoom) < .001, 'Interrupted focus cannot zoom back in after closing');
  await call('Page.navigate', { url: origin + '/events?view=map&holdGPS=1' });
  await until(`${map}?.dataset.zoom && ${list}.length===3`, 45_000);
  const beforeLocation = await camera();
  await select();
  await until(`${popup} && Number(${map}.dataset.zoom)>17.99`);
  await evaluate(`${popup}.querySelector('button[aria-label=Close]').click(); window.__mapQA.releaseLocation()`);
  await restored(beforeLocation);
  assert.deepEqual(errors, []);
  console.log('PASS desktop map: sidebar focus, X/background dismissal, complete camera return, restored event list and interrupted animation');
}).catch(error => { console.error(error); process.exitCode = 1; });

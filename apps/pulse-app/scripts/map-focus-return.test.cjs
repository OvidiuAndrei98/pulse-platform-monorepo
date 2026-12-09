const assert = require('node:assert/strict');
const { test } = require('node:test');
const { hooks, modules } = require('./helpers/qaHarness.cjs');

function fixture({ enabled = true, reduced = false } = {}) {
  const h = hooks();
  const camera = { center: [26.1, 44.4], zoom: 11, bearing: 25, pitch: 45, padding: { top: 5, right: 8, bottom: 10, left: 15 } };
  const original = JSON.parse(JSON.stringify(camera)), flights = [];
  const map = {
    stop() {}, getCenter: () => ({ lng: camera.center[0], lat: camera.center[1] }),
    getZoom: () => camera.zoom, getBearing: () => camera.bearing, getPitch: () => camera.pitch, getPadding: () => camera.padding,
    flyTo: options => flights.push(options),
  };
  const { useMapFocusReturn } = modules({ react: h.react }, { window: { matchMedia: () => ({ matches: reduced }) } }).load('features/events/map/useMapFocusReturn');
  const state = { map, enabled, scope: 'Bucuresti:15' };
  const render = () => h.render(() => useMapFocusReturn(state.map, state.enabled, state.scope));
  return { camera, original, flights, state, render };
}

test('switching focused events retains the original complete camera and restores only once', () => {
  const f = fixture();
  let hook = f.render();
  hook.remember();
  f.camera.center = [26.16, 44.47]; f.camera.zoom = 18; f.camera.pitch = 50;
  f.camera.padding.left = 100;
  hook = f.render(); hook.remember(); hook.restore(); hook.restore();
  assert.equal(f.flights.length, 1);
  const { duration, ...camera } = f.flights[0];
  assert.deepEqual(JSON.parse(JSON.stringify(camera)), f.original);
  assert.equal(duration, 450);
  hook.remember(); hook.restore();
  assert.equal(f.flights[1].zoom, 18, 'The next selection captures its own overview');
});

for (const change of ['scope', 'map', 'mobile']) test(`a ${change} transition discards the old overview`, () => {
  const f = fixture(); f.render().remember();
  if (change === 'scope') f.state.scope = 'Cluj-Napoca:15';
  if (change === 'map') f.state.map = { ...f.state.map };
  if (change === 'mobile') f.state.enabled = false;
  f.render().restore();
  assert.equal(f.flights.length, 0);
});

test('reduced motion restores immediately and mobile focus never creates a return flight', () => {
  const f = fixture({ reduced: true });
  const hook = f.render(); hook.remember(); hook.restore();
  assert.equal(f.flights[0].duration, 0);
  const mobile = fixture({ enabled: false });
  const inert = mobile.render(); inert.remember(); inert.restore();
  assert.equal(mobile.flights.length, 0);
});

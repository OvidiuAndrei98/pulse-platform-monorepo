import assert from 'node:assert/strict';
import test from 'node:test';
import {
  IOS_EVENT_PIN_AURA_BLUR, IOS_EVENT_PIN_AURA_ORIGIN_Y, IOS_EVENT_PIN_HEIGHT,
  IOS_EVENT_PIN_GLOW_RADIUS_X, IOS_EVENT_PIN_GLOW_RADIUS_Y, IOS_EVENT_PIN_GLOW_STOPS,
  IOS_EVENT_PIN_HIT_SIZE, IOS_EVENT_PIN_OFFSET_Y, IOS_EVENT_PIN_SELECTED_HIT_SIZE,
  IOS_EVENT_PIN_OUTLINE_COLOR, IOS_EVENT_PIN_OUTLINE_STROKE, IOS_EVENT_PIN_SELECTED_SCALE,
  IOS_EVENT_PIN_TIP_ORIGIN_Y, IOS_EVENT_PIN_WIDTH,
  LIVE_PIN_AURA_END_MS, LIVE_PIN_AURA_PEAK_MS, LIVE_PIN_AURA_START_MS, LIVE_PIN_GLOW_END_MS, LIVE_PIN_GLOW_MAX_SCALE,
  LIVE_PIN_GLOW_PEAK_MS, LIVE_PIN_GLOW_TRAVEL_MS,
  LIVE_PIN_MAX_SCALE, LIVE_PIN_PERIOD_MS, livePinAuraFrame, pinIsInViewport,
} from '../src/map/liveEventPin';

test('the diffuse LIVE light visibly spreads during the peak, reaches the edge and then fades', () => {
  assert.deepEqual(livePinAuraFrame(0), { glowScale: .18, glowOpacity: 0, auraScale: 1, auraOpacity: 0 });
  assert.equal(LIVE_PIN_AURA_START_MS - LIVE_PIN_GLOW_PEAK_MS, 150);
  assert.equal(livePinAuraFrame(45).glowOpacity, .5);
  assert.equal(livePinAuraFrame(LIVE_PIN_GLOW_PEAK_MS).glowOpacity, 1);
  const handoff = livePinAuraFrame(LIVE_PIN_AURA_START_MS);
  assert.equal(handoff.auraOpacity, 0);
  assert.equal(handoff.glowOpacity, 1);
  assert.equal(IOS_EVENT_PIN_GLOW_RADIUS_X, 11);
  assert.equal(IOS_EVENT_PIN_GLOW_RADIUS_Y, 14.25);
  assert.equal(LIVE_PIN_GLOW_TRAVEL_MS, 495);
  assert.ok(livePinAuraFrame(LIVE_PIN_GLOW_PEAK_MS).glowScale < .45, 'The glow starts visibly in the center');
  assert.ok(.75 * handoff.glowScale > .95, 'The glow approaches the edge as the outer wave starts');
  assert.ok(livePinAuraFrame(350).glowScale > handoff.glowScale, 'The radius keeps growing during the overlap');
  assert.ok(livePinAuraFrame(465).glowScale < LIVE_PIN_GLOW_MAX_SCALE);
  assert.equal(livePinAuraFrame(495).glowScale, LIVE_PIN_GLOW_MAX_SCALE);
  assert.ok(livePinAuraFrame(495).glowOpacity > .15, 'The expansion remains visible near the end of travel');
  assert.ok(livePinAuraFrame(241).auraOpacity > 0);
  const center = IOS_EVENT_PIN_GLOW_STOPS[0];
  const composite = [0xff, 0x00, 0x50].map((base, i) => {
    const tint = Number.parseInt(center.color.slice(1 + i * 2, 3 + i * 2), 16);
    return Math.round(base * (1 - center.opacity) + tint * center.opacity);
  });
  assert.deepEqual(composite, [0xff, 0x55, 0x78]);
  assert.ok(IOS_EVENT_PIN_GLOW_STOPS.every(stop => stop.color === center.color));
  assert.ok(IOS_EVENT_PIN_GLOW_STOPS.find(stop => stop.offset === .5)!.opacity >= .45);
  assert.equal(IOS_EVENT_PIN_GLOW_STOPS.at(-1)?.opacity, 0);
  assert.ok(IOS_EVENT_PIN_GLOW_STOPS.every((stop, i, stops) => i === 0 || stop.opacity < stops[i - 1]!.opacity), 'The tint falls away from the center with no ring');
  assert.ok(livePinAuraFrame(300).glowOpacity > 0);
  assert.ok(livePinAuraFrame(300).auraOpacity > 0);
  assert.equal(livePinAuraFrame(LIVE_PIN_AURA_PEAK_MS).auraOpacity, .42);
  assert.equal(livePinAuraFrame(LIVE_PIN_GLOW_END_MS).glowOpacity, 0);
  const end = livePinAuraFrame(LIVE_PIN_AURA_END_MS);
  assert.equal(end.auraScale, LIVE_PIN_MAX_SCALE);
  assert.equal(end.auraOpacity, 0);
  assert.deepEqual(livePinAuraFrame(LIVE_PIN_PERIOD_MS - 1), end);
  let last = livePinAuraFrame(0);
  for (let ms = 1; ms <= LIVE_PIN_AURA_END_MS; ms++) {
    const now = livePinAuraFrame(ms);
    assert.ok(now.glowScale >= last.glowScale);
    assert.ok(now.auraScale >= last.auraScale && now.auraScale <= LIVE_PIN_MAX_SCALE);
    assert.ok(ms <= 350 ? now.auraOpacity >= last.auraOpacity : now.auraOpacity <= last.auraOpacity);
    last = now;
  }
});

test('115% artwork preserves the original hitbox, visible tip and room inside the SVG filter', () => {
  assert.ok(Math.abs(IOS_EVENT_PIN_WIDTH / 28 - 1.15) < 1e-10);
  assert.ok(Math.abs(IOS_EVENT_PIN_HEIGHT / 32 - 1.15) < 1e-10);
  assert.deepEqual([IOS_EVENT_PIN_HIT_SIZE, IOS_EVENT_PIN_SELECTED_HIT_SIZE], [44, 48]);
  // Quadratic Bézier Q16 33 15 32 reaches its maximum halfway through.
  const tip = .25 * 32 + .5 * 33 + .25 * 32;
  const units = IOS_EVENT_PIN_WIDTH / 32;
  const y = IOS_EVENT_PIN_HEIGHT / 2 + (tip - 18) * units;
  assert.ok(Math.abs(IOS_EVENT_PIN_OFFSET_Y - IOS_EVENT_PIN_HEIGHT / 2 + y) < 1e-10);
  assert.ok(Math.abs(IOS_EVENT_PIN_TIP_ORIGIN_Y - y) < 1e-10, 'Selection scales around the visible tip');
  assert.equal(IOS_EVENT_PIN_SELECTED_SCALE, 1.15);
  assert.equal(IOS_EVENT_PIN_OUTLINE_COLOR, '#FFF4F7');
  assert.ok(Math.abs(IOS_EVENT_PIN_OUTLINE_STROKE * units * IOS_EVENT_PIN_SELECTED_SCALE / 2 - 1) < 1e-10, 'Clipped stroke is 1 pt inside the selected silhouette');
  // Scaling never changes the viewBox. A three-sigma Gaussian tail fits inside
  // its shortest margin, between the visible tip and the viewport bottom.
  assert.ok(3 * IOS_EVENT_PIN_AURA_BLUR < 36 - tip);
  assert.ok(IOS_EVENT_PIN_AURA_ORIGIN_Y > IOS_EVENT_PIN_HEIGHT / 2);
});

test('native aura culling tolerates unknown bounds and longitude wrap', () => {
  assert.ok(pinIsInViewport(44, 26));
  assert.ok(pinIsInViewport(44, 26, [25, 43, 27, 45]));
  assert.ok(!pinIsInViewport(44, 28, [25, 43, 27, 45]));
  assert.ok(!pinIsInViewport(42, 26, [25, 43, 27, 45]));
  assert.ok(pinIsInViewport(0, -175, [170, -10, -170, 10]));
  assert.ok(!pinIsInViewport(0, 0, [170, -10, -170, 10]));
});

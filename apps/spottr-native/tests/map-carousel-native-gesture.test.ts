import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { createMapCarouselResponder, type MapCarouselDisplay, type MapCarouselMotionValue } from '../src/map/mapCarouselResponder';

const source = transformSync(readFileSync(new URL('../src/map/MapEventsDeck.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'cjs' }).code;
function route(os: string, expoGo: boolean) {
  const loaded: string[] = [], module = { exports: {} as Record<string, unknown> };
  runInNewContext(source, { module, exports: module.exports, require(id: string) {
    if (id === 'expo') return { isRunningInExpoGo: () => expoGo };
    if (id === 'react-native') return { Platform: { OS: os } };
    loaded.push(id);
    if (id === './MapEventsCarouselExpoIOS') return { MapEventsCarouselExpoIOS: 'isolated' };
    if (id === './MapEventsCarousel') return { MapEventsCarousel: 'normal' };
    throw Error(id);
  } });
  return { renderer: module.exports.MapEventsCarousel, loaded };
}

test('only iOS Expo Go loads the responder carousel without mounting the Worklets component', () => {
  assert.deepEqual(route('ios', true), { renderer: 'isolated', loaded: ['./MapEventsCarouselExpoIOS'] });
  for (const [platform, go] of [['ios', false], ['android', true], ['web', false]] as const) {
    assert.deepEqual(route(platform, go), { renderer: 'normal', loaded: ['./MapEventsCarousel'] });
  }
});

function track(initial: number): MapCarouselMotionValue & { flush(): void; staleCallback(): (() => void) | undefined; step(value: number): void } {
  let value = initial;
  let pending: { aim: number; onComplete?: () => void } | undefined;
  return {
    read: () => value,
    snap(position) { pending = undefined; value = position; },
    stop() { pending = undefined; },
    animate(aim, _motion, onComplete) { pending = { aim, onComplete }; },
    flush() { const running = pending; pending = undefined; if (running) { value = running.aim; running.onComplete?.(); } },
    staleCallback: () => pending?.onComplete,
    step(next) { value = next; },
  };
}

const initial = { ids: ['a', 'b', 'c', 'd'], activeIndex: 0, pinRevision: 0, stride: 320, travel: 116, reduced: false };
function mount() {
  const morph = track(1), rail = track(0);
  const collapsed: boolean[] = [], selected: string[] = [], displays: MapCarouselDisplay[] = [];
  const carousel = createMapCarouselResponder(initial, false, morph, rail, {
    collapse: value => collapsed.push(value), select: value => selected.push(value), display: value => displays.push(value),
  });
  carousel.activate();
  return { carousel, morph, rail, collapsed, selected, displays };
}

test('responder repeatedly closes by drag and reopens by tap or swipe with valid hit state', () => {
  const { carousel, morph, rail, collapsed, selected, displays } = mount();
  assert.equal(carousel.claim(0, 7, 1), undefined);
  assert.equal(carousel.claim(0, 20, 2), undefined);
  assert.equal(carousel.claim(NaN, 30, 1), undefined);
  assert.equal(carousel.claim(0, 20, 1), 'vertical');
  for (let i = 0; i < 30; i++) {
    carousel.begin('vertical'); carousel.drag(0, 68);
    assert.ok(morph.read() > 0 && morph.read() < 1);
    carousel.finish(0, 100, false);
    assert.equal(carousel.canOpenCard(), false);
    assert.equal(collapsed.at(-1), true);
    if (i % 2 === 0) {
      // Interrupt an in-flight close rather than waiting at the endpoints.
      carousel.show();
    } else {
      morph.flush();
      assert.equal(carousel.claim(50, 0, 1), undefined, 'Closed pill does not take horizontal map gestures');
      carousel.begin('vertical'); carousel.drag(0, -68); carousel.finish(0, -100, false);
    }
    morph.flush(); rail.flush();
    assert.equal(morph.read(), 1);
    assert.equal(carousel.canOpenCard(), true);
    assert.equal(displays.at(-1)?.collapsed, false);
  }
  assert.equal(collapsed.length, 60);
  assert.deepEqual(selected, []);
});

test('selection follows a settled swipe, while newer pins and reordered data invalidate old callbacks', () => {
  const { carousel, morph, rail, selected, displays } = mount();
  assert.equal(carousel.claim(-40, 4, 1), 'horizontal');
  carousel.begin('horizontal'); carousel.drag(-240, 0); carousel.finish(-200, 0, false);
  assert.deepEqual(selected, []);
  rail.flush();
  assert.deepEqual(selected, ['b']);
  carousel.sync({ ...initial, activeIndex: 1 });
  carousel.begin('horizontal'); carousel.drag(-240, 0); carousel.finish(-200, 0, false);
  const replaced = rail.staleCallback();
  assert.ok(replaced);
  carousel.hide(); morph.flush();
  carousel.sync({ ...initial, activeIndex: 3, pinRevision: 1 });
  replaced(); morph.flush(); rail.flush();
  assert.equal(morph.read(), 1);
  assert.equal(rail.read(), 3);
  assert.equal(displays.at(-1)?.focal, 3);
  assert.deepEqual(selected, ['b']);
  carousel.sync({ ...initial, ids: ['d', 'a', 'c'], activeIndex: 0, pinRevision: 1 });
  rail.flush();
  assert.equal(rail.read(), 0);
  assert.equal(displays.at(-1)?.focal, 0);
});

test('small and cancelled drags restore the previous presentation and disposed motions cannot commit', () => {
  const { carousel, morph, rail, collapsed, selected } = mount();
  carousel.begin('vertical'); carousel.drag(0, 20); carousel.finish(0, NaN, false); morph.flush();
  assert.equal(morph.read(), 1);
  carousel.begin('vertical'); carousel.drag(0, 90); carousel.finish(0, 0, true); morph.flush();
  assert.equal(morph.read(), 1);
  carousel.begin('horizontal'); carousel.drag(-230, 0); carousel.finish(-260, 0, false);
  const stale = rail.staleCallback();
  carousel.dispose();
  stale?.();
  carousel.show();
  assert.deepEqual(selected, []);
  assert.deepEqual(collapsed, []);
});

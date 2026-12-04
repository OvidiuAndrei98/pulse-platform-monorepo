import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { createMapCarouselResponder, type MapCarouselDisplay, type MapCarouselMotionValue } from '../src/map/mapCarouselResponder';

function route(os: string, expoGo: boolean) {
  const platformFile = new URL(`../src/map/MapEventsDeck.${os}.ts`, import.meta.url);
  const entry = existsSync(platformFile) ? platformFile : new URL('../src/map/MapEventsDeck.ts', import.meta.url);
  const source = transformSync(readFileSync(entry, 'utf8'), { loader: 'ts', format: 'cjs' }).code;
  const loaded: string[] = [], module = { exports: {} as Record<string, unknown> };
  runInNewContext(source, { module, exports: module.exports, require(id: string) {
    if (id === 'expo') return { isRunningInExpoGo: () => expoGo };
    if (id === 'react-native') return { Platform: { OS: os } };
    loaded.push(id);
    if (id === './MapEventsCarouselIOS') return { MapEventsCarouselIOS: 'isolated' };
    if (id === './MapEventsCarousel') return { MapEventsCarousel: 'normal' };
    throw Error(id);
  } });
  return { renderer: module.exports.MapEventsCarousel, loaded };
}

test('iOS selects the responder carousel without loading the Worklets component in either binary', () => {
  assert.equal(route('ios', false).renderer, 'isolated', 'An iOS build installed from Xcode must also avoid the Worklets carousel');
  for (const go of [false, true]) assert.deepEqual(route('ios', go), { renderer: 'isolated', loaded: ['./MapEventsCarouselIOS'] });
  for (const [platform, go] of [['android', true], ['android', false], ['web', false]] as const) {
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

test('a released swipe selects the camera destination before the rail settles', () => {
  const { carousel, rail, selected } = mount();
  carousel.begin('horizontal'); carousel.drag(-240, 0); carousel.finish(-200, 0, false);
  assert.deepEqual(selected, ['b'], 'Camera focus and rail movement must start together');
  rail.flush();
  assert.deepEqual(selected, ['b'], 'A finished spring does not ask the camera to move again');
});

test('a side tap only centers the card, and details open only after the tapped card is centered', () => {
  const { carousel, rail, selected } = mount();
  assert.equal(carousel.tapCard('a'), true);
  assert.equal(carousel.tapCard('b'), false);
  assert.deepEqual(selected, ['b']);
  rail.step(.9);
  assert.equal(carousel.tapCard('b'), false, 'A tap during travel must not open details');
  rail.flush();
  assert.equal(carousel.tapCard('b'), true);
  assert.equal(carousel.tapCard('a'), false);
  rail.flush();
  assert.deepEqual(selected, ['b', 'a']);
  assert.equal(carousel.tapCard('a'), true);
  carousel.hide();
  assert.equal(carousel.tapCard('b'), false);
  assert.equal(carousel.tapCard('removed'), false);
});

test('rapid reversals, a cancelled swipe and closing the deck keep the latest camera destination', () => {
  const { carousel, morph, rail, selected } = mount();
  carousel.begin('horizontal'); carousel.drag(-240, 0); carousel.finish(-200, 0, false);
  const stale = rail.staleCallback();
  carousel.begin('horizontal'); carousel.drag(200, 0); carousel.finish(220, 0, false);
  assert.deepEqual(selected, ['b', 'a']);
  carousel.sync({ ...initial, activeIndex: 1 });
  stale?.();
  rail.flush();
  assert.equal(rail.read(), 0, 'An acknowledgement of the previous swipe cannot reverse the newer one');
  carousel.sync(initial);
  carousel.begin('horizontal'); carousel.drag(-210, 0); carousel.finish(0, 0, true);
  rail.flush();
  assert.equal(rail.read(), 0);
  assert.deepEqual(selected, ['b', 'a']);
  carousel.begin('horizontal'); carousel.drag(-180, 0); carousel.finish(-130, 0, false);
  carousel.begin('vertical'); carousel.drag(0, 75); carousel.finish(0, 100, false);
  morph.flush(); rail.flush();
  carousel.show(); morph.flush();
  assert.equal(rail.read(), 1);
  assert.deepEqual(selected, ['b', 'a', 'b'], 'Close and reopen must not send a new focus');
});

test('acknowledging a swipe selection does not cancel the next drag', () => {
  const { carousel, rail, selected } = mount();
  carousel.begin('horizontal'); carousel.drag(-240, 0); carousel.finish(-200, 0, false);
  rail.step(.92);
  carousel.begin('horizontal');
  carousel.sync({ ...initial, activeIndex: 1 });
  carousel.drag(-250, 0); carousel.finish(-200, 0, false);
  rail.flush();
  assert.equal(rail.read(), 2);
  assert.deepEqual(selected, ['b', 'c']);
});

test('newer pins and reordered data invalidate old rail callbacks', () => {
  const { carousel, morph, rail, selected, displays } = mount();
  assert.equal(carousel.claim(-40, 4, 1), 'horizontal');
  carousel.begin('horizontal'); carousel.drag(-240, 0); carousel.finish(-200, 0, false);
  assert.deepEqual(selected, ['b']);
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
  assert.deepEqual(selected, ['b', 'c']);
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
  assert.deepEqual(selected, ['b']);
  assert.deepEqual(collapsed, []);
});

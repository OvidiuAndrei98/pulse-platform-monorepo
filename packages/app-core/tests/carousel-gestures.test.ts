import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carouselAxis, carouselIndex, carouselNeedsSettle, carouselPresentationSpring, carouselRailWindow, carouselRebase, carouselReleaseTarget, isIPhoneBrowser, mapCardPresentation } from '@packages/app-core/events/map/carouselGestures';
import { selectCalendarDay } from '@packages/app-core/events/discoveryFilters';

test('calendar uses two taps for both a range and a single day',()=>{
  const first=selectCalendarDay('','','2026-11-01',true);
  assert.deepEqual(first,{dateFrom:'2026-11-01',dateTo:''});
  assert.deepEqual(selectCalendarDay(first.dateFrom,first.dateTo,'2026-11-01',true),{dateFrom:'2026-11-01',dateTo:'2026-11-01'});
  assert.deepEqual(selectCalendarDay(first.dateFrom,first.dateTo,'2026-10-31',true),{dateFrom:'2026-10-31',dateTo:'2026-11-01'});
});
test('map carousel selection follows event identity when results reorder or shrink', () => {
  const first = { id: 'a' }, middle = { id: 'b' }, last = { id: 'c' };
  assert.equal(carouselIndex([last, first, middle], 'c', 2), 0);
  assert.equal(carouselIndex([first, middle], 'c', 2), 1);
  assert.equal(carouselIndex([first, last], 'b', 1), 1);
  assert.equal(carouselIndex([], 'c', 2), 0);
});
test('short interruptions preserve the original target and fast releases can reverse it', () => {
  assert.equal(carouselReleaseTarget({ progress: .5, target: 1 }, .42, -.5, 112), 1);
  assert.equal(carouselReleaseTarget({ progress: .5, target: 0 }, .56, .5, 112), 0);
  assert.equal(carouselReleaseTarget({ progress: 1, target: 1 }, .9, -5, 112), 0);
  assert.equal(carouselReleaseTarget({ progress: 0, target: 0 }, .4, .5, 112), 1);
  assert.equal(carouselReleaseTarget({ progress: 1, target: 1 }, .6, 0, 112), 0);
});
test('a distant map selection keeps independent visible and target windows bounded', () => {
  assert.deepEqual(carouselRailWindow(75, 4, 70), [2,3,4,5,6,68,69,70,71,72]);
  assert.deepEqual(carouselRailWindow(3, 0, 2), [0,1,2]);
  assert.deepEqual(carouselRailWindow(0, 0, 0), []);
});
test('reordering keeps the fractional position of the same visible event', () => {
  assert.ok(Math.abs(carouselRebase(1.2, ['a','b','c'], ['b','c','a'], 2) - .2) < .001);
  assert.equal(carouselRebase(1.2, ['a','b','c'], ['a','c'], 1), 1);
});
test('invalid input cannot send non-finite geometry to the native view', () => {
  const frame = mapCardPresentation(NaN, Infinity, NaN, -10, Infinity, false);
  assert.ok(Object.values(frame).every(Number.isFinite));
  assert.ok(frame.width > 0 && frame.height > 0 && frame.radius > 0);
});
test('a rest release does not bounce again and an actual slow return is more damped', () => {
  assert.equal(carouselNeedsSettle(1, 1), false);
  assert.equal(carouselNeedsSettle(0, 0), false);
  assert.equal(carouselNeedsSettle(.75, 1), true);
  const tap = carouselPresentationSpring(1);
  const cancelledDrag = carouselPresentationSpring(1, 0);
  const flick = carouselPresentationSpring(1, 10);
  assert.equal(tap.mass, 1);
  assert.equal(tap.velocity, undefined);
  assert.ok(cancelledDrag.damping > tap.damping);
  assert.equal(cancelledDrag.velocity, 0);
  assert.equal(flick.damping, tap.damping);
  assert.equal(flick.velocity, 6);
});
test('the first movement selects one carousel axis and iPhone detection excludes iPad', () => {
  assert.equal(carouselAxis(12, 12, true), 'horizontal');
  assert.equal(carouselAxis(4, -12, false), 'vertical');
  assert.equal(carouselAxis(12, 4, false), 'ignored');
  assert.equal(isIPhoneBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), true);
  assert.equal(isIPhoneBrowser('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)'), false);
  assert.equal(isIPhoneBrowser('Mozilla/5.0 (Linux; Android 15)'), false);
});

test('the card changes aspect continuously and scales artwork around its bottom centre', () => {
  const dimensions = [330, 160, 118, 44] as const;
  const closed = mapCardPresentation(0, ...dimensions, false);
  const open = mapCardPresentation(1, ...dimensions, false);
  assert.equal(closed.height, 44);
  assert.equal(closed.artworkOpacity, 0);
  assert.equal(closed.pillOpacity, 1);
  assert.equal(open.height, 160);
  assert.equal(open.artworkOpacity, 1);
  assert.equal(open.pillOpacity, 0);
  for (const p of [.75, .5, .25]) {
    const frame = mapCardPresentation(p, ...dimensions, false);
    assert.equal(frame.width, frame.scale * 330);
    assert.equal(frame.height, 44 + 116 * p);
    assert.ok(frame.artworkOpacity < .9 || frame.pillOpacity < .1);
    assert.ok(frame.artworkOpacity + frame.pillOpacity > .2, 'the surface is never visually empty');
  }
  assert.equal(mapCardPresentation(.5, ...dimensions, true).scale, 1);
});

test('the cover fades in early and the pill label yields before the event details', () => {
  for (const reduced of [false, true]) {
    const frame = (p: number) => mapCardPresentation(p, 330, 160, 118, 44, reduced);
    assert.ok(frame(.12).artworkOpacity > 0);
    assert.equal(frame(.12).detailsOpacity, 0);
    assert.equal(frame(1).detailsOpacity, 1);
    for (let step = 0; step <= 100; step++) {
      const { artworkOpacity, detailsOpacity, pillOpacity } = frame(step / 100);
      assert.ok(artworkOpacity + pillOpacity > .2, 'no visually empty interval in either direction');
      assert.ok(detailsOpacity <= artworkOpacity, 'details never outrun the cover');
      assert.ok(detailsOpacity === 0 || pillOpacity === 0, 'the two labels never overlap');
    }
  }
});

test('the cast shadow follows surface opacity, stays absent on glass and clamps through overshoot', () => {
  for (const reduced of [false, true]) {
    let previous = 0;
    for (let step = -10; step <= 120; step++) {
      const { artworkOpacity, shadowOpacity } = mapCardPresentation(step / 100, 330, 160, 118, 44, reduced);
      assert.ok(Number.isFinite(shadowOpacity) && shadowOpacity >= 0 && shadowOpacity <= 1, 'shadow alpha stays bounded');
      if (artworkOpacity <= .1) assert.equal(shadowOpacity, 0, 'transparent glass casts no added card shadow');
      if (artworkOpacity >= .9) assert.equal(shadowOpacity, 1, 'the solid card keeps its existing full shadow');
      if (artworkOpacity > .2 && artworkOpacity < .8) assert.ok(shadowOpacity > 0 && shadowOpacity < 1, 'shadow already fades during the material transition');
      assert.ok(shadowOpacity >= previous, 'shadow cannot pulse while opening');
      previous = shadowOpacity;
    }
    const frame = (p: number) => mapCardPresentation(p, 330, 160, 118, 44, reduced).shadowOpacity;
    const opening = [.1, .2, .3, .4, .5].map(frame);
    assert.deepEqual([.5, .4, .3, .2, .1].map(frame).reverse(), opening, 'reversing uses the same visual values');
    assert.equal(frame(0), 0);
    assert.equal(frame(1.08), 1);
  }
});

test('the uniformly scaled artwork covers both axes of the changing contour', () => {
  for (const [width, height, pillWidth, pillHeight] of [[500, 160, 120, 44], [330, 160, 118, 44], [485, 215, 108, 58]]) {
    for (const reduced of [false, true]) {
      for (const progress of [0, .1, .25, .5, .75, .9, 1, 1.012, 1.08]) {
        const frame = mapCardPresentation(progress, width, height, pillWidth, pillHeight, reduced);
        const scale = frame.coverScale;
        const gap = Math.max(frame.width - width * scale, frame.height - height * scale);
        assert.ok(gap < 1e-8, `${width}×${height} at ${progress}: ${gap.toFixed(2)} px of uncovered contour`);
        assert.ok(Math.abs(scale - (reduced ? 1 : Math.max(frame.width / width, frame.height / height))) < 1e-8);
      }
    }
  }
});

test('the card and artwork keep the same crop and proportions during the opening rebound', () => {
  for (const [width, height, pillWidth, pillHeight] of [[500, 160, 120, 44], [330, 160, 140, 44], [485, 215, 108, 58]]) {
    for (const progress of [1.016, 1.008, 1, .997, .99, 1]) {
      const { width: maskWidth, height: maskHeight, radius, coverScale, settleScale } = mapCardPresentation(progress, width, height, pillWidth, pillHeight, false);
      const drift = Math.max(Math.abs(maskWidth - width * coverScale), Math.abs(maskHeight - height * coverScale));
      assert.ok(drift < 1e-8, `${width}×${height} at ${progress}: ${drift.toFixed(3)} px of crop drift`);
      assert.ok(Math.abs(radius - 21 * coverScale) < 1e-8, 'The corners retain their proportions as well');
      if (progress > 1) {
        assert.ok(settleScale > 1, 'The bounce remains visible');
        assert.equal(coverScale, 1, 'The photo has no independent scale during the bounce');
        assert.equal(maskHeight, height, 'The shell rebounds without resizing its layout');
      }
    }
  }
});

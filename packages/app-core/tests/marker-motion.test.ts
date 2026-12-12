import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarkerMotion } from '../src/maps/markerMotion';
import { IOS_EVENT_PIN_OFFSET_Y } from '../src/maps/eventPin';

const leaf = (key: string, longitude: number) => ({
  key,
  events: [{ id: key }],
  latitude: 44,
  longitude,
});
const a = leaf('a', 26),
  b = leaf('b', 26.002);
const ab = { ...a, key: 'ab', longitude: 26.001, events: [...a.events, ...b.events] };
const motionFor = () => createMarkerMotion<typeof ab>();

test('fast and slow camera updates with the same target never restart the clock', () => {
  const steady = motionFor(),
    fast = motionFor();
  for (const motion of [steady, fast]) {
    motion.retarget([ab], 12, 0);
    motion.retarget([a, b], 12.1, 10);
  }
  for (const elapsed of [5, 24, 40, 55, 80, 110, 150, 195, 200]) {
    fast.retarget([{ ...b }, { ...a }], 13 + elapsed / 90, 10 + elapsed, { dataChanged: true });
    const held = steady.sample(12.1, 10 + elapsed, true);
    const zooming = fast.sample(13.5, 10 + elapsed, true);
    assert.deepEqual(zooming, held);
    const owners = held.frames.filter((f) => f.active).flatMap((f) => f.marker.events.map((e) => e.id));
    assert.deepEqual(owners.sort(), ['a', 'b']);
    const old = held.frames.find((f) => f.marker.key === ab.key);
    if (elapsed < 20) assert.ok(old?.active);
    if (elapsed >= 110 && old) assert.equal(old.opacity, 0);
  }
});

test('reversals before and after ownership transfer preserve visible poses and retire old representations', () => {
  for (const elapsed of [20, 85, 140]) {
    const motion = motionFor();
    motion.retarget([a, b], 16.8, 0);
    motion.retarget([ab], 16.6, 10);
    const before = motion.sample(16.6, elapsed + 10, true);
    assert.ok(before.frames.find((f) => f.marker === b)!.longitude < b.longitude);
    motion.retarget([a, b], 16.7, elapsed + 10);
    const after = motion.sample(16.7, elapsed + 10, true);
    for (const prior of before.frames) {
      const current = after.frames.find((f) => f.marker === prior.marker)!;
      for (const prop of [
        'latitude',
        'longitude',
        'offsetY',
        'opacity',
        'active',
      ] as const)
        assert.equal(current[prop], prior[prop]);
    }
    const done = motion.sample(16.65, elapsed + 210, true);
    assert.equal(done.moving, false);
    assert.deepEqual(
      done.frames.map((f) => [f.marker.key, f.active, f.offsetY, f.opacity]),
      [
        ['a', true, IOS_EVENT_PIN_OFFSET_Y, 1],
        ['b', true, IOS_EVENT_PIN_OFFSET_Y, 1],
      ],
    );
  }
});

test('one jump refines only visible descendants and uses the short path across the date line', () => {
  const east = leaf('east', 179.9),
    west = leaf('west', -179.9),
    third = leaf('third', 179.2);
  const branch = {
    ...ab,
    key: 'branch',
    longitude: 180,
    events: [...east.events, ...west.events, ...third.events],
  };
  const pair = { ...ab, key: 'pair', longitude: 179.55, events: [...east.events, ...third.events] };
  const motion = motionFor();
  motion.retarget([branch], 8, 0);
  motion.retarget([pair, west], 14, 15);
  const state = motion.sample(14, 49, true);
  assert.equal(state.frames.length, 3);
  const near = state.frames.find((n) => n.marker === west)!;
  assert.ok(Math.abs(near.longitude) > 179.9 && near.opacity > 0 && near.opacity < 1);
  assert.equal(state.frames.find((n) => n.marker === pair)?.offsetY, 0);
  motion.retarget([east, west, third], 18, 50);
  for (const time of [50, 70, 90, 110, 140, 180, 250]) {
    const result = motion.sample(18, time, true);
    const ids = result.frames.filter((f) => f.active).flatMap((f) => f.marker.events.map((e) => e.id));
    assert.deepEqual(ids.sort(), ['east', 'third', 'west']);
  }
});

test('the cluster fades as one unit and never reaches high opacity over converging pins', () => {
  for (const split of [true,false]) {
    const motion=motionFor();
    motion.retarget(split ? [ab] : [a,b],15,0);
    motion.retarget(split ? [a,b] : [ab],15.1,10);
    for(let time=10;time<210;time+=2) {
      const current=motion.sample(15.1,time,true).frames;
      const circle=current.find(f=>f.marker.key===ab.key)!.opacity;
      const pink=Math.max(...current.filter(f=>f.marker.key!==ab.key).map(f=>f.opacity));
      assert.ok(Math.max(circle,pink)>.3,'No empty frame');
      if (pink>.85) assert.ok(circle<.2,'A readable pin never sits on a visible old disc');
      if (circle>.85) assert.ok(pink<.2,'A readable count never sits on a visible old pin');
      if(!split && pink>.4){
        const left=current.find(f=>f.marker.key===a.key)!;
        const right=current.find(f=>f.marker.key===b.key)!;
        assert.ok(right.longitude-left.longitude>(b.longitude-a.longitude)*.8);
      }
    }
  }
});

test('reset and reduced motion skip travel and leave no callbacks or departing labels', () => {
  for (const option of ['reset', 'reduced'] as const) {
    const motion = motionFor();
    motion.retarget([ab], 16, 0);
    motion.retarget([a, b], 16.1, 10);
    const c = leaf('c', 26.3);
    motion.retarget([c, b], 16.2, 30, { [option]: true });
    const state = motion.sample(16.2, 30);
    assert.ok(
      !state.moving &&
        state.frames.length === 2 &&
        state.frames.every((frame) => frame.active && frame.opacity === 1),
    );
  }
});

test('filtering during the handoff immediately revokes the excluded group and leaves the surviving event selectable', () => {
  const motion = motionFor();
  motion.retarget([ab], 15, 0);
  motion.retarget([a, b], 15.1, 10);
  assert.ok(motion.sample(15.1, 25).frames.some((f) => f.marker === ab && f.active));
  motion.retarget([a], 15.1, 25, { dataChanged: true });
  const frames = motion.sample(15.1, 25).frames;
  assert.deepEqual(
    frames.map((f) => [f.marker.key, f.active]),
    [['a', true]],
  );
  assert.equal(frames[0]!.opacity, 1);
});

test('a queued frame from before the synchronous update cannot hide the settled owner', () => {
  const motion = motionFor();
  motion.retarget([a,b], 15, 10, {reduced:true});
  motion.retarget([ab], 14, 21, {reduced:true});
  const frame = motion.sample(14, 20).frames[0]!;
  assert.equal(frame.marker.key, ab.key);
  assert.equal(frame.active, true);
  assert.equal(frame.opacity, 1);
});

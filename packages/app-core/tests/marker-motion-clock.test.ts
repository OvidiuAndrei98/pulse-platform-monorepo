import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarkerMotion } from '../src/maps/markerMotion';

const a = { key: 'a', longitude: 26, latitude: 44, sites: [{ key: 'a' }], events: [{ id: 'a' }] };
const b = { ...a, key: 'b', longitude: 26.002, sites: [{ key: 'b' }], events: [{ id: 'b' }] };
const parent = {
  ...a,
  key: 'ab',
  longitude: 26.001,
  sites: [...a.sites, ...b.sites],
  events: [...a.events, ...b.events],
};

test('a held pinch completes the split without another camera update', () => {
  const motion = createMarkerMotion<typeof parent>();
  motion.retarget([parent], 12, 0);
  motion.retarget([a, b], 12.1, 10, { cameraMoving: true });
  const end = motion.sample(12.1, 210, true);
  assert.equal(end.moving, false);
  assert.deepEqual(
    end.frames.map((f) => [f.marker.key, f.opacity]),
    [
      ['a', 1],
      ['b', 1],
    ],
  );
});

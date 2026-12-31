import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compileVenues,
  buildingMix,
  fitEntrance,
  projectDoor,
  defaultDesign,
  validDesign,
  validFootprint,
  volumes,
  type VenueEvent,
} from '../src/maps/venues';
import { isEventLive, nextLiveBoundary } from '../src/events/live';
import { pinControl, readProfile, venuePatch } from '../src/venues/domain';
import { dragPreview, projection } from '../src/venues/preview';

const time = Date.parse('2026-10-25T02:55:00+03:00');
const iso = (minutes: number) => new Date(time + minutes * 60000).toISOString();
const session = (a: number, b: number) => ({ startTime: iso(a), endTime: iso(b) });
const d = { ...defaultDesign(), confirmed: true };
const e: VenueEvent = {
  ...session(-60, 240),
  id: 'first',
  venueId: 'nova',
  status: 'published',
  latitude: 44,
  longitude: 26,
  venueDesign: d,
};
test('club light uses [start,end), breaks, cancelled sessions and DST offsets', () => {
  const daily = {
    ...e,
    program: {
      mode: 'daily',
      sessions: [session(-10, 0), { ...session(0, 20), cancelled: true }, session(30, 75)],
    },
  };
  for (const [offset, want] of [
    [-11, false],
    [-10, true],
    [-1, true],
    [0, false],
    [15, false],
    [30, true],
    [75, false],
  ] as const)
    assert.equal(isEventLive(daily, time + 60000 * offset), want);
  assert.equal(nextLiveBoundary([daily], time - 5), time);
  assert.equal(isEventLive({ ...e, program: { mode: 'continuous' } }, time), true);
  assert.equal(isEventLive({ ...e, program: { mode: 'single' } }, time), true);
  for (const status of ['draft', 'scheduled', 'cancelled', 'refunding'])
    assert.equal(isEventLive({ ...e, status }, time), false);
});
test('render one approved volume per venue, preserve levels and reject invalid/unconfirmed locations', () => {
  const group = compileVenues(
    [
      e,
      { ...e, id: 'second' },
      { ...e, venueId: 'halo' },
      { ...e, venueId: 'bad', latitude: NaN },
      { ...e, venueId: 'unclaimed', venueDesign: defaultDesign() },
      { ...e, venueId: 'disputed', locationDisputed: true },
    ],
    time,
  );
  assert.deepEqual([...group.ids], ['nova', 'halo']);
  assert.equal(group.data.features.filter((f) => f.properties.part === 'facade').length, 2);
  for (const f of group.data.features)
    assert.deepEqual(f.geometry.coordinates[0]?.[0], f.geometry.coordinates[0]?.at(-1));
  const many = compileVenues(
    Array.from({ length: 100 }, (_, i) => ({ ...e, venueId: String(i) })),
    time,
  );
  assert.equal(many.ids.size, 24);
  assert.equal(buildingMix(16), 0);
  assert.equal(buildingMix(18), 1);
  for (const placement of ['whole', 'upper', 'top', 'roof', 'outdoor', 'ground'] as const) {
    const v = volumes({ ...d, placement, level: 1 }, true);
    assert(v.every((item) => item.base >= 0 && item.top >= item.base));
    assert.equal(v.find((x) => x.part === 'door')?.base, 0);
  }
});
test('door is invariant under winding reversal, cannot exceed its edge or move footprint', () => {
  const p = d.footprint,
    rev = [...p].reverse();
  const a = fitEntrance(p, 0, 0.25, 3)!,
    b = fitEntrance(rev, 2, 0.75, 3)!;
  assert.deepEqual(a.point, b.point);
  assert(Math.hypot(a.normal.x - b.normal.x, a.normal.y - b.normal.y) < 1e-6);
  assert.equal(
    fitEntrance(
      [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
      ],
      0,
      0.5,
      3,
    ),
    undefined,
  );
  assert.equal(projectDoor(p, { x: 20, y: 0 }, 2)?.side, 1);
  assert(!validFootprint([p[0]!, p[2]!, p[3]!, p[1]!]));
  assert(!validDesign({ ...d, signSize: Infinity }));
  const preview = { design: d, plan: true, angle: 0, live: false };
  const result = dragPreview(preview, projection(preview).door!, { x: 250, y: 106 });
  assert.equal(result.footprint, p);
  assert.equal(result.side, 1);
  assert.equal(projection({ ...preview, plan: false, angle: 180 }).door, undefined);
});
test('manual coordinates require explicit selection and allow zeros', () => {
  const form: Record<string, string> = { name: 'Club', city: 'City', address: 'Address' };
  const point = { latitude: 0, longitude: 0 };
  const pin = pinControl(point, true);
  assert.equal(readProfile(form), undefined);
  assert.equal(pin.kind, 'pin');
  if (pin.kind === 'pin') assert.equal(pin.select, undefined);
  assert.equal(venuePatch(readProfile(form, point)!).locationSelection.kind, 'manual');
  assert.equal(readProfile(form, { ...point, longitude: 181 }), undefined);
});

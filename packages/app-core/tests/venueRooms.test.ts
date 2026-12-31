import test from 'node:test';
import assert from 'node:assert/strict';
import snapshot from '../../../api/internal/venues/testdata/venue_v2.json';
import savedRoom from '../../../api/internal/venues/testdata/venue_room_v3.json';
import {
  exteriorFacades,
  geometryError,
  occupancy,
  polygonArea,
  syncGeometry,
  type Polygon,
} from '../src/maps/venueGeometry';
import { VenueStudio } from '../src/venues/studio';
import type { Design } from '../src/maps/venues';
import type { Workspace } from '../src/venues/domain';

import ref from '../../../api/internal/venues/testdata/roof_fragment.json';
import { compileScene, venueObjects } from '../src/maps/venueScene';
import { splitFootprint, edges, doorway, relocateSpace, makeSpace } from '../src/maps/venueLayout';
import { geographicPoint, zoneHeights } from '../src/maps/venueGeometry';
import { buildingCandidates } from '../../browser-core/src/maps/venueCandidates';
import { compileVenues } from '../src/maps/venues';

function roof() {
  const d = base();
  d.anchor = ref.anchor as Design['anchor'];
  d.host!.polygons = [ref.shape];
  d.host!.levelHeights = [4, 3.6, 3.6, 3.6, 3.6, 3.6];
  d.zones = [
    {
      kind: 'roof',
      level: 6,
      id: 'top',
      whole: false,
      polygons: [{ outer: ref.example.map(([x, y]) => ({ x, y })), holes: [] }],
    },
  ];
  return syncGeometry({
    ...d,
    side: 1,
    width: 2.4,
    fraction: 0.8,
    levels: 6,
    entrance: undefined,
    placement: 'roof',
    level: 5,
    decor: [],
    appearance: { objects: [] },
  });
}
test('native aggregate separates local component before limits and preserves holes', () => {
  const d = roof();
  const features = [ref.shape, ...ref.fragments, ...Array(41).fill(rect(201, 100, 10, 10))];
  const candidates = (parts: Polygon[], p = { x: 0, y: 0 }) =>
    buildingCandidates(
      {
        getStyle: () => ({ layers: [{ id: 'building', source: 'openmaptiles' }] }),
        isSourceLoaded: () => true,
        querySourceFeatures: () => [
          {
            tile: { z: 14 },
            properties: {},
            geometry: {
              type: 'MultiPolygon',
              coordinates: parts.map((s) =>
                [s.outer, ...s.holes].map((r) => [...r, r[0]!].map((pt) => geographicPoint(d.anchor!, pt))),
              ),
            },
          },
        ],
      } as unknown as Parameters<typeof buildingCandidates>[0],
      d.anchor!,
      p,
    );
  const first = candidates(features).find((c) => !c.incomplete && c.inside)!;
  assert.equal(first.polygons[0]!.holes.length, 2);
  assert.equal(first.id, candidates(features.reverse()).find((c) => !c.incomplete && c.inside)!.id);
  for (const hole of ref.shape.holes) {
    const p = hole.reduce((m, v) => ({ x: m.x + v.x / hole.length, y: m.y + v.y / hole.length }), {
      x: 0,
      y: 0,
    });
    assert.equal(candidates([ref.shape], p)[0]?.inside, false);
  }
});
test('L split and independent roof, door, bar and reload in the real Studio command path', () => {
  const d = roof(),
    { s, press } = editor(d);
  const a = { x: 9, y: 10 },
    b = { x: 9, y: 17 + 9 / 21 };
  const parts = splitFootprint(d.zones![0]!.polygons[0]!, a, b)!;
  assert.deepEqual(
    parts.map((p) => Number(polygonArea(p).toFixed(6))).sort((a, b) => a - b),
    [80.571429, 239.928571],
  );
  press('Spațiu');
  press('Împarte spațiul');
  for (const point of [a, b, { x: 15, y: 14.4 }]) s.onAction({ kind: 'point', point });
  const zone = s.design.zones![0]!,
    room = zone.spaces![0]!;
  assert.equal(s.design.schemaVersion, 3);
  assert.deepEqual(s.design.host, d.host);
  assert.equal(occupancy(s.design, 6, 'roof')?.area, 320.5);
  assert.equal(zoneHeights(s.design, zone).top, 22.35);
  assert.ok(Math.abs(doorway(room)!.point.x - 9) < 1e-6);
  press('Bar central');
  const saved = JSON.parse(JSON.stringify(s.design)) as Design;
  assert.equal(venueObjects(saved)[0]?.kind, 'bar');
  assert.equal(geometryError(saved), undefined);
  const model = compileScene(saved, true),
    cut = compileScene(saved, true, true, undefined, room.id);
  assert.ok(model.volumes.some((v) => v.part === 'roomRoof' && v.base > 25.5));
  assert.ok(!cut.volumes.some((v) => v.part === 'roomRoof'));
  assert.ok(cut.volumes.some((v) => v.part === 'bar' && v.objectId === venueObjects(saved)[0]!.id));
  assert.ok(
    !model.volumes.some(
      (v) =>
        ['rail', 'roomWall', 'pane'].includes(v.part) &&
        v.points.every((p) => Math.abs(p.x - 9) < 0.1) &&
        Math.min(...v.points.map((p) => p.y)) < 13.7 &&
        Math.max(...v.points.map((p) => p.y)) > 13.7,
    ),
  );
  const copy = editor(saved);
  copy.press('Verificare');
  copy.press('Confirm spațiul și intrarea');
  assert.equal(geometryError(copy.s.design, true), undefined);
  const events = compileVenues(
    [
      {
        id: 'night',
        venueId: 'club',
        venueDesign: copy.s.design,
        ...ref.anchor,
        status: 'published',
        startTime: '2030-01-01',
        endTime: '2030-01-02',
      },
    ],
    Date.parse('2030-01-01T12:00Z'),
  );
  assert.equal(events.models.length, 1);
  assert.ok(events.data.features.some((f) => f.properties.part === 'roomRoof'));
  s.onAction({ kind: 'control', control: 'undo' });
  assert.equal(venueObjects(s.design).length, 0);
  s.onAction({ kind: 'control', control: 'redo' });
  assert.deepEqual(JSON.parse(JSON.stringify(s.design)), saved);
});
test('occupied wing offers a reversible move of both sofas and preserves the rest', () => {
  const d = roof();
  const arrangement: [string, number, number][] = [
    ['tables', 1, 1],
    ['tables', 5, 1],
    ['tables', 1, 5],
    ['tables', 5, 5],
    ['lounge', 2, 9],
    ['plants', -2, 9],
    ['plants', 7, 9],
    ['umbrellas', 1, 14],
    ['chairs', 5, 13],
    ['lounge', 11.7, 14],
    ['lounge', 17, 15],
  ];
  d.appearance!.objects = arrangement.map(([kind, x, y]) => ({
    kind,
    point: { x, y },
    zoneId: 'top',
    rotation: -45,
    scale: 0.87,
  }));
  const { s, press } = editor(d);
  press('Spațiu');
  press('Împarte spațiul');
  for (const point of [
    { x: 9, y: 10 },
    { x: 9, y: 17 + 9 / 21 },
    { x: 15, y: 14.4 },
  ])
    s.onAction({ kind: 'point', point });
  const split = s.design,
    old = venueObjects(split);
  press('Bar central');
  assert.equal(s.design, split);
  press('Anulează');
  assert.equal(s.design, split);
  press('Bar central');
  press('Repoziționează 2 canapele');
  const next = venueObjects(s.design);
  assert.equal(next.at(-1)?.kind, 'bar');
  assert.equal(geometryError(s.design), undefined);
  assert.deepEqual(next.slice(0, 9), old.slice(0, 9));
  for (const i of [9, 10]) {
    assert.equal(next[i]!.id, old[i]!.id);
    assert.notDeepEqual(next[i]!.point, old[i]!.point);
  }
  s.onAction({ kind: 'control', control: 'undo' });
  assert.deepEqual(s.design, split);
  s.onAction({ kind: 'control', control: 'redo' });
  assert.deepEqual(venueObjects(s.design), next);
});
test('shared Studio snapshot round-trips all furniture and preserves the doorway', () => {
  const d = structuredClone(savedRoom) as Design;
  assert.equal(geometryError(d, true), undefined);
  const reopened = editor(d).s.design;
  assert.deepEqual(venueObjects(reopened), savedRoom.appearance.objects);
  assert.deepEqual(reopened.zones, savedRoom.zones);
  reopened.appearance!.objects![0]!.point = { x: 9, y: 13.7 };
  assert.equal(geometryError(reopened, true), 'BLOCKED_DOOR');
});
test('splitting a finished wall preserves finishes and the door on another wall', () => {
  const room = makeSpace('salon', rect(3, 3, 14, 9), [rect(0, 0, 20, 20)]);
  const walls = edges(room.footprint);
  const index = walls.findIndex((w) => w.segment !== room.door!.segment);
  const side = walls[index]!;
  room.walls = [{ segment: side.segment, finish: 'solid' }];
  const outer = [...room.footprint.outer];
  outer.splice(index + 1, 0, side.at(0.5));
  const changed = relocateSpace(room, { outer, holes: [] });
  assert.equal(changed.walls.length, 2);
  assert.deepEqual(doorway(changed)?.point, doorway(room)?.point);
});
test('removing a furnished zone requires confirmation and has a single undo', () => {
  const d = base();
  d.zones!.push({ id: 'roof', kind: 'roof', level: 3, whole: true, polygons: [] });
  d.schemaVersion = 3;
  d.appearance!.objects = [
    { kind: 'tables', id: 'table', zoneId: 'P', point: { x: 5, y: 5 }, scale: 1, rotation: 0 },
  ];
  const { s, press } = editor(d);
  press('Spațiu');
  press('Elimină zona');
  press('Anulează');
  assert.equal(s.past.length, 0);
  assert.equal(venueObjects(s.design).length, 1);
  press('Elimină zona');
  press('Confirmă eliminarea');
  assert.equal(venueObjects(s.design).length, 0);
  s.onAction({ kind: 'control', control: 'undo' });
  assert.equal(venueObjects(s.design)[0]?.id, 'table');
});
test('manual addition freezes the layout once and stale transforms cannot overwrite edits', () => {
  const d = base();
  d.zones = [{ id: 'roof', level: 3, kind: 'roof', whole: true, polygons: [] }];
  d.decor = ['tables'];
  const { s, press } = editor(d);
  assert.equal(venueObjects(s.design).length, 4);
  press('Decor');
  press('Așază mobilier');
  s.onAction({ kind: 'point', point: { x: 12, y: 10 } });
  const all = venueObjects(s.design);
  assert.equal(all.length, 5);
  const spec = () => s.controls(true).find((c) => c.kind === 'preview')!.preview.spec;
  const action = { kind: 'object' as const, id: all[1]!.id!, session: spec().session!, zone: 'roof' };
  s.onAction(action);
  s.onAction({ ...action, point: { x: 13, y: 16 } });
  assert.equal(venueObjects(s.design)[1]!.point.x, 13);
  s.onAction({ ...action, point: { x: 12, y: 15 } });
  assert.equal(venueObjects(s.design)[1]!.point.x, 13);
  assert.deepEqual(venueObjects(s.design)[4], all[4]);
  press('Blochează');
  s.onAction({ ...action, session: spec().session!, point: { x: 12, y: 15 } });
  assert.equal(venueObjects(s.design)[1]!.point.x, 13);
});

const base = () => structuredClone(snapshot) as Design;
const rect = (x: number, y: number, w: number, h: number): Polygon => ({
  outer: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ],
  holes: [],
});
function editor(d: Design) {
  const s = new VenueStudio(
    { venue: { ...d.anchor, id: 'example' }, role: 'owner', draft: d, versions: [] } as unknown as Workspace,
    () => {},
    () => {},
  );
  const press = (text: string) => {
    for (const c of s.controls(true)) {
      if (c.kind === 'chips') {
        const item = c.items.find((i) => i.label === text);
        if (item) return item.press();
      }
      if ('text' in c && c.text === text && 'press' in c) return c.press();
    }
    assert.fail('Missing ' + text);
  };
  return { s, press };
}
test('viewing a floor preserves partial occupancy without creating undo entries', () => {
  const { s, press } = editor(base());
  press('Spațiu');
  press('Parter');
  assert.equal(occupancy(s.design, 0)?.percent, 25);
  assert.equal(s.past.length, 0);
});
test('party walls have no exterior skin', () => {
  const d = base();
  d.host!.polygons = [0, 20, 40].map((x) => rect(x, 0, 20, 16));
  d.zones![0]!.polygons = [rect(20, 0, 20, 16)];
  assert.equal(exteriorFacades(d, d.zones![0]!).length, 2);
});
test('counter and rotated pool use the entire footprint', () => {
  const d = base();
  d.zones = [{ kind: 'roof', level: 3, id: 'roof', whole: true, polygons: [] }];
  const pool = { kind: 'pool', zoneId: 'roof', point: { x: 4, y: 2.55 }, rotation: 0, scale: 1 };
  d.appearance!.objects = [pool];
  assert.equal(geometryError(d, true), undefined);
  pool.rotation = 90;
  assert.ok(geometryError(d, true));
  d.appearance!.objects = [6, 10.2].map((x) => ({ ...pool, kind: 'bar', rotation: 0, point: { x, y: 10 } }));
  assert.ok(geometryError(d, true));
});
test('reconfirming a building preserves zones, entrance and history', () => {
  const d = base(),
    { s, press } = editor(d);
  press('Clădire');
  press('Schimbă clădirea');
  s.onAction({
    kind: 'candidates',
    tapped: true,
    items: [
      { polygons: d.host!.polygons, base: 0, inside: true, incomplete: false, part: false, distance: 0 },
    ],
  });
  press('Folosește această clădire');
  assert.deepEqual(s.design, d);
  assert.equal(s.past.length, 0);
});

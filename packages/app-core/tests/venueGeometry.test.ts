import test from 'node:test';
import assert from 'node:assert/strict';
import input from '../../../api/internal/venues/testdata/venue_geometry.json';
import snapshot from '../../../api/internal/venues/testdata/venue_v2.json';
import {
  containsPoint,
  distance,
  exteriorFacades,
  fitEntrance,
  geographicPoint,
  geometryError,
  localPoint,
  occupancy,
  polygonArea,
  polygonTriangles,
  projectDoor,
  syncGeometry,
  unionArea,
  upgradeDesign,
  validPolygon,
  zoneHeights,
  type Polygon,
  type Zone,
} from '../src/maps/venueGeometry';
import {
  compileVenues,
  defaultDesign,
  volumes,
  type Design,
  type Point,
  type VenueEvent,
} from '../src/maps/venues';
import { localMapEvents, mapSites, selectMapGroup } from '../src/maps/discoveryMarkers';
import { isEventLive, nextLiveBoundary } from '../src/events/live';
import { classifyBuildings } from '../src/venues/editorMap';
import { buildingCandidates } from '../../browser-core/src/maps/venueCandidates';

const canonical = snapshot as Design;
const anchor = canonical.anchor!;
const pt = ([x, y]: number[]): Point => ({ x: x!, y: y! });
const polygon = (outer: number[][], holes: number[][][] = []) => ({
  outer: outer.map(pt),
  holes: holes.map((h) => h.map(pt)),
});
const eq = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, a + ' ≠ ' + b);
const example = (id: string) => input.cases.find((item) => item.id === id)!;
const time = Date.parse('2027-05-21T19:00:00Z');
const iso = (hours: number) => new Date(time + hours * 3600000).toISOString();
const event = (id: string, venueId?: string, venueDesign?: Design): VenueEvent => ({
  id,
  venueId,
  venueDesign,
  latitude: anchor.latitude,
  longitude: anchor.longitude,
  startTime: iso(-1),
  endTime: iso(5),
  status: 'published',
});
function sample(spec: {
  outer?: number[][];
  holes?: number[][][];
  zone?: number[][][];
  level?: string | number;
  wholeLevel?: boolean;
}) {
  const d = structuredClone(canonical);
  const kind = spec.level === 'roof' ? 'roof' : spec.level === 'outdoor' ? 'outdoor' : 'indoor';
  const level = kind === 'roof' ? 3 : typeof spec.level === 'number' ? spec.level : 0;
  const zone: Zone = {
    id: 'P',
    kind,
    level,
    whole: !!spec.wholeLevel,
    polygons: spec.zone?.map((r) => polygon(r)) ?? [],
  };
  d.zones = [zone];
  if (kind === 'outdoor') {
    d.host = undefined;
    d.placement = 'outdoor';
  } else d.host!.polygons = [polygon(spec.outer ?? input.host.outer, spec.holes)];
  return syncGeometry(d);
}

test('the editor serializes the same validated snapshot as the Go fixture', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(syncGeometry(canonical))), canonical);
  const legacy = { ...defaultDesign(), confirmed: true };
  const upgraded = upgradeDesign(legacy, anchor);
  assert.equal(upgraded.host?.source, 'legacy');
  assert.equal(geometryError(upgraded, true), 'CONFIRM_GEOMETRY');
  assert.equal(legacy.confirmed, true);
  assert.deepEqual(upgraded.footprint, legacy.footprint);
  assert.equal(geometryError(syncGeometry({ ...canonical, side: -1 })), undefined);
  assert.equal(geometryError(syncGeometry({ ...canonical, side: -1 }), true), 'ENTRANCE_REQUIRED');
  assert.equal(
    geometryError({ ...canonical, entrance: { ...canonical.entrance!, longitude: 1 } }),
    'INVALID_ENTRANCE',
  );
});

for (const item of input.cases.filter((c) => c.expected.valid !== undefined)) {
  test(item.id + ' geometry, coverage and physical elevation', () => {
    const d = sample(item),
      zone = d.zones![0]!,
      expected = item.expected;
    const error = geometryError(d, true);
    const stats = occupancy(d, zone.level, zone.kind);
    if (!expected.valid) {
      assert.equal(error, expected.reason === 'self-intersection' ? 'INVALID_ZONE' : 'ZONE_OUTSIDE_HOST');
      assert.equal(stats, undefined);
      return;
    }
    assert.equal(error, undefined);
    assert.ok(stats);
    eq(stats.area, (expected.unionArea ?? expected.area)!);
    if (expected.denominator) eq(stats.denominator!, expected.denominator);
    if (expected.percent) eq(stats.percent!, expected.percent);
    const { base, top } = zoneHeights(d, zone);
    if (expected.z) assert.deepEqual([base, top], expected.z);
    if (expected.baseZ !== undefined) eq(base, expected.baseZ);
    if (expected.doorZ !== undefined)
      assert.equal(volumes(d, false).find((v) => v.part === 'door')?.base, expected.doorZ);
    if (expected.hostVolumes === 0) {
      assert.equal(d.host, undefined);
      assert.equal(stats.percent, undefined);
      assert.equal(
        volumes(d, false).some((v) => v.part === 'host' || v.part === 'roof'),
        false,
      );
      assert.equal(geometryError(syncGeometry({ ...d, side: -1 }), true), undefined);
    }
    if (expected.visibleFrontM) {
      const wall = exteriorFacades(d, zone).find((w) => w.side === 0)!;
      assert.deepEqual(
        [wall.start, wall.end],
        [
          { x: 0, y: 0 },
          { x: expected.visibleFrontM, y: 0 },
        ],
      );
      assert.equal(volumes(d, false).find((p) => p.part === 'host')?.top, expected.hostHeight);
    }
    if (expected.outerFacadeLength === 0) assert.deepEqual(exteriorFacades(d, zone), []);
    for (const p of d.host?.polygons ?? []) {
      const triangles = polygonTriangles(p);
      eq(
        triangles.reduce((sum, outer) => sum + polygonArea({ outer, holes: [] }), 0),
        polygonArea(p),
      );
      for (const [a, b, c] of triangles)
        assert.ok(containsPoint(p, { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 }));
    }
  });
}
test('G12 pin alone does not create an implied design', () => {
  const rows = [event('free')];
  assert.equal(compileVenues(rows, time).models.length, 0);
  assert.equal(mapSites(rows).length, 1);
});

function mapAdapter(shapes: Polygon[][], ids?: number[], ready = true) {
  const features = shapes.map((items, i) => ({
    id: ids?.[i],
    properties: { render_height: 3 },
    geometry: {
      type: 'MultiPolygon',
      coordinates: items.map((p) =>
        [p.outer, ...p.holes].map((ring) => [...ring, ring[0]!].map((pt) => geographicPoint(anchor, pt))),
      ),
    },
  }));
  return {
    getStyle: () => ({ layers: [{ id: 'building', source: 'openmaptiles', 'source-layer': 'building' }] }),
    isSourceLoaded: () => ready,
    querySourceFeatures: () => features,
  } as unknown as Parameters<typeof buildingCandidates>[0];
}

test('G13, G18–G20 ambiguous street, disconnected components, courtyard and source errors', () => {
  const street = example('G13'),
    isolated = example('G18'),
    hole = example('G19');
  const nearby = street.candidates!.map((r) => [polygon(r)]);
  const choices = buildingCandidates(mapAdapter(nearby), anchor, pt(street.pin!));
  eq(choices[0]!.distance, choices[1]!.distance);
  assert.deepEqual(classifyBuildings(choices), { state: 'choice', autoConfirm: false });
  const pieces = isolated.components!.map((r) => polygon(r));
  const hit = classifyBuildings(buildingCandidates(mapAdapter([pieces]), anchor, pt(isolated.pin!)));
  assert.equal(hit.state, 'candidate');
  assert.equal(hit.autoConfirm, false);
  assert.equal(hit.selected?.component, isolated.expected.selectedComponentIndex);
  assert.equal(hit.selected!.polygons.length,1);
  eq(polygonArea(hit.selected!.polygons[0]!), isolated.expected.componentArea!);
  assert.equal(
    hit.selected!.polygons.some((p) => containsPoint(p, { x: 40, y: 8 })),
    false,
  );
  const courtyard = polygon(input.host.outer, hole.holes);
  const result = buildingCandidates(mapAdapter([[courtyard]]), anchor, pt(hole.pin!));
  assert.equal(result[0]!.inside, hole.expected.containsPin);
  assert.equal(classifyBuildings(result).selected, undefined);
  assert.throws(() => buildingCandidates(mapAdapter([], [], false), anchor, { x: 0, y: 0 }));
  assert.equal(classifyBuildings([], 'unavailable').state, example('G20').expected.state);
  assert.equal(classifyBuildings([], 'ready').state, 'empty');
});
test('source rings deduplicate and disjoint buildings reusing a tile id stay independent', () => {
  const first = polygon(input.host.outer),
    p = { x: 3, y: 4 };
  const reversed = { outer: [...first.outer].reverse(), holes: [] };
  const results = buildingCandidates(mapAdapter([[first], [reversed]], [1, 2]), anchor, p);
  assert.equal(results.length, 1);
  assert.equal(results[0]!.height, undefined);
  assert.equal(results[0]!.incomplete, false);
  const partial = buildingCandidates(
    mapAdapter([[first], [polygon(example('G13').candidates![1]!)]], [3, 3]),
    anchor,
    p,
  );
  assert.equal(partial.length,2);
  assert.equal(classifyBuildings(partial).selected?.id,results[0]?.id);
  assert.equal(classifyBuildings(partial).autoConfirm,false);
});

for (const id of ['G14', 'G15'])
  test(id + ' continuous walls retain physical position, light and outward normal', () => {
    const item = example(id),
      [a, b] = item.edge!.map(pt);
    const move = (d: Design, outer: Point[]) =>
      syncGeometry({ ...d, host: { ...d.host!, polygons: [{ outer, holes: [] }] } });
    const original = [a!, b!, { x: 28, y: 11 }, { x: 0, y: 11 }];
    const design = move(
      { ...canonical, entrance: undefined, fraction: item.t!, width: item.width! },
      original,
    );
    const split = move(design, [a!, pt(item.splitAt!), ...original.slice(1)]);
    const reverse = move(split, [...original].reverse());
    for (const d of [design, split, reverse]) {
      assert.equal(geometryError(d, true), undefined);
      assert.ok(distance(d.door!, pt(item.expected.door!)) <= item.expected.driftMax!);
      assert.ok(distance(d.normal!, { x: 0, y: -1 }) < 1e-8);
      assert.equal(d.entrance!.segment, design.entrance!.segment);
      assert.equal(d.appearance!.signSegment, design.appearance!.signSegment);
    }
    assert.deepEqual(split.appearance!.lightSides, [0, 1]);
    assert.deepEqual(reverse.appearance!.lightSides, [2]);
    if (item.expected.tFirstSubedge) eq(split.fraction, item.expected.tFirstSubedge);
    eq(reverse.fraction, 1 - design.fraction);
    const moved = move(
      design,
      original.map((v) => ({ ...v, y: v.y + 5 })),
    );
    assert.equal(moved.entrance, undefined);
    assert.equal(moved.confirmed, false);
  });
test('drag projection honours width, half-metre margins and maximum capture', () => {
  for (const item of input.access) {
    const ring = [pt(item.a), pt(item.b)];
    const result = projectDoor(ring, pt(item.drag), item.width);
    if (item.error) {
      assert.equal(result, undefined);
      continue;
    }
    eq(result!.fraction, item.t!);
    assert.ok(distance(result!.point, pt(item.point!)) < 1e-8);
  }
  assert.equal(projectDoor(canonical.footprint, { x: 100, y: 100 }, 3, 1), undefined);
  assert.equal(fitEntrance(canonical.footprint, 0, Infinity, 3), undefined);
});

test('G16 one host, two clubs and a manual pin retain independent live and selection scopes', () => {
  const item = example('G16');
  const rows = item.clubs!.map((c) => ({ ...event(c.id, c.id, sample(c)), startTime: iso(c.live ? -1 : 1) }));
  rows.push(event('manual') as (typeof rows)[number]);
  const publicMap = compileVenues(rows, time);
  assert.equal(
    publicMap.data.features.filter((f) => f.properties.part === 'host').length,
    item.expected.hostVolumes,
  );
  assert.equal(publicMap.models.length, item.expected.models);
  assert.deepEqual(
    publicMap.models.filter((m) => m.live).map((m) => m.id),
    item.expected.lit,
  );
  for (const selected of [
    item.expected.groundSelection!,
    item.expected.roofSelection!,
    item.expected.ambiguousOptions!,
    ['manual'],
  ]) {
    const local = selectMapGroup(rows, selected, 'all', time);
    assert.deepEqual(
      localMapEvents(rows, local, 'all').map((r) => r.id),
      selected,
    );
  }
  const series = [...rows, event('A2', 'A'), { ...event('A3', 'A'), association: { status: 'pending' } }];
  assert.deepEqual(
    mapSites(series)
      .find((s) => s.key === 'venue:A')
      ?.localEvents.map((e) => e.id),
    ['A', 'A2'],
  );
  const own = selectMapGroup(series, ['A2', 'A'], 'all', time)!;
  assert.deepEqual(
    localMapEvents(series, own, 'all').map((e) => e.id),
    ['A', 'A2'],
  );
  assert.equal(compileVenues([{ ...rows[0]!, latitude: 1 }], time).models.length, 0);
});

test('projection, area tolerances, overlapping levels and malformed rings', () => {
  for (const latitude of [0, 44.4268, -34.2, 72.4]) {
    const origin = { ...anchor, latitude },
      p = { x: 120, y: 55 },
      geo = geographicPoint(origin, p);
    assert.ok(geo[0] > origin.longitude && geo[1] > latitude);
    assert.ok(distance(p, localPoint(origin, geo)) < 1e-7);
  }
  const host = canonical.host!.polygons[0]!;
  for (const p of [
    { ...host, outer: [...host.outer, host.outer[0]!] },
    { ...host, outer: [{ x: NaN, y: 0 }, ...host.outer.slice(1)] },
    { ...host, holes: [host.outer] },
    { ...host, holes: [canonical.zones![0]!.polygons[0]!.outer] },
  ])
    assert.equal(validPolygon(p), false);
  const d = sample(example('G02'));
  d.zones!.push({ ...d.zones![0]!, id: 'two', level: 2 });
  eq(occupancy(d, 1)!.area, 180);
  eq(occupancy(d, 2)!.area, 180);
  eq(
    unionArea([
      polygon([
        [0, 0],
        [12, 0],
        [0, 12],
      ]),
      polygon([
        [0, 0],
        [12, 12],
        [0, 12],
      ]),
    ]),
    108,
  );
  const big = Array.from({ length: 256 }, (_, i) => ({
    x: 200 * Math.cos((i * Math.PI) / 128),
    y: 200 * Math.sin((i * Math.PI) / 128),
  }));
  assert.equal(validPolygon({ outer: big, holes: [] }), true);
  assert.equal(validPolygon({ outer: [...big, { x: 201, y: 1 }], holes: [] }), false);
});

test('daily sessions and cancelled nights, invalid sessions disable the complete program', () => {
  const sessions = [0, 24, 48].map((start) => ({
    startTime: iso(start),
    endTime: iso(start + 6),
    cancelled: start === 24,
  }));
  const daily = {
    ...event('night'),
    startTime: iso(0),
    endTime: iso(54),
    program: { mode: 'daily', sessions },
  };
  for (const [hours, live] of [
    [-1 / 3600, false],
    [0, true],
    [6 - 1 / 3600, true],
    [6, false],
    [20, false],
    [27, false],
    [48, true],
    [54, false],
  ] as const)
    assert.equal(isEventLive(daily, time + hours * 3600000), live);
  assert.equal(nextLiveBoundary([daily], time - 1), time);
  assert.equal(isEventLive({ ...daily, locationDisputed: true }, time), false);
  sessions[2]!.endTime = 'broken';
  assert.equal(isEventLive(daily, time), false);
});

test('selected venue wins the 24-model budget even with 100 eligible venues', () => {
  const rows = Array.from({ length: 100 }, (_, i) => event(String(i), String(i), canonical));
  const { models } = compileVenues(rows, time, anchor, '99', false);
  assert.equal(models[0]?.id, '99');
  assert.equal(models.length, 24);
  assert.equal(models.filter((m) => m.detail).length, 8);
});

test('unplaced entrance on a second component survives draft validation', () => {
  const d = structuredClone(canonical);
  d.host!.polygons.push(
    polygon([
      [30, 0],
      [32, 0],
      [32, 20],
      [30, 20],
    ]),
  );
  const there = syncGeometry({ ...d, side: 1 }, 1);
  assert.equal(there.entrance?.polygon, 1);
  assert.equal(geometryError(there, true), undefined);
  const loose = syncGeometry({ ...there, side: 0 });
  assert.equal(loose.side, -1);
  assert.equal(geometryError(loose), undefined);
  assert.equal(geometryError(loose, true), 'ENTRANCE_REQUIRED');
  assert.equal(
    geometryError({ ...d, footprint: [null, ...d.footprint.slice(1)] as Point[] }),
    'INVALID_FOOTPRINT',
  );
});

test('setback roof rails follow the occupied deck', () => {
  const d = sample({
    level: 'roof',
    zone: [
      [
        [6, 5],
        [18, 5],
        [18, 15],
        [6, 15],
      ],
    ],
  });
  const rails = exteriorFacades(d, d.zones![0]!);
  assert.equal(rails.length, 4);
  eq(
    rails.reduce((total, side) => total + distance(side.start, side.end), 0),
    44,
  );
});

test('unrelated hosts with colliding editor ids retain their own shell', () => {
  const d = structuredClone(canonical);
  d.anchor!.latitude += 0.0007;
  const rows = [
    event('one', 'A', canonical),
    { ...event('two', 'B', syncGeometry(d)), latitude: d.anchor!.latitude },
  ];
  const compiled = compileVenues(rows, time);
  assert.equal(compiled.data.features.filter((f) => f.properties.part === 'host').length, 2);
  assert.equal(
    compiled.models.some((m) => m.sharedHost),
    false,
  );
});

test('the public sign uses only an eligible edition of this club', () => {
  const logoEventId = 'facade00-13c4-435a-8708-c50ff994f6d1';
  const d = structuredClone(canonical);
  d.appearance!.logoEventId = logoEventId;
  const rows = [event('main', 'A', d)];
  const other = { ...event(logoEventId, 'B'), bannerUrl: 'https://example.invalid/fixture.jpg' };
  const lookup = (row: VenueEvent) => compileVenues([...rows, row], time).models[0]!.logo;
  assert.equal(lookup(other), undefined);
  assert.equal(lookup({ ...other, venueId: 'A' }), other.bannerUrl);
  assert.equal(lookup({ ...other, venueId: 'A', locationDisputed: true }), undefined);
  assert.equal(lookup({ ...other, venueId: 'A', endTime: iso(-1) }), undefined);
});

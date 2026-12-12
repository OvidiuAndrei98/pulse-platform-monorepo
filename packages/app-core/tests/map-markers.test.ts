import assert from 'node:assert/strict';
import test from 'node:test';
import { isEventLive, isEventPublic, nextLiveBoundary } from '../src/events/live';
import {
  createMapDisplaySlots,
  frontMapEvent,
  indexMapSites,
  layoutMarkers,
  localMapEvents,
  mapCatalogue,
  mapHitEvents,
  mapPointKey,
  mapSites,
  sameMapMembers,
  selectMapGroup,
  type DiscoveryMarker,
  type MapSite,
} from '../src/maps/discoveryMarkers';
import {
  EVENT_MARKER_HEIGHT,
  EVENT_MARKER_BODY_CENTER_Y,
  EVENT_MARKER_OFFSET_Y,
  IOS_EVENT_PIN_HEIGHT,
  IOS_EVENT_PIN_OFFSET_Y,
  IOS_EVENT_PIN_TIP_ORIGIN_Y,
  IOS_EVENT_PIN_WIDTH,
} from '../src/maps/eventPin';

const now = Date.parse('2026-12-09T20:00:00Z');
const event = (id: string, patch = {}) => ({
  id,
  latitude: 44.4323,
  longitude: 26.1063,
  status: 'published',
  startTime: new Date(now - 1000).toISOString(),
  endTime: new Date(now + 1000).toISOString(),
  ...patch,
});
type Row = ReturnType<typeof event>;
const ids = (events: readonly Row[]) => events.map((e) => e.id);
const isLive = (event: Row) => isEventLive(event, now);
function at(id: string, x: number, y: number, patch = {}) {
  return event(id, { longitude: 26 + x / 10000, latitude: 44 - y / 10000, ...patch });
}
function screen(site: { longitude: number; latitude: number }, scale = 1) {
  return { x: (site.longitude - 26) * 10000 * scale, y: (44 - site.latitude) * 10000 * scale };
}
const displayedTip = (marker: DiscoveryMarker<Row>) => screen(marker);
function draw(sites: MapSite<Row>[], scale: number, previous = new Map<string, string>(), time = 15) {
  return layoutMarkers(
    sites,
    (site) => screen(site, scale),
    time,
    previous,
    () => false,
  );
}
function members(markers: DiscoveryMarker<Row>[]) {
  return markers.map((marker) => ids(marker.events).sort().join(',')).sort();
}

test('one live rule includes start, excludes end and never invents a missing end or trusts a stale flag', () => {
  const row = event('a');
  assert.ok(isEventLive(row, now));
  assert.ok(isEventLive({ ...row, startTime: new Date(now).toISOString() }, now));
  for (const patch of [
    { endTime: new Date(now).toISOString() },
    { startTime: new Date(now + 1).toISOString() },
    { endTime: undefined },
    { endTime: 'bad' },
    { status: 'cancelled' },
    { status: 'draft' },
  ])
    assert.equal(isEventLive({ ...row, ...patch }, now), false);
  assert.equal(isEventLive({ ...row, endTime: '', isLive: true } as typeof row, now), false);
  assert.equal(isEventPublic({ status: 'cancelled' }), false);
  assert.equal(nextLiveBoundary([row], now), now + 1000);
});

test('two entrances of the same club keep independent coordinates and coincident clubs share only an anchor', () => {
  const events = [
    event('A', { googlePlaceId: 'One' }),
    event('B', { googlePlaceId: 'One', longitude: 26.10001 }),
    event('C', { googlePlaceId: 'Other' }),
  ];
  assert.deepEqual(
    mapSites(events)
      .map((site) => site.localEvents.map((e) => e.id).sort())
      .sort(),
    [['A', 'C'], ['A', 'C'], ['B']],
  );
  assert.equal(mapPointKey(events[0]!), mapPointKey(events[2]!));
  assert.notEqual(mapPointKey(events[1]!), mapPointKey({ ...events[1]!, longitude: 26.1000100000005 }));
});

test('two distant anchors reveal two local groups at city scale and all six pins at close range', () => {
  const rows = Array.from({ length: 6 }, (_, i) =>
    event(String(i), { longitude: i < 3 ? 26 : 26.01 }),
  );
  const sites = mapSites(rows);
  const city = draw(sites, .8).markers;
  assert.deepEqual(members(city), ['0,1,2', '3,4,5']);
  assert.ok(city.every(marker => marker.expansion !== null));
  assert.equal(draw(sites, 60).markers.length, 6);
});

test('the two decoded clip frames keep individually selectable pins until their projected footprints collide', () => {
  // 512×1112 video, frame 61 (2.033s) and frame 156 (5.200s). These are measured
  // center-to-center vectors in the clip; the SVG silhouette spans x=5..27 of 32 units.
  const logicalPerVideoPixel = (22 * IOS_EVENT_PIN_WIDTH) / 32 / 28;
  for (const [dx, dy] of [
    [88, -72],
    [87, -72],
  ] as const) {
    const sites = mapSites([
      at('southwest', 0, 0),
      at('northeast', dx * logicalPerVideoPixel, dy * logicalPerVideoPixel),
    ]);
    let previous = new Map<string, string>();
    for (const scale of [1.09, 1, 0.93, 0.84, 0.45, 0.86, 1]) {
      const result = draw(sites, scale, previous, 13.4 + Math.log2(scale));
      previous = result.membership;
      assert.equal(result.markers.length, scale === 0.45 ? 1 : 2);
      if (result.markers.length === 2)
        for (const marker of result.markers) {
          const point = screen(marker, scale);
          const hit = mapHitEvents(
            result.markers,
            (m) => screen(m, scale),
            { x: point.x, y: point.y + IOS_EVENT_PIN_OFFSET_Y },
            () => false,
          );
          assert.deepEqual(ids(hit), ids(marker.events));
        }
    }
  }
});

test('a constrained four-party site beside another point counts five in one cluster and five pins when space returns', () => {
  const a = at('a', 0, 0),
    b = at('b', 0, 0, { googlePlaceId: 'different venue' }),
    c = at('c', 0, 0),
    d = at('d', 0, 0, { startTime: new Date(now + 1).toISOString() }),
    e = at('e', 42, 0);
  const rows = [
    a,
    b,
    c,
    d,
    e,
    { ...a, promoted: true },
    at('invalid', 50, 0, { status: 'cancelled' }),
    at('missing', 80, 0, { latitude: null }),
  ];
  assert.deepEqual(ids(mapCatalogue(rows)), ['a', 'b', 'c', 'd', 'e']);
  const sites = mapSites(rows);
  const merged = layoutMarkers(sites, (s) => screen(s, 0.4), 10, new Map(), isLive);
  assert.deepEqual(
    merged.markers.map((m) => [m.events.length, m.liveCount, m.sites.length]),
    [[5, 4, 5]],
  );
  const leaves = layoutMarkers(sites, (s) => screen(s, 70), 19, merged.membership, isLive);
  assert.deepEqual(members(leaves.markers), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(leaves.markers.map((m) => m.liveCount).sort(), [0, 1, 1, 1, 1]);
  assert.ok(leaves.markers.every((m) => m.expansion === null));
  assert.ok(leaves.markers.every((m) => m.ancestorKeys.includes(merged.markers[0]!.key)));
  const filtered = mapSites([b]);
  assert.equal(filtered[0]!.key, sites.find(site => site.events[0]!.id === b.id)!.key);
  assert.deepEqual(mapSites([]), []);
  assert.equal(mapSites([a, { ...a }])[0]!.events.length, 1);
});

test('fractional camera changes split and rejoin with a three-point hysteresis; no numeric zoom forces aggregation', () => {
  const sites = mapSites([at('a', 0, 0), at('b', 1, 0)]);
  let previous = new Map<string, string>();
  const sequence = [32, 35.9, 37, 38.8, 40, 37.9, 36.1, 35.5, 37, 41].map((scale) => {
    const result = draw(sites, scale, previous, 12.41);
    previous = result.membership;
    return result.markers.length;
  });
  assert.deepEqual(sequence, [1, 1, 1, 1, 2, 2, 2, 1, 1, 2]);
  for (const z of [1, 9.98, 10, 10.01, 17.4, 20])
    assert.equal(draw(sites, 75, new Map(), z).markers.length, 2);
});

test('a zoom refines the same five fixed anchors which previously swapped 3+2 to unrelated 2+3', () => {
  const positions = [
    [14, 59],
    [98, 2],
    [102, 99],
    [37, 41],
    [115, 24],
  ];
  const rows = positions.map(([x, y], i) => at(String(i), x!, y!));
  const sites = mapSites(rows);
  let previous = new Map<string, string>(),
    last: DiscoveryMarker<Row>[] = [];
  const series = [0.1, 0.2, 0.4, 0.6, 0.8, 0.87, 0.94, 1, 1.4, 2.1, 3.8];
  for (const scale of series) {
    const next = draw(sites, scale, previous);
    assert.deepEqual(ids(next.markers.flatMap((m) => m.events)).sort(), ids(rows).sort());
    assert.equal(new Set(next.markers.map((m) => m.key)).size, next.markers.length);
    for (const marker of next.markers) {
      const old = last.find((m) => m.events.some((e) => e.id === marker.events[0]!.id));
      if (old) {
        assert.ok(marker.key === old.key || marker.ancestorKeys.includes(old.key));
        assert.ok(marker.events.every((e) => old.events.some((o) => o.id === e.id)));
      }
    }
    const reordered = draw(mapSites([...rows].reverse()), scale, previous);
    assert.deepEqual([...reordered.membership], [...next.membership]);
    previous = next.membership;
    last = next.markers;
  }
  assert.equal(last.length, 5);
  for (let i = series.length - 1; i >= 0; i--) {
    const next = draw(sites, series[i]!, previous);
    for (const old of last)
      assert.ok(next.markers.some((m) => m.key === old.key || old.ancestorKeys.includes(m.key)));
    previous = next.membership;
    last = next.markers;
  }
  assert.deepEqual(members(last), ['0,1,2,3,4']);
});

test('randomized fixed catalogues refine monotonically through fractional zoom and preserve count at fixed bearing', () => {
  let seed = 4981;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let scene = 0; scene < 18; scene++) {
    const rows = Array.from({ length: 34 }, (_, n) => at(String(n), random() * 250, random() * 200));
    const sites = mapSites(rows);
    const bearing = random() * Math.PI,
      pitch = 0.4 + 0.6 * random();
    let previous = new Map<string, string>();
    for (let scale = 0.09; scale < 3.6; scale *= 1.23) {
      const result = layoutMarkers(
        sites,
        (site) => {
          const { x, y } = screen(site, scale);
          return {
            x: x * Math.cos(bearing) - y * Math.sin(bearing),
            y: pitch * (x * Math.sin(bearing) + y * Math.cos(bearing)),
          };
        },
        12 + Math.log2(scale),
        previous,
        (e) => Number(e.id) % 3 === 0,
      );
      assert.equal(result.membership.size, sites.length);
      assert.equal(
        result.markers.reduce((sum, m) => sum + m.liveCount, 0),
        12,
      );
      if (previous.size)
        for (const marker of result.markers) {
          const owners = new Set(marker.sites.map((s) => previous.get(s.key)));
          assert.equal(owners.size, 1);
          const old = previous.get(marker.sites[0]!.key)!;
          assert.ok(marker.key === old || marker.ancestorKeys.includes(old));
        }
      previous = result.membership;
    }
  }
});

test('separated dense areas, an isolated point and a long chain keep bounded geographic groups', () => {
  const rows = [at('A', 0, 0), at('B', 8, 2), at('C', 90, 3), at('D', 95, 5), at('E', 210, 0)];
  const sites = mapSites(rows),
    first = draw(sites, 1);
  assert.deepEqual(members(first.markers), ['A,B', 'C,D', 'E']);
  assert.deepEqual(members(draw(sites, 1, first.membership).markers), members(first.markers));
  const clipped = draw(
    sites.filter((s) => s.events[0]!.id !== 'E'),
    1,
  );
  for (const marker of clipped.markers)
    assert.ok(
      first.markers.some(
        (old) =>
          old.key === marker.key && old.latitude === marker.latitude && old.longitude === marker.longitude,
      ),
    );

  const chain = mapSites(Array.from({ length: 200 }, (_, i) => at(String(i), i * 22, 0)));
  let projections = 0;
  const { markers } = layoutMarkers(
    chain,
    (site) => {
      projections++;
      return screen(site);
    },
    15,
    new Map(),
    () => false,
  );
  assert.equal(projections, 200);
  assert.equal(ids(markers.flatMap((m) => m.events)).length, 200);
  assert.ok(markers.length >= 100 && markers.every((m) => m.sites.length <= 2));
});

test('real local LIVE badge size can change collision; a wide aggregate count never prevents the leaves from appearing', () => {
  const sites = mapSites([at('a', 0, 0), at('b', 46, 0)]);
  const layout = (font: number, live: boolean) =>
    layoutMarkers(
      sites,
      (s) => screen(s),
      15,
      new Map(),
      () => live,
      font,
    );
  assert.equal(layout(1, true).markers.length, 2);
  assert.equal(layout(1.7, true).markers.length, 1);
  assert.equal(layout(2.5, false).markers.length, 2);
  const lots = mapSites(Array.from({ length: 130 }, (_, i) => at(String(i), i < 65 ? 0 : 46, 0)));
  const compact = layoutMarkers(lots, screen, 15, new Map(), isLive);
  assert.deepEqual(compact.markers.map(marker => marker.events.length).sort(), [65, 65]);
});

test('live, chronology and id define the fallback front; selected then remembered events take priority', () => {
  const rows = [event('b'), event('a'), event('later', { startTime: new Date(now + 5000).toISOString() })];
  assert.equal(frontMapEvent(rows, null, undefined, isLive)?.id, 'a');
  assert.equal(frontMapEvent([...rows].reverse(), null, 'removed', isLive)?.id, 'a');
  assert.equal(frontMapEvent(rows, null, 'b', isLive)?.id, 'b');
  const current = frontMapEvent(rows, 'later', 'b', isLive)!;
  assert.equal(current.id, 'later');
  assert.equal(isLive(current), false);
  assert.equal(frontMapEvent([], 'removed', undefined, isLive), undefined);
});

test('geographic slots remain small, unique and stable across filters, LIVE changes and order', () => {
  const rows = Array.from({length: 28}, (_, i) => event(String(i).padStart(2, '0')));
  const slots = createMapDisplaySlots();
  const positions = (eligible: Row[]) => mapSites(eligible, slots).map(site =>
    [site.key, site.displaySlot, site.latitude, site.longitude] as const);
  const initial = positions(rows.slice(0,4));
  const [west, east, north, south] = initial;
  assert.ok(west![3] < rows[0]!.longitude && east![3] > rows[0]!.longitude);
  assert.ok(north![2] > rows[0]!.latitude && south![2] < rows[0]!.latitude);
  assert.deepEqual(positions([rows[1]!,rows[2]!]), initial.slice(1,3));
  assert.deepEqual(positions([rows[2]!]), initial.slice(2,3));
  assert.deepEqual(positions(rows.slice(0,4).reverse()), initial);
  assert.deepEqual(positions(rows).slice(0,4), initial);
  const all = mapSites(rows, slots);
  assert.equal(new Set(all.map(site => [site.latitude, site.longitude].join(','))).size, rows.length);
  for (const site of all) {
    const event = site.events[0]!;
    assert.deepEqual(site.canonical, { latitude:event.latitude, longitude:event.longitude });
    const radians = Math.PI / 180;
    const metres = Math.hypot((site.latitude-event.latitude)*radians,
      (site.longitude-event.longitude)*radians*Math.cos(event.latitude*radians))*6_371_008.8;
    assert.ok(metres>0 && metres<12.001, String(metres));
  }
  assert.equal(mapSites([rows[2]!])[0]!.displaySlot, null, 'A new context starts a singleton at its real position');
  const corrected = {...rows[1]!,longitude:rows[1]!.longitude+.01};
  assert.deepEqual(positions([corrected]), [['event:01', null, corrected.latitude, corrected.longitude]]);
  assert.deepEqual(positions([rows[0]!]), initial.slice(0,1));
});

test('one to two is a single structural change and existing positions survive new arrivals', () => {
  const slots = createMapDisplaySlots();
  const a = event('z'), b = event('a'), c = event('b');
  assert.equal(mapSites([a],slots)[0]!.longitude,a.longitude);
  const two = mapSites([b,a],slots);
  assert.ok(two.find(site=>site.key==='event:z')!.longitude < a.longitude);
  const three = mapSites([a,b,c],slots);
  for (const site of two) {
    const same = three.find(row=>row.key===site.key)!;
    assert.equal(same.longitude,site.longitude);
    assert.equal(same.latitude,site.latitude);
  }
});

test('dense coincident points conserve all members, with separate pins only at sufficient scale', () => {
  const rows = Array.from({length: 28},(_, i)=>at(String(i),150,150));
  const sites = mapSites(rows);
  const wide = draw(sites, 1, new Map(), 14);
  assert.equal(wide.markers.length,1);
  const circle=wide.markers[0]!;
  assert.deepEqual(ids(circle.events).sort(),ids(rows).sort());
  assert.equal(circle.events.length, 28);
  assert.deepEqual(ids(mapHitEvents(wide.markers, displayedTip, displayedTip(circle), () => false)).sort(),ids(rows).sort());
  const close=draw(sites,400,wide.membership,20);
  assert.equal(close.markers.length,28);
  assert.ok(close.markers.every(m=>m.ancestorKeys.includes(circle.key)&&m.events.length===1));
  assert.deepEqual(layoutMarkers([],()=>undefined,20,close.membership,isLive).markers,[]);
});

test('residual cross-branch tap chooses only colliding local events; comfortable padding alone selects the nearest', () => {
  const sites = mapSites([at('a', 0, 0), at('b', 22, 0), at('c', 44, 0), at('far', 400, 0)]);
  const { markers } = draw(sites, 1);
  assert.deepEqual(
    markers
      .flatMap((m) => m.events)
      .map((e) => e.id)
      .sort(),
    ['a', 'b', 'c', 'far'],
  );
  const local = markers.filter((m) => m.events.every((e) => e.id !== 'far'));
  assert.equal(local.length, 2);
  const midpoint = (screen(local[0]!).x + screen(local[1]!).x) / 2;
  const hits = mapHitEvents(
    markers,
    (m) => screen(m),
    { x: midpoint, y: -7 },
    () => false,
  );
  assert.deepEqual(ids(hits).sort(), ['a', 'b', 'c']);
  assert.deepEqual(
    ids(
      mapHitEvents(
        markers,
        (m) => screen(m),
        { x: 400, y: -15 },
        () => false,
      ),
    ),
    ['far'],
  );
  assert.deepEqual(
    mapHitEvents(
      markers,
      (m) => screen(m),
      { x: 900, y: 0 },
      () => false,
    ),
    [],
  );

  const spaced = draw(mapSites([at('left', 0, 0), at('right', 41, 0)]), 1).markers;
  assert.deepEqual(
    ids(
      mapHitEvents(
        spaced,
        (m) => screen(m),
        { x: 20, y: IOS_EVENT_PIN_OFFSET_Y },
        () => false,
      ),
    ),
    ['left'],
  );
});

test('maximum zoom only wins a tap when actual projected footprints can part', () => {
  const sites = mapSites([at('a', 0, 0), at('b', 1, 0)]);
  assert.equal(draw(sites, 1, new Map(), 19).markers[0]!.expansion, null);
  const zoom = draw(sites, 31, new Map(), 19.4).markers[0]!.expansion!;
  assert.ok(zoom > 19.4 && zoom <= 20);
  assert.equal(draw(sites, 31 * 2 ** (zoom - 19.4)).markers.length, 2);
  assert.equal(draw(sites, 31, new Map(), 20).markers[0]!.expansion, null);
});

test('local card order survives eligibility, venue corrections and reordering; new parties join only at the selected coordinates', () => {
  const a = at('a', 0, 0, { googlePlaceId: 'A', startTime: new Date(now + 10000).toISOString() });
  const b = at('b', 22, 0, { googlePlaceId: 'B' }),
    c = at('c', 250, 0, { googlePlaceId: 'B' });
  const selection = selectMapGroup([a, b, c], ['a', 'b'], 'rock', now)!;
  assert.deepEqual(selection.ids, ['b', 'a']);
  assert.ok(sameMapMembers([a, b], selection.ids));
  assert.equal(sameMapMembers([a, b], ['a', 'a']), false);
  assert.equal(sameMapMembers([a, c], selection.ids), false);
  assert.equal(selectMapGroup([a, b], ['a', 'removed'], 'rock', now), null);
  const changed = [
    { ...a, googlePlaceId: 'corrected' },
    c,
    { ...b, endTime: new Date(now - 1).toISOString() },
    at('new', 0, 0),
  ];
  assert.deepEqual(ids(localMapEvents(changed, selection, 'rock')), ['b', 'a', 'new']);
  assert.deepEqual(ids(localMapEvents([c, { ...a, longitude: c.longitude }, b], selection, 'rock')), ['b']);
  const elsewhere = [c];
  assert.equal(localMapEvents(elsewhere, selection, 'rock'), elsewhere);
  assert.equal(localMapEvents(changed, selection, 'other filter'), changed);
});

test('fixed artwork frame preserves the pin tip independently of the interaction frame', () => {
  const tipFromFrame = EVENT_MARKER_BODY_CENTER_Y - IOS_EVENT_PIN_HEIGHT / 2 + IOS_EVENT_PIN_TIP_ORIGIN_Y;
  assert.ok(Math.abs(EVENT_MARKER_HEIGHT / 2 - EVENT_MARKER_OFFSET_Y - tipFromFrame) < 1e-10);
});

test('viewport candidate lookup handles wrapped longitude; date-line cluster center remains local', () => {
  const sites = mapSites([
    event('east', { latitude: 4, longitude: 179 }),
    event('west', { latitude: -4, longitude: -179 }),
    event('north', { latitude: 5, longitude: 179 }),
    event('other', { latitude: 2, longitude: 0 }),
  ]);
  const query = indexMapSites(sites);
  for (const bounds of [
    [170, -4, -170, 4],
    [170, -4, 190, 4],
  ] as const)
    assert.deepEqual(ids(query(bounds).flatMap((s) => s.events)).sort(), ['east', 'west']);
  assert.deepEqual(ids(query([-180, 2, 180, 4]).flatMap((s) => s.events)).sort(), ['east', 'other']);
  assert.equal(query(undefined), sites);
  const across = mapSites([
    event('east', { latitude: 0, longitude: 179.99 }),
    event('west', { latitude: 0, longitude: -179.99 }),
  ]);
  const result = layoutMarkers(
    across,
    (s) => ({ x: s.longitude > 0 ? 0 : 10, y: 0 }),
    14,
    new Map(),
    () => false,
  );
  assert.ok(Math.abs(result.markers[0]!.longitude) > 179);
});

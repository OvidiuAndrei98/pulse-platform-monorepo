import type { components } from '@packages/api-client/schema';
import { intervals, subtractSpans, layoutError } from './venueLayout';
import type { Design, Point } from './venues';
import {
  AREA_EPSILON,
  MAX_POINTS,
  containsPoint,
  cross,
  distance,
  mix,
  polygonArea,
  position,
  signedArea,
  unionArea,
  validPolygon,
  type Polygon,
} from './venuePolygons';

export {
  containsPoint,
  distance,
  openRing,
  polygonArea,
  polygonTriangles,
  unionArea,
  validFootprint,
  validPolygon,
  type Polygon,
} from './venuePolygons';

type Schema = components['schemas'];
export type Anchor = Schema['VenueAnchor'];
export type Entrance = Schema['VenueEntrance'];
export type Host = Schema['VenueHost'];
export type Zone = Schema['VenueZone'];
export type Appearance = Schema['VenueAppearance'];
type Origin = Pick<Anchor, 'latitude' | 'longitude'>;
type Address = Origin & Pick<Anchor, 'locationRevision'>;
export type Facade = Pick<Entrance, 'start' | 'end' | 'side' | 'segment' | 'polygon' | 'normal'>;

// WGS84 radii of curvature at the declared location. The same calculation
// runs in Go. Map rendering can then use its own active projection.
function scales({ latitude }: Origin) {
  const rad = Math.PI / 180,
    phi = latitude * rad,
    e2 = 0.0066943799901413165;
  const delta = 1 - e2 * Math.sin(phi) ** 2,
    n = (6378137 * rad) / Math.sqrt(delta);
  return { x: n * Math.cos(phi), y: (n * (1 - e2)) / delta };
}

export function geographicPoint(anchor: Origin, p: Point): [number, number] {
  const scale = scales(anchor);
  const x = anchor.longitude + p.x / scale.x;
  return [x > 180 ? x - 360 : x < -180 ? x + 360 : x, anchor.latitude + p.y / scale.y];
}

export function localPoint(anchor: Origin, [lon = NaN, lat = NaN]: readonly number[]): Point {
  const scale = scales(anchor),
    x = lon - anchor.longitude;
  return { x: (x > 180 ? x - 360 : x < -180 ? x + 360 : x) * scale.x, y: (lat - anchor.latitude) * scale.y };
}

export function zonePolygons(d: Design, zone: Zone) {
  return zone.whole ? (d.host?.polygons ?? []) : zone.polygons;
}

export function zoneHeights(d: Design, zone: Zone) {
  const levels = d.host?.levelHeights ?? [];
  const base =
    zone.kind === 'outdoor' ? 0 : levels.slice(0, zone.level).reduce((sum, h) => sum + h, d.host?.base ?? 0);
  return { base, top: base + (zone.kind === 'indoor' ? (levels[zone.level] ?? d.height) : 0.35) };
}

function zoneError(d: Design, zone: Zone) {
  const host = d.host,
    level = zone.level;
  if (
    !Number.isInteger(level) ||
    !Array.isArray(zone.polygons) ||
    !['indoor', 'outdoor', 'roof'].includes(zone.kind) ||
    (zone.kind === 'outdoor'
      ? level !== 0 || zone.whole
      : !host ||
        (zone.kind === 'roof'
          ? level !== host.levelHeights.length || (host.slopedRoof && zone.whole)
          : level < 0 || level >= host.levelHeights.length))
  )
    return 'INVALID_ZONE';
  if (zone.whole) return zone.polygons.length ? 'INVALID_ZONE' : undefined;
  if (!zone.polygons.length || !zone.polygons.every(validPolygon)) return 'INVALID_ZONE';
  if (zone.kind !== 'outdoor') {
    const outside = unionArea(zone.polygons, host!.polygons);
    if (!Number.isFinite(outside)) return 'DESIGN_TOO_COMPLEX';
    if (outside > AREA_EPSILON) return 'ZONE_OUTSIDE_HOST';
  }
}

export function occupancy(d: Design, level: number, kind: Zone['kind'] = 'indoor') {
  const zones = d.zones?.filter((z) => z.level === level && z.kind === kind);
  if (
    !zones?.length ||
    (kind !== 'outdoor' && !d.host?.polygons.every(validPolygon)) ||
    zones.some((z) => zoneError(d, z))
  )
    return;
  const denominator =
    kind === 'outdoor' ? undefined : d.host!.polygons.reduce((n, p) => n + polygonArea(p), 0);
  const area = zones.some((z) => z.whole) ? denominator! : unionArea(zones.flatMap((z) => z.polygons));
  if (!Number.isFinite(area) || area <= 0 || (denominator && area > denominator + AREA_EPSILON)) return;
  return { area, denominator, percent: denominator ? Math.min(100, (area * 100) / denominator) : undefined };
}

// Collinear editor vertices do not introduce door jambs. Segment identity
// uses the two physical corners in a direction-independent millimetre grid.
function wall(ring: Point[], side: number) {
  const n = ring.length,
    a = ring[side]!,
    b = ring[(side + 1) % n]!,
    length = distance(a, b);
  let left = side,
    right = (side + 1) % n;
  const onLine = (p: Point) => Math.abs(cross(a, b, p)) <= 1e-7 * length;
  for (let i = 0; i < n - 2; i++) {
    const prev = (left + n - 1) % n;
    if (!onLine(ring[prev]!) || position(a, b, ring[prev]!) >= position(a, b, ring[left]!)) break;
    left = prev;
  }
  for (let i = 0; i < n - 2; i++) {
    const next = (right + 1) % n;
    if (!onLine(ring[next]!) || position(a, b, ring[next]!) <= position(a, b, ring[right]!)) break;
    right = next;
  }
  return { a, b, length, start: ring[left]!, end: ring[right]! };
}

export function segmentKey(ring: Point[], side: number) {
  if (!ring[side]) return '';
  const { start, end } = wall(ring, side);
  return [start, end]
    .map((p) => Math.round(p.x * 1000) + ',' + Math.round(p.y * 1000))
    .sort()
    .join(':');
}

function normal(ring: Point[], side: number) {
  const a = ring[side]!,
    b = ring[(side + 1) % ring.length]!,
    factor = Math.sign(signedArea(ring)) / distance(a, b);
  return { x: (b.y - a.y) * factor, y: (a.x - b.x) * factor };
}

export function fitEntrance(ring: Point[], side: number, t: number, width: number) {
  if (!ring[side] || !Number.isFinite(width) || width < 1 || width > 12 || !Number.isFinite(t)) return;
  const { a, b, start, end, length } = wall(ring, side);
  if (!length) return;
  const margin = (width / 2 + 0.5) / length;
  const lo = Math.max(0, position(a, b, start) + margin),
    hi = Math.min(1, position(a, b, end) - margin);
  if (lo > hi + 1e-9) return;
  const fraction = Math.max(0, Math.min(hi, Math.max(lo, t)));
  return { side, fraction, point: mix(a, b, fraction), normal: normal(ring, side) };
}

export function projectDoor(ring: Point[], target: Point, width: number, capture = Infinity) {
  let best: ReturnType<typeof fitEntrance>,
    min = capture;
  ring.forEach((a, i) => {
    const candidate = fitEntrance(ring, i, position(a, ring[(i + 1) % ring.length]!, target), width);
    if (!candidate) return;
    const dist = distance(candidate.point, target);
    if (dist < min || (!best && dist === min)) {
      best = candidate;
      min = dist;
    }
  });
  return best;
}

// Clip shopfronts to exterior walls. Deck rails follow the actual setback
// of the terrace, which can be entirely inside the roof.
export function exteriorFacades(d: Design, zone: Zone): Facade[] {
  const result: Facade[] = [];
  const shapes = zonePolygons(d, zone);
  const hosts = zone.kind === 'indoor' ? (d.host?.polygons ?? []) : shapes;
  hosts.forEach(({ outer }, polygon) =>
    outer.forEach((a, side) => {
      const b = outer[(side + 1) % outer.length]!,
        length = distance(a, b);
      const spans: [number, number][] = [];
      if (zone.whole || zone.kind !== 'indoor') spans.push([0, 1]);
      else
        for (const { outer: ring } of shapes) {
          ring.forEach((u, i) => {
            const v = ring[(i + 1) % ring.length]!;
            if (Math.max(Math.abs(cross(a, b, u)), Math.abs(cross(a, b, v))) > 0.001 * length) return;
            const x = position(a, b, u),
              y = position(a, b, v);
            const start = Math.max(0, Math.min(x, y)),
              end = Math.min(1, Math.max(x, y));
            if ((end - start) * length > 0.001) spans.push([start, end]);
          });
        }
      const merged: [number, number][] = [];
      for (const span of spans.sort((x, y) => x[0] - y[0])) {
        const last = merged[merged.length - 1];
        if (last && last[1] >= span[0] - 1e-9) last[1] = Math.max(last[1], span[1]);
        else merged.push(span);
      }
      const adjacent =
        zone.kind === 'indoor'
          ? hosts.filter((_, i) => i !== polygon)
          : [
              ...(d.zones ?? [])
                .filter((z) => z !== zone && z.kind === zone.kind && z.level === zone.level)
                .flatMap((z) => zonePolygons(d, z)),
              ...shapes.filter((_, i) => i !== polygon),
              ...(zone.spaces ?? []).filter((r) => r.enclosure === 'closed').map((r) => r.footprint),
            ];
      for (const [x, y] of subtractSpans(merged, intervals(a, b, adjacent)))
        result.push({
          start: mix(a, b, x),
          end: mix(a, b, y),
          normal: normal(outer, side),
          segment: segmentKey(outer, side),
          polygon,
          side,
        });
    }),
  );
  return result;
}

function perimeter(d: Design, zoneId?: string) {
  const zone =
    zoneId || !d.host
      ? d.zones?.find((z) => z.kind === 'outdoor' && (!zoneId || zoneId === z.id))
      : undefined;
  return { polygons: zone?.polygons ?? (zoneId ? [] : (d.host?.polygons ?? [])), zoneId: zone?.id };
}

function sameRing(a: Point[], b: Point[]) {
  return a.length === b.length && a.every((p, i) => p && b[i] && distance(p, b[i]!) < 1e-8);
}

function remapFaces(d: Design, ring: Point[]) {
  const old = d.footprint,
    appearance = { ...d.appearance };
  const moved = !sameRing(old, ring);
  const keys = ring.map((_, side) => segmentKey(ring, side));
  let signSide = d.signSide;
  if (moved && old[signSide]) {
    const remapped = new Map<string, string>();
    const sides = old.map((start, side) => {
      const end = old[(side + 1) % old.length]!,
        mid = mix(start, end, 0.5);
      const found = ring.findIndex((a, i) => {
        const b = ring[(i + 1) % ring.length]!,
          t = position(a, b, mid);
        return (
          t >= -1e-8 &&
          t <= 1 + 1e-8 &&
          Math.max(Math.abs(cross(a, b, start)), Math.abs(cross(a, b, end))) <= distance(a, b) * 0.001
        );
      });
      if (found >= 0) remapped.set(segmentKey(old, side), keys[found]!);
      return found;
    });
    const found = sides[signSide]!;
    if (found >= 0) signSide = found;
    if (appearance.lightSides) {
      const lit = new Set(appearance.lightSides.map((i) => remapped.get(segmentKey(old, i))));
      appearance.lightSides = keys.flatMap((key, i) => (lit.has(key) ? [i] : []));
    }
    if (appearance.faces)
      appearance.faces = appearance.faces.map((face) => ({
        ...face,
        segment: remapped.get(face.segment) ?? face.segment,
      }));
  }
  if (!keys[signSide]) signSide = 0;
  appearance.signSegment = keys[signSide];
  return { appearance, signSide };
}

// Call once per completed edit. The historical flat fields are mirrors for
// existing controls. A moved wall needs a fresh entrance choice and confirmation.
export function syncGeometry(
  d: Design,
  polygon = d.entrance?.polygon ?? 0,
  zoneId = d.entrance?.zoneId,
): Design {
  if (d.schemaVersion !== 2 && d.schemaVersion !== 3) return d;
  const shell = perimeter(d, zoneId);
  const ring = shell.polygons[polygon]?.outer ?? [];
  const previous = d.entrance;
  const changed =
    previous &&
    polygon === previous.polygon &&
    shell.zoneId === previous.zoneId &&
    d.side === previous.side &&
    d.fraction === previous.fraction &&
    !sameRing(d.footprint, ring);
  const fit = changed
    ? projectDoor(ring, previous.point, d.width, 0.01)
    : fitEntrance(ring, d.side, d.fraction, d.width);
  // Without an entrance the legacy mirror must point back to the default
  // perimeter, even if a different component was under the pointer.
  const mirror = fit && d.anchor ? ring : (perimeter(d).polygons[0]?.outer ?? []);
  const base: Design = {
    ...d,
    ...remapFaces(d, mirror),
    footprint: mirror,
    levels: d.host?.levelHeights.length ?? 1,
  };
  if (!fit || !d.anchor) {
    return {
      ...base,
      side: -1,
      fraction: 0,
      entrance: undefined,
      door: undefined,
      normal: undefined,
      segment: undefined,
      confirmed: changed ? false : d.confirmed,
    };
  }
  const { point, normal, side, fraction } = fit;
  const [longitude, latitude] = geographicPoint(d.anchor, point);
  const segment = segmentKey(ring, side);
  const entrance = {
    ...fit,
    start: ring[side]!,
    end: ring[(side + 1) % ring.length]!,
    width: d.width,
    segment,
    polygon,
    zoneId: shell.zoneId,
    longitude,
    latitude,
  };
  return { ...base, entrance, door: point, normal, side, fraction, segment };
}

// Legacy conversion is an explicit editing operation. The old published
// model stays intact until a new confirmation and publish succeed.
export function upgradeDesign(d: Design, address: Address): Design {
  if (d.schemaVersion !== 1) return d;
  const anchor: Anchor = {
    latitude: address.latitude,
    longitude: address.longitude,
    locationRevision: address.locationRevision,
    axes: 'ENU',
    units: 'm',
  };
  const polygons = [{ outer: d.footprint, holes: [] }];
  const outdoor = d.placement === 'outdoor';
  const host: Host | undefined = outdoor
    ? undefined
    : {
        polygons,
        source: 'legacy',
        revision: 1,
        base: 0,
        levelHeights: Array(d.levels).fill(d.height),
        confirmed: false,
        estimated: true,
      };
  const level =
    d.placement === 'top'
      ? d.levels - 1
      : d.placement === 'roof'
        ? d.levels
        : d.placement === 'upper'
          ? d.level
          : 0;
  const zones: Zone[] = Array.from({ length: d.placement === 'whole' ? d.levels : 1 }, (_, i) => ({
    id: 'legacy-' + i,
    kind: outdoor ? 'outdoor' : d.placement === 'roof' ? 'roof' : 'indoor',
    level: level + i,
    whole: !outdoor,
    polygons: outdoor ? polygons : [],
  }));
  return syncGeometry({
    ...d,
    anchor,
    host,
    zones,
    confirmed: false,
    schemaVersion: 2,
    level: Math.min(level, d.levels - 1),
  });
}

const allowedDecor = new Set([
  'canopy',
  'plants',
  'steps',
  'bar',
  'tables',
  'pool',
  'dj',
  'rail',
  'carpet',
  'ropes',
  'pergola',
  'lounge',
  'palms',
  'umbrellas',
  'chairs',
  'lamps',
  'skylight',
  'floorTiles',
  'stool',
  'stage',
  'fence',
]);
const idPattern = /^[a-zA-Z0-9._:-]{1,96}$/;
const colorPattern = /^#[0-9a-f]{6}$/i;
const between = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;

function validAppearance(d: Design, publish: boolean) {
  const a = d.appearance;
  if (
    ![d.light, d.roof, d.facade].every((c) => colorPattern.test(c)) ||
    !between(d.intensity, 0, 1) ||
    !between(d.signSize, 0.5, 4) ||
    typeof d.sign !== 'string' ||
    Array.from(d.sign).length > 64 ||
    !['whole', 'upper', 'top', 'roof', 'ground', 'outdoor'].includes(d.placement) ||
    !Array.isArray(d.decor) ||
    d.decor.length > 20 ||
    d.decor.some((k) => !allowedDecor.has(k)) ||
    typeof d.material !== 'string' ||
    d.material.length > 32 ||
    typeof d.style !== 'string' ||
    d.style.length > 32 ||
    (d.footprint.length > 0 && !d.footprint[d.signSide])
  )
    return false;
  if (!a) return true;
  if (
    (a.instructions?.length ?? 0) > 600 ||
    (a.frame?.length ?? 0) > 32 ||
    (a.signFont?.length ?? 0) > 48 ||
    (a.windowCount !== undefined && (!Number.isInteger(a.windowCount) || !between(a.windowCount, 0, 100))) ||
    (a.layout !== undefined && (!Number.isInteger(a.layout) || !between(a.layout, 0, 100))) ||
    (a.entryWidth !== undefined && !between(a.entryWidth, 0.5, 30)) ||
    (a.logoEventId && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(a.logoEventId)) ||
    (a.lightSides &&
      (!Array.isArray(a.lightSides) ||
        a.lightSides.length > 256 ||
        a.lightSides.some((i) => !d.footprint[i]))) ||
    (a.signSegment && a.signSegment !== segmentKey(d.footprint, d.signSide))
  )
    return false;
  if (a.faces) {
    const keys = new Set(d.footprint.map((_, i) => segmentKey(d.footprint, i)));
    if (
      !Array.isArray(a.faces) ||
      a.faces.length > 256 ||
      a.faces.some((f) => !f || !keys.has(f.segment) || (f.facade && !colorPattern.test(f.facade)))
    )
      return false;
  }
  if (a.objects) {
    if (
      !Array.isArray(a.objects) ||
      a.objects.length > 128 ||
      a.objects.some((o) => {
        const zone = d.zones?.find((z) => z.id === o?.zoneId);
        return (
          !zone ||
          !allowedDecor.has(o.kind) ||
          !between(o.scale, 0.1, 10) ||
          !between(o.rotation, -360, 360) ||
          !o.point ||
          !(Math.hypot(o.point.x, o.point.y) <= 500) ||
          (publish && !zonePolygons(d, zone).some((p) => containsPoint(p, o.point)))
        );
      })
    )
      return false;
  }
  return true;
}

function entranceError(d: Design, publish: boolean) {
  const e = d.entrance;
  const ring = perimeter(d, e?.zoneId).polygons[e?.polygon ?? 0]?.outer ?? [];
  if (!Array.isArray(d.footprint) || !sameRing(ring, d.footprint)) return 'INVALID_FOOTPRINT';
  if (!e) {
    if (publish && d.host) return 'ENTRANCE_REQUIRED';
    if (d.side !== -1 || d.door || d.normal || d.segment) return 'INVALID_ENTRANCE';
    return;
  }
  if (
    !Number.isInteger(e.polygon) ||
    !Number.isInteger(e.side) ||
    !ring[e.side] ||
    !between(e.width, 1, 12) ||
    !between(e.fraction, 0, 1) ||
    e.width !== d.width ||
    e.side !== d.side ||
    e.fraction !== d.fraction ||
    (!d.host && !e.zoneId)
  )
    return 'INVALID_ENTRANCE';
  const fit = fitEntrance(ring, e.side, e.fraction, e.width);
  if (!fit) return 'EDGE_TOO_SHORT';
  const [lon, lat] = geographicPoint(d.anchor!, fit.point);
  const close = (a: Point | undefined, b: Point) => a && distance(a, b) <= 1e-6;
  if (
    Math.abs(fit.fraction - e.fraction) > 1e-8 ||
    !close(e.point, fit.point) ||
    !close(e.normal, fit.normal) ||
    !close(d.door, fit.point) ||
    !close(d.normal, fit.normal) ||
    !close(e.start, ring[e.side]!) ||
    !close(e.end, ring[(e.side + 1) % ring.length]!) ||
    e.segment !== segmentKey(ring, e.side) ||
    d.segment !== e.segment ||
    !(Math.abs(e.longitude - lon) <= 1e-8 && Math.abs(e.latitude - lat) <= 1e-8)
  )
    return 'INVALID_ENTRANCE';
}

export function accessError(d: Design) {
  const e = d.entrance;
  if (!e || e.zoneId || !d.host) return;
  const length = distance(e.start, e.end),
    margin = e.width / 2 / length;
  if (
    intervals(
      e.start,
      e.end,
      d.host.polygons.filter((_, i) => i !== e.polygon),
    ).some(([a, b]) => a < e.fraction + margin && b > e.fraction - margin)
  )
    return 'ENTRY_OUTSIDE';
  const ground = d.zones?.filter((z) => z.kind === 'indoor' && z.level === 0) ?? [];
  if (!ground.length || d.appearance?.shared) return;
  if (
    !ground.some((z) =>
      exteriorFacades(d, z).some(
        (f) =>
          f.polygon === e.polygon &&
          f.segment === e.segment &&
          Math.abs(cross(f.start, f.end, e.point)) < 0.001 * distance(f.start, f.end) &&
          Math.abs(position(f.start, f.end, e.point) - 0.5) * distance(f.start, f.end) + e.width / 2 <=
            distance(f.start, f.end) / 2 + 0.00001,
      ),
    )
  )
    return 'ENTRY_OUTSIDE';
}
export function geometryError(d: Design, publish = false, historical = false): string | undefined {
  const a = d?.anchor,
    h = d?.host,
    zones = d?.zones;
  if (
    (d?.schemaVersion !== 2 && d?.schemaVersion !== 3) ||
    !a ||
    a.axes !== 'ENU' ||
    a.units !== 'm' ||
    !Number.isInteger(a.locationRevision) ||
    a.locationRevision < 1 ||
    !between(a.latitude, -85, 85) ||
    !between(a.longitude, -180, 180)
  )
    return 'LOCATION_CHANGED';
  if (
    !Array.isArray(zones) ||
    zones.length > 72 ||
    !Number.isInteger(d.levels) ||
    !between(d.levels, 1, 60) ||
    !Number.isInteger(d.level) ||
    !between(d.level, 0, d.levels - 1) ||
    !between(d.height, 2.5, 8)
  )
    return 'INVALID_ZONE';
  if (
    h &&
    (!Array.isArray(h.polygons) ||
      !h.polygons.length ||
      h.polygons.length > 32 ||
      !Array.isArray(h.levelHeights) ||
      h.levelHeights.length !== d.levels ||
      h.levelHeights.some((x) => !between(x, 2.5, 8)) ||
      !between(h.base, 0, 100) ||
      !Number.isInteger(h.revision) ||
      h.revision < 1 ||
      !['legacy', 'manual', 'map'].includes(h.source) ||
      (h.id && !idPattern.test(h.id)) ||
      (h.reference?.length ?? 0) > 200)
  )
    return 'INVALID_HOST';
  let n = 0;
  for (const item of [h, ...zones]) {
    if (!item || !Array.isArray(item.polygons)) continue;
    for (const p of item.polygons) {
      if (!p || !Array.isArray(p.outer) || !Array.isArray(p.holes)) return 'INVALID_FOOTPRINT';
      n += p.outer.length + p.holes.reduce((s, h) => s + (h?.length ?? 0), 0);
      if (n > MAX_POINTS) return 'DESIGN_TOO_COMPLEX';
    }
  }
  if (
    h &&
    (!h.polygons.every(validPolygon) ||
      !(Math.abs(unionArea(h.polygons) - h.polygons.reduce((n, p) => n + polygonArea(p), 0)) <= AREA_EPSILON))
  )
    return 'INVALID_HOST';
  const ids = new Set<string>();
  for (const zone of zones) {
    if (!zone || !idPattern.test(zone.id) || ids.has(zone.id)) return 'INVALID_ZONE';
    if (zone.spaces !== undefined) {
      if (!Array.isArray(zone.spaces)) return 'INVALID_SPACE';
      for (const room of zone.spaces)
        if ((n += room?.footprint?.outer?.length ?? Infinity) > MAX_POINTS) return 'DESIGN_TOO_COMPLEX';
    }
    ids.add(zone.id);
    const error = zoneError(d, zone);
    if (error) return error;
  }
  if (publish && (!d.confirmed || (h && !h.confirmed))) return 'CONFIRM_GEOMETRY';
  if (publish && !zones.length) return 'INVALID_ZONE';
  const error = entranceError(d, publish);
  if (error) return error;
  if (!validAppearance(d, publish)) return 'INVALID_APPEARANCE';
  if (!historical) {
    if (publish && d.schemaVersion === 3 && accessError(d)) return 'ENTRY_OUTSIDE';
    return layoutError(d, publish);
  }
}

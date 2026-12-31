import type { components } from '@packages/api-client/schema';
import type { Design, Point } from './venues';
import type { Zone } from './venueGeometry';
import {
  AREA_EPSILON,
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
import catalog from './venueCatalog.json';

export type Space = components['schemas']['VenueSpace'];
export type Furniture = components['schemas']['VenueObject'];
export const sizes: Readonly<Record<string, number[]>> = catalog;
const idPattern = /^[a-zA-Z0-9._:-]{1,96}$/;
const inside = (p: Polygon, shapes: Polygon[]) => unionArea([p], shapes) <= AREA_EPSILON;
const outside = (p: Polygon, shapes: Polygon[]) =>
  Math.abs(polygonArea(p) - unionArea([p], shapes)) <= AREA_EPSILON;
export const supports = (d: Design, z: Zone) => (z.whole ? d.host!.polygons : z.polygons);
const clamp = (t: number) => Math.max(0, Math.min(1, t));
export function nearestEdge(ring: Point[], p: Point) {
  return ring
    .map((a, i) => {
      const b = ring[(i + 1) % ring.length]!,
        t = clamp(position(a, b, p)),
        q = mix(a, b, t);
      return { i, t, q, distance: distance(q, p) };
    })
    .sort((a, b) => a.distance - b.distance)[0]!;
}
// A chord between actual perimeter points. Reject cuts through courtyards or
// outside a concavity instead of silently constructing a bridge over the gap.
export function splitFootprint(shape: Polygon, a: Point, b: Point) {
  const r = shape.outer;
  const [s, t] = [nearestEdge(r, a), nearestEdge(r, b)].sort((u, v) => u.i - v.i);
  if (!s || !t || s.i === t.i) return;
  const clean = (outer: Point[]) =>
    outer.filter((p, i) => distance(p, outer[(i + 1) % outer.length]!) > 1e-6);
  const parts: Polygon[] = [
    { outer: clean([s.q, ...r.slice(s.i + 1, t.i + 1), t.q]), holes: [] },
    { outer: clean([t.q, ...r.slice(t.i + 1), ...r.slice(0, s.i + 1), s.q]), holes: [] },
  ];
  for (const hole of shape.holes) {
    const part = parts.find((p) => containsPoint(p, hole[0]!));
    if (!part) return;
    part.holes.push(hole);
  }
  if (
    parts.every(validPolygon) &&
    inside(parts[0]!, [shape]) &&
    inside(parts[1]!, [shape]) &&
    Math.abs(unionArea(parts) - polygonArea(shape)) < AREA_EPSILON
  )
    return parts;
}
const pointKey = (p: Point) => Math.round(p.x * 1000) + ',' + Math.round(p.y * 1000);
export function edgeInfo(ring: Point[], i: number) {
  const a = ring[i]!,
    b = ring[(i + 1) % ring.length]!,
    len = distance(a, b),
    k = Math.sign(signedArea(ring)) / len;
  const reverse = a.x > b.x || (a.x === b.x && a.y > b.y);
  return {
    a,
    b,
    len,
    segment: [pointKey(a), pointKey(b)].sort().join(':'),
    normal: { x: (b.y - a.y) * k, y: (a.x - b.x) * k },
    at: (t: number) => mix(a, b, reverse ? 1 - t : t),
    fraction: (pt: Point) => (reverse ? 1 - position(a, b, pt) : position(a, b, pt)),
  };
}
export function edges(p: Polygon) {
  return p.outer.map((_, i) => edgeInfo(p.outer, i));
}
export function intervals(a: Point, b: Point, shapes: Polygon[]) {
  const intervals: [number, number][] = [];
  for (const shape of shapes)
    for (const ring of [shape.outer, ...shape.holes])
      ring.forEach((v, i) => {
        const w = ring[(i + 1) % ring.length]!;
        if (Math.max(Math.abs(cross(a, b, v)), Math.abs(cross(a, b, w))) > distance(a, b) * 0.001) return;
        const x = clamp(position(a, b, v)),
          y = clamp(position(a, b, w));
        if (Math.abs(x - y) > 1e-7) intervals.push([Math.min(x, y), Math.max(x, y)]);
      });
  return intervals;
}
export function subtractSpans(ranges: [number, number][], cuts: [number, number][]) {
  for (const [x, y] of cuts)
    ranges = ranges.flatMap(([l, r]): [number, number][] =>
      x >= r || y <= l
        ? [[l, r]]
        : [...(l < x ? [[l, x] as [number, number]] : []), ...(y < r ? [[y, r] as [number, number]] : [])],
    );
  return ranges;
}
export function box(center: Point, angle: number, w: number, h: number, u = 0, v = 0): Polygon {
  const radians = (angle * Math.PI) / 180,
    c = Math.cos(radians),
    s = Math.sin(radians);
  return {
    outer: [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([i, j]) => {
      const x = u + (i! * w) / 2,
        y = v + (j! * h) / 2;
      return { x: center.x + c * x - s * y, y: center.y + s * x + c * y };
    }),
    holes: [],
  };
}
// ENU, degrees counterclockwise from east. +v runs to the right of
// the local X axis in the legacy frame, so use the inverse for its offsets.
export function footprint(o: Furniture) {
  const [w, h] = sizes[o.kind] ?? [0, 0];
  return box(o.point, o.rotation, w! * o.scale, h! * o.scale);
}
function touches(a: Polygon, b: Polygon) {
  for (const ring of [a.outer, b.outer]) {
    for (let i = 0; i < 2; i++) {
      const p = ring[i]!,
        q = ring[i + 1]!;
      const interval = (r: Polygon) => r.outer.map((v) => cross(p, q, v) / distance(p, q));
      const u = interval(a),
        v = interval(b);
      if (Math.max(...u) <= Math.min(...v) + 1e-6 || Math.max(...v) <= Math.min(...u) + 1e-6) return false;
    }
  }
  return true;
}
export function doorway(space: Space, depth = 1.6) {
  const door = space.door,
    edge = edges(space.footprint).find((e) => e.segment === door?.segment);
  if (!door || !edge) return;
  const { a, b, len, at } = edge;
  const point = at(door.fraction);
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return {
    point,
    edge,
    clearance: box(point, angle, door.width, depth),
    start: at(door.fraction - door.width / (2 * len)),
    end: at(door.fraction + door.width / (2 * len)),
  };
}
export function makeSpace(id: string, footprint: Polygon, shapes: Polygon[], height = 3.2): Space {
  const ordered = edges(footprint).sort((a, b) => b.len - a.len);
  const room: Space = {
    id,
    footprint,
    enclosure: 'closed',
    clearHeight: height,
    roof: 'skylight',
    walls: [],
  };
  for (const edge of ordered) {
    if (edge.len < 1.4) continue;
    for (const fraction of [0.5, 0.4, 0.6, 0.3, 0.7]) {
      room.door = { segment: edge.segment, fraction, width: Math.min(2.3, edge.len * 0.65), type: 'sliding' };
      const opening = doorway(room)!;
      if (
        inside(opening.clearance, shapes) &&
        Math.min(fraction, 1 - fraction) * edge.len >= room.door.width / 2 + 0.1
      ) {
        const wall = ordered
          .filter((w) => w.segment !== edge.segment)
          .sort((a, b) => b.len * (1 + 0.35 * b.normal.y) - a.len * (1 + 0.35 * a.normal.y))[0];
        if (wall) room.walls = [{ segment: wall.segment, finish: 'solid' }];
        return room;
      }
    }
  }
  delete room.door;
  return room;
}
export function relocateSpace(space: Space, footprint: Polygon): Space {
  const prev = edges(space.footprint),
    next = edges(footprint);
  // A drag preserves edge order. An inserted vertex can split a finished
  // wall into two independent segments. Never move a door to an unrelated side.
  if (prev.length === next.length) {
    const remap = (key: string) => next[prev.findIndex((e) => e.segment === key)]?.segment ?? key;
    return {
      ...space,
      footprint,
      walls: space.walls.map((w) => ({ ...w, segment: remap(w.segment) })),
      door: space.door && { ...space.door, segment: remap(space.door.segment) },
    };
  }
  const changed = (segment: string) => {
    const old = prev.find((e) => e.segment === segment)!;
    return next.filter((e) => {
      if (e.segment === segment) return true;
      if (Math.max(Math.abs(cross(old.a, old.b, e.a)), Math.abs(cross(old.a, old.b, e.b))) > old.len * 0.001)
        return false;
      return Math.abs(clamp(position(old.a, old.b, e.a)) - clamp(position(old.a, old.b, e.b))) > 1e-7;
    });
  };
  const walls = space.walls.flatMap((w) => {
    const matches = changed(w.segment);
    return matches.length ? matches.map((e) => ({ ...w, segment: e.segment })) : [w];
  });
  const opening = doorway(space);
  let door = space.door;
  if (door && opening) {
    const match = changed(door.segment).find(
      (e) => e.fraction(opening.point) >= 0 && e.fraction(opening.point) <= 1,
    );
    if (match) door = { ...door, segment: match.segment, fraction: match.fraction(opening.point) };
  }
  return { ...space, footprint, walls, door };
}
export function roomError(d: Design, z: Zone, publish: boolean) {
  const rooms = z.spaces ?? [],
    shapes = supports(d, z);
  if (!Array.isArray(rooms) || rooms.length > 24) return 'INVALID_SPACE';
  for (const room of rooms) {
    if (
      !room ||
      !idPattern.test(room.id) ||
      !validPolygon(room.footprint) ||
      room.footprint.holes.length ||
      !['open', 'covered', 'closed'].includes(room.enclosure) ||
      !['solid', 'skylight'].includes(room.roof) ||
      !(
        room.clearHeight >= 2.4 &&
        room.clearHeight <= (z.kind === 'indoor' ? d.host!.levelHeights[z.level]! - 0.1 : 6)
      ) ||
      !inside(room.footprint, shapes)
    )
      return 'INVALID_SPACE';
    const sides = edges(room.footprint);
    if (
      !Array.isArray(room.walls) ||
      room.walls.length > sides.length ||
      room.walls.some(
        (w, i) =>
          !w ||
          !['solid', 'glass', 'sill', 'open'].includes(w.finish) ||
          !sides.some((e) => e.segment === w.segment) ||
          room.walls.findIndex((t) => t.segment === w.segment) !== i,
      )
    )
      return 'INVALID_SPACE';
  }
  if (
    rooms.length > 1 &&
    !(
      Math.abs(
        rooms.reduce((s, r) => s + polygonArea(r.footprint), 0) - unionArea(rooms.map((r) => r.footprint)),
      ) <= AREA_EPSILON
    )
  )
    return 'SPACE_OVERLAP';
  for (const room of rooms) {
    const door = room.door;
    if (!door) {
      if (publish && room.enclosure === 'closed') return 'ROOM_ACCESS';
      continue;
    }
    const opening = doorway(room);
    if (
      !opening ||
      !['single', 'double', 'sliding'].includes(door.type) ||
      !(
        door.width >= 0.9 &&
        door.width <= 4 &&
        Math.min(door.fraction, 1 - door.fraction) * opening.edge.len >= door.width / 2 + 0.0999
      ) ||
      !inside(opening.clearance, shapes) ||
      !outside(
        opening.clearance,
        rooms.filter((r) => r !== room && r.enclosure === 'closed').map((r) => r.footprint),
      )
    )
      return 'ROOM_ACCESS';
  }
}
export function objectIssue(d: Design, o: Furniture, others: readonly Furniture[]) {
  const z = d.zones?.find((z) => z.id === o.zoneId);
  if (
    !z ||
    !Object.hasOwn(sizes, o.kind) ||
    !(o.scale >= 0.4 && o.scale <= 2 && Math.abs(o.rotation) <= 360) ||
    (o.kind === 'bar' && o.scale < 0.7) ||
    (o.finish !== undefined && !['wood', 'stone', 'brass'].includes(o.finish)) ||
    (o.bar !== undefined && (o.kind !== 'bar' || !['straight', 'island', 'oval', 'u'].includes(o.bar))) ||
    (o.stools !== undefined &&
      (o.kind !== 'bar' || !Number.isInteger(o.stools) || o.stools < 0 || o.stools > 10)) ||
    (o.groupId !== undefined && !idPattern.test(o.groupId))
  )
    return 'INVALID_OBJECT';
  const shape = footprint(o),
    height = sizes[o.kind]![2]! * o.scale;
  if (!inside(shape, supports(d, z))) return 'OBJECT_OUTSIDE';
  if (
    z.kind === 'indoor' &&
    (height > d.host!.levelHeights[z.level]! || ['pool', 'palms', 'pergola'].includes(o.kind))
  )
    return 'OBJECT_HEIGHT';
  for (const room of z.spaces ?? []) {
    if (room.enclosure === 'open') continue;
    const opening = doorway(room);
    if (opening && room.enclosure === 'closed' && touches(shape, opening.clearance)) return 'BLOCKED_DOOR';
    if (!outside(shape, [room.footprint])) {
      if (!inside(shape, [room.footprint])) return 'OBJECT_WALL';
      if (height > room.clearHeight || o.kind === 'pool' || o.kind === 'pergola') return 'OBJECT_HEIGHT';
    }
  }
  for (const v of others) {
    if (v === o) continue;
    const other = d.zones?.find((z) => z.id === v.zoneId);
    if (!other || other.kind !== z.kind || other.level !== z.level || !Object.hasOwn(sizes, v.kind)) continue;
    const [w, h] = sizes[v.kind]!,
      [x, y] = sizes[o.kind]!;
    if (distance(v.point, o.point) > (Math.hypot(w!, h!) * v.scale + Math.hypot(x!, y!) * o.scale) / 2)
      continue;
    if (touches(shape, footprint(v))) return 'OBJECT_COLLISION:' + (v.id ?? v.kind);
  }
}
export function layoutError(d: Design, publish: boolean) {
  const ids = new Set<string>();
  for (const zone of d.zones ?? []) {
    if (zone.spaces !== undefined && d.schemaVersion !== 3) return 'INVALID_SPACE';
    const error = roomError(d, zone, publish);
    if (error) return error;
    for (const room of zone.spaces ?? []) {
      if (ids.has(room.id)) return 'INVALID_SPACE';
      ids.add(room.id);
    }
  }
  const objects = d.appearance?.objects;
  if (d.schemaVersion === 3 && !objects) return 'INVALID_OBJECT';
  const placed: Furniture[] = [];
  for (const obj of objects ?? []) {
    if (d.schemaVersion === 3 && (!obj.id || !idPattern.test(obj.id) || ids.has(obj.id)))
      return 'INVALID_OBJECT';
    if (obj.id) ids.add(obj.id);
    if (publish || d.schemaVersion === 3) {
      const issue = objectIssue(d, d.schemaVersion === 3 ? obj : legacyRotation(d, obj), placed);
      if (issue) return issue.split(':')[0];
    }
    placed.push(d.schemaVersion === 3 ? obj : legacyRotation(d, obj));
  }
}
export function legacyRotation(d: Design, o: Furniture) {
  const zone = d.zones!.find((z) => z.id === o.zoneId)!;
  const ring = (supports(d, zone).find((p) => containsPoint(p, o.point)) ?? supports(d, zone)[0])!.outer;
  const a = ring[0]!,
    b = ring[1]!;
  return { ...o, rotation: normalize(o.rotation + (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI) };
}
export const normalize = (degrees: number) => ((((degrees + 540) % 360) + 360) % 360) - 180;
export function findFree(d: Design, o: Furniture, others: Furniture[], area?: Polygon) {
  const candidates = [o.point];
  if (area) {
    const vertices = area.outer;
    const center = vertices.reduce(
      (p, q) => ({ x: p.x + q.x / vertices.length, y: p.y + q.y / vertices.length }),
      { x: 0, y: 0 },
    );
    candidates.unshift(center);
  }
  const origin = candidates[0]!;
  for (let i = 1; i <= 360; i++) {
    const r = 0.55 * Math.sqrt(i),
      angle = i * 2.39996323;
    candidates.push({ x: origin.x + r * Math.cos(angle), y: origin.y + r * Math.sin(angle) });
  }
  // A long or L-shaped terrace can have free space beyond the local spiral.
  // Sample each support on a bounded grid so remote wings remain reachable.
  const zone = d.zones?.find((z) => z.id === o.zoneId);
  const supportsToSearch = area ? [area] : zone ? supports(d, zone) : [];
  for (const shape of supportsToSearch) {
    const xs = shape.outer.map((p) => p.x),
      ys = shape.outer.map((p) => p.y);
    const left = Math.min(...xs),
      bottom = Math.min(...ys);
    const width = Math.max(...xs) - left,
      height = Math.max(...ys) - bottom;
    const n = Math.max(5, Math.floor(32 / Math.sqrt(supportsToSearch.length)));
    const grid: Point[] = [];
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const point = { x: left + (width * (i + 0.5)) / n, y: bottom + (height * (j + 0.5)) / n };
        if (containsPoint(shape, point)) grid.push(point);
      }
    candidates.push(...grid.sort((a, b) => distance(origin, a) - distance(origin, b)));
  }
  for (const point of candidates) {
    const trial = { ...o, point };
    if ((!area || inside(footprint(trial), [area])) && !objectIssue(d, trial, others)) return trial;
  }
}

import type { components } from '@packages/api-client/schema';

export type Polygon = components['schemas']['VenuePolygon'];
type Point = components['schemas']['VenuePoint'];
type Edge = { a: Point; b: Point; id: number };

export const MAX_POINTS = 768;
export const MAX_RING = 256;
export const AREA_EPSILON = 0.00001;
const EPS = 1e-9;

export function signedArea(p: Point[]) {
  return (
    p.reduce((sum, a, i) => {
      const b = p[(i + 1) % p.length]!;
      return sum + a.x * b.y - a.y * b.x;
    }, 0) / 2
  );
}

export function polygonArea({ outer, holes }: Polygon) {
  return Math.abs(signedArea(outer)) - holes.reduce((sum, hole) => sum + Math.abs(signedArea(hole)), 0);
}

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
export const mix = (a: Point, b: Point, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
export const position = (a: Point, b: Point, p: Point) =>
  ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / ((a.x - b.x) ** 2 + (a.y - b.y) ** 2);

function intersects(a: Point, b: Point, c: Point, d: Point) {
  const turn = (p: Point, q: Point, r: Point) => {
    const value = cross(p, q, r);
    return Math.abs(value) < EPS ? 0 : Math.sign(value);
  };
  return (
    Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)) <=
      Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) + EPS &&
    Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)) <=
      Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) + EPS &&
    turn(a, b, c) * turn(a, b, d) <= 0 &&
    turn(c, d, a) * turn(c, d, b) <= 0
  );
}

// A boundary hit alone does not establish that the address belongs to this building.
function location(ring: Point[], point: Point) {
  let inside = false;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!,
      b = ring[(i + 1) % ring.length]!;
    if (intersects(a, b, point, point)) return 0;
    if (a.y > point.y !== b.y > point.y && a.x + ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) > point.x)
      inside = !inside;
  }
  return inside ? 1 : -1;
}

export function containsPoint({ outer, holes }: Polygon, point: Point) {
  return location(outer, point) > 0 && holes.every((h) => location(h, point) < 0);
}

function validRing(ring: Point[], minimum: number) {
  if (
    !Array.isArray(ring) ||
    ring.length < 3 ||
    ring.length > MAX_RING ||
    ring.some((a) => !a || !Number.isFinite(a.x) || !Number.isFinite(a.y) || Math.hypot(a.x, a.y) > 500)
  )
    return false;
  const n = ring.length;
  if (Math.abs(signedArea(ring)) < minimum) return false;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!,
      b = ring[(i + 1) % n]!,
      c = ring[(i + 2) % n]!;
    if (distance(a, b) < 0.02 || (Math.abs(cross(a, b, c)) < EPS && position(a, b, c) < 1)) return false;
    for (let j = i + 2; j < n; j++) {
      if ((i !== 0 || j !== n - 1) && intersects(a, b, ring[j]!, ring[(j + 1) % n]!)) return false;
    }
  }
  return true;
}

export const validFootprint = (ring: Point[]) => validRing(ring, 1);

function ringsTouch(a: Point[], b: Point[]) {
  return a.some((p, i) => b.some((q, j) => intersects(p, a[(i + 1) % a.length]!, q, b[(j + 1) % b.length]!)));
}

export function validPolygon(p: Polygon) {
  if (!p || !validFootprint(p.outer) || !Array.isArray(p.holes) || p.holes.length > 32) return false;
  let points = p.outer.length;
  for (let i = 0; i < p.holes.length; i++) {
    const h = p.holes[i]!;
    if (
      !validRing(h, 0.04) ||
      (points += h.length) > MAX_POINTS ||
      location(p.outer, h[0]!) !== 1 ||
      ringsTouch(p.outer, h)
    )
      return false;
    for (let j = 0; j < i; j++) {
      const other = p.holes[j]!;
      if (ringsTouch(other, h) || location(other, h[0]!) >= 0 || location(h, other[0]!) >= 0) return false;
    }
  }
  return polygonArea(p) >= 1;
}

// Every vertex and edge crossing starts a vertical slab. Inside it, the union
// has straight upper and lower boundaries, so midpoint integration is exact.
// Rings use even/odd parity within a polygon. Separate polygons use OR,
// including when computing the portion left after subtracting another union.
type Strip = (left: number, right: number, low: Edge, high: Edge) => void;
function yAt({ a, b }: Edge, x: number) {
  return a.y + (b.y - a.y) * ((x - a.x) / (b.x - a.x));
}

export function unionArea(polygons: Polygon[], subtract: Polygon[] = [], strip?: Strip) {
  const edges: Edge[] = [];
  const cuts = new Set<number>();
  const all = [...polygons, ...subtract];
  let total = 0;
  for (const [id, p] of all.entries()) {
    for (const ring of [p.outer, ...p.holes]) {
      if ((total += ring.length) > MAX_POINTS) return NaN;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!,
          b = ring[(i + 1) % ring.length]!;
        cuts.add(a.x);
        if (a.x === b.x) continue;
        for (const e of edges) {
          if (e.id === id) continue; // Validated rings of one polygon never intersect.
          const c = cross(a, b, e.a),
            d = cross(a, b, e.b);
          if (c * d < 0 && cross(e.a, e.b, a) * cross(e.a, e.b, b) < 0) {
            cuts.add(e.a.x + (e.b.x - e.a.x) * (c / (c - d)));
            if (cuts.size > 2048) return NaN;
          }
        }
        edges.push({ a, b, id });
      }
    }
  }
  const xs = [...cuts].sort((a, b) => a - b);
  const inside = new Uint8Array(all.length);
  let area = 0;
  for (let i = 1; i < xs.length; i++) {
    const l = xs[i - 1]!,
      r = xs[i]!,
      x = (l + r) / 2;
    if (r - l < EPS) continue;
    const crossing = edges
      .filter(({ a, b }) => a.x < x !== b.x < x)
      .map((e) => ({ e, y: yAt(e, x) }))
      .sort((a, b) => a.y - b.y);
    let include = 0,
      exclude = 0,
      bottom: Edge | undefined;
    for (const { e, y } of crossing) {
      inside[e.id] = inside[e.id]! ^ 1;
      const delta = inside[e.id] ? 1 : -1;
      if (e.id < polygons.length) include += delta;
      else exclude += delta;
      if (include > 0 && !exclude) bottom ??= e;
      else if (bottom) {
        area += (r - l) * (y - yAt(bottom, x));
        strip?.(l, r, bottom, e);
        bottom = undefined;
      }
    }
  }
  return area;
}

export function polygonTriangles(polygon: Polygon): [Point, Point, Point][] {
  // Furniture and narrow facade trim can be smaller than a legal occupancy
  // polygon. Their mesh still needs a closed cap.
  if (polygon.holes.length ? !validPolygon(polygon) : !validRing(polygon.outer, EPS)) return [];
  const result: [Point, Point, Point][] = [];
  const area = unionArea([polygon], [], (x1, x2, low, high) => {
    const a = { x: x1, y: yAt(low, x1) },
      b = { x: x2, y: yAt(low, x2) },
      c = { x: x2, y: yAt(high, x2) },
      d = { x: x1, y: yAt(high, x1) };
    if (cross(a, b, c) > EPS) result.push([a, b, c]);
    if (cross(a, c, d) > EPS) result.push([a, c, d]);
  });
  return Math.abs(area - polygonArea(polygon)) < AREA_EPSILON ? result : [];
}

// Only the GeoJSON boundary accepts closed rings. Never connect distinct
// components or discard a hole to recover an invalid outline.
export function openRing(ring: Point[]) {
  return ring.length > 1 && distance(ring[0]!, ring[ring.length - 1]!) < EPS ? ring.slice(0, -1) : ring;
}

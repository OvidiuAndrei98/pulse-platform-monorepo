import type { Map as MapLibre } from 'maplibre-gl';
import {
  containsPoint,
  distance,
  localPoint,
  openRing,
  validPolygon,
  polygonArea,
  unionArea,
  type Anchor,
  type Polygon,
} from '@packages/app-core/maps/venueGeometry';
import type { Point } from '@packages/app-core/maps/venues';
import type { Candidate } from '@packages/app-core/venues/editorMap';

function perimeterDistance(shape: Polygon, p: Point) {
  let best = Infinity;
  for (const ring of [shape.outer, ...shape.holes])
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      const t = Math.max(
        0,
        Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (distance(a, b) ** 2 || 1)),
      );
      best = Math.min(best, distance(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
    });
  return best;
}
function tileEdge(ring: number[][], z: number) {
  const n = 2 ** z,
    eps = 0.51 / 4096;
  const xyz = ring.map(([lng, lat]) => [
    ((lng! + 180) * n) / 360,
    ((1 - Math.asinh(Math.tan((lat! * Math.PI) / 180)) / Math.PI) * n) / 2,
  ]);
  return xyz.some(
    (p, i) =>
      i > 0 &&
      p.some(
        (a, j) =>
          Math.abs(a - xyz[i - 1]![j]!) < eps &&
          [0, 8, 64, 128, 256].some((v) => Math.abs(Math.abs(a - Math.round(a)) - v / 4096) < eps),
      ),
  );
}
// Tile feature ids only establish a possible fragment relationship. Keep a
// separate shape fingerprint for deterministic deduplication across tiles,
// ring order and different venue anchors in the same building.
function fingerprint(shapes: number[][][][]) {
  const ringKey = (ring: number[][]) => {
    const p = ring.map(([x, y]) => Math.round(x! * 1e7) + ',' + Math.round(y! * 1e7));
    if (p[0] === p[p.length - 1]) p.pop();
    if (!p.length) return '';
    const i = p.indexOf(p.reduce((a, b) => (a < b ? a : b)));
    const order = [...p.slice(i), ...p.slice(0, i)];
    const forward = order.join(';'),
      reverse = [order[0], ...order.slice(1).reverse()].join(';');
    return forward < reverse ? forward : reverse;
  };
  const key = shapes
    .map(([outer, ...holes]) => [ringKey(outer ?? []), ...holes.map(ringKey).sort()].join('/'))
    .sort()
    .join('|');
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return { key, id: 'shape-' + (hash >>> 0).toString(36) + '-' + key.length };
}

function simplify(p: Polygon) {
  const reduce = (ring: Point[]) => {
    const result = ring.slice();
    while (result.length > 256 && result.length <= 1024) {
      let best = 0.02,
        index = -1;
      result.forEach((v, i) => {
        const a = result[(i + result.length - 1) % result.length]!,
          b = result[(i + 1) % result.length]!;
        if (distance(a, b) <= Math.max(distance(a, v), distance(v, b))) return;
        const deviation = Math.abs((b.x - a.x) * (v.y - a.y) - (b.y - a.y) * (v.x - a.x)) / distance(a, b);
        if (deviation < best) {
          best = deviation;
          index = i;
        }
      });
      if (index === -1) break;
      result.splice(index, 1);
    }
    return result;
  };
  const result = { outer: reduce(p.outer), holes: p.holes.map(reduce) };
  return validPolygon(result) && Math.abs(polygonArea(result) - polygonArea(p)) <= polygonArea(p) * 0.001
    ? result
    : p;
}
export function buildingCandidates(map: MapLibre, anchor: Anchor, p: Point) {
  const style = map.getStyle();
  const source = style.layers.find((layer) => layer.id === 'building');
  if (!source || !('source' in source) || typeof source.source !== 'string')
    throw Error('Missing building layer');
  if (map.isSourceLoaded && !map.isSourceLoaded(source.source)) throw Error('Building source not ready');
  const candidates = new Map<string, Candidate>(),
    ids = new Map<string, Candidate>();
  for (const feature of map.querySourceFeatures(source.source, {
    sourceLayer: source['source-layer'] ?? 'building',
  })) {
    const g = feature.geometry;
    if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') continue;
    const shapes: number[][][][] = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    if (!shapes.length) continue;
    const originals = shapes.map((coords) => {
      const [outer, ...holes] = coords.map((ring) => openRing(ring.map((ll) => localPoint(anchor, ll))));
      return { outer: outer ?? [], holes };
    });
    const distances = originals.map((shape) => perimeterDistance(shape, p));
    const closest = Math.min(...distances);
    const component = originals.findIndex((shape) => containsPoint(shape, p));
    const inside = component >= 0 && closest > 0.15;
    if (!inside && closest > 65) continue;
    const { key, id } = fingerprint(shapes);
    if (candidates.has(key)) continue;
    const polygons = originals.map(simplify);
    const simplified = polygons.some(
      (shape, i) =>
        shape.outer.length !== originals[i]!.outer.length ||
        shape.holes.some((ring, j) => ring.length !== originals[i]!.holes[j]!.length),
    );
    const properties = feature.properties ?? {};
    const height = Number(properties.render_height),
      base = Number(properties.render_min_height) || 0;
    const tileId = feature.id == null ? undefined : String(feature.id);
    const zoom = Math.floor((feature as { tile?: { z: number } }).tile?.z ?? 14);
    const item: Candidate = {
      id,
      polygons,
      component: component >= 0 ? component : distances.indexOf(closest),
      simplified,
      height: Number.isFinite(height) && height > base && height !== 3 ? height : undefined,
      base: base >= 0 && base <= 100 ? base : 0,
      part: !!properties['building:part'] || base > 0,
      distance: inside ? 0 : closest,
      inside,
      incomplete:
        !polygons.every(validPolygon) ||
        !Number.isFinite(unionArea(polygons)) ||
        shapes.some((rings) => rings.some((ring) => tileEdge(ring, zoom))),
      address: typeof properties['addr:street'] === 'string' ? properties['addr:street'] : undefined,
    };
    // Different fragments bearing the same tile-local id are not proof of a union.
    if (tileId) {
      const previous = ids.get(tileId);
      if (previous) {
        item.incomplete = true;
        previous.incomplete = true;
      }
      ids.set(tileId, item);
    }
    candidates.set(key, item);
  }
  return [...candidates.values()]
    .sort(
      (a, b) =>
        a.distance - b.distance || Number(b.inside) - Number(a.inside) || Number(a.part) - Number(b.part),
    )
    .slice(0, 8);
}

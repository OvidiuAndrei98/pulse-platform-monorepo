import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { Map as MapLibre } from 'maplibre-gl';
import {
  containsPoint,
  geographicPoint,
  distance,
  localPoint,
  openRing,
  validPolygon,
  polygonArea,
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
export function buildingCandidates(
  map: MapLibre,
  anchor: Anchor,
  p: Point,
  native?: ReturnType<MapLibre['querySourceFeatures']>,
) {
  const style = map.getStyle();
  const source = style.layers.find((layer) => layer.id === 'building');
  if (!source || !('source' in source) || typeof source.source !== 'string')
    throw Error('Missing building layer');
  if (map.isSourceLoaded && !map.isSourceLoaded(source.source)) throw Error('Building source not ready');
  const candidates = new Map<string, Candidate>(),
    ids = new Map<string, Candidate>();
  for (const feature of native ??
    map.querySourceFeatures(source.source, {
      sourceLayer: source['source-layer'] ?? 'building',
    })) {
    const g = feature.geometry;
    if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') continue;
    const shapes: number[][][][] = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    if (!shapes.length) continue;
    const group = shapes.length <= 32 && shapes.length > 1 ? fingerprint(shapes).id : undefined;
    const properties = feature.properties ?? {};
    const height = Number(properties.render_height),
      base = Number(properties.render_min_height) || 0;
    const zoom = Math.floor((feature as { tile?: { z: number } }).tile?.z ?? 14);
    for (const [component, coords] of shapes.entries()) {
      const [outer, ...holes] = coords.map((ring) => openRing(ring.map((ll) => localPoint(anchor, ll))));
      if (
        !outer?.length ||
        outer.every((v) => v.x < p.x - 65) ||
        outer.every((v) => v.x > p.x + 65) ||
        outer.every((v) => v.y < p.y - 65) ||
        outer.every((v) => v.y > p.y + 65)
      )
        continue;
      const shape = { outer, holes },
        closest = perimeterDistance(shape, p),
        inside = containsPoint(shape, p) && closest > 0.15;
      if (!inside && closest > 65) continue;
      const { key, id } = fingerprint([coords]);
      if (candidates.has(key)) continue;
      const polygon = simplify(shape);
      const item: Candidate = {
        id,
        group,
        component,
        polygons: [polygon],
        simplified:
          polygon.outer.length !== outer.length ||
          polygon.holes.some((r, i) => r.length !== holes[i]!.length),
        height: Number.isFinite(height) && height > base && height !== 3 ? height : undefined,
        base: base >= 0 && base <= 100 ? base : 0,
        part: !!properties['building:part'] || base > 0,
        distance: inside ? 0 : closest,
        inside,
        incomplete: !validPolygon(polygon) || coords.some((r) => tileEdge(r, zoom)),
        address: typeof properties['addr:street'] === 'string' ? properties['addr:street'] : undefined,
      };
      if (feature.id != null && shapes.length === 1) {
        const tileId = String(feature.id),
          prev = ids.get(tileId);
        if (prev && prev.inside && inside) {
          prev.incomplete = true;
          item.incomplete = true;
        }
        ids.set(tileId, item);
      }
      candidates.set(key, item);
    }
  }
  return [...candidates.values()]
    .sort(
      (a, b) =>
        a.distance - b.distance ||
        Number(b.inside) - Number(a.inside) ||
        Number(a.part) - Number(b.part) ||
        Number(a.incomplete) - Number(b.incomplete) ||
        a.id!.localeCompare(b.id!),
    )
    .slice(0, 8);
}

type TileIndex = { tiles: string[]; maxzoom: number; scheme?: string };
const cache = new Map<string, ArrayBuffer>();
// Use the configured TileJSON, independently of overscaled display tiles.
// A partial tile is never joined to a neighbour using its local numeric id.
export async function nativeCandidates(map: MapLibre, anchor: Anchor, p: Point, signal: AbortSignal) {
  const style = map.getStyle(),
    layer = style.layers.find((l) => l.id === 'building');
  if (!layer || !('source' in layer) || typeof layer.source !== 'string') return [];
  const source = style.sources[layer.source];
  if (source?.type !== 'vector' || !source.url) return [];
  const response = await fetch(source.url, { signal });
  if (!response.ok) throw Error('Tile index unavailable');
  const index: TileIndex = await response.json();
  const z = index.maxzoom,
    n = 2 ** z,
    template = index.tiles[0];
  if (
    !Number.isInteger(z) ||
    z < 0 ||
    z > 22 ||
    !template ||
    new URL(template).origin !== new URL(source.url).origin
  )
    return [];
  const [lon, lat] = geographicPoint(anchor, p);
  const x = Math.floor(((lon + 180) / 360) * n),
    y = Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * n) / 2);
  const url = template
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(index.scheme === 'tms' ? n - y - 1 : y));
  let bytes = cache.get(url);
  if (!bytes) {
    const tile = await fetch(url, { signal });
    if (!tile.ok) throw Error('Building tile unavailable');
    bytes = await tile.arrayBuffer();
    if (bytes.byteLength > 8 * 1024 * 1024) throw Error('Oversized tile');
    if (cache.size >= 6) cache.delete(cache.keys().next().value!);
    cache.set(url, bytes);
  }
  const buildings = new VectorTile(new PbfReader(bytes)).layers[layer['source-layer'] ?? 'building'];
  if (!buildings) return [];
  const features = [];
  for (let i = 0; i < buildings.length; i++) {
    const feature = buildings.feature(i);
    if (feature.type === 3) features.push({ ...feature.toGeoJSON(x, y, z), tile: { z } });
  }
  return buildingCandidates(
    map,
    anchor,
    p,
    features as unknown as ReturnType<MapLibre['querySourceFeatures']>,
  );
}

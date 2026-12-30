import type { components } from '@packages/api-client/schema';
import { isEventLive, type TimedEvent } from '../events/live';
type Schema = components['schemas'];
export type Design = Schema['VenueRenderSpec'];
export type Point = Schema['VenuePoint'];
export type VenueEvent = TimedEvent & {
  id: string;
  venueId?: string;
  venueDesign?: Design;
  locationDisputed?: boolean;
  latitude?: number | null;
  longitude?: number | null;
};
export const presets = [
  ['Luxury', '#49374f', '#302435', '#ffc777'],
  ['Underground', '#252031', '#1c1720', '#ff0050'],
  ['Industrial', '#595962', '#292a31', '#ff9938'],
  ['Classic', '#866858', '#4e3630', '#ffd988'],
  ['Rooftop', '#50456c', '#211a35', '#b990ff'],
  ['Beach club', '#a07954', '#77533b', '#48e7ce'],
] as const;
export function defaultDesign(): Design {
  return {
    schemaVersion: 1,
    placement: 'whole',
    levels: 2,
    level: 0,
    height: 3.6,
    footprint: [
      { x: -14, y: -9 },
      { x: 14, y: -9 },
      { x: 14, y: 9 },
      { x: -14, y: 9 },
    ],
    confirmed: false,
    side: 0,
    width: 3,
    fraction: 0.5,
    style: 'Underground',
    facade: '#252031',
    roof: '#1c1720',
    light: '#ff0050',
    material: 'matte',
    windows: true,
    lights: true,
    intensity: 0.8,
    sign: '',
    signSize: 1.5,
    signSide: 0,
    decor: ['canopy', 'plants'],
  };
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const mix = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const area = (p: Point[]) =>
  p.reduce((sum, a, i) => sum + a.x * p[(i + 1) % p.length]!.y - a.y * p[(i + 1) % p.length]!.x, 0);
export function validFootprint(p: Point[]) {
  if (
    !Array.isArray(p) ||
    p.length < 3 ||
    p.length > 32 ||
    p.some((a) => !a || !Number.isFinite(a.x) || !Number.isFinite(a.y) || Math.hypot(a.x, a.y) > 150)
  )
    return false;
  if (Math.abs(area(p)) < 32 || Math.abs(area(p)) > 30000) return false;
  return p.every((a, i) => {
    const b = p[(i + 1) % p.length]!;
    if (distance(a, b) < 1) return false;
    return !p.some((u, j) => {
      if (j <= i + 1 || (!i && j === p.length - 1)) return false;
      const v = p[(j + 1) % p.length]!;
      return (
        cross(a, b, u) * cross(a, b, v) <= 0 &&
        cross(u, v, a) * cross(u, v, b) <= 0 &&
        Math.max(Math.min(a.x, b.x), Math.min(u.x, v.x)) <=
          Math.min(Math.max(a.x, b.x), Math.max(u.x, v.x)) &&
        Math.max(Math.min(a.y, b.y), Math.min(u.y, v.y)) <= Math.min(Math.max(a.y, b.y), Math.max(u.y, v.y))
      );
    });
  });
}

export function fitEntrance(p: Point[], side: number, t: number, width: number) {
  const a = p[side],
    b = p[(side + 1) % p.length];
  if (!a || !b || !Number.isFinite(width) || width < 1 || width > 12 || !Number.isFinite(t)) return;
  const length = distance(a, b),
    margin = (width / 2 + 0.5) / length;
  if (margin > 0.5) return;
  const fraction = Math.min(1 - margin, Math.max(margin, t)),
    point = mix(a, b, fraction);
  const sign = Math.sign(area(p));
  return {
    side,
    fraction,
    point,
    normal: { x: ((b.y - a.y) * sign) / length, y: ((a.x - b.x) * sign) / length },
  };
}
export function projectDoor(p: Point[], target: Point, width: number) {
  let best: ReturnType<typeof fitEntrance>,
    min = Infinity;
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length]!;
    const t = ((target.x - a.x) * (b.x - a.x) + (target.y - a.y) * (b.y - a.y)) / distance(a, b) ** 2;
    const candidate = fitEntrance(p, i, t, width);
    if (candidate && distance(candidate.point, target) < min) {
      best = candidate;
      min = distance(candidate.point, target);
    }
  });
  return best;
}
export function validDesign(d?: Design): d is Design {
  return (
    !!d &&
    d.schemaVersion === 1 &&
    validFootprint(d.footprint) &&
    Number.isInteger(d.levels) &&
    d.levels >= 1 &&
    d.levels <= 60 &&
    d.height >= 2.5 &&
    d.height <= 8 &&
    d.level >= 0 &&
    d.level < d.levels &&
    d.intensity >= 0 &&
    d.intensity <= 1 &&
    [d.facade, d.roof, d.light].every((c) => /^#[a-f0-9]{6}$/i.test(c)) &&
    Array.isArray(d.decor) &&
    d.decor.length <= 10 &&
    ['whole', 'upper', 'top', 'roof', 'ground', 'outdoor'].includes(d.placement) &&
    Number.isInteger(d.level) &&
    Number.isFinite(d.signSize) &&
    d.signSize >= 0.5 &&
    d.signSize <= 4 &&
    typeof d.sign === 'string' &&
    d.sign.length <= 64 &&
    d.fraction >= 0 &&
    d.fraction <= 1 &&
    !!d.footprint[d.signSide] &&
    !!fitEntrance(d.footprint, d.side, d.fraction, d.width)
  );
}
export function buildingMix(zoom: number) {
  const t = Math.max(0, Math.min(1, (zoom - 16.5) / 1.3));
  return t * t * (3 - 2 * t);
}
export type Volume = { part: string; points: Point[]; base: number; top: number; color: string };
export function volumes(d: Design, live: boolean, detail = true) {
  const p = d.footprint,
    items: Volume[] = [];
  const add = (part: string, points: Point[], base: number, top: number, color: string) =>
    items.push({ part, points, base, top, color });
  const level =
    d.placement === 'upper'
      ? d.level
      : d.placement === 'top'
        ? d.levels - 1
        : d.placement === 'roof'
          ? d.levels
          : 0;
  const bottom = level * d.height,
    out = d.placement === 'outdoor' || d.placement === 'roof';
  const top = out ? bottom + 0.35 : d.placement === 'whole' ? d.levels * d.height : bottom + d.height;
  const lit = live && d.lights && d.intensity > 0;
  const accent = lit
    ? '#' +
      [1, 3, 5]
        .map((i) =>
          Math.round(parseInt(d.light.slice(i, i + 2), 16) * (0.5 + 0.5 * d.intensity))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    : '#585564';
  if (bottom) add('support', p, 0, bottom, '#292933');
  add('facade', p, bottom, top, d.facade);
  if (!out && top < d.height * d.levels) add('upper', p, top, d.height * d.levels, '#343441');
  const cap = Math.max(top, out ? 0 : d.levels * d.height);
  add('roof', p, cap, cap + 0.12, d.roof);
  const edge = (
    side: number,
    t: number,
    width: number,
    depth: number,
    base: number,
    end: number,
    color: string,
    part: string,
  ) => {
    const a = p[side]!,
      b = p[(side + 1) % p.length]!,
      l = distance(a, b);
    const v = Math.min(width / l / 2, t, 1 - t),
      u = mix(a, b, t - v),
      w = mix(a, b, t + v);
    const extrude = (pt: Point) => ({
      x: pt.x + ((b.y - a.y) / l) * Math.sign(area(p)) * depth,
      y: pt.y - ((b.x - a.x) / l) * Math.sign(area(p)) * depth,
    });
    add(part, [u, w, extrude(w), extrude(u)], base, end, color);
  };
  p.forEach((a, i) => {
    const l = distance(a, p[(i + 1) % p.length]!);
    edge(i, 0.5, l, 0.12, top - 0.24, top + (out ? 0.75 : 0), accent, 'trim');
    if (detail && d.windows && !out && i !== d.side)
      for (let k = 1, n = Math.min(6, Math.floor(l / 3)); k <= n; k++)
        edge(i, k / (n + 1), 1.35, 0.08, bottom + 1, bottom + 2.25, lit ? '#e7c495' : '#141321', 'window');
  });
  edge(d.side, d.fraction, d.width, 0.38, 0, 2.4, accent, 'door');
  if (detail) {
    if (d.sign)
      edge(
        d.signSide,
        0.5,
        Math.min(10, d.sign.length * d.signSize * 0.5),
        0.32,
        top + 0.15,
        top + 0.15 + d.signSize,
        accent,
        'sign',
      );
    if (d.decor.includes('canopy')) edge(d.side, d.fraction, d.width + 0.8, 1.8, 2.4, 2.65, d.roof, 'canopy');
    if (d.decor.includes('steps')) edge(d.side, d.fraction, d.width + 0.4, 1.2, 0, 0.2, '#78747f', 'steps');
    if (d.decor.includes('plants'))
      for (const t of [0.12, 0.88]) edge(d.side, t, 0.8, 0.8, 0, 1.4, '#22735b', 'plant');
    const center = p.reduce((c, a) => ({ x: c.x + a.x / p.length, y: c.y + a.y / p.length }), { x: 0, y: 0 });
    for (const [i, name] of ['bar', 'tables', 'pool', 'dj'].entries())
      if (d.decor.includes(name)) {
        const x = center.x + (i % 2 ? 2 : -2),
          y = center.y + (i < 2 ? 2 : -2);
        const corners = [
          { x: x - 1, y: y - 1 },
          { x: x + 1, y: y - 1 },
          { x: x + 1, y: y + 1 },
          { x: x - 1, y: y + 1 },
        ];
        if (
          corners.every((v) =>
            p.every((a, j) => cross(a, p[(j + 1) % p.length]!, v) * Math.sign(area(p)) > 0),
          )
        )
          add(
            name,
            corners,
            cap + 0.12,
            cap + (name === 'pool' ? 0.22 : 1.3),
            name === 'pool' ? '#1787a9' : accent,
          );
      }
  }
  return items;
}

export function compileVenues(
  events: readonly VenueEvent[],
  now: number,
  center?: { latitude: number; longitude: number },
) {
  const groups = new Map<string, VenueEvent[]>(),
    features: {
      type: 'Feature';
      id: string;
      properties: { base: number; top: number; color: string; venue: string; part: string };
      geometry: { type: 'Polygon'; coordinates: number[][][] };
    }[] = [];
  for (const e of events) {
    if (
      !e.venueId ||
      !e.venueDesign?.confirmed ||
      e.locationDisputed ||
      (e.status && e.status !== 'published') ||
      e.latitude == null ||
      e.longitude == null ||
      !Number.isFinite(e.latitude) ||
      !Number.isFinite(e.longitude) ||
      Math.abs(e.latitude) > 85 ||
      Math.abs(e.longitude) > 180 ||
      !(Date.parse(e.endTime ?? '') > now)
    )
      continue;
    const group = groups.get(e.venueId) ?? [];
    group.push(e);
    groups.set(e.venueId, group);
  }
  const dist = (e: VenueEvent) =>
    center ? Math.hypot(e.latitude! - center.latitude, e.longitude! - center.longitude) : 0;
  const ids = new Set<string>();
  for (const [id, rows] of [...groups.entries()].sort((a, b) => dist(a[1][0]!) - dist(b[1][0]!))) {
    const e = rows[0]!,
      d = e.venueDesign;
    if (!validDesign(d)) continue;
    const lat = e.latitude!,
      lng = e.longitude!,
      scale = 111320 * Math.cos((lat * Math.PI) / 180);
    const parts = volumes(
      d,
      rows.some((v) => isEventLive(v, now)),
      ids.size < 8,
    );
    ids.add(id);
    parts.forEach(({ points, part, ...props }, index) => {
      const coords = [...points, points[0]!].map((pt) => [lng + pt.x / scale, lat + pt.y / 111320]);
      features.push({
        type: 'Feature',
        id: id + '-' + index,
        geometry: { type: 'Polygon', coordinates: [coords] },
        properties: { ...props, part, venue: id },
      });
    });
    if (ids.size >= 24) break;
  }
  return { ids, data: { type: 'FeatureCollection' as const, features } };
}

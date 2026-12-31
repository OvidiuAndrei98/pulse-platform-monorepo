import type { components } from '@packages/api-client/schema';
import { isEventLive, type TimedEvent } from '../events/live';
import {compileScene,schemes} from './venueScene';
import {fitEntrance, geographicPoint,geometryError,localPoint} from './venueGeometry';
type Schema = components['schemas'];
export type Design = Schema['VenueRenderSpec'];
export type Point = Schema['VenuePoint'];
export type VenueEvent = TimedEvent & {
  id: string;
  venueId?: string;
  venueDesign?: Design;
  bannerUrl?: string | null;
  association?: { status: string };
  locationDisputed?: boolean;
  latitude?: number | null;
  longitude?: number | null;
};
export const presets = schemes.map(s=>[s.style,s.facade,s.roof,s.light] as const);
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

export {fitEntrance,projectDoor} from './venueGeometry';
export function validDesign(d?: Design): d is Design {
  if(d && d.schemaVersion>=2)return !geometryError(d);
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
export type Volume = { part:string; objectId?:string; spaceId?:string; points:Point[]; holes?:Point[][]; base:number; top:number; color:string };
export function volumes(d: Design, live: boolean, detail = true) {
  return compileScene(d,live,detail).volumes;
}

export type VenueModel = {
  id: string;
  design: Design;
  live: boolean;
  latitude: number;
  longitude: number;
  detail: boolean;
  sharedHost: boolean;
  hostKey?: string;
  logo?: string;
};

// Host names come from independent venues. Compare the actual footprint
// in geographic coordinates before coalescing any neutral support or hit.
function sharedHostKey(d: Design) {
  const { host, anchor } = d;
  if (!host?.id || !anchor) return;
  const ringKey = (ring: Point[]) => {
    const coordinates = ring.map(p => geographicPoint(anchor, p).map(c => c.toFixed(7)).join(','));
    const start = coordinates.indexOf([...coordinates].sort()[0]!);
    const rotated = coordinates.slice(start).concat(coordinates.slice(0, start));
    const reversed = [rotated[0], ...rotated.slice(1).reverse()];
    return [rotated.join('/'), reversed.join('/')].sort()[0]!;
  };
  const parts = host.polygons.map(p => [ringKey(p.outer), ...p.holes.map(ringKey).sort()].join('|')).sort();
  return JSON.stringify([host.id, host.revision, host.base, host.levelHeights, parts]);
}

export function confirmedVenueId(event: VenueEvent) {
  if (event.locationDisputed || (event.association && event.association.status !== 'confirmed')) return;
  return event.venueId || undefined;
}

export function compileVenues(
  events: readonly VenueEvent[],
  now: number,
  center?: { latitude: number; longitude: number },
  selectedEventId?: string | null,
  buildVolumes = true,
) {
  const groups = new Map<string, VenueEvent[]>();
  const features: {
    type: 'Feature';
    id: string;
    properties: { base: number; top: number; color: string; venue: string; part: string };
    geometry: { type: 'Polygon'; coordinates: number[][][] };
  }[] = [];
  let selectedVenue: string | undefined;
  for (const e of events) {
    const id = confirmedVenueId(e);
    if (!id || (e.status && e.status !== 'published') ||
        e.latitude == null || e.longitude == null ||
        !(Math.abs(e.latitude) <= 85 && Math.abs(e.longitude) <= 180) ||
        !(Date.parse(e.endTime ?? '') > now)) continue;
    if (e.id === selectedEventId) selectedVenue = id;
    const group = groups.get(id) ?? [];
    group.push(e);
    groups.set(id, group);
  }
  const score = ([id, rows]: [string, VenueEvent[]]) => {
    if (id === selectedVenue) return -1;
    if (!center) return 0;
    const {x,y} = localPoint(center,[rows[0]!.longitude!,rows[0]!.latitude!]);
    return Math.hypot(x,y);
  };
  const ids = new Set<string>(), hosts = new Set<string>(), models: VenueModel[] = [];
  for (const [id, rows] of [...groups.entries()].sort((a,b)=>score(a)-score(b))) {
    // A group can carry one copy of the published design for all of its editions.
    const e = rows.filter(row=>row.venueDesign).sort((a,b)=>
      (b.venueDesign!.geometryRevision??0)-(a.venueDesign!.geometryRevision??0))[0];
    const d = e?.venueDesign;
    if (!e || !d?.confirmed || (d.schemaVersion>=2 ? geometryError(d,true,d.schemaVersion===2) : !validDesign(d))) continue;
    const latitude=e.latitude!,longitude=e.longitude!;
    if (d.schemaVersion>=2 && (!d.anchor || Math.abs(d.anchor.latitude-latitude)>1e-7 ||
        Math.abs(d.anchor.longitude-longitude)>1e-7)) continue;
    const live=rows.some(row=>isEventLive(row,now));
    const key=sharedHostKey(d);
    const sharedHost = !!key && hosts.has(key);
    if (key) hosts.add(key);
    const detail = ids.size<8;
    const parts = buildVolumes ? volumes(d,live,detail) : [];
    if(buildVolumes && !parts.length) continue;
    ids.add(id);
    const logo = rows.find(row=>row.id === d.appearance?.logoEventId)?.bannerUrl ?? undefined;
    models.push({id,design:d,live,latitude,longitude,detail,sharedHost,hostKey:key,logo});
    const anchor=d.anchor??{longitude,latitude};
    const toGeoJSON=(ring:Point[])=>[...ring,ring[0]!].map(pt=>geographicPoint(anchor,pt));
    parts.forEach(({points,holes,part,...props},index)=>{
      if(sharedHost && (part==='host'||part==='roof'))return;
      features.push({
        type:'Feature', id:id+'-'+index,
        properties:{...props,part,venue:id},
        geometry:{type:'Polygon',coordinates:[points,...(holes??[])].map(toGeoJSON)},
      });
    });
    if(ids.size>=24) break;
  }
  return { ids, models, data: {type:'FeatureCollection' as const,features} };
}

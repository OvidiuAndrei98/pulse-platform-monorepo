import { isEventLive, isEventPublic, type TimedEvent } from '../events/live';
import { IOS_EVENT_PIN_OFFSET_Y, MAP_MARKER_HIT_SIZE } from './eventPin';
import { mapLeaf, prepareMapHierarchy, type GeoNode } from './discoveryHierarchy';
import { validCoordinate, type MapCoordinateEvent, type Coordinate, type Point } from './geometry';
import { createMapDisplaySlots } from './displaySlots';
import { confirmedVenueId } from './venues';

export { createMarkerMotion, type MarkerMotionFrame } from './markerMotion';
export { createMapDisplaySlots } from './displaySlots';
export type MapScreenRect = { left: number; top: number; right: number; bottom: number };

export type DiscoveryEvent = MapCoordinateEvent &
  TimedEvent & import('./venues').VenueEvent & { googlePlaceId?: string; locationName?: string };
export type MapSite<T extends DiscoveryEvent> = Coordinate & {
  key: string;
  events: T[];
  localEvents: T[];
  canonical: Coordinate;
  displaySlot: number | null;
};
export type DiscoveryMarker<T extends DiscoveryEvent> = Coordinate & {
  key: string;
  ancestorKeys: readonly string[];
  sites: MapSite<T>[];
  events: T[];
  liveCount: number;
  expansion: number | null;
};

// Use the same tie-breaker in every locale, including for case-sensitive Place IDs.
function compareKey(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function mapPointKey(point: Pick<MapCoordinateEvent, 'latitude' | 'longitude'>) {
  return 'point:' + point.latitude + ',' + point.longitude;
}

// Two clubs and a standalone edition can share a pin without sharing cards.
function selectionKey(event: DiscoveryEvent) {
  const venue = confirmedVenueId(event);
  return venue ? 'venue:' + venue : mapPointKey(event);
}

export function mapCatalogue<T extends DiscoveryEvent>(events: readonly T[]) {
  const unique = new Map<string, T>();
  for (const event of events) {
    if (event.id && !event.locationDisputed && isEventPublic(event) && validCoordinate(event as Coordinate) && !unique.has(event.id)) {
      unique.set(event.id, event);
    }
  }
  return [...unique.values()];
}

export function mapSites<T extends DiscoveryEvent>(
  events: readonly T[],
  slots = createMapDisplaySlots(),
) {
  const anchors = new Map<string, T[]>();
  for (const event of mapCatalogue(events).sort((a, b) => compareKey(a.id, b.id))) {
    const key = mapPointKey(event);
    const group = anchors.get(key);
    if (group) group.push(event);
    else anchors.set(key, [event]);
  }
  slots.update(anchors);
  const sites: MapSite<T>[] = [];
  for (const [key, localEvents] of anchors) {
    const manual = localEvents.filter(event => !confirmedVenueId(event));
    const venues = new Map<string,T[]>();
    for (const event of localEvents) {
      const venue = confirmedVenueId(event);
      const canonical = { latitude: event.latitude!, longitude: event.longitude! };
      if (venue) {
        let members = venues.get(venue);
        if (!members) {
          members = [];
          venues.set(venue, members);
          sites.push({ ...canonical, canonical, displaySlot:null, key:'venue:'+venue, events:members, localEvents:members });
        }
        members.push(event);
        continue;
      }
      const { slot, coordinate } = slots.get(key, event.id, canonical);
      sites.push({ ...coordinate, canonical, displaySlot: slot, key: 'event:' + event.id, events: [event], localEvents: manual });
    }
  }
  prepareMapHierarchy(sites);
  return sites;
}

/** Region queries retain the original catalogue points and their precomputed lineage. */
export function indexMapSites<T extends DiscoveryEvent>(sites: MapSite<T>[]) {
  const sorted = sites
    .map((site, order) => ({ site, order }))
    .sort((a, b) => a.site.latitude - b.site.latitude);
  const boundary = (latitude: number, inclusive: boolean) => {
    let lo = 0,
      hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1,
        value = sorted[mid]!.site.latitude;
      if (value < latitude || (inclusive && value === latitude)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return (bounds?: readonly [number, number, number, number]) => {
    if (!bounds || !bounds.every(Number.isFinite)) return sites;
    const [west, south, east, north] = bounds;
    const wrap = (degrees: number) => ((degrees % 360) + 360) % 360;
    const allLongitudes = east - west >= 360;
    const width = wrap(east - west);
    return sorted
      .slice(boundary(south, false), boundary(north, true))
      .filter(({ site }) => allLongitudes || wrap(site.longitude - west) <= width)
      .sort((a, b) => a.order - b.order)
      .map(({ site }) => site);
  };
}

type Rect = { left: number; top: number; right: number; bottom: number };
type Footprint = Rect[];
const BODY_Y = IOS_EVENT_PIN_OFFSET_Y;
const BODY_CORE = MAP_MARKER_HIT_SIZE - 8; // 44 pt hit frame with 4 pt on each edge reserved for nearest-target routing.
const HYSTERESIS = 3;
const MAX_ZOOM = 20;
const rect = (x: number, y: number, width: number, height: number): Rect => ({
  left: x - width / 2,
  right: x + width / 2,
  top: y - height / 2,
  bottom: y + height / 2,
});

function liveBadge(centerY: number, belowBadge: number, characters: number, fontScale: number) {
  const scale = Math.max(1, fontScale);
  const height = Math.max(20, 14 * scale + 6);
  return rect(0, centerY - belowBadge - height / 2, 14 + 6 * characters * scale, height);
}

function footprint(live: boolean, fontScale: number): Footprint {
  const body = rect(0, BODY_Y, BODY_CORE, BODY_CORE);
  return live ? [body, liveBadge(BODY_Y, 16, 4, fontScale)] : [body];
}

function atPoint(shapes: Footprint, p: Point, padding = 0): Footprint {
  return shapes.map((r) => ({
    left: p.x + r.left - padding,
    right: p.x + r.right + padding,
    top: p.y + r.top - padding,
    bottom: p.y + r.bottom + padding,
  }));
}

function contains(a: Rect, b: Rect) {
  return a.left <= b.left && a.right >= b.right && a.top <= b.top && a.bottom >= b.bottom;
}

function sharedArea(a: Footprint, b: Footprint): Footprint {
  if (!a.length || !b.length) return [];
  const result: Footprint = [];
  for (const p of a)
    for (const q of b) {
      const overlap = {
        left: Math.max(p.left, q.left),
        right: Math.min(p.right, q.right),
        top: Math.max(p.top, q.top),
        bottom: Math.min(p.bottom, q.bottom),
      };
      if (
        overlap.left >= overlap.right ||
        overlap.top >= overlap.bottom ||
        result.some((r) => contains(r, overlap))
      )
        continue;
      for (let i = result.length - 1; i >= 0; i--) if (contains(overlap, result[i]!)) result.splice(i, 1);
      result.push(overlap);
    }
  return result;
}

type Frame = {
  joined: Footprint;
  held: Footprint;
  owner?: string;
  liveCount: number;
  visible: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};
type Projected = { point: Point; shapes: Footprint; liveCount: number };
type SiteNode<T extends DiscoveryEvent> = GeoNode<MapSite<T>>;

// Arrays referenced by animation/marker adapters survive camera frames. Catalogue replacement
// constructs new nodes, so arrays can never retain stale event details across a refresh.
const nodeEvents = new WeakMap<object, DiscoveryEvent[]>();
function eventsOf<T extends DiscoveryEvent>(node: SiteNode<T>): T[] {
  if (!node.children) return node.sites[0]!.events;
  let cached = nodeEvents.get(node);
  if (!cached) {
    cached = node.sites.flatMap((site) => site.events);
    nodeEvents.set(node, cached);
  }
  return cached as T[];
}

function expansionZoom<T extends DiscoveryEvent>(
  node: SiteNode<T>,
  frame: Frame,
  samples: Map<MapSite<T>, Projected>,
  zoom: number,
) {
  if (!node.children || zoom >= MAX_ZOOM) return null;
  const span = Math.max(frame.maxX - frame.minX, frame.maxY - frame.minY);
  if (!span) return null;
  const scale = 2 ** (MAX_ZOOM - zoom);
  // At maximum zoom even unequal LIVE/body footprints must have parted before a tap
  // is allowed to fly. The renderer reprojects the actual candidate in camera perspective.
  let intersection: Footprint | undefined;
  for (const site of node.sites) {
    const { point, shapes } = samples.get(site)!;
    const boxes = atPoint(
      shapes,
      { x: (point.x - frame.minX) * scale, y: (point.y - frame.minY) * scale },
      HYSTERESIS / 2,
    );
    intersection = intersection ? sharedArea(intersection, boxes) : boxes;
    if (!intersection.length) break;
  }
  if (intersection?.length) return null;
  return Math.min(MAX_ZOOM, zoom + Math.max(0.5, Math.log2((BODY_CORE + HYSTERESIS) / span) + 0.25));
}

export function layoutMarkers<T extends DiscoveryEvent>(
  sites: readonly MapSite<T>[],
  project: (site: MapSite<T>) => Point | undefined,
  zoom: number,
  previous: ReadonlyMap<string, string>,
  isLive: (event: T) => boolean,
  fontScale = 1,
) {
  const markers: DiscoveryMarker<T>[] = [];
  const membership = new Map<string, string>();
  if (sites.some((site) => !mapLeaf(site))) prepareMapHierarchy(sites);
  const samples = new Map<MapSite<T>, Projected>();
  const visited = new Set<SiteNode<T>>(),
    roots = new Set<SiteNode<T>>();
  const pin = footprint(false, fontScale),
    livePin = footprint(true, fontScale);
  for (const site of sites) {
    const point = project(site);
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const liveCount = site.events.reduce((sum, e) => sum + Number(isLive(e)), 0);
    const shapes = liveCount ? livePin : pin;
    samples.set(site, { point, shapes, liveCount });
    let node = mapLeaf(site);
    while (node && !visited.has(node)) {
      visited.add(node);
      if (!node.parent) roots.add(node);
      node = node.parent;
    }
  }

  const frames = new Map<SiteNode<T>, Frame>();
  function measure(node: SiteNode<T>): Frame | undefined {
    if (!visited.has(node)) return;
    let frame: Frame;
    if (node.children) {
      const left = measure(node.children[0]),
        right = measure(node.children[1]);
      if (!left || !right) frame = left ?? right!;
      else {
        const owner = left.owner === right.owner ? left.owner : undefined;
        frame = {
          visible: left.visible + right.visible,
          owner,
          liveCount: left.liveCount + right.liveCount,
          joined: sharedArea(left.joined, right.joined),
          held: owner ? sharedArea(left.held, right.held) : [],
          minX: Math.min(left.minX, right.minX),
          maxX: Math.max(left.maxX, right.maxX),
          minY: Math.min(left.minY, right.minY),
          maxY: Math.max(left.maxY, right.maxY),
        };
      }
    } else {
      const site = node.sites[0]!,
        { point, shapes, liveCount } = samples.get(site)!;
      const prior = previous.get(site.key);
      const owner = prior && node.ancestorKeys.includes(prior) ? prior : undefined;
      frame = {
        joined: atPoint(shapes, point),
        held: owner ? atPoint(shapes, point, HYSTERESIS / 2) : [],
        owner,
        liveCount,
        visible: 1,
        minX: point.x,
        maxX: point.x,
        minY: point.y,
        maxY: point.y,
      };
    }
    frames.set(node, frame);
    return frame;
  }
  function display(node: SiteNode<T>) {
    const frame = frames.get(node);
    if (!frame) return;
    // A geographic node is only active if ALL of its points share a genuine collision.
    // An isolated child or a neighbor chain can never drag the rest into a circle.
    if (
      node.children &&
      (frame.visible !== node.sites.length || (!frame.joined.length && !frame.held.length))
    ) {
      display(node.children[0]);
      display(node.children[1]);
      return;
    }
    for (const site of node.sites) membership.set(site.key, node.key);
    markers.push({
      key: node.key,
      latitude: node.latitude,
      longitude: node.longitude,
      sites: node.sites,
      ancestorKeys: node.ancestorKeys,
      events: eventsOf(node),
      liveCount: frame.liveCount,
      expansion: expansionZoom(node, frame, samples, zoom),
    });
  }
  for (const root of roots) {
    measure(root);
    display(root);
  }
  return { markers, membership };
}

/** Run only on an actual tap. Comfortable padding routes to its nearest marker.
 * Where visible targets from different branches overlap, the local chooser gets their events. */
export function mapHitEvents<T extends DiscoveryEvent>(
  markers: readonly DiscoveryMarker<T>[],
  project: (marker: DiscoveryMarker<T>) => Point | undefined,
  point: Point,
  isLive: (event: T) => boolean,
  fontScale = 1,
): T[] {
  const hits: { marker: DiscoveryMarker<T>; core: boolean; distance: number }[] = [];
  for (const marker of markers) {
    const anchor = project(marker);
    if (!anchor) continue;
    const x = point.x - anchor.x,
      y = point.y - anchor.y;
    const within = (r: Rect) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    const cluster = marker.events.length > 1,
      centerY = cluster ? 0 : BODY_Y;
    const live = cluster ? marker.liveCount > 0 : isLive(marker.events[0]!);
    const distance = Math.hypot(x, y - centerY);
    const core = cluster
      ? distance <= MAP_MARKER_HIT_SIZE / 2 ||
        (live && within(liveBadge(0, 24, String(marker.liveCount).length + 5, fontScale)))
      : footprint(live, fontScale).some(within);
    if (core || within(rect(0, centerY, MAP_MARKER_HIT_SIZE, MAP_MARKER_HIT_SIZE)))
      hits.push({ marker, core, distance });
  }
  const real = hits.filter((hit) => hit.core);
  const relevant = real.length
    ? real
    : hits.sort((a, b) => a.distance - b.distance || compareKey(a.marker.key, b.marker.key)).slice(0, 1);
  return relevant.flatMap((hit) => hit.marker.events);
}

export function sameMapMembers(rows: readonly { id: string }[], ids: readonly string[]) {
  if (rows.length !== ids.length) return false;
  const remaining = new Set(ids);
  return remaining.size === ids.length && rows.every((row) => remaining.delete(row.id));
}

function localOrder<T extends DiscoveryEvent>(a: T, b: T, isLive: (event: T) => boolean) {
  return (
    Number(isLive(b)) - Number(isLive(a)) ||
    (Date.parse(a.startTime ?? '') || 0) - (Date.parse(b.startTime ?? '') || 0) ||
    compareKey(a.id, b.id)
  );
}

export function frontMapEvent<T extends DiscoveryEvent>(
  events: readonly T[],
  selectedId: string | null | undefined,
  rememberedId: string | null | undefined,
  isLive: (event: T) => boolean,
): T | undefined {
  if (events.length <= 1) return events[0];
  const preferred =
    events.find((event) => event.id === selectedId) ?? events.find((event) => event.id === rememberedId);
  if (preferred) return preferred;
  let first: T | undefined;
  for (const event of events) if (!first || localOrder(event, first, isLive) < 0) first = event;
  return first;
}

export type LocalMapSelection = { ids: string[]; siteKeys: string[]; filter: string };

export function selectMapGroup<T extends DiscoveryEvent>(
  events: readonly T[],
  ids: readonly string[],
  filter: string,
  now: number,
): LocalMapSelection | null {
  const wanted = new Set(ids);
  const rows = mapCatalogue(events).filter((event) => wanted.has(event.id));
  if (!rows.length || rows.length !== wanted.size) return null;
  rows.sort((a, b) => localOrder(a, b, (event) => isEventLive(event, now)));
  return { ids: rows.map((event) => event.id), siteKeys: [...new Set(rows.map(selectionKey))], filter };
}

export function localMapEvents<T extends DiscoveryEvent>(
  catalogue: T[],
  local: LocalMapSelection | null,
  filter: string,
) {
  if (!local || local.filter !== filter) return catalogue;
  const sites = new Set(local.siteKeys);
  const eligible = new Map(
    mapCatalogue(catalogue).filter((event) => sites.has(selectionKey(event))).map((event) => [event.id, event]),
  );
  const rows: T[] = [];
  for (const id of local.ids) {
    const event = eligible.get(id);
    if (event) {
      rows.push(event);
      eligible.delete(id);
    }
  }
  for (const event of [...eligible.values()].sort((a, b) => compareKey(a.id, b.id))) rows.push(event);
  return rows.length ? rows : catalogue;
}

import {venueLayer} from './venueLayer';
import { confirmedVenueId } from '@packages/app-core/maps/venues';
import { LngLat, MercatorCoordinate, Marker, type Map as LibreMap } from 'maplibre-gl';
import {
  createMarkerMotion,
  createMapDisplaySlots,
  frontMapEvent,
  indexMapSites,
  layoutMarkers,
  mapHitEvents,
  mapSites,
  type DiscoveryEvent,
  type DiscoveryMarker,
  type MapScreenRect,
  type MapSite,
} from '@packages/app-core/maps/discoveryMarkers';
import { observeMapMarkerMotion, updateMapMarker } from './markers';

export function revealMapSelection(
  map: LibreMap,
  host: HTMLElement,
  point: [number, number],
  bottom: number,
  reduced: boolean,
  displayedPoint?: { x: number; y: number },
) {
  const pos = displayedPoint ?? map.project(point),
    top = Math.min(100, host.clientHeight * 0.2),
    floor = Math.max(top, host.clientHeight - bottom - 30);
  const x = Math.min(Math.max(34, pos.x), host.clientWidth - 34),
    y = Math.min(Math.max(top, pos.y), floor);
  if (x !== pos.x || y !== pos.y) map.panBy([pos.x - x, pos.y - y], { duration: reduced ? 0 : 280 });
}

type Row = DiscoveryEvent & { title: string };
type Options<T extends Row> = {
  events: readonly T[];
  selected: string | null;
  scope?: string;
  slotContext?: string;
  reduced: boolean;
  bottom: number;
  obstacles?: readonly MapScreenRect[];
  live: (event: T) => boolean;
  eventLabel: (title: string, live: boolean) => string;
  clusterLabel: (count: number, live: number, venue: boolean) => string;
  select: (id: string) => void;
  group: (ids: string[], frontId?: string) => void;
};

function expandGroup<T extends Row>(
  map: LibreMap,
  host: HTMLElement,
  group: DiscoveryMarker<T>,
  membership: Map<string, string>,
  lives: Set<string>,
  fontScale: number,
  bottomClearance: number,
  obstacles: Options<T>['obstacles'],
  reduced: boolean,
) {
  // Validate the actual target projection with the camera's bearing and pitch before flying.
  const center = new LngLat(group.longitude, group.latitude);
  const anchor = MercatorCoordinate.fromLngLat(center);
  const bottom = Math.min(bottomClearance, host.clientHeight * 0.45),
    top = Math.min(80, host.clientHeight * 0.15);
  const offset = (top - bottom) / 2;
  const padding = map.getPadding();
  const destination = map.unproject([
    (host.clientWidth + (padding.left ?? 0) - (padding.right ?? 0)) / 2,
    (host.clientHeight + (padding.top ?? 0) - (padding.bottom ?? 0)) / 2 + offset,
  ]);
  const origin = MercatorCoordinate.fromLngLat(destination);
  const oneAnchor = group.sites.every(site =>
    site.canonical.latitude === group.sites[0]!.canonical.latitude &&
    site.canonical.longitude === group.sites[0]!.canonical.longitude);
  let zoom = Math.min(20, group.expansion ?? 20);
  while (zoom > map.getZoom() + 0.01) {
    // The flat Mercator map keeps its pitch and bearing. Scale ground deltas around
    // the new anchor, then use the renderer's public perspective projection.
    const scale = 2 ** (zoom - map.getZoom());
    const project = (site: { latitude: number; longitude: number }) => {
      const point = MercatorCoordinate.fromLngLat([site.longitude, site.latitude]);
      const dx = point.x - anchor.x;
      return map.project(
        new MercatorCoordinate(
          origin.x + (dx - Math.round(dx)) * scale,
          origin.y + (point.y - anchor.y) * scale,
          0,
        ).toLngLat(),
      );
    };
    const split = layoutMarkers(
      group.sites,
      project,
      zoom,
      membership,
      (e) => lives.has(e.id),
      fontScale,
    );
    const visible = split.markers.filter((marker) => {
      const point = project(marker);
      return (
        point.x >= 32 &&
        point.x <= host.clientWidth - 32 &&
        point.y >= top + 32 &&
        point.y <= host.clientHeight - bottom - 24 &&
        !obstacles?.some(box => point.x + 22 > box.left && point.x - 22 < box.right &&
          point.y + 22 > box.top && point.y - (marker.liveCount ? 52 : 36) < box.bottom)
      );
    });
    if (oneAnchor ? visible.length === group.events.length : visible.length > 1) {
      map.flyTo({ center, zoom, offset: [0, offset], duration: reduced ? 0 : 450 });
      return true;
    }
    if (zoom === 20) break;
    zoom = Math.min(20, zoom + 1);
  }
  return false;
}

type MarkerButton<T extends Row> = {
  marker: Marker;
  button: HTMLButtonElement;
  signature: string;
  group: DiscoveryMarker<T>;
  opacity: number;
  longitude: number;
  latitude: number;
  offsetY: number;
  active: boolean;
};

export function createDiscoveryScene<T extends Row>(
  map: LibreMap,
  host: HTMLElement,
  options: () => Options<T>,
  active = () => true,
) {
  type Group = DiscoveryMarker<T>;
  const clubs = venueLayer(map, () => draw(false));
  const observed = observeMapMarkerMotion(host, active);
  let slots = createMapDisplaySlots();
  let slotContext: string | undefined;
  const transition = createMarkerMotion<Group>();
  const items = new Map<string, MarkerButton<T>>();
  const keys = new WeakMap<Element, string>();
  const pointers = new Set<number>();
  let press: { group: Group; x: number; y: number; cancelled: boolean } | undefined;
  const touches = new Map<number, Element>();
  const release = new Map<Element, () => void>();
  let rows = new Map<string, Group>();
  let interactive: Group[] = [];
  let sites: MapSite<T>[] = [];
  let nearby = indexMapSites(sites);
  let source: readonly T[] | undefined;
  let previousScope: string | undefined;
  let dataRevision = 0;
  let previousReduced: boolean | undefined;
  let membership = new Map<string, string>();
  let lives = new Set<string>();
  let selectedCoordinate: Group | undefined;
  let fontScale = 1;
  let needsLayout = false;
  let moving = false;
  let frame = 0;
  let groupFlight = false;
  const project = (point: { latitude: number; longitude: number }) =>
    map.project([point.longitude, point.latitude]);
  const isLive = (event: T) => lives.has(event.id);
  function displayedTip(group: Group) {
    return project(items.get(group.key) ?? group);
  }

  // The browser dispatches a pinch to its original target even after the marker
  // has merged. Keep that element attached and transparent until its last touch ends.
  const touchEvents = ['touchstart', 'touchend', 'touchcancel'] as const;
  const trackTouches = (event: TouchEvent) => {
    for (const touch of Array.from(event.changedTouches)) {
      if (event.type === 'touchstart') {
        const button = touch.target instanceof Element && touch.target.closest('button');
        if (button) touches.set(touch.identifier, button);
      } else touches.delete(touch.identifier);
    }
    const held = new Set(touches.values());
    for (const [button, remove] of release) if (!held.has(button)) remove();
  };
  for (const name of touchEvents) host.addEventListener(name, trackTouches, { capture: true, passive: true });

  // Keep the owner chosen at pointer-down if the visual handoff happens before click.
  // A second finger or a drag still belongs to MapLibre's native gesture handlers.
  const pointer = (event: PointerEvent) => {
    if (event.type === 'pointerdown') {
      pointers.add(event.pointerId);
      if (pointers.size > 1) {
        if (press) press.cancelled = true;
        return;
      }
      const button = event.target instanceof Element && event.target.closest('button');
      const key = button && keys.get(button);
      const item = key && items.get(key);
      press = item && item.active ? { group: item.group, x: event.clientX, y: event.clientY, cancelled: false } : undefined;
    } else {
      if (!pointers.has(event.pointerId)) return;
      if (press && (event.type === 'pointercancel' || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5))
        press.cancelled = true;
      if (event.type === 'pointerup' && press && !press.cancelled && !items.get(press.group.key)?.active) {
        // A retired element can lose the browser-generated click. Dispatch the
        // captured intent once and consume a following click if the browser emits it.
        const group = press.group;
        press.cancelled = true;
        if (host.contains(document.elementFromPoint(event.clientX, event.clientY)))
          activate(group.key, event, group);
      }
      if (event.type !== 'pointermove') pointers.delete(event.pointerId);
    }
  };
  const pointerEvents = ['pointermove', 'pointerup', 'pointercancel'] as const;
  host.addEventListener('pointerdown', pointer, {capture: true, passive: true});
  for (const name of pointerEvents) window.addEventListener(name, pointer, {capture: true, passive: true});
  const completePress = (event: MouseEvent) => {
    if (!press || event.detail === 0) return;
    const current = press;
    press = undefined;
    event.stopPropagation();
    if (!current.cancelled) activate(current.group.key, event, current.group);
  };
  host.addEventListener('click', completePress, true);

  function retire(key: string, item: MarkerButton<T>) {
    if (item.active) return;
    if ([...touches.values()].includes(item.button)) {
      item.marker.setOpacity(0, 0);
      release.set(item.button, () => retire(key, item));
      return;
    }
    release.delete(item.button);
    observed.unobserve(item.button);
    item.marker.remove();
    items.delete(key);
  }

  function activate(key: string, event: MouseEvent, pressed?: Group) {
    const p = options();
    const item = items.get(key);
    let group = pressed ?? item?.group;
    if (!group || (!pressed && !item?.active)) return;
    if (p.events !== source || p.scope !== previousScope) {
      const revision = dataRevision;
      draw();
      if (revision !== dataRevision) return;
      group = items.get(key)?.group ?? group;
    }
    map.stop();
    groupFlight = false;
    if ((!pressed || item?.active) && event.detail > 0) {
      const bounds = host.getBoundingClientRect();
      const hits = mapHitEvents(
        interactive,
        displayedTip,
        { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
        isLive,
        fontScale,
      );
      const ids = new Set(hits.map(row => row.id));
      const owners = interactive.filter(owner => owner.events.some(row => ids.has(row.id)));
      if (owners.length > 1) {
        const front = frontMapEvent(hits, p.selected, undefined, isLive);
        p.group(hits.map((row) => row.id), front?.id);
        return;
      }
      group = owners[0] ?? group;
    }
    if (
      group.expansion !== null &&
      expandGroup(map, host, group, membership, lives, fontScale, p.bottom, p.obstacles, p.reduced)
    ) {
      groupFlight = !p.reduced;
      return;
    }
    if (group.events.length > 1) {
      p.group(group.events.map(row => row.id), frontMapEvent(group.events, p.selected, undefined, isLive)?.id);
      return;
    }
    const eventId = group.events[0]!.id;
    const siblings = group.sites[0]!.localEvents;
    if (siblings.length > 1) p.group(siblings.map(row => row.id), eventId);
    else p.select(eventId);
  }

  function add(group: Group) {
    const button = document.createElement('button');
    keys.set(button, group.key);
    button.type = 'button';
    button.onclick = (event) => {
      event.stopPropagation();
      activate(group.key, event);
    };
    const marker = new Marker({
      element: button,
      anchor: 'center',
      pitchAlignment: 'viewport',
      rotationAlignment: 'viewport',
      subpixelPositioning: true,
    })
      .setLngLat([group.longitude, group.latitude])
      .addTo(map);
    const item: MarkerButton<T> = {
      marker,
      button,
      signature: '',
      group,
      opacity: NaN,
      longitude: group.longitude,
      latitude: group.latitude,
      offsetY: NaN,
      active: true,
    };
    items.set(group.key, item);
    observed.observe(button);
    return item;
  }

  function describe(item: MarkerButton<T>, group: Group, p: Options<T>) {
    const isCluster = group.events.length > 1;
    const event = group.events[0]!;
    const selected = item.active && !!p.selected && group.events.some(row => row.id === p.selected);
    const count = group.events.length;
    const live = isCluster ? group.liveCount : Number(isLive(event));
    const label = isCluster
      ? p.clusterLabel(count, live, group.expansion === null)
      : p.eventLabel(event.title, live > 0);
    const signature = JSON.stringify([count, live, selected, label, item.active]);
    if (item.signature === signature) return;
    updateMapMarker(item.button, {
      count: isCluster ? count : undefined,
      eventId: isCluster ? undefined : event.id,
      liveCount: live,
      selected,
      label,
    });
    if (item.active) item.button.dataset.testid = isCluster ? 'map-cluster-' + count : 'map-pin-' + event.id;
    item.button.style.zIndex = item.active ? (selected ? '10' : '2') : '1';
    item.signature = signature;
  }

  function present(now: number, refresh = false) {
    const sampled = transition.sample(map.getZoom(), now);
    const keep = new Set<string>();
    const p = options();
    const focused = document.activeElement;
    const keyboardOwner = focused instanceof HTMLElement && focused.matches(':focus-visible')
      ? interactive.find(group => items.get(group.key)?.button === focused)
      : undefined;
    interactive = [];
    selectedCoordinate = undefined;
    for (const visual of sampled.frames) {
      const group = rows.get(visual.marker.key) ?? visual.marker;
      const item = items.get(group.key) ?? add(group);
      item.group = group;
      keep.add(group.key);
      const markerMix = clubs.markerOpacity(group.events);
      const opacity = visual.opacity * markerMix;
      const activeMarker = visual.active && markerMix > 0;
      if (visual.active) {
        if (activeMarker) interactive.push(group);
        if (p.selected && group.events.some(row => row.id === p.selected)) selectedCoordinate = group;
      }
      if (item.active !== activeMarker) {
        item.active = activeMarker;
        item.signature = '';
        if (activeMarker) {
          release.delete(item.button);
          item.button.tabIndex = 0;
          item.button.style.pointerEvents = '';
          item.button.removeAttribute('aria-hidden');
          item.signature = '';
          item.opacity = NaN;
        } else {
          item.button.tabIndex = -1;
          item.button.setAttribute('aria-hidden', 'true');
          item.button.style.pointerEvents = 'none';
          item.button.style.zIndex = '0';
          delete item.button.dataset.testid;
        }
      }
      if (refresh || item.signature === '') describe(item, group, p);
      if (visual.longitude !== item.longitude || visual.latitude !== item.latitude) {
        item.marker.setLngLat([visual.longitude, visual.latitude]);
        item.latitude = visual.latitude;
        item.longitude = visual.longitude;
      }
      if (visual.offsetY !== item.offsetY) {
        item.button.style.translate = '0 ' + visual.offsetY + 'px';
        item.offsetY = visual.offsetY;
      }
      if (opacity !== item.opacity) {
        // MapLibre reapplies marker opacity while moving its camera. Give it
        // the complete symbol alpha instead of competing for the inline style.
        item.marker.setOpacity(opacity, opacity * 0.2);
        item.opacity = opacity;
      }
    }
    for (const [key, item] of items) {
      if (keep.has(key)) continue;
      item.active = false;
      item.button.tabIndex = -1;
      item.button.setAttribute('aria-hidden', 'true');
      item.button.style.pointerEvents = 'none';
      delete item.button.dataset.testid;
      retire(key, item);
    }
    moving = sampled.moving;
    if (moving) schedule();
    if (keyboardOwner && !items.get(keyboardOwner.key)?.active) {
      const id = keyboardOwner.events.find(row => row.id === p.selected)?.id ?? keyboardOwner.events[0]!.id;
      const owner = interactive.find(group => group.events.some(row => row.id === id));
      if (owner) items.get(owner.key)?.button.focus({ preventScroll: true });
    }
  }

  function draw(refresh = true, now = performance.now()) {
    needsLayout = false;
    const p = options();
    const contextChanged = slotContext !== p.slotContext;
    if (contextChanged) {
      slotContext = p.slotContext;
      slots = createMapDisplaySlots();
    }
    const reset = !source || contextChanged;
    let dataChanged = previousScope !== p.scope;
    if (source !== p.events || contextChanged) {
      const nextSites = mapSites(p.events, slots);
      // A WebView state acknowledgement supplies new objects even when every
      // site and member is unchanged. That must not restart a gesture or flight.
      dataChanged ||=
        nextSites.length !== sites.length ||
        nextSites.some((site, i) => {
          const old = sites[i]!;
          return (
            site.key !== old.key || site.latitude !== old.latitude || site.longitude !== old.longitude ||
            site.events.length !== old.events.length ||
            site.events.some((e, j) => old.events[j]?.id !== e.id)
          );
        });
      sites = nextSites;
      source = p.events;
      nearby = indexMapSites(sites);
      refresh = true;
    }
    if (dataChanged) {
      dataRevision++;
      if (press) press.cancelled = true;
      membership = new Map();
      if (groupFlight) {
        groupFlight = false;
        map.stop();
      }
    }
    previousScope = p.scope;
    if (refresh) {
      lives = new Set(p.events.filter(p.live).map((e) => e.id));
      fontScale = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
    }
    let candidates = sites;
    if (sites.length > 96) {
      const bounds = map.getBounds(),
        west = bounds.getWest(),
        south = bounds.getSouth(),
        north = bounds.getNorth();
      let east = bounds.getEast();
      if (east < west) east += 360;
      const dx = (east - west) * 0.25,
        dy = (north - south) * 0.25;
      candidates = nearby([west - dx, south - dy, east + dx, north + dy]);
    }
    clubs.update(p.events, lives, refresh, p.selected ?? undefined);
    const layout = layoutMarkers(
      candidates,
      project,
      map.getZoom(),
      membership,
      isLive,
      fontScale,
    );
    const oldRows = rows;
    const visible = layout.markers;
    rows = new Map(visible.map((group) => [group.key, group]));
    membership = layout.membership;
    const change = rows.size !== oldRows.size || visible.some(group => {
      const old = oldRows.get(group.key);
      return !old || group.latitude !== old.latitude || group.longitude !== old.longitude;
    });
    if (reset || dataChanged || change || previousReduced !== p.reduced)
      transition.retarget(visible, map.getZoom(), now, { reduced: p.reduced, reset, dataChanged });
    previousReduced = p.reduced;
    present(now, refresh || change);
  }

  function schedule() {
    if (!frame)
      frame = requestAnimationFrame((now) => {
        frame = 0;
        if (needsLayout) draw(false, now);
        else present(now);
      });
  }
  const camera = () => {
    needsLayout = true;
    schedule();
  };
  const resized = () => {
    fontScale = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
    camera();
  };
  const arrived = () => {
    groupFlight = false;
    if (moving) schedule();
  };
  map.on('move', camera);
  map.on('moveend', arrived);
  map.on('resize', resized);
  return {
    draw,
    selectBuilding: (x:number,y:number) => {
      const venues = new Set(clubs.hits(x,y));
      if (!venues.size) return false;
      const p = options();
      const matches = sites.flatMap(site => site.events).filter(e => venues.has(confirmedVenueId(e) ?? ''));
      if(!matches.length)return false;
      if(matches.length===1)p.select(matches[0]!.id);
      else p.group(matches.map(e=>e.id),frontMapEvent(matches,p.selected,undefined,p.live)?.id);
      return true;
    },
    selected: () => selectedCoordinate,
    selectedPoint: () => selectedCoordinate && displayedTip(selectedCoordinate),
    dispose() {
      map.off('move', camera);
      map.off('moveend', arrived);
      map.off('resize', resized);
      cancelAnimationFrame(frame);
      for (const name of touchEvents) host.removeEventListener(name, trackTouches, true);
      host.removeEventListener('pointerdown', pointer, true);
      for (const name of pointerEvents) window.removeEventListener(name, pointer, true);
      host.removeEventListener('click', completePress, true);
      release.clear();
      touches.clear();
      clubs.dispose();
      observed.dispose();
      for (const item of items.values()) item.marker.remove();
      items.clear();
    },
  };
}

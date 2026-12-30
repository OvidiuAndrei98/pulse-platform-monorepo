import { Map as LibreMap, Marker, AttributionControl, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import { validCoordinate, type Coordinate, type Point } from '@packages/app-core/maps/geometry';
import { isEventLive, nextLiveBoundary } from '@packages/app-core/events/live';
import type { MapScreenRect } from '@packages/app-core/maps/discoveryMarkers';
import { createDiscoveryScene, revealMapSelection } from './discoveryScene';
import { installMapMarkerStyles } from './markers';
import darkStyle from '@packages/app-core/events/map/openFreeMapDark.json';

export type MapEvent = { id: string; title: string; googlePlaceId?:string; locationName?:string; latitude?: number | null; longitude?: number | null; startTime?: string; endTime?: string; isLive?: boolean; status?: string };
export type MapFocus = { id: string; revision: number; visibleOnly?:boolean };
export type VectorEventMapProps = {
  events: readonly MapEvent[]; center: Coordinate; zoom: number; selected: string | null;
  location: Coordinate | null; focus?: MapFocus | null; attributionBottom?: number;
  layoutBottom?: number; obstacles?: readonly MapScreenRect[];
  scope?: string; slotContext?: string;
  onGroup: (ids:string[], frontId?:string) => void;
  onSelect: (id: string | null) => void; onViewport: (center: Coordinate, zoom: number) => void;
  onSelectedPoint: (point: Point | null) => void; onBounds?: (ids: string[]) => void;
  onReady?: (map: LibreMap | null) => void; label: string; errorLabel: string; retryLabel: string;
  now?: number;
  eventLabel?: (title: string, live: boolean) => string;
  clusterLabel: (count: number, liveCount?: number, venue?:boolean) => string;
};

/** DOM lifecycle only. React, translation and navigation remain in the platform adapter. */
export function mountVectorMap(node: HTMLDivElement, getProps: () => VectorEventMapProps, setFailed: (failed:boolean) => void) {
  const latest = { get current() { return getProps(); } };
    let disposed = false;
    const markers = new Map<string, Marker>();
    setFailed(false); installMapMarkerStyles();
    setWorkerUrl(new URL('/maplibre-worker.mjs', window.location.href).href);
    let map: LibreMap;
    try {
      map = new LibreMap({ container: node, style: JSON.parse(JSON.stringify(darkStyle)) as StyleSpecification,
        center: [latest.current.center.longitude, latest.current.center.latitude], zoom: latest.current.zoom,
        pitch: 45, minZoom: 3, maxZoom: 20, maxPitch: 60, attributionControl: false,
        canvasContextAttributes: { antialias: true } });
    } catch {
      setFailed(true); node.replaceChildren(); return;
    }

    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const controls = Array.from(document.querySelectorAll<HTMLElement>('[data-map-obstacle]'));
    let measuredObstacles: readonly MapScreenRect[];
    const measureControls = () => {
      const bounds = node.getBoundingClientRect();
      measuredObstacles = controls.flatMap(control => {
        const rect = control.getBoundingClientRect();
        if (!rect.width || !rect.height || rect.bottom <= bounds.top || rect.top >= bounds.bottom ||
            rect.right <= bounds.left || rect.left >= bounds.right) return [];
        return [{ left: rect.left-bounds.left, top: rect.top-bounds.top, right: rect.right-bounds.left, bottom: rect.bottom-bounds.top }];
      });
    };
    measureControls();
    const scene = createDiscoveryScene<MapEvent>(map,node,()=>{
      const p=latest.current, now=Date.now();
      return {events:p.events,scope:p.scope,slotContext:p.slotContext,selected:p.selected,reduced:motionPreference.matches,
        bottom:p.layoutBottom??p.attributionBottom??0,obstacles:p.obstacles??measuredObstacles,
        live:event=>isEventLive(event,now),eventLabel:p.eventLabel??(title=>title),
        clusterLabel:p.clusterLabel,select:p.onSelect,group:p.onGroup};
    });
    let liveTimer: ReturnType<typeof setTimeout> | undefined;
    map.addControl(new AttributionControl({ compact: false }), 'bottom-right');
    latest.current.onReady?.(map);

    let visibleIds: string[] | undefined;
    let errorTimer: ReturnType<typeof setTimeout> | undefined;
    const move = () => {
      if (disposed) return;
      const center = map.getCenter();
      node.dataset.zoom = String(map.getZoom()); node.dataset.pitch = String(map.getPitch());
      node.dataset.latitude = String(center.lat); node.dataset.longitude = String(center.lng);
      const point = scene.selectedPoint();
      latest.current.onSelectedPoint(point ? { x: point.x, y: point.y } : null);
    };
    const render = () => {
      if (disposed) return;
      const p = latest.current, keep = new Set<string>(), level = map.getZoom();
      const events = p.events.filter(event => validCoordinate(event as Coordinate));
      scene.draw();
      if(liveTimer)clearTimeout(liveTimer);
      if(!document.hidden)liveTimer=setTimeout(render,Math.max(1,nextLiveBoundary(events,Date.now())-Date.now()+1));
      if (validCoordinate(p.location)) {
        const key = 'user-location'; keep.add(key);
        let marker = markers.get(key);
        if (!marker) { const dot = document.createElement('span'); dot.className='spottr-map-location'; dot.setAttribute('aria-hidden','true'); marker=new Marker({element:dot}).setLngLat([p.location.longitude,p.location.latitude]).addTo(map); markers.set(key,marker); }
        marker.setLngLat([p.location.longitude,p.location.latitude]);
      }
      for (const [id, marker] of markers) if (!keep.has(id)) { marker.remove(); markers.delete(id); }
      move();
      const center=map.getCenter();
      p.onViewport({latitude:center.lat,longitude:center.lng},level);
      const bounds = map.getBounds();
      const ids=events.filter(event => bounds.contains([event.longitude!,event.latitude!])).map(event=>event.id);
      if(!visibleIds||ids.length!==visibleIds.length||ids.some((id,index)=>id!==visibleIds![index])){
        visibleIds=ids;p.onBounds?.(ids);
      }
    };
    let lastFocus = '';
    const focus = () => {
      const request=latest.current.focus;
      if(!request){lastFocus='';return;}
      const key=JSON.stringify(request);
      if(lastFocus===key)return;
      const p = latest.current, event = p.events.find(event => event.id === p.focus?.id);
      if (!event || !validCoordinate(event as Coordinate)) return;
      lastFocus=key;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if(p.focus?.visibleOnly){
        map.stop();
        // A displayed local slot already passed the measured viewport and control checks.
        const selected = scene.selected();
        if (selected?.events.length===1 && selected.sites[0]!.displaySlot!==null && selected.events[0]!.id===event.id) return;
        revealMapSelection(map,node,[event.longitude!,event.latitude!],p.layoutBottom??p.attributionBottom??0,reduced,scene.selectedPoint());
        return;
      }
      map.flyTo({ center: [event.longitude!, event.latitude!], zoom: Math.max(18, map.getZoom()), pitch: 50,
        offset: [0, -Math.min(node.clientHeight*.2, (p.attributionBottom ?? 0)*.5)], duration: reduced ? 0 : 550 });
    };

    const failed = (event: unknown) => {
      const sourceId=event&&typeof event==='object'&&'sourceId' in event?event.sourceId:undefined;
      if(disposed||errorTimer||sourceId!=='openmaptiles'&&map.isStyleLoaded())return;
      errorTimer=setTimeout(()=>{errorTimer=undefined;if(!disposed)setFailed(true);},1200);
    };
    const recovered = (event:{sourceId?:string;sourceDataType?:string}) => {
      if(disposed||event.sourceId!=='openmaptiles'||event.sourceDataType!=='content')return;
      if(errorTimer)clearTimeout(errorTimer);errorTimer=undefined;setFailed(false);
    };
    const loaded = () => { if (!disposed) { render(); focus(); } };
    const dismiss = (e:{point:{x:number;y:number}}) => {if(!scene.selectBuilding(e.point.x,e.point.y))latest.current.onSelect(null)};
    // MapLibre already observes its container when trackResize is enabled.
    // A second synchronous observer can resize the same subtree during delivery.
    map.on('error',failed); map.on('sourcedata',recovered); map.on('load',loaded); map.on('move',move); map.on('moveend',render); map.on('resize',move); map.on('click',dismiss);
    const wake = () => { if (!document.hidden) render(); else if(liveTimer)clearTimeout(liveTimer); };
    document.addEventListener('visibilitychange',wake);
    const refreshControls = () => {measureControls();scene.draw();};
    const controlsObserver = new ResizeObserver(refreshControls);
    if (controls.length) {
      controlsObserver.observe(node);
      for (const control of controls) controlsObserver.observe(control);
    }
    motionPreference.addEventListener('change', render);
    render();
    const dispose = () => {
      disposed=true; controlsObserver.disconnect();motionPreference.removeEventListener('change',render);scene.dispose();document.removeEventListener('visibilitychange',wake);if(liveTimer)clearTimeout(liveTimer); if(errorTimer)clearTimeout(errorTimer);
      markers.forEach(marker => marker.remove()); markers.clear(); map.remove();
      latest.current.onReady?.(null);
    };

  return { render, focus, dispose,
    viewport(center:Coordinate,zoom:number) { map.flyTo({center:[center.longitude,center.latitude],zoom,duration:window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:250}); },
    attribution(bottom:number) { const position=node.querySelector<HTMLElement>('.maplibregl-ctrl-bottom-right');if(position)position.style.bottom=String(bottom)+'px'; },
  };
}
export type VectorMapController = NonNullable<ReturnType<typeof mountVectorMap>>;

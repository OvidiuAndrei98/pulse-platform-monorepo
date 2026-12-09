import { Map as LibreMap, Marker, AttributionControl, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import { clusterEvents, clusterZoom, radialPositions, validCoordinate, type Coordinate, type Point } from '@packages/app-core/maps/geometry';
import { isEventLive, nextLiveBoundary } from '@packages/app-core/events/live';
import { EVENT_MARKER_OFFSET_Y, CLUSTER_MARKER_OFFSET_Y } from '@packages/app-core/maps/eventPin';
import { installMapMarkerStyles, observeMapMarkerMotion, updateMapMarker } from './markers';
import darkStyle from '@packages/app-core/events/map/openFreeMapDark.json';

export type MapEvent = { id: string; title: string; latitude?: number | null; longitude?: number | null; startTime?: string; endTime?: string; isLive?: boolean; status?: string };
export type MapFocus = { id: string; revision: number };
export type VectorEventMapProps = {
  events: readonly MapEvent[]; center: Coordinate; zoom: number; selected: string | null;
  location: Coordinate | null; focus?: MapFocus | null; attributionBottom?: number;
  onSelect: (id: string | null) => void; onViewport: (center: Coordinate, zoom: number) => void;
  onSelectedPoint: (point: Point | null) => void; onBounds?: (ids: string[]) => void;
  onReady?: (map: LibreMap | null) => void; label: string; errorLabel: string; retryLabel: string;
  now?: number;
  eventLabel?: (title: string, live: boolean) => string;
  clusterLabel: (count: number, liveCount?: number) => string;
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

    const motion = observeMapMarkerMotion(node);
    let liveTimer: ReturnType<typeof setTimeout> | undefined;
    map.addControl(new AttributionControl({ compact: false }), 'bottom-right');
    latest.current.onReady?.(map);
    let selectedCoordinate: Coordinate | undefined;
    let visibleIds: string[] | undefined;
    let errorTimer: ReturnType<typeof setTimeout> | undefined;
    const move = () => {
      if (disposed) return;
      const center = map.getCenter();
      node.dataset.zoom = String(map.getZoom()); node.dataset.pitch = String(map.getPitch());
      node.dataset.latitude = String(center.lat); node.dataset.longitude = String(center.lng);
      const point = selectedCoordinate && map.project([selectedCoordinate.longitude, selectedCoordinate.latitude]);
      latest.current.onSelectedPoint(point ? { x: point.x, y: point.y } : null);
    };
    const render = () => {
      if (disposed) return;
      const p = latest.current, keep = new Set<string>(), level = map.getZoom();
      const events = p.events.filter(event => validCoordinate(event as Coordinate));
      selectedCoordinate = undefined;
      const now = Date.now();
      const marker = (key: string, coordinate: Coordinate, title: string, selected: boolean, count?: number, liveCount = 0) => {
        keep.add(key);
        let item = markers.get(key);
        if (!item) {
          const button = document.createElement('button'); button.type = 'button';
          updateMapMarker(button,{count,liveCount,selected,label:title});
          item = new Marker({element:button,anchor:'center',offset:[0,count?CLUSTER_MARKER_OFFSET_Y:EVENT_MARKER_OFFSET_Y],pitchAlignment:'viewport',rotationAlignment:'viewport'})
            .setLngLat([coordinate.longitude,coordinate.latitude]).addTo(map);
          markers.set(key,item); motion.observe(button);
        }
        const button = item.getElement() as HTMLButtonElement;
        updateMapMarker(button,{count,liveCount,selected,label:title});
        button.dataset.testid=count?'map-cluster-'+count:'map-pin-'+key;
        button.style.zIndex=selected?'10':'1';item.setLngLat([coordinate.longitude,coordinate.latitude]);
        return button;
      };
      for (const cluster of clusterEvents(events,level+1)) {
        if(cluster.events.length>1&&level<=17){
          const count=cluster.events.length,liveCount=cluster.events.filter(event=>isEventLive(event,now)).length;
          const button=marker('cluster:'+cluster.events.map(event=>event.id).sort().join(','),cluster,p.clusterLabel(count,liveCount),false,count,liveCount);
          button.onclick=click=>{click.stopPropagation();map.flyTo({center:[cluster.longitude,cluster.latitude],zoom:clusterZoom(cluster,level),duration:window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:450});};
          continue;
        }
        const rows=cluster.events.length===1?[{event:cluster.events[0]!,coordinate:cluster}]:radialPositions(cluster,level+1);
        for(const {event,coordinate} of rows){
          const selected=event.id===p.selected,live=isEventLive(event,now);
          if(selected)selectedCoordinate=coordinate;
          const button=marker(event.id,coordinate,p.eventLabel?.(event.title,live)??event.title+(live?', live':''),selected,undefined,Number(live));
          button.dataset.radial=String(rows.length>1);
          button.onclick=click=>{click.stopPropagation();latest.current.onSelect(event.id);};
        }
      }
      if(liveTimer)clearTimeout(liveTimer);
      if(!document.hidden)liveTimer=setTimeout(render,Math.max(1,nextLiveBoundary(events,Date.now())-Date.now()+1));
      if (validCoordinate(p.location)) {
        const key = 'user-location'; keep.add(key);
        let marker = markers.get(key);
        if (!marker) { const dot = document.createElement('span'); dot.className='spottr-map-location'; dot.setAttribute('aria-hidden','true'); marker=new Marker({element:dot}).setLngLat([p.location.longitude,p.location.latitude]).addTo(map); markers.set(key,marker); }
        marker.setLngLat([p.location.longitude,p.location.latitude]);
      }
      for (const [id, marker] of markers) if (!keep.has(id)) { motion.unobserve(marker.getElement()); marker.remove(); markers.delete(id); }
      move();
      const center=map.getCenter();
      p.onViewport({latitude:center.lat,longitude:center.lng},level);
      const bounds = map.getBounds();
      const ids=events.filter(event => bounds.contains([event.longitude!,event.latitude!])).map(event=>event.id);
      if(!visibleIds||ids.length!==visibleIds.length||ids.some((id,index)=>id!==visibleIds![index])){
        visibleIds=ids;p.onBounds?.(ids);
      }
    };
    const focus = () => {
      const p = latest.current, event = p.events.find(event => event.id === p.focus?.id);
      if (!event || !validCoordinate(event as Coordinate)) return;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    const dismiss = () => latest.current.onSelect(null);
    // MapLibre already observes its container when trackResize is enabled.
    // A second synchronous observer can resize the same subtree during delivery.
    map.on('error',failed); map.on('sourcedata',recovered); map.on('load',loaded); map.on('move',move); map.on('moveend',render); map.on('resize',move); map.on('click',dismiss);
    const wake = () => { if (!document.hidden) render(); else if(liveTimer)clearTimeout(liveTimer); };
    document.addEventListener('visibilitychange',wake);
    render();
    const dispose = () => {
      disposed=true; motion.dispose();document.removeEventListener('visibilitychange',wake);if(liveTimer)clearTimeout(liveTimer); if(errorTimer)clearTimeout(errorTimer);
      markers.forEach(marker => marker.remove()); markers.clear(); map.remove();
      latest.current.onReady?.(null);
    };

  return { render, focus, dispose,
    viewport(center:Coordinate,zoom:number) { map.flyTo({center:[center.longitude,center.latitude],zoom,duration:window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:250}); },
    attribution(bottom:number) { const position=node.querySelector<HTMLElement>('.maplibregl-ctrl-bottom-right');if(position)position.style.bottom=String(bottom)+'px'; },
  };
}
export type VectorMapController = NonNullable<ReturnType<typeof mountVectorMap>>;

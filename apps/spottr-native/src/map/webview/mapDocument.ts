import { Map as LibreMap, Marker, AttributionControl, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import darkStyle from '@packages/app-core/events/map/openFreeMapDark.json';
import { clusterEvents, clusterZoom, radialPositions, validCoordinate, type Coordinate } from '@packages/app-core/maps/geometry';
import type { WebMapMessage, WebMapState } from './bridge';
import { EVENT_MARKER_OFFSET_Y, CLUSTER_MARKER_OFFSET_Y } from '@packages/app-core/maps/eventPin';
import { isEventLive, nextLiveBoundary } from '@packages/app-core/events/live';
import { installMapMarkerStyles, observeMapMarkerMotion, updateMapMarker } from '@packages/browser-core/maps/markers';

declare const __SPOTTR_MAP_WORKER__: string;
declare global { interface Window { ReactNativeWebView?: { postMessage(message: string): void } } }

const host = document.getElementById('map')!;
const workerUrl = URL.createObjectURL(new Blob([__SPOTTR_MAP_WORKER__], { type: 'text/javascript' }));
setWorkerUrl(workerUrl);
const markers = new Map<string, Marker>();
let map: LibreMap | undefined, state: WebMapState | undefined;
let selectedCoordinate: Coordinate | undefined, lastPoint = '', lastFocus = '';
let errorTimer: ReturnType<typeof setTimeout> | undefined;
let motion: ReturnType<typeof observeMapMarkerMotion> | undefined;
let liveTimer: ReturnType<typeof setTimeout> | undefined;
function send(message: WebMapMessage) { window.ReactNativeWebView?.postMessage(JSON.stringify(message)); }
function point() {
  const position = map && selectedCoordinate && map.project([selectedCoordinate.longitude, selectedCoordinate.latitude]);
  const next = position ? { x: position.x, y: position.y } : null;
  // Avoid bridging the same selection point on every idle render.
  const key = JSON.stringify(next);
  if (key !== lastPoint) { lastPoint = key; send({ type: 'point', point: next }); }
}
function render() {
  if (!map || !state) return;
  const level = map.getZoom(), keep = new Set<string>();
  host.dataset.pinMotion = String(state.pinMotionActive !== false && !state.reducedMotion && !document.hidden);
  host.dataset.pinReduced = String(state.reducedMotion);
  selectedCoordinate = undefined;
  const now=Date.now(),events=state.events;
  const live=(event: typeof events[number])=>event.startTime!==undefined||event.endTime!==undefined?isEventLive(event,now):event.live;
  const marker=(key:string,coordinate:Coordinate,title:string,selected:boolean,count?:number,liveCount=0)=>{
    keep.add(key);let item=markers.get(key);
    if(!item){
      const button=document.createElement('button');button.type='button';
      updateMapMarker(button,{count,liveCount,selected,label:title});
      item=new Marker({element:button,anchor:'center',offset:[0,count?CLUSTER_MARKER_OFFSET_Y:EVENT_MARKER_OFFSET_Y],pitchAlignment:'viewport',rotationAlignment:'viewport'})
        .setLngLat([coordinate.longitude,coordinate.latitude]).addTo(map!);
      markers.set(key,item);motion?.observe(button);
    }
    const button=item.getElement() as HTMLButtonElement;
    updateMapMarker(button,{count,liveCount,selected,label:title});
    button.dataset.testid=count?'map-cluster-'+count:'map-pin-'+key;button.style.zIndex=selected?'10':'1';
    item.setLngLat([coordinate.longitude,coordinate.latitude]);return button;
  };
  for(const cluster of clusterEvents(events,level+1)){
    if(cluster.events.length>1&&level<=17){
      const count=cluster.events.length,liveCount=cluster.events.filter(live).length;
      const label=liveCount?(state.clusterLiveLabel??'{count} events, {liveCount} live'):state.clusterLabel;
      const button=marker('cluster:'+cluster.key,cluster,label.replace('{count}',String(count)).replace('{liveCount}',String(liveCount)),false,count,liveCount);
      button.onclick=click=>{click.stopPropagation();map!.flyTo({center:[cluster.longitude,cluster.latitude],zoom:clusterZoom(cluster,map!.getZoom()),duration:state!.reducedMotion?0:450});};
      continue;
    }
    const rows=cluster.events.length===1?[{event:cluster.events[0]!,coordinate:cluster}]:radialPositions(cluster,level+1);
    for(const {event,coordinate} of rows){
      const selected=state.selected===event.id,eventLive=live(event);
      if(selected)selectedCoordinate=coordinate;
      const button=marker(event.id,coordinate,event.title+(eventLive?', '+(state.liveLabel??'live'):''),selected,undefined,Number(eventLive));
      button.onclick=click=>{click.stopPropagation();send({type:'select',id:event.id});};
    }
  }
  if(liveTimer)clearTimeout(liveTimer);
  if(state.pinMotionActive!==false&&!document.hidden)liveTimer=setTimeout(render,Math.max(1,nextLiveBoundary(events,Date.now())-Date.now()+1));
  if (validCoordinate(state.location)) {
    const key = 'user-location'; keep.add(key);
    let item = markers.get(key);
    if (!item) {
      const dot = document.createElement('span'); dot.className = 'spottr-map-location'; dot.setAttribute('aria-hidden', 'true');
      item = new Marker({ element: dot }).setLngLat([state.location.longitude, state.location.latitude]).addTo(map);
      markers.set(key, item);
    }
    item.setLngLat([state.location.longitude, state.location.latitude]);
  }
  for (const [key, item] of markers) if (!keep.has(key)) { motion?.unobserve(item.getElement()); item.remove(); markers.delete(key); }
  const attribution = host.querySelector<HTMLElement>('.maplibregl-ctrl-bottom-right');
  if (attribution) attribution.style.bottom = `${state.attributionBottom}px`;
  host.setAttribute('aria-label', state.label);
  point();
}
function focus() {
  if (!map || !state?.focus) return false;
  const key = JSON.stringify(state.focus);
  if (key === lastFocus) return false;
  const event = state.events.find(event => event.id === state!.focus!.id);
  if (!event) return false;
  lastFocus = key;
  map.flyTo({ center: [event.longitude, event.latitude], zoom: Math.max(18, map.getZoom()), pitch: 50,
    padding: { top: Math.min(80, host.clientHeight * .12), right: 36, left: 36,
      bottom: Math.max(0, Math.min(state.attributionBottom + 24, host.clientHeight - 80)) },
    duration: state.reducedMotion ? 0 : 550 });
  return true;
}
function viewport() {
  if (!map) return;
  render();
  const center = map.getCenter();
  host.dataset.latitude = String(center.lat); host.dataset.longitude = String(center.lng);
  host.dataset.zoom = String(map.getZoom()); host.dataset.pitch = String(map.getPitch());
  send({ type: 'viewport', center: { latitude: center.lat, longitude: center.lng }, zoom: map.getZoom() });
}
function create() {
  try {
    installMapMarkerStyles();motion=observeMapMarkerMotion(host,()=>state?.pinMotionActive!==false&&!state?.reducedMotion);
    map = new LibreMap({ container: host, style: darkStyle as unknown as StyleSpecification,
      center: [state!.center.longitude, state!.center.latitude], zoom: state!.zoom, pitch: 45,
      minZoom: 3, maxZoom: 20, maxPitch: 60, attributionControl: false,
      canvasContextAttributes: { antialias: true } });
    map.addControl(new AttributionControl({ compact: false }), 'bottom-right');
    map.on('move', point); map.on('moveend', viewport);
    map.on('click', () => send({ type: 'select', id: null }));
    map.on('load', () => { send({ type: 'error', failed: false }); render(); focus(); });
    map.on('error', event => {
      const sourceId = 'sourceId' in event ? event.sourceId : undefined;
      if (errorTimer || sourceId !== 'openmaptiles' && map!.isStyleLoaded()) return;
      errorTimer = setTimeout(() => { errorTimer = undefined; send({ type: 'error', failed: true }); }, 1200);
    });
    map.on('sourcedata', event => {
      if (event.sourceId !== 'openmaptiles' || event.sourceDataType !== 'content') return;
      if (errorTimer) clearTimeout(errorTimer);
      errorTimer = undefined; send({ type: 'error', failed: false });
    });
    new ResizeObserver(() => { map?.resize(); point(); }).observe(host);
    render();
  } catch { send({ type: 'error', failed: true }); }
}
function receive(event: MessageEvent) {
  if (typeof event.data !== 'string') return;
  let next: WebMapState;
  try { next = JSON.parse(event.data); } catch { return; }
  if (!next || !Array.isArray(next.events) || !validCoordinate(next.center) || !Number.isFinite(next.zoom)) return;
  const previous = state;
  state = next;
  if (!map) { create(); return; }
  render();
  if (focus()) return;
  // A viewport acknowledgement from React must not restart a completed gesture.
  if (previous?.center.latitude === next.center.latitude && previous?.center.longitude === next.center.longitude && previous?.zoom === next.zoom) return;
  const center = map.getCenter();
  if (Math.abs(center.lat - next.center.latitude) < .000001 && Math.abs(center.lng - next.center.longitude) < .000001 && Math.abs(map.getZoom() - next.zoom) < .001) return;
  map.easeTo({ center: [next.center.longitude, next.center.latitude], zoom: next.zoom, duration: next.reducedMotion ? 0 : 250 });
}
// iOS dispatches on window; Android WebView versions also dispatch on document.
window.addEventListener('message', receive);
document.addEventListener('message', receive as EventListener);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)render();else if(liveTimer)clearTimeout(liveTimer);});
send({ type: 'ready' });

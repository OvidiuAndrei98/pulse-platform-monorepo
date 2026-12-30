import { Map as LibreMap, Marker, AttributionControl, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import darkStyle from '@packages/app-core/events/map/openFreeMapDark.json';
import { validCoordinate, type Coordinate } from '@packages/app-core/maps/geometry';
import { mergeMapDocumentState, type WebMapMessage, type WebMapState } from './bridge';
import { createDiscoveryScene, revealMapSelection } from '@packages/browser-core/maps/discoveryScene';
import { isEventLive, nextLiveBoundary } from '@packages/app-core/events/live';
import { installMapMarkerStyles } from '@packages/browser-core/maps/markers';

declare const __SPOTTR_MAP_WORKER__: string;
declare global { interface Window { ReactNativeWebView?: { postMessage(message: string): void } } }

const host = document.getElementById('map')!;
const workerUrl = URL.createObjectURL(new Blob([__SPOTTR_MAP_WORKER__], { type: 'text/javascript' }));
setWorkerUrl(workerUrl);
const markers = new Map<string, Marker>();
let map: LibreMap | undefined, state: WebMapState | undefined;
let lastPoint = '', lastFocus = '';
let errorTimer: ReturnType<typeof setTimeout> | undefined;
let scene: ReturnType<typeof createDiscoveryScene<WebMapState['events'][number]>> | undefined;
let liveTimer: ReturnType<typeof setTimeout> | undefined;
function send(message: WebMapMessage) { window.ReactNativeWebView?.postMessage(JSON.stringify(message)); }
function point() {
  const position = scene?.selectedPoint();
  const next = position ? { x: position.x, y: position.y } : null;
  // Avoid bridging the same selection point on every idle render.
  const key = JSON.stringify(next);
  if (key !== lastPoint) { lastPoint = key; send({ type: 'point', point: next }); }
}
function render() {
  if (!map || !state) return;
  const keep = new Set<string>();
  host.dataset.pinMotion = String(state.pinMotionActive !== false && !state.reducedMotion && !document.hidden);
  host.dataset.pinReduced = String(state.reducedMotion);
  scene?.draw();
  const events=state.events;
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
  for (const [key, item] of markers) if (!keep.has(key)) { item.remove(); markers.delete(key); }
  const attribution = host.querySelector<HTMLElement>('.maplibregl-ctrl-bottom-right');
  if (attribution) attribution.style.bottom = `${state.attributionBottom}px`;
  host.setAttribute('aria-label', state.label);
  point();
}
function focus() {
  if (!map || !state?.focus) {lastFocus='';return false;}
  const key = JSON.stringify(state.focus);
  if (key === lastFocus) return false;
  const event = state.events.find(event => event.id === state!.focus!.id);
  if (!event) return false;
  lastFocus = key;
  if(state.focus.visibleOnly){
    const group=scene?.selected();
    if(group?.events.length!==1 || group.sites[0]!.displaySlot===null || group.events[0]!.id!==event.id)
      revealMapSelection(map,host,[event.longitude,event.latitude],state.layoutBottom??state.attributionBottom,state.reducedMotion,scene?.selectedPoint());
    return true;
  }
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
    installMapMarkerStyles();
    map = new LibreMap({ container: host, style: darkStyle as unknown as StyleSpecification,
      center: [state!.center.longitude, state!.center.latitude], zoom: state!.zoom, pitch: 45,
      minZoom: 3, maxZoom: 20, maxPitch: 60, attributionControl: false,
      canvasContextAttributes: { antialias: true } });
    scene=createDiscoveryScene(map,host,()=>{
      const p=state!, now=Date.now();
      return {events:p.events,scope:p.scope,slotContext:p.slotContext,selected:p.selected,reduced:p.reducedMotion,bottom:p.layoutBottom??p.attributionBottom,obstacles:p.obstacles,
        live:event=>event.startTime!==undefined||event.endTime!==undefined?isEventLive(event,now):event.live,
        eventLabel:(title,live)=>title+(live?', '+(p.liveLabel??'live'):''),
        clusterLabel:(count,live,venue)=>{
          const template=live?(p.clusterLiveLabel??'{count} events, {liveCount} live'):(venue?p.venueCountLabel??p.clusterLabel:p.clusterLabel);
          const action=venue?p.openVenueLabel:p.exploreGroupLabel;
          return template.replace('{count}',String(count)).replace('{liveCount}',String(live))+(action?'. '+action:'');
        },
        select:id=>send({type:'select',id,scope:p.scope,dataRevision:p.dataRevision}), group:(ids,frontId)=>send({type:'group',ids,frontId,scope:p.scope,dataRevision:p.dataRevision})};
    },()=>state?.pinMotionActive!==false&&!state?.reducedMotion);
    map.addControl(new AttributionControl({ compact: false }), 'bottom-right');
    map.on('move', point); map.on('moveend', viewport);
    map.on('click', e => { if(!scene?.selectBuilding(e.point.x,e.point.y))send({ type: 'select', id: null, scope:state?.scope, dataRevision:state?.dataRevision }); });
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
  let next: WebMapState | null;
  try { next = mergeMapDocumentState(state, JSON.parse(event.data)); } catch { return; }
  if (!next) return;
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

import { setWorkerUrl } from 'maplibre-gl';
import { mountVenueEditor } from '@packages/browser-core/maps/venueEditor';
import type { EditorAction, EditorMap } from '@packages/app-core/venues/editorMap';
import { validCoordinate } from '@packages/app-core/maps/geometry';

declare const __SPOTTR_MAP_WORKER__: string;

const worker = URL.createObjectURL(new Blob([__SPOTTR_MAP_WORKER__], { type: 'text/javascript' }));
setWorkerUrl(worker);
const host = document.getElementById('map')!;
let scene: ReturnType<typeof mountVenueEditor> | undefined;
let revision = 0;
const send = (action: EditorAction) => window.ReactNativeWebView?.postMessage(JSON.stringify({ revision, action }));
function receive(event: MessageEvent<string>) {
  try {
    const data: { revision: number; spec: EditorMap } = JSON.parse(event.data);
    if (!Number.isSafeInteger(data.revision) || data.revision < revision || !validCoordinate(data.spec?.anchor)) return;
    revision = data.revision;
    host.setAttribute('aria-label', data.spec.ro ? 'Harta clubului' : 'Club map');
    if (!scene) scene = mountVenueEditor(host, data.spec, send);
    else scene.update(data.spec);
  } catch { send({ kind: 'status', status: 'error' }); }
}
window.addEventListener('message', receive);
document.addEventListener('message', receive as EventListener);
window.addEventListener('pagehide', () => {
  window.removeEventListener('message', receive);
  document.removeEventListener('message', receive as EventListener);
  scene?.dispose();
  URL.revokeObjectURL(worker);
}, { once: true });
window.ReactNativeWebView?.postMessage('ready');

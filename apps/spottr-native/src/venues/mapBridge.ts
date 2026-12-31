import type { EditorAction, Candidate } from '@packages/app-core/venues/editorMap';
import type { Polygon } from '@packages/app-core/maps/venueGeometry';

type Envelope = { revision: number; action: EditorAction };
const point = (p: { x: number; y: number }) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
const id = (v: string) => typeof v === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(v);
const ring = (r: Polygon['outer']) => Array.isArray(r) && r.length >= 3 && r.every(point);
const polygon = (p: Polygon) => !!p && ring(p.outer) && Array.isArray(p.holes) && p.holes.every(ring);
const candidate = (item: Candidate) =>
  !!item &&
  Array.isArray(item.polygons) &&
  item.polygons.length > 0 &&
  item.polygons.every(polygon) &&
  Number.isFinite(item.base) &&
  Number.isFinite(item.distance) &&
  [item.inside, item.incomplete, item.part].every((value) => typeof value === 'boolean') &&
  (item.address === undefined || typeof item.address === 'string') &&
  (item.id === undefined || typeof item.id === 'string') &&
  (item.group === undefined || id(item.group)) &&
  (item.component === undefined || (Number.isSafeInteger(item.component) && item.component >= 0)) &&
  (item.simplified === undefined || typeof item.simplified === 'boolean') &&
  (item.height === undefined || Number.isFinite(item.height));

// Accept messages only from the current rendering of this club. A late drag
// from a different editing mode cannot update a new selection.
export function readVenueMessage(raw: string, revision: number): EditorAction | 'ready' | null {
  if (raw === 'ready') return 'ready';
  if (!revision || raw.length > 1_000_000) return null;
  try {
    const data: Envelope = JSON.parse(raw);
    if (data.revision !== revision) return null;
    const a = data.action;
    switch (a.kind) {
      case 'command':
        return [
          'cancel',
          'delete',
          'duplicate',
          'add',
          'objects',
          'live',
          'select',
          'room',
          'preview',
        ].includes(a.action)
          ? a
          : null;
      case 'object':
        return raw.length < 2048 &&
          id(a.session) &&
          id(a.id) &&
          id(a.zone) &&
          (a.point === undefined || point(a.point)) &&
          (a.rotation === undefined || Number.isFinite(a.rotation)) &&
          (a.scale === undefined || Number.isFinite(a.scale)) &&
          (a.multi === undefined || typeof a.multi === 'boolean')
          ? a
          : null;
      case 'room':
        return raw.length < 2048 &&
          id(a.session) &&
          id(a.zone) &&
          id(a.id) &&
          (a.edge === undefined || (Number.isSafeInteger(a.edge) && a.edge >= 0 && a.edge < 256)) &&
          (a.door === undefined || point(a.door))
          ? a
          : null;
      case 'status':
        return ['loading', 'ready', 'error', 'graphics'].includes(a.status) ? a : null;
      case 'control':
        return ['plan', 'undo', 'redo', 'expand', 'retry', 'finish'].includes(a.control) ? a : null;
      case 'point':
        return point(a.point) && (a.index === undefined || (Number.isSafeInteger(a.index) && a.index >= 0))
          ? a
          : null;
      case 'camera': {
        const c = a.camera;
        return Array.isArray(c.center) &&
          c.center.length === 2 &&
          [...c.center, c.pitch, c.zoom, c.bearing].every(Number.isFinite) &&
          Math.abs(c.center[0]) <= 180 &&
          Math.abs(c.center[1]) <= 90
          ? a
          : null;
      }
      case 'candidates':
        return typeof a.tapped === 'boolean' &&
          Array.isArray(a.items) &&
          a.items.length <= 8 &&
          a.items.every(candidate)
          ? a
          : null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

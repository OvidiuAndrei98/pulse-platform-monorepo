import { validCoordinate, type Coordinate, type Point } from '@packages/app-core/maps/geometry';
import type { MapScreenRect } from '@packages/app-core/maps/discoveryMarkers';

export type WebMapEvent = Coordinate & import('@packages/app-core/maps/venues').VenueEvent & { id: string; title: string; googlePlaceId?:string; locationName?:string; live: boolean; startTime?:string; endTime?:string; status?:string };
export type WebMapState = {
  events: WebMapEvent[];
  center: Coordinate;
  zoom: number;
  location: Coordinate | null;
  selected: string | null;
  attributionBottom: number;
  layoutBottom?: number;
  obstacles?: readonly MapScreenRect[];
  focus: { id: string; revision: number; visibleOnly?:boolean } | null;
  reducedMotion: boolean;
  scope?: string;
  slotContext?: string;
  dataRevision?: number;
  iosEventPins?: true;
  pinMotionActive?: boolean;
  label: string; venueCountLabel?:string; openVenueLabel?:string; exploreGroupLabel?:string;
  clusterLabel: string; clusterLiveLabel?: string; liveLabel?: string;
};
export type WebMapMessage =
  | { type: 'group'; ids: string[]; scope?:string; dataRevision?: number; frontId?: string }
  | { type: 'ready' }
  | { type: 'error'; failed: boolean }
  | { type: 'select'; id: string | null; scope?: string; dataRevision?: number }
  | { type: 'viewport'; center: Coordinate; zoom: number }
  | { type: 'point'; point: Point | null };

export function parseMapMessage(raw: string): WebMapMessage | null {
  try {
    const message = JSON.parse(raw);
    if (!message || typeof message !== 'object') return null;
    if (message.scope !== undefined && typeof message.scope !== 'string') return null;
    if (message.dataRevision !== undefined && (!Number.isSafeInteger(message.dataRevision) || message.dataRevision < 1)) return null;
    const scope = {
      ...(message.scope === undefined ? {} : { scope: message.scope as string }),
      ...(message.dataRevision === undefined ? {} : { dataRevision: message.dataRevision as number }),
    };
    switch (message.type) {
      case 'ready': return { type: 'ready' };
      case 'error': return typeof message.failed === 'boolean' ? { type: 'error', failed: message.failed } : null;
      case 'group': {
        const { ids, frontId } = message;
        if (!Array.isArray(ids) || ids.length < 2 || !ids.every(id => typeof id === 'string') || new Set(ids).size !== ids.length) return null;
        if (frontId === undefined) return { type: 'group', ids, ...scope };
        return typeof frontId === 'string' && ids.includes(frontId) ? { type: 'group', ids, frontId, ...scope } : null;
      }
      case 'select': return message.id === null || typeof message.id === 'string' ? { type: 'select', id: message.id, ...scope } : null;
      case 'viewport': return validCoordinate(message.center) && Number.isFinite(message.zoom) && message.zoom >= 3 && message.zoom <= 20
        ? { type: 'viewport', center: message.center, zoom: message.zoom } : null;
      case 'point': return message.point === null || message.point && Number.isFinite(message.point.x) && Number.isFinite(message.point.y)
        ? { type: 'point', point: message.point } : null;
      default: return null;
    }
  } catch { return null; }
}

/** Camera and selection messages reuse the document's current catalogue by reference. */
export function mergeMapDocumentState(previous: WebMapState | undefined, incoming: unknown): WebMapState | null {
  if (!incoming || typeof incoming !== 'object') return null;
  const next = incoming as Partial<WebMapState>;
  if (!validCoordinate(next.center) || !Number.isFinite(next.zoom)) return null;
  const revision = next.dataRevision;
  if (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1)) return null;
  if (previous?.dataRevision !== undefined && (revision === undefined || revision < previous.dataRevision)) return null;
  if (next.events !== undefined) return Array.isArray(next.events) ? next as WebMapState : null;
  if (!previous || revision === undefined || revision !== previous.dataRevision || next.scope !== previous.scope) return null;
  return { ...previous, ...next, events: previous.events };
}

export function isMapDocument(url: string) {
  return url === 'about:blank' || url === 'about:srcdoc' || url === 'https://spottr-map.invalid/';
}
export function isMapCredit(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password &&
      ['openfreemap.org', 'openmaptiles.org', 'www.openmaptiles.org', 'www.openstreetmap.org', 'openstreetmap.org'].includes(parsed.hostname);
  } catch { return false; }
}

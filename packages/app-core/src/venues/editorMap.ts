import type { Design, Point } from '../maps/venues';
import type { Anchor, Polygon } from '../maps/venueGeometry';

export type Candidate = {
  polygons: Polygon[];
  component?: number;
  group?: string;
  simplified?: boolean;
  id?: string;
  height?: number;
  base: number;
  distance: number;
  inside: boolean;
  incomplete: boolean;
  part: boolean;
  address?: string;
};

// An unambiguous footprint may be highlighted for review. Only the user's
// explicit choice creates a confirmed host, even for a single source result.
export function classifyBuildings(
  items: readonly Candidate[],
  source: 'ready' | 'loading' | 'unavailable' = 'ready',
): {
  state: 'retry' | 'loading' | 'empty' | 'choice' | 'candidate' | 'incomplete';
  selected?: Candidate;
  autoConfirm: false;
} {
  if (source !== 'ready') return { state: source === 'loading' ? 'loading' : 'retry', autoConfirm: false };
  if (!items.length) return { state: 'empty', autoConfirm: false };
  const inside = items.filter((item) => item.inside);
  if (inside.length === 1 && !inside[0]!.incomplete)
    return { state: 'candidate', selected: inside[0], autoConfirm: false };
  if ((inside.length ? inside : items).every((item) => item.incomplete))
    return { state: 'incomplete', autoConfirm: false };
  return { state: 'choice', autoConfirm: false };
}
export type CameraState = { center: [number, number]; pitch: number; bearing: number; zoom: number };
export type EditorMap = {
  anchor: Anchor;
  design?: Design;
  live: boolean;
  plan: boolean;
  ro: boolean;
  mode: 'inspect' | 'select' | 'draw' | 'adjust' | 'door' | 'furnish' | 'visit';
  showEdges?: boolean;
  draft?: Point[];
  ring?: Point[];
  candidate?: Candidate;
  selected?: number;
  zone?: string;
  objectIds?: string[];
  roomId?: string;
  interior?: boolean;
  alternatives?: Polygon[];
  session?: string;
  placementKind?: string;
  cut?: boolean;
  snap?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  expanded?: boolean;
  version?: number;
  camera?: CameraState;
  logo?: string;
};
export type EditorAction =
  | {
      kind: 'object';
      session: string;
      zone: string;
      id: string;
      point?: Point;
      rotation?: number;
      scale?: number;
      multi?: boolean;
    }
  | { kind: 'room'; session: string; zone: string; id: string; edge?: number; door?: Point }
  | {
      kind: 'command';
      action: 'cancel' | 'delete' | 'duplicate' | 'add' | 'objects' | 'live' | 'select' | 'room' | 'preview';
    }
  | { kind: 'point'; point: Point; index?: number }
  | { kind: 'candidates'; items: Candidate[]; tapped: boolean }
  | { kind: 'status'; status: 'loading' | 'ready' | 'error' | 'graphics' }
  | { kind: 'control'; control: 'plan' | 'undo' | 'redo' | 'expand' | 'retry' | 'finish' }
  | { kind: 'camera'; camera: CameraState };
export type EditorMapProps = { spec: EditorMap; onAction: (action: EditorAction) => void };

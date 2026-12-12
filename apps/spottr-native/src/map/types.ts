import type { Event } from '../data/events';
import type { Coordinate, Point } from '@packages/app-core/maps/geometry';
import type { MapScreenRect } from '@packages/app-core/maps/discoveryMarkers';
export type EventMapProps = {
  events: Event[]; center: Coordinate; zoom: number; location: Coordinate | null; selected: string | null;
  now?:number; scope?:string; slotContext?:string;
  onGroup: (ids: string[], frontId?: string) => void;
  onSelect: (id: string | null) => void;
  onViewport: (center: Coordinate, zoom: number) => void;
  onSelectedPoint: (point: Point | null) => void;
  /** The containing map screen presents one compact notice for all failures. */
  onErrorChange?: (failed: boolean) => void;
  attributionBottom?: number;
  layoutBottom?: number;
  obstacles?: readonly MapScreenRect[];
  focus?: { id: string; revision: number; visibleOnly?:boolean } | null;
};

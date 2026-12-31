import { defaultDesign, type Design, type Point } from '../maps/venues';
import { venueObjects, explicitLayout, finishes, schemes } from '../maps/venueScene';
import {
  distance,
  containsPoint,
  unionArea,
  accessError,
  fitEntrance,
  projectDoor,
  geometryError,
  occupancy,
  polygonArea,
  segmentKey,
  syncGeometry,
  upgradeDesign,
  validPolygon,
  zonePolygons,
  type Appearance,
  type Polygon,
  type Zone,
} from '../maps/venueGeometry';
import {
  classifyBuildings,
  type CameraState,
  type Candidate,
  type EditorMap,
  type EditorAction,
} from './editorMap';
import {
  splitFootprint,
  makeSpace,
  edges,
  objectIssue,
  findFree,
  normalize,
  relocateSpace,
  sizes,
  box,
  nearestEdge,
  type Furniture,
  type Space,
} from '../maps/venueLayout';
import type { Control, Workspace } from './domain';

export type SaveAction = 'draft' | 'publish' | 'restore' | 'unpublish';
export type ViewState = { camera?: CameraState; tab: number; zone?: string; plan: boolean; styleTab: number };
const order = [1, 3, 2, 0, 4];
const unit = (n: number) => String(Math.round(n * 10) / 10);
const names = [
  'canopy',
  'plants',
  'steps',
  'bar',
  'tables',
  'pool',
  'dj',
  'carpet',
  'ropes',
  'pergola',
  'lounge',
  'palms',
  'umbrellas',
  'chairs',
  'lamps',
  'skylight',
];
const furniture = [
  'bar',
  'tables',
  'pool',
  'dj',
  'pergola',
  'lounge',
  'palms',
  'umbrellas',
  'chairs',
  'plants',
  'floorTiles',
  'stool',
];
const labels = [
  'Copertină',
  'Plante',
  'Trepte',
  'Bar',
  'Mese',
  'Piscină',
  'Pupitru DJ',
  'Covor',
  'Cordoane de acces',
  'Pergolă',
  'Canapele',
  'Palmieri',
  'Umbrele',
  'Șezlonguri',
  'Lămpi',
  'Luminator',
];
const english = [
  'Canopy',
  'Plants',
  'Steps',
  'Bar',
  'Tables',
  'Pool',
  'DJ booth',
  'Carpet',
  'Queue ropes',
  'Pergola',
  'Sofas',
  'Palms',
  'Umbrellas',
  'Sun loungers',
  'Lamps',
  'Skylight',
];
const label = (kind: string, ro: boolean) =>
  kind === 'floorTiles'
    ? ro
      ? 'Ring de dans'
      : 'Dance floor'
    : kind === 'stool'
      ? ro
        ? 'Scaun'
        : 'Stool'
      : ((ro ? labels : english)[names.indexOf(kind)] ?? (ro ? 'Obiect' : 'Object'));
type Drawing =
  | 'room'
  | 'rectangle'
  | 'split'
  | 'keep'
  | 'front'
  | 'building'
  | 'part'
  | 'outdoor'
  | 'hole'
  | 'annex'
  | 'extend';
export class VenueStudio {
  design: Design;
  past: Design[] = [];
  future: Design[] = [];
  tab = 1;
  styleTab = 0;
  selected = 0;
  zone?: string;
  camera?: CameraState;
  live = true;
  plan = true;
  dirty = false;
  expanded = false;
  cut = false;
  snap = true;
  mode: EditorMap['mode'] = 'select';
  status: 'ready' | 'loading' | 'error' | 'graphics' = 'loading';
  private objectIds: string[] = [];
  private multiple = false;
  private roomId?: string;
  private interior = false;
  private wallIndex = 0;
  private sequence = 0;
  private parts?: Polygon[];
  private pendingBuilding?: Candidate;
  private removeZone?: string;
  private proposal?: Furniture[];
  private proposedId?: string;
  private viewLevel?: number;
  private previewing = false;
  get hasSelection() {
    return !!this.roomId || !!this.objectIds.length || this.previewing;
  }
  private warning = '';
  private ro = false;
  private retry = 0;
  private drawing?: Drawing;
  private line: Point[] = [];
  private drawHistory: Point[][] = [];
  private candidates: Candidate[] = [];
  private candidate?: Candidate;
  private object = 'tables';
  private face = 0;
  private polygon = 0;
  private hole = -1;
  constructor(
    readonly space: Workspace,
    private update: () => void,
    private save: (mode: SaveAction, version?: number) => void,
    private leave: () => void = () => {},
  ) {
    const venue = space.venue;
    this.design = space.draft
      ? upgradeDesign(space.draft, venue)
      : {
          ...defaultDesign(),
          schemaVersion: 2,
          geometryRevision: 1,
          anchor: {
            latitude: venue.latitude,
            longitude: venue.longitude,
            locationRevision: venue.locationRevision,
            axes: 'ENU',
            units: 'm',
          },
          footprint: [],
          zones: [],
          levels: 1,
          side: -1,
          fraction: 0,
          sign: Array.from(venue.name).slice(0, 32).join(''),
        };
    if (this.design.footprint.length) {
      this.tab = 0;
      this.mode = 'inspect';
      this.plan = false;
    }
  }
  private t = (ro: string, en: string) => (this.ro ? ro : en);
  private get active() {
    return this.design.zones?.find((z) => z.id === this.zone) ?? this.design.zones?.[0];
  }
  private get shapes() {
    return this.tab === 1 && this.design.host
      ? this.design.host.polygons
      : this.active
        ? zonePolygons(this.design, this.active)
        : [];
  }
  private get shape() {
    return this.shapes[this.polygon] ?? this.shapes[0];
  }
  private get ring() {
    if (this.room && this.tab === 3 && this.mode === 'adjust') return this.room.footprint.outer;
    return this.shape?.holes[this.hole] ?? this.shape?.outer ?? [];
  }
  get view(): ViewState {
    return {
      camera: this.camera,
      tab: this.tab,
      zone: this.active?.id,
      plan: this.plan,
      styleTab: this.styleTab,
    };
  }
  restoreView(view: ViewState) {
    if (view.camera) this.camera = view.camera;
    if (this.design.footprint.length) {
      this.tab = view.tab;
      this.zone = view.zone;
      this.styleTab = view.styleTab;
      this.plan = view.plan;
      this.mode = 'inspect';
    }
  }
  private get session() {
    return this.space.venue.id + '.' + this.sequence;
  }
  private get room() {
    return this.active?.spaces?.find((r) => r.id === this.roomId);
  }
  private fresh(prefix: string) {
    const used = new Set([
      ...venueObjects(this.design).map((o) => o.id),
      ...this.design.zones!.flatMap((z) => [z.id, ...(z.spaces ?? []).map((r) => r.id)]),
    ]);
    let n = 1;
    while (used.has(prefix + n) || [...used].some((id) => id?.startsWith(prefix + n + '-'))) n++;
    return prefix + n;
  }
  private selectObject(id: string, multi = false) {
    const obj = venueObjects(this.design).find((o) => o.id === id && o.zoneId === this.active?.id);
    if (!obj) return;
    const ids = this.objectIds;
    this.objectIds =
      multi || this.multiple ? (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]) : [id];
    this.mode = 'inspect';
    this.tab = 0;
    this.styleTab = 3;
    this.cut = this.active?.kind === 'indoor';
    this.roomId = this.active?.spaces?.find((r) => containsPoint(r.footprint, obj.point))?.id;
    this.interior = !!this.roomId;
    this.warning = '';
    this.update();
  }
  private chooseRoom(id?: string) {
    this.roomId = id;
    this.objectIds = [];
    this.interior = !!id;
    this.wallIndex = 0;
    this.mode = 'inspect';
    this.tab = 3;
    this.cut = this.active?.kind === 'indoor';
    this.warning = '';
    this.update();
  }
  private saveRoom(room: Space) {
    const z = this.active!;
    const spaces = [...(z.spaces ?? [])];
    const index = spaces.findIndex((r) => r.id === room.id);
    if (index < 0) spaces.push(room);
    else spaces[index] = room;
    const d = explicitLayout(this.design);
    if (this.edit({ ...d, zones: d.zones!.map((v) => (v === z ? { ...z, spaces } : v)) }, true)) {
      this.line = [];
      this.drawing = undefined;
      this.parts = undefined;
      if (index < 0) this.chooseRoom(room.id);
      else this.wallIndex = Math.min(this.wallIndex, room.footprint.outer.length - 1);
      return true;
    }
    return false;
  }
  private createRoom(p: Polygon) {
    const z = this.active!,
      d = this.design;
    if (!validPolygon(p) || p.holes.length)
      return this.message('Alege o parte fără goluri.', 'Choose a section without holes.');
    const height = z.kind === 'indoor' ? Math.min(3.2, d.host!.levelHeights[z.level]! - 0.1) : 3.2;
    const room = makeSpace(this.fresh('room-'), p, zonePolygons(d, z), height);
    if (this.saveRoom(room) && !room.door)
      this.message('Alege un perete pentru acces.', 'Choose a wall for access.');
  }
  private commitObjects(objects: Furniture[], selection = this.objectIds) {
    const d = explicitLayout(this.design);
    if (objects.length > 128) return this.message('Maximum 128 de obiecte.', 'Maximum 128 objects.');
    for (const obj of objects.filter((o) => selection.includes(o.id!))) {
      const issue = objectIssue(d, obj, objects);
      if (issue) {
        const [code, id] = issue.split(':');
        const other = objects.find((o) => o.id === id);
        const title = (v: Furniture) => label(v.kind, this.ro) + ' ' + (objects.indexOf(v) + 1);
        return this.message(
          title(obj) + ' · ' + reason(code!, true) + (other ? ' ' + title(other) : ''),
          title(obj) + ' · ' + reason(code!, false) + (other ? ' ' + title(other) : ''),
        );
      }
    }
    if (this.edit({ ...d, appearance: { ...d.appearance, objects } })) {
      this.objectIds = selection;
      this.tab = 0;
      this.styleTab = 3;
      this.mode = 'inspect';
      if (this.roomId && objects.some((o) => o.kind === 'bar' && selection.includes(o.id!)))
        this.plan = false;
      this.update();
    }
  }
  private transform(patch: Partial<Furniture>, pivot = this.objectIds[0]) {
    const all = venueObjects(this.design),
      item = all.find((o) => o.id === pivot);
    if (!item || !this.objectIds.includes(pivot!)) return;
    if (patch.locked === undefined && all.some((o) => o.locked && this.objectIds.includes(o.id!)))
      return this.message('Deblochează selecția.', 'Unlock the selection.');
    const dx = (patch.point?.x ?? item.point.x) - item.point.x,
      dy = (patch.point?.y ?? item.point.y) - item.point.y;
    const angle = (((patch.rotation ?? item.rotation) - item.rotation) * Math.PI) / 180;
    this.commitObjects(
      all.map((o) => {
        if (!this.objectIds.includes(o.id!)) return o;
        const x = o.point.x - item.point.x,
          y = o.point.y - item.point.y;
        return {
          ...o,
          ...patch,
          rotation: normalize(o.rotation + (angle * 180) / Math.PI),
          point: {
            x: item.point.x + dx + x * Math.cos(angle) - y * Math.sin(angle),
            y: item.point.y + dy + y * Math.cos(angle) + x * Math.sin(angle),
          },
        };
      }),
    );
  }
  private objectCommand(action: 'duplicate' | 'delete') {
    const all = venueObjects(this.design),
      selected = all.filter((o) => this.objectIds.includes(o.id!));
    if (!selected.length || selected.some((o) => o.locked)) return;
    if (action === 'delete')
      return this.commitObjects(
        all.filter((o) => !selected.includes(o)),
        [],
      );
    const id = this.fresh('copy-');
    for (let i = 1; i <= 180; i++) {
      const r = 1.35 * Math.sqrt(i),
        dx = r * Math.cos(i * 2.4),
        dy = r * Math.sin(i * 2.4);
      const copies = selected.map((o, j) => ({
        ...o,
        id: id + '-' + j,
        point: { x: o.point.x + dx, y: o.point.y + dy },
      }));
      if (copies.every((o) => !objectIssue(this.design, o, all)))
        return this.commitObjects(
          [...all, ...copies],
          copies.map((o) => o.id),
        );
    }
    this.message('Nu există spațiu liber în apropiere.', 'No free space nearby.');
  }
  private centralBar() {
    const area = this.room?.footprint ?? this.shape;
    if (!area) return;
    const longest = edges(area).sort((a, b) => b.len - a.len)[0]!;
    const axis = Math.atan2(longest.b.y - longest.a.y, longest.b.x - longest.a.x);
    const parallel = edges(area).filter(
      (e) => Math.abs(((e.b.x - e.a.x) * Math.cos(axis) + (e.b.y - e.a.y) * Math.sin(axis)) / e.len) > 0.93,
    );
    const radians =
      Math.atan2(
        parallel.reduce((s, e) => s + Math.sin(2 * Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x)) * e.len, 0),
        parallel.reduce((s, e) => s + Math.cos(2 * Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x)) * e.len, 0),
      ) / 2;
    const rotation = (radians * 180) / Math.PI;
    const objects = venueObjects(this.design);
    const bar: Furniture = {
      id: this.fresh('bar-'),
      kind: 'bar',
      bar: 'island',
      rotation,
      scale: 1,
      zoneId: this.active!.id,
      point: longest.at(0.5),
    };
    // Prefer the actual centre before proposing a different position. Objects
    // already clear of that spot must keep both their coordinates and IDs.
    const center = findFree(this.design, bar, [], area);
    if (!center)
      return this.message(
        'Nu încape un bar central. Alege alt loc.',
        'A central bar won’t fit. Choose another spot.',
      );
    if (!objectIssue(this.design, center, objects))
      return this.commitObjects([...objects, center], [center.id!]);
    const fixed = objects.filter((o) => o.locked || !containsPoint(area, o.point));
    const proposal = findFree(this.design, bar, fixed, area);
    if (proposal) {
      const conflicts = objects.filter((o) => objectIssue(this.design, o, [proposal]));
      const next = objects.filter((o) => !conflicts.includes(o));
      next.push(proposal);
      for (const o of conflicts) {
        const replacement = findFree(this.design, o, next);
        if (!replacement)
          return this.message('Nu încape. Mută întâi mobilierul.', 'Move furniture to make room.');
        next.push(replacement);
      }
      if (!conflicts.length) return this.commitObjects(next, [proposal.id!]);
      this.proposal = [...objects.map((o) => next.find((v) => v.id === o.id)!), proposal];
      this.proposedId = proposal.id;
      this.update();
      return;
    }
    this.message('Nu încape un bar central. Alege alt loc.', 'A central bar won’t fit. Choose another spot.');
  }
  private beginFurniture() {
    this.mode = 'furnish';
    this.tab = 0;
    this.styleTab = 3;
    this.objectIds = [];
    this.cut = this.active?.kind === 'indoor';
    this.warning = '';
    this.update();
  }
  private go(tab: number) {
    this.objectIds = [];
    this.interior = false;
    this.roomId = undefined;
    this.multiple = false;
    this.parts = undefined;
    this.removeZone = undefined;
    this.pendingBuilding = undefined;
    this.proposal = undefined;
    this.warning = '';
    this.candidate = undefined;
    this.tab = tab;
    this.polygon = 0;
    this.hole = -1;
    this.mode = tab === 1 && !this.design.footprint.length ? 'select' : 'inspect';
    this.selected = 0;
    this.cut = false;
    this.plan = ![0, 4].includes(tab);
    this.drawing = undefined;
    this.line = [];
    this.update();
  }
  private message = (a: string, b: string) => {
    this.warning = this.t(a, b);
    this.update();
  };
  private edit = (patch: Partial<Design>, geometric = false) => {
    const old = this.design;
    const next = syncGeometry({
      ...old,
      ...patch,
      ...(geometric ? { confirmed: false, geometryRevision: (old.geometryRevision ?? 0) + 1 } : {}),
    });
    if (geometric && next.appearance?.faces) {
      const keys = new Set(next.footprint.map((_, i) => segmentKey(next.footprint, i)));
      next.appearance = {
        ...next.appearance,
        faces: next.appearance.faces.filter((f) => keys.has(f.segment)),
      };
    }
    const problem = geometryError(next);
    if (problem) {
      this.warning = reason(problem, this.ro);
      this.update();
      return false;
    }
    this.past = [...this.past.slice(-39), old];
    this.future = [];
    this.design = next;
    this.sequence++;
    this.dirty = true;
    this.warning = '';
    if (old.entrance && !next.entrance)
      this.warning = this.t(
        'Alege din nou intrarea pe conturul modificat.',
        'Choose the entrance again on the changed outline.',
      );
    this.update();
    return true;
  };
  private look = (patch: Appearance) => this.edit({ appearance: { ...this.design.appearance, ...patch } });
  private undo(redo = false) {
    if (this.mode === 'draw') {
      this.parts = undefined;
      if (redo) {
        const line = this.drawHistory.pop();
        if (line) this.line = line;
      } else if (this.line.length) {
        this.drawHistory.push(this.line);
        this.line = this.line.slice(0, -1);
      }
      this.update();
      return;
    }
    this.removeZone = undefined;
    this.proposal = undefined;
    this.pendingBuilding = undefined;
    const next = (redo ? this.future : this.past).pop();
    if (!next) return;
    (redo ? this.past : this.future).push(this.design);
    this.design = next;
    this.sequence++;
    this.objectIds = [];
    this.roomId = undefined;
    this.interior = false;
    this.dirty = true;
    this.warning = '';
    this.selected = 0;
    this.candidate = undefined;
    if (!next.footprint.length) this.go(1);
    else this.update();
  }
  cancelMode() {
    if (this.previewing) {
      this.previewing = false;
      this.update();
      return true;
    }
    if (this.removeZone || this.proposal || this.pendingBuilding || this.parts) {
      this.removeZone = undefined;
      this.proposal = undefined;
      this.pendingBuilding = undefined;
      this.parts = undefined;
      this.update();
      return true;
    }
    if (this.mode === 'inspect' && (this.roomId || this.objectIds.length)) {
      this.objectIds = [];
      this.roomId = undefined;
      this.interior = false;
      this.update();
      return true;
    }
    if (this.expanded) {
      this.expanded = false;
      this.update();
      return true;
    }
    if (this.mode !== 'inspect' && (this.mode !== 'select' || this.design.footprint.length)) {
      this.go(this.tab);
      return true;
    }
    return false;
  }
  private draw(kind: Drawing) {
    this.drawing = kind;
    this.drawHistory = [];
    this.line = [];
    this.plan = true;
    this.mode = 'draw';
    this.warning = '';
    this.candidate = undefined;
    this.update();
  }
  private building(c: Candidate, confirmed = false) {
    const old = this.design.host?.polygons;
    if (old && unionArea(old, c.polygons) < 1e-5 && unionArea(c.polygons, old) < 1e-5) return this.go(1);
    if (!confirmed && (old || this.design.zones?.length)) {
      this.pendingBuilding = c;
      this.update();
      return;
    }
    const h = c.height ? c.height - c.base : 3.6;
    const levels = Math.min(60, Math.max(1, Math.round(h / 3.6))),
      height = Math.max(2.5, Math.min(8, h / levels));
    if (
      this.edit(
        {
          host: {
            polygons: c.polygons,
            source: c === this.candidate ? 'map' : 'manual',
            id: c.id,
            reference: c.group,
            revision: (this.design.host?.revision ?? 0) + 1,
            levelHeights: Array(levels).fill(height),
            base: c.base,
            confirmed: false,
            estimated: !!c.height,
          },
          levels,
          height,
          level: 0,
          placement: 'whole',
          zones: [],
          side: -1,
          entrance: undefined,
          appearance: { ...this.design.appearance, faces: [], objects: [], lightSides: undefined },
        },
        true,
      )
    )
      this.go(1);
  }
  private setZones(zones: Zone[], placement: Design['placement'], level: number) {
    const d = this.design;
    const objects = d.appearance?.objects?.filter((o) => zones.some((z) => z.id === o.zoneId));
    const drop = d.entrance?.zoneId && !zones.some((z) => z.id === d.entrance?.zoneId);
    const removed = (d.zones ?? []).find((z) => !zones.some((v) => v.id === z.id));
    if (removed && zones.length === d.zones!.length) return false;
    this.zone = zones.at(-1)?.id;
    return this.edit(
      {
        zones,
        placement,
        level: Math.max(0, Math.min(level, d.levels - 1)),
        appearance: { ...d.appearance, objects },
        ...(drop ? { side: -1, entrance: undefined } : {}),
      },
      true,
    );
  }
  private placement(kind: Design['placement'], floor = this.design.level, append = false) {
    const d = this.design;
    if (kind === 'outdoor') {
      this.draw('outdoor');
      return;
    }
    if (!d.host) return this.go(1);
    const level = kind === 'upper' ? floor : kind === 'top' ? d.levels - 1 : kind === 'roof' ? d.levels : 0;
    const existing = d.zones ?? [];
    const additions: Zone[] = [];
    for (let i = level; i < (kind === 'whole' ? d.levels : level + 1); i++) {
      const type = kind === 'roof' ? 'roof' : 'indoor';
      const current = existing.find((z) => z.kind === type && z.level === i);
      if (current) {
        this.zone = current.id;
        continue;
      }
      additions.push({
        id: this.fresh(type + '-' + i + '-'),
        kind: type,
        level: i,
        whole: true,
        polygons: [],
      });
    }
    if (!additions.length) {
      this.viewLevel = undefined;
      this.update();
      return;
    }
    if (existing.length && !append) {
      this.viewLevel = kind === 'whole' ? -1 : level;
      this.update();
      return;
    }
    this.viewLevel = undefined;
    this.setZones([...existing, ...additions], kind, level);
  }
  private reshape(polygons: Polygon[]) {
    const d = this.design,
      z = this.active;
    if (this.tab === 1 && d.host)
      return this.edit(
        {
          host: {
            ...d.host,
            revision: d.host.revision + 1,
            source: 'manual',
            id: undefined,
            confirmed: false,
            polygons,
          },
        },
        true,
      );
    if (!z) return false;
    return this.edit({ zones: d.zones!.map((v) => (v === z ? { ...z, whole: false, polygons } : v)) }, true);
  }
  private replaceRing(ring: Point[]) {
    const p = this.shape;
    if (!p) return;
    if (this.room && this.mode === 'adjust' && this.tab === 3)
      return this.saveRoom(relocateSpace(this.room, { outer: ring, holes: [] }));
    return this.reshape(
      this.shapes.map((s) =>
        p !== s
          ? s
          : this.hole < 0
            ? { ...p, outer: ring }
            : { ...p, holes: p.holes.map((h, i) => (i === this.hole ? ring : h)) },
      ),
    );
  }
  private finish() {
    const polygon: Polygon = { outer: this.line, holes: [] },
      d = this.design;
    if (!validPolygon(polygon))
      return this.message(
        'Închide un contur valid, fără laturi încrucișate.',
        'Close a valid outline without crossing edges.',
      );
    if (this.drawing === 'room') return this.createRoom(polygon);
    if (this.drawing === 'building')
      return this.building({
        polygons: [polygon],
        base: 0,
        distance: 0,
        inside: false,
        incomplete: false,
        part: false,
      });
    if (this.drawing === 'outdoor') {
      const zones = d.zones ?? [];
      let i = 1;
      while (zones.some((z) => z.id === 'garden-' + i)) i++;
      if (
        !this.setZones(
          [...zones, { id: 'garden-' + i, kind: 'outdoor', level: 0, whole: false, polygons: [polygon] }],
          'outdoor',
          0,
        )
      )
        return;
    } else if (this.drawing === 'hole') {
      if (
        !this.reshape(
          this.shapes.map((p) => (p === this.shape ? { ...p, holes: [...p.holes, this.line] } : p)),
        )
      )
        return;
    } else if (!this.reshape(this.drawing === 'part' ? [polygon] : [...this.shapes, polygon])) return;
    this.go(3);
  }
  private snapped(p: Point) {
    if (!this.snap) return p;
    let best = 0.55,
      q = p;
    const rings = this.design.host?.polygons.flatMap((s) => [s.outer, ...s.holes]) ?? [];
    for (const ring of rings)
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!,
          l = distance(a, b);
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l)));
        const v = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        if (distance(p, a) < 0.55) {
          best = 0;
          q = a;
        }
        if (distance(p, v) < best) {
          best = distance(p, v);
          q = v;
        }
      });
    const a = this.line.at(-1);
    return q !== p || !a
      ? q
      : { x: Math.abs(p.x - a.x) < 0.32 ? a.x : p.x, y: Math.abs(p.y - a.y) < 0.32 ? a.y : p.y };
  }
  private door(
    side: number,
    t: number,
    width = this.design.width,
    polygon = this.design.entrance?.polygon ?? 0,
    zoneId = this.design.entrance?.zoneId,
  ) {
    const d = this.design;
    const ring =
      (zoneId ? d.zones?.find((z) => z.id === zoneId)?.polygons : d.host?.polygons)?.[polygon]?.outer ??
      d.footprint;
    const hit = fitEntrance(ring, side, t, width);
    if (!hit)
      return this.message(
        'Latura este prea scurtă. Redu lățimea sau alege altă latură.',
        'Edge too short. Reduce the width or choose another edge.',
      );
    this.edit(
      syncGeometry({ ...d, entrance: undefined, side, width, fraction: hit.fraction }, polygon, zoneId),
      true,
    );
  }
  private point(pt: Point, index?: number) {
    const d = this.design;
    if (this.mode === 'draw') {
      if (this.parts) {
        const part = this.parts.find((p) => containsPoint(p, pt));
        if (!part) return;
        if (this.drawing === 'keep') {
          if (this.reshape([part])) this.go(3);
          return;
        }
        return this.createRoom(part);
      }
      if (this.shape && (this.drawing === 'split' || this.drawing === 'keep')) {
        const hit = nearestEdge(this.shape.outer, pt);
        if (this.snap) {
          const vertex = this.shape.outer.find((v) => distance(v, hit.q) < 0.35);
          if (vertex) hit.q = vertex;
          else if (this.line.length) {
            // Snap nearly horizontal and vertical chords to a true intersection
            // with the chosen edge, including a sloping outer perimeter.
            const origin = this.line[0]!,
              ring = this.shape.outer;
            const a = ring[hit.i]!,
              b = ring[(hit.i + 1) % ring.length]!;
            for (const axis of ['x', 'y'] as const) {
              if (Math.abs(origin[axis] - hit.q[axis]) > 0.35 || Math.abs(b[axis] - a[axis]) < 1e-6) continue;
              const t = (origin[axis] - a[axis]) / (b[axis] - a[axis]);
              if (t >= 0 && t <= 1) hit.q = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
            }
          }
        }
        if (!this.line.length) {
          this.line = [hit.q];
          this.update();
          return;
        }
        this.parts = splitFootprint(this.shape, this.line[0]!, hit.q);
        if (!this.parts)
          return this.message(
            'Linia trebuie să separe două părți valide.',
            'Choose a cut that separates two valid parts.',
          );
        this.line.push(hit.q);
        this.warning = '';
        this.update();
        return;
      }
      if (this.drawing === 'rectangle' && this.line.length === 2) {
        const [a, b] = this.line as [Point, Point],
          l = distance(a, b);
        if (l < 1) return;
        const x = (a.y - b.y) / l,
          y = (b.x - a.x) / l,
          h = (pt.x - a.x) * x + (pt.y - a.y) * y;
        return this.createRoom(
          box(
            { x: (a.x + b.x + x * h) / 2, y: (a.y + b.y + y * h) / 2 },
            (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
            l,
            Math.abs(h),
          ),
        );
      }
      if (this.drawing === 'front' && this.shape) {
        const r = this.shape.outer;
        if (this.line.length < 2) {
          const i = nearestEdge(r, this.line[0] ?? pt).i;
          const a = r[i]!,
            b = r[(i + 1) % r.length]!;
          const near = nearestEdge([a, b], pt);
          this.line.push(near.q);
          this.update();
          return;
        }
        const [a, b] = this.line as [Point, Point],
          len = distance(a, b);
        if (len < 1) return;
        const nx = (a.y - b.y) / len,
          ny = (b.x - a.x) / len,
          h = (pt.x - a.x) * nx + (pt.y - a.y) * ny;
        const shape = {
          outer: [a, b, { x: b.x + nx * h, y: b.y + ny * h }, { x: a.x + nx * h, y: a.y + ny * h }],
          holes: [],
        };
        if (this.reshape([shape])) this.go(3);
        return;
      }
      const next = this.snapped(pt);
      if (this.line.length > 2 && distance(next, this.line[0]!) < 0.6) return this.finish();
      this.line = [...this.line, next];
      this.drawHistory = [];
      this.warning = '';
      this.update();
    } else if (this.mode === 'adjust' && index !== undefined) {
      this.selected = index;
      if (distance(this.ring[index]!, pt) < 0.01) return this.update();
      this.replaceRing(this.ring.map((v, i) => (i === index ? (this.tab === 1 ? pt : this.snapped(pt)) : v)));
    } else if (this.mode === 'door') {
      const rings = [
        ...(d.host?.polygons ?? []).map((p, i) => ({ p, i, id: '' })),
        ...(d.zones ?? [])
          .filter((z) => z.kind === 'outdoor')
          .flatMap((z) => z.polygons.map((p, i) => ({ p, i, id: z.id }))),
      ];
      const options = rings
        .flatMap(({ p, i, id }) => {
          const fit = projectDoor(p.outer, pt, d.width, 2);
          return fit ? [{ fit, i, id }] : [];
        })
        .sort((a, b) => distance(a.fit.point, pt) - distance(b.fit.point, pt));
      const opt = options[0];
      if (opt) this.door(opt.fit.side, opt.fit.fraction, d.width, opt.i, opt.id);
      else
        this.message('Atinge o latură exterioară suficient de lungă.', 'Choose a long enough exterior edge.');
    } else if (this.mode === 'furnish' && this.active) {
      const obj = {
        id: this.fresh('item-'),
        kind: this.object,
        point: pt,
        zoneId: this.active.id,
        rotation: 0,
        scale: 1,
      };
      this.commitObjects([...venueObjects(d), obj], [obj.id]);
    }
  }
  onAction = (a: EditorAction) => {
    if (this.previewing && a.kind !== 'camera' && a.kind !== 'status' && a.kind !== 'command') return;
    if (
      (this.proposal || this.pendingBuilding || this.removeZone) &&
      a.kind !== 'camera' &&
      a.kind !== 'status'
    ) {
      if (a.kind === 'command' && a.action === 'cancel') this.cancelMode();
      return;
    }
    if (a.kind === 'command') {
      if (this.previewing && !['preview', 'live', 'cancel'].includes(a.action)) return;
      switch (a.action) {
        case 'preview':
          this.previewing = !this.previewing;
          this.update();
          break;
        case 'cancel':
          this.cancelMode();
          break;
        case 'delete':
        case 'duplicate':
          this.objectCommand(a.action);
          break;
        case 'add':
          if (this.active) this.beginFurniture();
          break;
        case 'objects':
          this.go(0);
          this.styleTab = 3;
          this.update();
          break;
        case 'live':
          this.live = !this.live;
          this.update();
          break;
        case 'room':
          if (this.active) {
            this.tab = 3;
            this.draw('room');
          }
          break;
        case 'select':
          this.go(0);
          break;
      }
      return;
    }
    if (a.kind === 'object' || a.kind === 'room') {
      if (a.session !== this.session || a.zone !== this.active?.id || this.mode === 'visit' || this.proposal)
        return;
      if (a.kind === 'object') {
        if (!a.point && a.rotation === undefined && a.scale === undefined)
          return this.selectObject(a.id, a.multi);
        if (!this.objectIds.includes(a.id)) return;
        return this.transform(
          {
            ...(a.point ? { point: a.point } : {}),
            ...(a.rotation !== undefined ? { rotation: a.rotation } : {}),
            ...(a.scale !== undefined ? { scale: a.scale } : {}),
          },
          a.id,
        );
      }
      const room = this.active?.spaces?.find((r) => r.id === a.id);
      if (!room) return;
      if (a.door && room.door) {
        const edge = edges(room.footprint).find((e) => e.segment === room.door!.segment);
        if (edge) this.saveRoom({ ...room, door: { ...room.door, fraction: edge.fraction(a.door) } });
        return;
      }
      this.chooseRoom(a.id);
      this.wallIndex = a.edge ?? 0;
      this.update();
      return;
    }
    if (a.kind === 'camera') {
      if (!this.previewing) this.camera = a.camera;
      return;
    }
    if (a.kind === 'point') return this.point(a.point, a.index);
    if (a.kind === 'candidates') {
      this.candidates = a.items;
      this.candidate =
        classifyBuildings(a.items).selected ??
        (a.tapped ? a.items.find((i) => !i.incomplete && i.distance < 1) : undefined);
    } else if (a.kind === 'status') this.status = a.status;
    else if (a.control === 'undo' || a.control === 'redo') return this.undo(a.control === 'redo');
    else if (a.control === 'plan') this.plan = !this.plan;
    else if (a.control === 'expand') this.expanded = !this.expanded;
    else if (a.control === 'finish') return this.finish();
    this.update();
  };
  get canPublish() {
    return (
      this.space.role !== 'designer' &&
      !geometryError(this.design, true) &&
      !accessError(this.design) &&
      !this.proposal
    );
  }
  primary() {
    if (this.proposal || this.pendingBuilding || this.removeZone) return;
    if (this.space.role === 'designer') return this.save('draft');
    if (this.tab !== 4) return this.go(4);
    if (this.canPublish) this.save('publish');
  }

  controls(ro: boolean): Control[] {
    this.ro = ro;
    const { t, design: d, active: z } = this,
      h = d.host,
      ap = d.appearance ?? {};
    const out: Control[] = [];
    const row = (text: string, press: () => void, note?: string) =>
      out.push({ kind: 'row', text, press, note });
    const hint = (text: string) => out.push({ kind: 'hint', text });
    const chips = (
      labels: string[],
      selected: number,
      choose: (i: number) => void,
      compact = false,
      variant?: 'steps' | 'styles',
    ) =>
      out.push({
        kind: 'chips',
        compact,
        variant,
        items: labels.map((label, i) => ({ label, active: i === selected, press: () => choose(i) })),
      });
    const toggle = (label: string, on: boolean, change: (value: boolean) => void) =>
      out.push({ kind: 'row', text: label, toggle: on, press: () => change(!on) });
    const range = (
      text: string,
      value: number,
      min: number,
      max: number,
      step: number,
      change: (n: number) => void,
    ) => out.push({ kind: 'range', text, min, max, step, value, change });
    const mode = (mode: EditorMap['mode']) => {
      this.plan = true;
      this.mode = mode;
      this.update();
    };
    const spec: EditorMap = {
      showEdges: this.tab === 2,
      anchor: d.anchor!,
      design: this.proposal ? { ...explicitLayout(d), appearance: { ...ap, objects: this.proposal } } : d,
      session: this.session,
      objectIds: this.objectIds,
      roomId: this.roomId,
      interior: this.interior,
      alternatives: this.parts,
      placementKind: this.mode === 'furnish' ? this.object : undefined,
      ro,
      plan: this.previewing ? false : this.plan,
      mode: this.previewing ? 'visit' : this.mode,
      zone: z?.id,
      expanded: this.expanded || this.previewing,
      live: this.live,
      camera: this.camera,
      ring: this.ring,
      selected: this.selected,
      cut: this.cut,
      candidate: this.candidate,
      draft: this.line,
      canUndo: !!(this.mode === 'draw' ? this.line : this.past).length,
      canRedo: !!(this.mode === 'draw' ? this.drawHistory : this.future).length,
      version: this.retry,
      logo: this.space.program?.find((v) => v.eventId === ap.logoEventId)?.event?.bannerUrl,
    };
    out.push({
      kind: 'preview',
      preview: { spec, onAction: this.onAction, design: d, commit: (next) => this.edit(next) },
    });
    if (this.status === 'error' || this.status === 'graphics') {
      hint(
        this.status === 'error'
          ? t(
              'Nu am putut încărca harta. Pinul rămâne disponibil.',
              'Map unavailable. The pin remains available.',
            )
          : t('3D indisponibil. Reîncearcă sau folosește planul.', '3D unavailable. Retry or use plan view.'),
      );
      row(t('Reîncearcă', 'Retry'), () => {
        this.status = 'loading';
        this.retry++;
        this.update();
      });
    }
    if (this.warning) out.push({ kind: 'warning', text: this.warning });
    const removedZone = d.zones?.find((v) => v.id === this.removeZone);
    if (removedZone) {
      const count = venueObjects(d).filter((o) => o.zoneId === removedZone.id).length;
      hint(
        t('Elimini zona cu ', 'Remove area including ') +
          count +
          t(' obiecte și ', ' items and ') +
          (removedZone.spaces?.length ?? 0) +
          t(' încăperi?', ' rooms?'),
      );
      row(t('Anulează', 'Cancel'), () => {
        this.removeZone = undefined;
        this.update();
      });
      row(t('Confirmă eliminarea', 'Confirm removal'), () => {
        const remaining = d.zones!.filter((v) => v !== removedZone);
        const last = remaining.at(-1)!;
        this.removeZone = undefined;
        this.setZones(
          remaining,
          last.kind === 'indoor' ? (last.level ? 'upper' : 'ground') : last.kind,
          last.level,
        );
      });
      return out;
    }
    if (this.pendingBuilding) {
      const pending = this.pendingBuilding;
      hint(
        t(
          'Schimbarea clădirii va elimina zonele, intrarea și mobilierul.',
          'Replacing the building clears its areas, entrance and furniture.',
        ),
      );
      hint(
        (d.zones?.length ?? 0) +
          t(' zone · ', ' areas · ') +
          venueObjects(d).length +
          t(' obiecte', ' objects'),
      );
      row(t('Înapoi', 'Back'), () => {
        this.pendingBuilding = undefined;
        this.update();
      });
      row(t('Aplică schimbarea', 'Apply change'), () => this.building(pending, true));
      return out;
    }
    if (this.proposal) {
      const next = this.proposal,
        old = venueObjects(d);
      const moved = old.filter((v) => !next.includes(v));
      const n = moved.length;
      const noun = moved.every((v) => v.kind === 'lounge')
        ? n === 1
          ? t(' canapea', ' sofa')
          : t(' canapele', ' sofas')
        : n === 1
          ? t(' obiect', ' item')
          : t(' obiecte', ' objects');
      row(t('Repoziționează ', 'Reposition ') + n + noun, () => {
        this.proposal = undefined;
        this.commitObjects(next, [this.proposedId!]);
      });
      row(t('Aleg eu locul', 'Choose a spot'), () => {
        this.proposal = undefined;
        this.object = 'bar';
        this.beginFurniture();
      });
      row(t('Anulează', 'Cancel'), () => {
        this.proposal = undefined;
        this.update();
      });
      return out;
    }
    if (this.mode === 'draw' && ['split', 'rectangle', 'keep', 'front'].includes(this.drawing ?? '')) {
      hint(
        this.parts
          ? t('Atinge partea dorită.', 'Tap the section to keep.')
          : this.drawing === 'front' || this.drawing === 'rectangle'
            ? t('Atinge capetele laturii, apoi adâncimea.', 'Tap both ends of a side, then set the depth.')
            : t('Atinge două puncte pe contur.', 'Tap two points on the outline.'),
      );
      this.parts?.forEach((part, i) =>
        row(
          t('Partea ', 'Part ') + (i + 1),
          () => {
            if (this.drawing === 'keep') {
              if (this.reshape([part])) this.go(3);
            } else this.createRoom(part);
          },
          unit(polygonArea(part)) + ' m²',
        ),
      );
      row(t('Anulează desenul', 'Cancel drawing'), () => this.go(3));
      return out;
    }
    if (this.mode === 'draw') {
      hint(
        t(
          'Atinge colțurile pe hartă, apoi închide conturul.',
          'Tap corners on the map, then close the outline.',
        ),
      );
      if (this.line.length >= 3)
        row(
          t('Închide conturul', 'Close outline'),
          () => this.finish(),
          unit(polygonArea({ outer: this.line, holes: [] })) + ' m²',
        );
      toggle(t('Aliniere automată', 'Snap to walls'), this.snap, (v) => {
        this.snap = v;
        this.update();
      });
      row(t('Anulează desenul', 'Cancel drawing'), () => this.go(this.tab));
      return out;
    }
    if (this.mode === 'furnish') {
      chips(
        furniture.map((k) => label(k, ro)),
        furniture.indexOf(this.object),
        (i) => {
          this.object = furniture[i]!;
          this.update();
        },
      );
      hint(t('Atinge locul dorit. Lasă accesul liber.', 'Tap to place. Keep access clear.'));
      row(t('Anulează', 'Cancel'), () => this.go(0));
      return out;
    }
    const corner = () => {
      const r = this.ring,
        i = this.selected % r.length,
        a = r[i],
        b = r[(i + 1) % r.length];
      if (!a || !b) return;
      row(
        t('Adaugă un colț', 'Add corner'),
        () => {
          const next = [...r];
          next.splice(i + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
          this.replaceRing(next);
        },
        unit(distance(a, b)) + ' m',
      );
      if (this.mode !== 'adjust') return;
      chips(
        r.map((_, j) => String(j + 1)),
        i,
        (j) => {
          this.selected = j;
          this.update();
        },
      );
      if (r.length > 3)
        row(t('Șterge colțul', 'Delete vertex'), () => {
          if (this.replaceRing(r.filter((_, k) => k !== i))) this.selected = 0;
        });
      for (const shift of [-0.25, 0.25])
        row(t('Mută latura', 'Move edge') + ' ' + (shift > 0 ? '+' : '') + shift + ' m', () => {
          const k = shift / distance(a, b);
          this.replaceRing(
            r.map((v, j) =>
              j === i || j === (i + 1) % r.length
                ? { x: v.x + (b.y - a.y) * k, y: v.y - (b.x - a.x) * k }
                : v,
            ),
          );
        });
      if (this.tab === 3 && this.room) {
        row(t('Gata', 'Done'), () => this.chooseRoom(this.roomId));
        return;
      }
      if (this.shapes.length > 1)
        chips(
          this.shapes.map((_, j) => t('Corp ', 'Part ') + (j + 1)),
          this.polygon,
          (j) => {
            this.polygon = j;
            this.selected = 0;
            this.hole = -1;
            this.update();
          },
        );
      if (this.shape?.holes.length)
        chips(
          [t('Contur', 'Outline'), ...this.shape.holes.map((_, j) => t('Gol ', 'Hole ') + (j + 1))],
          this.hole + 1,
          (j) => {
            this.hole = j - 1;
            this.selected = 0;
            this.update();
          },
        );
      if (this.hole >= 0)
        row(t('Elimină golul', 'Remove hole'), () => {
          const p = this.shape!;
          if (
            this.reshape(
              this.shapes.map((s) =>
                s === p ? { ...p, holes: p.holes.filter((_, i) => i !== this.hole) } : s,
              ),
            )
          )
            this.hole = -1;
        });
      row(t('Decupează un gol', 'Cut a hole'), () => this.draw('hole'));
      toggle(t('Aliniere automată', 'Snap to walls'), this.snap, (v) => {
        this.snap = v;
        this.update();
      });
      row(t('Gata', 'Done'), () => this.go(this.tab));
    };
    if (this.mode === 'adjust') {
      hint(
        t('Trage un colț sau selectează latura de după el.', 'Drag a vertex or select its following edge.'),
      );
      corner();
      return out;
    }
    const steps = ro
      ? ['Clădire', 'Spațiu', 'Intrare', 'Aspect', 'Verificare']
      : ['Building', 'Space', 'Entry', 'Look', 'Review'];
    chips(steps, order.indexOf(this.tab), (i) => this.go(!d.footprint.length ? 1 : order[i]!), true, 'steps');
    const title = (v: Zone) =>
      v.kind === 'outdoor'
        ? t('Exterior', 'Outside')
        : v.kind === 'roof'
          ? t('Acoperiș', 'Roof')
          : v.level
            ? t('Etaj ', 'Floor ') + v.level
            : t('Parter', 'Ground');
    const titleZone = title;
    const summary = (v: Zone) => {
      const area = occupancy(d, v.level, v.kind);
      if (area)
        hint(
          [
            title(v),
            (h?.estimated ? '≈ ' : '') +
              unit(area.area) +
              (area.denominator ? t(' din ', ' of ') + unit(area.denominator) : '') +
              ' m²',
            area.percent !== undefined ? unit(area.percent) + '%' : '',
          ]
            .filter(Boolean)
            .join(' · '),
        );
    };
    if (this.tab === 1) {
      hint([this.space.venue.address, this.space.venue.city].filter(Boolean).join(' · '));
      if (this.mode === 'select') {
        const state = classifyBuildings(
          this.candidates,
          this.status === 'loading' ? 'loading' : this.status === 'error' ? 'unavailable' : 'ready',
        ).state;
        if (state === 'loading') hint(t('Se încarcă zona…', 'Loading nearby buildings…'));
        if (state === 'choice')
          hint(t('Alege clădirea pe hartă sau din listă.', 'Choose a building on the map or from the list.'));
        if (state === 'empty')
          hint(t('Nu am găsit o clădire. Poți desena conturul.', 'No building found. Draw an outline.'));
        if (state === 'incomplete')
          hint(t('Contur incomplet. Desenează forma reală.', 'Incomplete outline. Draw the real shape.'));
        const c = this.candidate;
        if (c) {
          hint(
            t('Clădire selectată', 'Building selected') +
              ' · ' +
              (c.address ?? t('Adresa căutată · ', 'Search address · ') + this.space.venue.address) +
              ' · ≈ ' +
              unit(c.polygons.reduce((n, p) => n + polygonArea(p), 0)) +
              ' m² · OpenMapTiles' +
              (c.height ? ' · ≈ ' + unit(c.height) + ' m' : ''),
          );
          if (c.simplified)
            hint(t('Contur simplificat. Verifică fiecare latură.', 'Simplified outline. Check each edge.'));
          const group = c.group && this.candidates.filter((v) => v.group === c.group && !v.incomplete);
          if (group && group.length > 1) {
            const polygons = group.flatMap((v) => v.polygons),
              area = unionArea(polygons);
            if (Math.abs(area - polygons.reduce((n, p) => n + polygonArea(p), 0)) < 1e-5)
              row(
                t('Toate corpurile', 'All sections'),
                () => this.building({ ...c, id: c.group, polygons }),
                unit(area) + ' m²',
              );
          }
          row(t('Folosește această clădire', 'Use this building'), () => this.building(c));
        }
        for (const [i, item] of this.candidates.entries())
          if (c !== item && !item.incomplete)
            row(
              (item.part ? t('Corp ', 'Part ') : t('Clădire ', 'Building ')) + (i + 1),
              () => {
                this.candidate = item;
                this.update();
              },
              unit(item.distance) +
                ' m · ≈ ' +
                unit(item.polygons.reduce((s, p) => s + polygonArea(p), 0)) +
                ' m²',
            );
        row(t('Desenez clădirea', 'Draw building'), () => this.draw('building'));
        row(t('În aer liber', 'Outdoors'), () => this.draw('outdoor'));
        if (d.footprint.length) row(t('Păstrează conturul', 'Keep outline'), () => this.go(1));
        else row(t('Doar pin', 'Pin only'), this.leave);
        return out;
      }
      if (h) {
        hint(
          (h.source === 'manual'
            ? t('Desenat manual', 'Hand drawn')
            : h.source === 'map'
              ? 'OpenMapTiles'
              : t('Versiune anterioară', 'Previous version')) +
            ' · ≈ ' +
            unit(h.polygons.reduce((sum, p) => sum + polygonArea(p), 0)) +
            ' m²',
        );
        range(t('Niveluri cu parter', 'Levels including ground'), d.levels, 1, 60, 1, (n) => {
          if (d.zones?.some((z) => z.kind === 'indoor' && z.level >= n))
            return this.message(
              'Elimină întâi zonele de pe nivelurile respective.',
              'Remove occupied areas on those floors first.',
            );
          const levels = Array.from({ length: n }, (_, i) => h.levelHeights[i] ?? d.height);
          const zones = d.zones
            ?.filter((v) => v.kind !== 'indoor' || v.level < n)
            .map((v) => (v.kind === 'roof' ? { ...v, level: n } : v));
          if (d.placement === 'whole' && zones?.length)
            for (let i = d.levels; i < n; i++)
              zones.push({ level: i, whole: true, polygons: [], id: 'level-' + i, kind: 'indoor' });
          this.edit(
            {
              host: { ...h, levelHeights: levels, confirmed: false },
              level: Math.min(d.level, n - 1),
              zones,
            },
            true,
          );
        });
        chips(
          h.levelHeights.map((_, i) => (i ? String(i) : t('P', 'G'))),
          d.level,
          (i) => this.edit({ level: i }),
        );
        range(t('Înălțime nivel · m', 'Level height · m'), h.levelHeights[d.level]!, 2.5, 8, 0.1, (height) =>
          this.edit(
            {
              height,
              host: {
                ...h,
                estimated: false,
                confirmed: false,
                levelHeights: h.levelHeights.map((v, i) => (i === d.level ? height : v)),
              },
            },
            true,
          ),
        );
        row(t('Adaugă un corp', 'Add a wing'), () => this.draw('annex'));
        toggle(t('Acoperiș înclinat', 'Sloped roof'), !!h.slopedRoof, (v) =>
          this.edit({ host: { ...h, slopedRoof: v, confirmed: false } }, true),
        );
        row(
          t('Confirm clădirea și nivelurile', 'Confirm building and levels'),
          () => {
            if (this.edit({ host: { ...h, confirmed: true } })) this.go(3);
          },
          h.confirmed ? '✓' : '',
        );
      }
      row(t('Ajustează conturul', 'Adjust outline'), () => mode('adjust'));
      row(t('Schimbă clădirea', 'Change building'), () => mode('select'));
      corner();
    } else if (this.tab === 3) {
      hint(t('Alb · imobil   Roz hașurat · spațiul clubului', 'White · building   Pink hatch · club space'));
      const choices: Design['placement'][] = ['whole', 'ground', 'upper', 'top', 'roof', 'outdoor'];
      if (h) {
        chips(
          ro
            ? ['Toată clădirea', 'Parter', 'Etaj', 'Ultimul etaj', 'Terasă', 'Exterior']
            : ['Entire building', 'Ground', 'Floor', 'Top floor', 'Rooftop', 'Outside'],
          choices.indexOf(
            z?.kind === 'roof'
              ? 'roof'
              : z?.kind === 'outdoor'
                ? 'outdoor'
                : z?.level === 0
                  ? 'ground'
                  : d.placement,
          ),
          (i) => this.placement(choices[i]!, i === 2 ? Math.min(1, d.levels - 1) : d.level),
        );
        if (d.levels > 1)
          chips(
            h.levelHeights.map((_, i) => (i ? String(i) : t('P', 'G'))),
            z?.level ?? -1,
            (i) => this.placement(i ? 'upper' : 'ground', i),
          );
        if (this.viewLevel !== undefined) {
          const level = this.viewLevel;
          row(
            t('Adaugă nivel', 'Add level'),
            () =>
              this.placement(
                level < 0 ? 'whole' : level === d.levels ? 'roof' : level ? 'upper' : 'ground',
                level,
                true,
              ),
            level < 0
              ? t('Toate nivelurile', 'All floors')
              : level === d.levels
                ? t('Terasă', 'Roof')
                : String(level),
          );
        }
        if (d.zones?.length && !d.zones.some((v) => v.kind === 'roof'))
          row(t('Adaugă terasă', 'Add rooftop'), () => this.placement('roof', d.level, true));
      } else row(t('Adaugă o zonă exterioară', 'Add outside area'), () => this.draw('outdoor'));
      if (z) {
        const zones = d.zones!;
        if (zones.length > 1)
          chips(zones.map(title), zones.indexOf(z), (i) => {
            this.zone = zones[i]!.id;
            this.go(3);
          });
        summary(z);
        const rooms = z.spaces ?? [],
          room = this.room;
        if (rooms.length)
          chips(
            [t('Spațiu principal', 'Main area'), ...rooms.map((_, i) => t('Sală ', 'Room ') + (i + 1))],
            room ? rooms.indexOf(room) + 1 : 0,
            (i) => this.chooseRoom(rooms[i - 1]?.id),
          );
        if (room) {
          const sides = edges(room.footprint),
            edge = sides[this.wallIndex] ?? sides[0]!;
          const perimeter = sides.reduce((sum, w) => sum + w.len, 0);
          hint(
            t('Suprafață', 'Area') +
              ' · ' +
              unit(polygonArea(room.footprint)) +
              ' m²' +
              (room.enclosure === 'closed'
                ? t(' · utilă ≈ ', ' · usable ≈ ') +
                  unit(Math.max(0, polygonArea(room.footprint) - perimeter * 0.07)) +
                  ' m²'
                : ''),
          );
          const types = ['open', 'covered', 'closed'] as const;
          chips(
            ro
              ? ['Terasă deschisă', 'Terasă acoperită', 'Sală închisă']
              : ['Open terrace', 'Covered terrace', 'Enclosed room'],
            types.indexOf(room.enclosure),
            (i) => this.saveRoom({ ...room, enclosure: types[i]! }),
          );
          if (room.enclosure !== 'open') {
            row(
              this.interior ? t('Arată acoperișul', 'Show roof') : t('Vezi interiorul', 'View interior'),
              () => {
                this.plan = false;
                this.interior = !this.interior;
                this.update();
              },
            );
            range(
              t('Înălțime · m', 'Height · m'),
              room.clearHeight,
              2.4,
              z.kind === 'indoor' ? h!.levelHeights[z.level]! - 0.1 : 6,
              0.1,
              (clearHeight) => this.saveRoom({ ...room, clearHeight }),
            );
            chips(
              ro ? ['Luminator', 'Acoperiș opac'] : ['Skylight', 'Solid roof'],
              room.roof === 'solid' ? 1 : 0,
              (i) => this.saveRoom({ ...room, roof: i ? 'solid' : 'skylight' }),
            );
          }
          row(t('Bar central', 'Central bar'), () => this.centralBar());
          row(t('Așază mobilier', 'Place furniture'), () => this.beginFurniture());
          if (room.enclosure === 'closed') {
            hint(t('Perete', 'Wall') + ' · ' + unit(edge.len) + ' m');
            chips(
              sides.map((_, i) => String(i + 1)),
              this.wallIndex,
              (i) => {
                this.wallIndex = i;
                this.update();
              },
            );
            const finishes = ['solid', 'glass', 'sill', 'open'] as const;
            chips(
              ro ? ['Zid', 'Geam', 'Parapet', 'Deschidere'] : ['Solid', 'Glass', 'Sill', 'Open'],
              finishes.indexOf(room.walls.find((w) => w.segment === edge.segment)?.finish ?? 'glass'),
              (i) =>
                this.saveRoom({
                  ...room,
                  walls: [
                    ...room.walls.filter((w) => w.segment !== edge.segment),
                    { segment: edge.segment, finish: finishes[i]! },
                  ],
                }),
            );
            row(
              room.door
                ? t('Mută ușa pe acest perete', 'Move door to this wall')
                : t('Adaugă intrare', 'Add door'),
              () =>
                this.saveRoom({
                  ...room,
                  door: {
                    segment: edge.segment,
                    fraction: 0.5,
                    width: Math.min(2, edge.len - 0.25),
                    type: 'sliding',
                  },
                }),
            );
            const door = room.door;
            if (door) {
              hint(
                (z.kind === 'roof' ? t('Terasă', 'Terrace') : t('Spațiu principal', 'Main area')) +
                  ' ↔ ' +
                  t('Sala ', 'Room ') +
                  (rooms.indexOf(room) + 1),
              );
              const types = ['single', 'double', 'sliding'] as const;
              chips(
                ro ? ['Simplă', 'Dublă', 'Glisantă'] : ['Single', 'Double', 'Sliding'],
                types.indexOf(door.type),
                (i) => this.saveRoom({ ...room, door: { ...door, type: types[i]! } }),
              );
              range(t('Lățime ușă · m', 'Door width · m'), door.width, 0.9, 4, 0.1, (width) =>
                this.saveRoom({ ...room, door: { ...door, width } }),
              );
              range(t('Poziție ușă · %', 'Door position · %'), door.fraction * 100, 1, 99, 1, (n) =>
                this.saveRoom({ ...room, door: { ...door, fraction: n / 100 } }),
              );
            } else hint(reason('ROOM_ACCESS', ro));
          }
          row(t('Ajustează încăperea', 'Adjust room'), () => mode('adjust'));
          row(t('Elimină delimitarea', 'Remove partition'), () => {
            if (
              this.edit(
                {
                  zones: zones.map((v) => (v === z ? { ...z, spaces: rooms.filter((r) => r !== room) } : v)),
                },
                true,
              )
            )
              this.chooseRoom();
          });
          return out;
        }
        row(t('Împarte spațiul', 'Split space'), () => this.draw('split'));
        row(t('Adaugă încăpere', 'Add room'), () => this.draw('room'));
        row(t('Dreptunghi rotit', 'Rotated rectangle'), () => this.draw('rectangle'));
        row(t('Taie și păstrează', 'Cut and keep'), () => this.draw('keep'));
        if (z.kind === 'indoor' && z.level === 0)
          row(t('Vitrină la stradă', 'Street frontage'), () => this.draw('front'));
        row(t('Amenajează', 'Furnish'), () => {
          this.go(0);
          this.styleTab = 3;
          this.cut = z.kind === 'indoor';
          this.update();
        });
        if (z.kind !== 'outdoor')
          chips(ro ? ['Tot nivelul', 'Doar o parte'] : ['Whole floor', 'Part only'], z.whole ? 0 : 1, (i) => {
            if (i) this.draw('part');
            else
              this.edit(
                { zones: zones.map((v) => (v === z ? { ...v, whole: true, polygons: [] } : v)) },
                true,
              );
          });
        row(t('Ajustează spațiul', 'Adjust space'), () => mode('adjust'));
        if (!z.whole) row(t('Adaugă o porțiune', 'Add another part'), () => this.draw('extend'));
        if (zones.length > 1)
          row(t('Elimină zona', 'Remove zone'), () => {
            this.removeZone = z.id;
            this.update();
          });
        if (h)
          toggle(t('Secțiune 3D', '3D cutaway'), this.cut, (v) => {
            this.cut = v;
            this.plan = !v;
            this.update();
          });
        row(t('Continuă la intrare', 'Continue to entrance'), () => this.go(2));
      }
    } else if (this.tab === 2) {
      const e = d.entrance;
      hint(
        t(
          'Acces la nivelul străzii. Alege latura sau trage punctul roz în modul de mutare.',
          'Street level. Choose an edge or drag the pink handle in move mode.',
        ),
      );
      row(
        this.mode === 'door' ? t('Termină mutarea', 'Finish moving') : t('Mută pe hartă', 'Move on map'),
        () => mode(this.mode === 'door' ? 'inspect' : 'door'),
      );
      chips(
        d.footprint.map((_, i) => String(i + 1)),
        d.side,
        (i) => this.door(i, 0.5),
      );
      range(t('Lățime · m', 'Width · m'), d.width, 1, 12, 0.25, (n) =>
        e ? this.door(d.side, d.fraction, n) : this.edit({ width: n }),
      );
      if (e) {
        range(t('Poziție · %', 'Position · %'), Math.round(d.fraction * 100), 0, 100, 1, (n) =>
          this.door(d.side, n / 100),
        );
        const l = distance(e.start, e.end);
        hint(unit(l * d.fraction) + ' m · ' + unit(l * (1 - d.fraction)) + ' m');
        row(t('Centrează', 'Center'), () => this.door(d.side, 0.5));
        toggle(t('Acces comun', 'Shared entrance'), !!ap.shared, (v) => this.look({ shared: v }));
        out.push({
          kind: 'field',
          text: t('Indicații de acces', 'Access instructions'),
          value: ap.instructions ?? '',
          change: (instructions) => this.look({ instructions: instructions.slice(0, 600) }),
        });
      }
      row(t('Personalizează aspectul', 'Customize appearance'), () => this.go(0));
    } else if (this.tab === 0) {
      chips(
        ro ? ['Stil', 'Fațadă', 'Firmă', 'Decor', 'Lumini'] : ['Style', 'Facade', 'Sign', 'Decor', 'Lights'],
        this.styleTab,
        (i) => {
          this.styleTab = i;
          this.update();
        },
        true,
      );
      const palette = (key: 'facade' | 'roof' | 'light', title: string) => {
        const colors = [
          '#291f29',
          '#48464d',
          '#62382f',
          '#806359',
          '#795037',
          '#35363e',
          '#ff185f',
          '#ff732c',
          '#ffc575',
          '#36efd2',
          '#38aaff',
          '#a568ff',
        ];
        hint(title);
        chips(colors, colors.indexOf(d[key]), (i) => this.edit({ [key]: colors[i] }));
      };
      const sides = d.footprint.map((_, i) => String(i + 1));
      switch (this.styleTab) {
        case 0:
          chips(
            schemes.map((v) => v.style),
            schemes.findIndex((v) => v.style === d.style),
            (i) => {
              const s = schemes[i]!;
              this.edit({
                style: s.style,
                facade: s.facade,
                roof: s.roof,
                light: s.light,
                intensity: s.intensity,
                material: finishes[Math.min(i, 4)]!,
                decor: s.decor,
                ...(d.schemaVersion === 3 || venueObjects(d).length
                  ? {
                      schemaVersion: 3,
                      appearance: { ...ap, objects: venueObjects(d), windowCount: s.windows },
                    }
                  : { appearance: { ...ap, windowCount: s.windows } }),
              });
            },
            false,
            'styles',
          );
          if (z) summary(z);
          break;
        case 1: {
          chips(
            ro
              ? ['Sticlă', 'Beton', 'Cărămidă', 'Piatră', 'Lemn', 'Metal']
              : ['Glass', 'Concrete', 'Brick', 'Stone', 'Wood', 'Metal'],
            finishes.indexOf(d.material),
            (i) => this.edit({ material: finishes[i]! }),
          );
          palette('facade', t('Fațadă', 'Facade'));
          palette('roof', t('Acoperiș', 'Roof'));
          toggle(t('Ferestre', 'Windows'), d.windows, (windows) => this.edit({ windows }));
          range(
            t('Module vitrate la 28 m', 'Window bays per 28 m'),
            ap.windowCount ?? 9,
            0,
            24,
            1,
            (windowCount) => this.look({ windowCount }),
          );
          const frames = ['gold', 'black', 'silver', 'grid'];
          chips(
            ro ? ['Bronz', 'Negru', 'Argintiu', 'Grilă'] : ['Bronze', 'Black', 'Silver', 'Grid'],
            frames.indexOf(ap.frame ?? 'gold'),
            (i) => this.look({ frame: frames[i] }),
          );
          const side = Math.min(this.face, sides.length - 1);
          if (side >= 0) {
            const segment = segmentKey(d.footprint, side),
              faces = ap.faces ?? [];
            chips(sides, side, (i) => {
              this.face = i;
              this.update();
            });
            toggle(
              t('Ferestre pe latură', 'Edge windows'),
              faces.find((v) => v.segment === segment)?.windows ?? d.windows,
              (windows) =>
                this.look({ faces: [...faces.filter((v) => v.segment !== segment), { segment, windows }] }),
            );
          }
          break;
        }
        case 2: {
          out.push({
            kind: 'field',
            text: t('Firmă', 'Sign text'),
            value: d.sign,
            change: (sign) => this.edit({ sign: Array.from(sign).slice(0, 64).join('') }),
          });
          chips(sides, d.signSide, (signSide) => this.edit({ signSide }));
          range(t('Înălțime · m', 'Height · m'), d.signSize, 0.5, 4, 0.25, (signSize) =>
            this.edit({ signSize }),
          );
          const fonts = ['sans', 'serif', 'italic', 'mono'];
          chips(['Sans', 'Serif', 'Italic', 'Mono'], fonts.indexOf(ap.signFont ?? 'sans'), (i) =>
            this.look({ signFont: fonts[i] }),
          );
          toggle(t('Fond', 'Panel'), ap.signPanel !== false, (signPanel) => this.look({ signPanel }));
          toggle(t('Lumină', 'Backlit'), ap.signLit !== false, (signLit) => this.look({ signLit }));
          toggle(t('Firmă pe spate', 'Rear sign'), !!ap.signBack, (signBack) => this.look({ signBack }));
          for (const link of this.space.program ?? [])
            if (link.event?.bannerUrl)
              toggle('Logo · ' + link.event.title, ap.logoEventId === link.eventId, (v) =>
                this.look({ logoEventId: v ? link.eventId : undefined }),
              );
          break;
        }
        case 3: {
          if (z) {
            const all = venueObjects(d);
            const items = all.filter((o) => o.zoneId === z.id);
            const selected = items.filter((o) => this.objectIds.includes(o.id!));
            const obj = selected[0];
            const title = (o: Furniture) =>
              label(o.kind, ro) +
              ' ' +
              String(items.filter((item) => item.kind === o.kind).indexOf(o) + 1).padStart(2, '0');
            if (obj) {
              hint(
                (selected.length === 1 ? title(obj) : selected.length + t(' selectate', ' selected')) +
                  ' · ' +
                  titleZone(z),
              );
              const locked = selected.some((o) => o.locked);
              toggle(t('Blochează', 'Lock'), locked, (locked) => this.transform({ locked }));
              if (!locked) {
                const [w, h] = sizes[obj.kind] ?? [0, 0];
                hint(unit(w! * obj.scale) + ' × ' + unit(h! * obj.scale) + ' m');
                range(t('Rotire', 'Rotate'), obj.rotation, -180, 180, 1, (rotation) =>
                  this.transform({ rotation }),
                );
                range(t('Mărime', 'Scale'), obj.scale, obj.kind === 'bar' ? 0.7 : 0.4, 2, 0.05, (scale) =>
                  this.transform({ scale }),
                );
                if (['bar', 'tables', 'lounge'].includes(obj.kind)) {
                  const finishes = ['wood', 'stone', 'brass'] as const;
                  chips(
                    ro ? ['Lemn', 'Piatră', 'Alamă'] : ['Wood', 'Stone', 'Brass'],
                    obj.finish ? finishes.indexOf(obj.finish) : -1,
                    (i) => this.transform({ finish: finishes[i] }),
                  );
                }
                if (obj.kind === 'bar' && selected.length === 1) {
                  const bars = ['island', 'straight', 'oval', 'u'] as const;
                  chips(
                    ro ? ['Insulă', 'Drept', 'Oval', 'În U'] : ['Island', 'Straight', 'Oval', 'U-shaped'],
                    bars.indexOf(obj.bar ?? 'straight'),
                    (i) => this.transform({ bar: bars[i] }),
                  );
                  range(t('Scaune', 'Stools'), obj.stools ?? 6, 0, 10, 1, (stools) =>
                    this.transform({ stools }),
                  );
                  toggle(t('Iluminat', 'Lighting'), obj.lit !== false, (lit) => this.transform({ lit }));
                }
                row(t('Duplică', 'Duplicate'), () => this.objectCommand('duplicate'));
                row(t('Elimină obiectul', 'Remove object'), () => this.objectCommand('delete'));
              }
              row(t('Gata', 'Done'), () => {
                this.objectIds = [];
                this.multiple = false;
                this.update();
              });
            }
            row(t('Așază mobilier', 'Place furniture'), () => this.beginFurniture());
            row(t('Bar central', 'Central bar'), () => this.centralBar());
            if (this.room) row(t('Înapoi la sală', 'Back to room'), () => this.chooseRoom(this.roomId));
            if (items.length) {
              toggle(t('Selectează mai multe', 'Select multiple'), this.multiple, (v) => {
                this.multiple = v;
                this.update();
              });
              hint(titleZone(z) + ' · ' + items.length + t(' obiecte', ' objects'));
              for (const o of items)
                row(
                  title(o),
                  () => this.selectObject(o.id!),
                  this.objectIds.includes(o.id!) ? '✓' : o.locked ? t('Blocat', 'Locked') : '',
                );
            }
            chips(
              ro ? ['Social', 'Dans', 'Lounge'] : ['Social', 'Dance', 'Lounge'],
              ap.layout ?? -1,
              (layout) => {
                const decor = [
                  ['tables', 'plants'],
                  ['dj', 'tables'],
                  ['lounge', 'plants'],
                ][layout]!;
                const generated = venueObjects({
                  ...d,
                  schemaVersion: 2,
                  appearance: { ...ap, layout, objects: [] },
                  decor,
                });
                const next = [...all];
                for (const o of generated)
                  if (o.zoneId === z.id && next.length < 128 && !objectIssue(d, o, next))
                    next.push({ ...o, id: this.fresh('fill-') + '-' + next.length });
                if (next.length === all.length)
                  return this.message('Nu mai este loc liber.', 'No more free space.');
                this.edit({ schemaVersion: 3, appearance: { ...ap, objects: next, layout } });
              },
            );
          }
          for (const [i, name] of names.entries())
            if (!furniture.includes(name) || name === 'plants')
              toggle(ro ? labels[i]! : english[i]!, d.decor.includes(name), (on) =>
                this.edit({ decor: on ? [...d.decor, name] : d.decor.filter((v) => v !== name) }),
              );
          break;
        }
        case 4: {
          toggle(t('Lumini LIVE', 'Live lights'), d.lights, (lights) => this.edit({ lights }));
          palette('light', t('Culoare', 'Color'));
          range(t('Intensitate', 'Intensity'), Math.round(d.intensity * 100), 0, 100, 1, (n) =>
            this.edit({ intensity: n / 100 }),
          );
          const active = ap.lightSides ?? d.footprint.map((_, i) => i);
          for (const [i, label] of sides.entries())
            toggle(t('Latura ', 'Edge ') + label, active.includes(i), (on) =>
              this.look({ lightSides: on ? [...active, i] : active.filter((n) => n !== i) }),
            );
        }
      }
    } else {
      for (const v of d.zones ?? []) summary(v);
      hint(
        t(
          'Previzualizarea LIVE este privată. Pe hartă luminile urmează programul edițiilor confirmate.',
          'Live simulation is private. On the map lights follow confirmed edition times.',
        ),
      );
      if (h && !h.confirmed)
        row(t('Verifică imobilul și nivelurile', 'Review building and levels'), () => this.go(1));
      else if (!z) row(t('Alege spațiul ocupat', 'Choose occupied space'), () => this.go(3));
      else if (h && !d.entrance) row(t('Alege intrarea', 'Choose entrance'), () => this.go(2));
      else
        toggle(t('Confirm spațiul și intrarea', 'Confirm area and entrance'), d.confirmed, (confirmed) =>
          this.edit({ confirmed }),
        );
      const error = geometryError(d, true) ?? accessError(d);
      if (error) hint(reason(error, ro));
      if (this.space.role !== 'designer') {
        for (const v of this.space.versions)
          row(t('Restaurează versiunea ', 'Restore version ') + v, () => this.save('restore', v));
        if (this.space.venue.designVersion)
          row(t('Retrage modelul public', 'Unpublish model'), () => this.save('unpublish'));
      }
    }
    if (this.tab === 0 || this.tab === 4)
      toggle(t('Simulează petrecerea', 'Simulate live event'), this.live, (v) => {
        this.live = v;
        this.update();
      });
    return out;
  }
}
export function reason(code: string, ro: boolean) {
  const messages: Record<string, string[]> = {
    INVALID_SPACE: [
      'Verifică forma, înălțimea și limitele încăperii.',
      'Check room shape, height and boundaries.',
    ],
    SPACE_OVERLAP: ['Încăperile se suprapun.', 'Rooms overlap.'],
    ROOM_ACCESS: [
      'Alege o ușă cu spațiu liber pe ambele părți.',
      'Choose a door with clearance on both sides.',
    ],
    OBJECT_WALL: ['Obiectul traversează peretele.', 'The object crosses a wall.'],
    OBJECT_HEIGHT: ['Obiectul nu încape pe acest nivel.', 'This object does not fit on this level.'],
    BLOCKED_DOOR: ['Lasă ușa liberă.', 'Keep the doorway clear.'],
    OBJECT_OUTSIDE: ['Obiectul depășește spațiul.', 'Object extends outside the area.'],
    OBJECT_COLLISION: ['Se suprapune cu alt obiect.', 'Overlaps another object.'],
    INVALID_OBJECT: ['Verifică obiectele și dimensiunile.', 'Check objects and dimensions.'],
    ENTRY_OUTSIDE: [
      'Intrarea trebuie să încapă pe fațada ta. Poți alege acces comun.',
      'Fit the entrance on your frontage or choose shared access.',
    ],
    INVALID_HOST: ['Verifică imobilul și nivelurile.', 'Check building and levels.'],
    INVALID_ZONE: ['Verifică nivelul și forma spațiului.', 'Check the level and area.'],
    ZONE_OUTSIDE_HOST: ['Spațiul depășește clădirea.', 'Area extends outside the building.'],
    ENTRANCE_REQUIRED: ['Alege intrarea la nivelul străzii.', 'Choose a street entrance.'],
    LOCATION_CHANGED: ['Locația s-a schimbat. Verifică din nou.', 'Location changed. Check again.'],
    CONFIRM_GEOMETRY: ['Confirmă clădirea, spațiul și intrarea.', 'Confirm building, area and entrance.'],
    INVALID_APPEARANCE: ['Verifică poziția și dimensiunea obiectelor.', 'Check object position and size.'],
  };
  return (
    messages[code]?.[ro ? 0 : 1] ??
    (ro ? 'Verifică laturile și lățimea intrării.' : 'Check edges and entrance width.')
  );
}

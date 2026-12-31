import { defaultDesign, type Design, type Point } from '../maps/venues';
import { compileScene, finishes, schemes } from '../maps/venueScene';
import {
  distance,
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
];
const labels = [
  'Copertină',
  'Plante',
  'Trepte',
  'Bar',
  'Mese',
  'Piscină',
  'DJ',
  'Covor',
  'Delimitatoare',
  'Pergolă',
  'Canapele',
  'Palmieri',
  'Umbrele',
  'Șezlonguri',
  'Lămpi',
  'Luminator',
];
type Drawing = 'building' | 'part' | 'outdoor' | 'hole' | 'annex' | 'extend';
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
  private go(tab: number) {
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
      next.appearance.faces = next.appearance.faces.filter((f) => keys.has(f.segment));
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
    const next = (redo ? this.future : this.past).pop();
    if (!next) return;
    (redo ? this.past : this.future).push(this.design);
    this.design = next;
    this.dirty = true;
    this.warning = '';
    this.selected = 0;
    this.candidate = undefined;
    if (!next.footprint.length) this.go(1);
    else this.update();
  }
  cancelMode() {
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
  private building(c: Candidate) {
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
    const zones = Array.from({ length: kind === 'whole' ? d.levels : 1 }, (_, i): Zone => ({
      kind: kind === 'roof' ? 'roof' : 'indoor',
      level: level + i,
      id: 'level-' + (level + i),
      whole: true,
      polygons: [],
    }));
    this.setZones(
      append ? [...(d.zones ?? []).filter((z) => !zones.some((v) => v.id === z.id)), ...zones] : zones,
      kind,
      level,
    );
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
      const z = this.active;
      const objects = [
        ...(d.appearance?.objects ?? []),
        { point: pt, kind: this.object, zoneId: z.id, rotation: 0, scale: 1 },
      ];
      const trial = { ...d, appearance: { ...d.appearance, objects } };
      if (geometryError(trial) || compileScene(trial, false).unplaced.includes(this.object))
        return this.message('Nu încape aici. Alege alt loc.', 'Not enough clearance. Choose another spot.');
      if (this.look({ objects })) this.go(0);
    }
  }
  onAction = (a: EditorAction) => {
    if (a.kind === 'camera') {
      this.camera = a.camera;
      return;
    }
    if (a.kind === 'point') return this.point(a.point, a.index);
    if (a.kind === 'candidates') {
      this.candidates = a.items;
      this.candidate = classifyBuildings(a.items).selected;
    } else if (a.kind === 'status') this.status = a.status;
    else if (a.control === 'undo' || a.control === 'redo') return this.undo(a.control === 'redo');
    else if (a.control === 'plan') this.plan = !this.plan;
    else if (a.control === 'expand') this.expanded = !this.expanded;
    else if (a.control === 'finish') return this.finish();
    this.update();
  };
  get canPublish() {
    return this.space.role !== 'designer' && !geometryError(this.design, true);
  }
  primary() {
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
      design: d,
      ro,
      plan: this.plan,
      mode: this.mode,
      zone: z?.id,
      expanded: this.expanded,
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
        furniture.map((k) => (ro ? labels[names.indexOf(k)]! : k)),
        furniture.indexOf(this.object),
        (i) => {
          this.object = furniture[i]!;
          this.update();
        },
      );
      hint(t('Atinge locul pe plan. Lasă accesul liber.', 'Tap to place on the plan. Keep access clear.'));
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
              (c.address ?? this.space.venue.address) +
              ' · ≈ ' +
              unit(c.polygons.reduce((n, p) => n + polygonArea(p), 0)) +
              ' m² · OpenMapTiles' +
              (c.height ? ' · ≈ ' + unit(c.height) + ' m' : ''),
          );
          if (c.simplified)
            hint(t('Contur simplificat. Verifică fiecare latură.', 'Simplified outline. Check each edge.'));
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
          choices.indexOf(d.placement),
          (i) => this.placement(choices[i]!, i === 2 ? Math.min(1, d.levels - 1) : d.level),
        );
        if (d.levels > 1)
          chips(
            h.levelHeights.map((_, i) => (i ? String(i) : t('P', 'G'))),
            z?.level ?? -1,
            (i) => this.placement(i ? 'upper' : 'ground', i, true),
          );
        if (d.zones?.length)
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
          row(t('Elimină zona', 'Remove zone'), () =>
            this.setZones(
              zones.filter((v) => v !== z),
              'upper',
              d.level,
            ),
          );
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
                decor: [...new Set([...s.decor, ...(ap.objects ?? []).map((o) => o.kind)])],
                appearance: { ...ap, windowCount: s.windows },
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
          const outside = d.zones?.some((v) => v.kind !== 'indoor');
          for (const [i, name] of names.entries())
            if (outside || !furniture.includes(name) || name === 'plants')
              toggle(ro ? labels[i]! : name, d.decor.includes(name), (on) =>
                this.edit({ decor: on ? [...d.decor, name] : d.decor.filter((v) => v !== name) }),
              );
          if (outside) {
            chips(['A', 'B', 'C'], ap.layout ?? 0, (layout) => this.look({ layout }));
            if (z?.kind !== 'indoor') row(t('Așază mobilier', 'Place furniture'), () => mode('furnish'));
            const obj = ap.objects?.at(-1);
            if (obj) {
              const prior = ap.objects!.slice(0, -1);
              range(t('Rotire', 'Rotate'), obj.rotation, -180, 180, 5, (rotation) =>
                this.look({ objects: [...prior, { ...obj, rotation }] }),
              );
              range(t('Mărime', 'Scale'), obj.scale, 0.4, 2, 0.1, (scale) =>
                this.look({ objects: [...prior, { ...obj, scale }] }),
              );
              row(t('Elimină obiectul', 'Remove object'), () => this.look({ objects: prior }));
            }
            const missed = compileScene(d, false).unplaced;
            if (missed.length)
              hint(t('Spațiu insuficient pentru ', 'Insufficient room for ') + missed.join(', '));
          }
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
      const error = geometryError(d, true);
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

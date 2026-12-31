import {
  Map as LibreMap,
  AttributionControl,
  ScaleControl,
  setWorkerUrl,
  type StyleSpecification,
} from 'maplibre-gl';
import darkStyle from '@packages/app-core/events/map/openFreeMapDark.json';
import type { EditorMap, EditorAction, CameraState } from '@packages/app-core/venues/editorMap';
import type { Point } from '@packages/app-core/maps/venues';
import {
  geographicPoint,
  localPoint,
  zonePolygons,
  zoneHeights,
  containsPoint,
  projectDoor,
  distance,
  type Polygon,
} from '@packages/app-core/maps/venueGeometry';
import { buildingCandidates, nativeCandidates } from './venueCandidates';
import { venueObjects } from '@packages/app-core/maps/venueScene';
import {
  footprint,
  objectIssue,
  doorway,
  normalize,
  nearestEdge,
  type Furniture,
} from '@packages/app-core/maps/venueLayout';
import { venueRenderer } from './venueDetail';

export function mountVenueEditor(
  element: HTMLElement,
  initial: EditorMap,
  dispatch: (action: EditorAction) => void,
) {
  let spec = initial,
    stopped = false,
    loaded = false,
    failed = false,
    queried = false,
    last = '',
    three: CameraState | undefined;
  const send = (a: EditorAction) => {
    if (!stopped) dispatch(a);
  };
  const status = (value: Extract<EditorAction, { kind: 'status' }>['status']) =>
    send({ kind: 'status', status: value });
  const origin: [number, number] = [initial.anchor.longitude, initial.anchor.latitude];
  const ro = initial.ro;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const duration = reduced.matches ? 0 : 340;
  let map: LibreMap;
  try {
    if (!('ReactNativeWebView' in window))
      setWorkerUrl(new URL('/maplibre-worker.mjs', window.location.href).href);
    map = new LibreMap({
      container: element,
      style: JSON.parse(JSON.stringify(darkStyle)) as StyleSpecification,
      center: origin,
      zoom: initial.design?.footprint.length ? 18.7 : 18.1,
      maxZoom: 22,
      minZoom: 13,
      maxPitch: 70,
      pitch: initial.plan ? 0 : 55,
      bearing: initial.plan ? 0 : 24,
      ...initial.camera,
      attributionControl: false,
      canvasContextAttributes: { antialias: true },
    });
  } catch {
    queueMicrotask(() => status('error'));
    return {
      update(_next: EditorMap) {},
      dispose() {
        stopped = true;
        element.replaceChildren();
      },
    };
  }
  element.classList.add('spottr-venue-editor');
  map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
  map.addControl(new ScaleControl({ maxWidth: 66, unit: 'metric' }), 'bottom-left');
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d')!;
  canvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;width:100%;height:100%;z-index:1';
  element.appendChild(canvas);
  const toScreen = (pt: Point) => map.project(geographicPoint(spec.anchor, pt));
  const fromScreen = (x: number, y: number) => localPoint(spec.anchor, map.unproject([x, y]).toArray());
  let drag: { index: number; point: Point; id: number; start: Point } | undefined;
  const renderer = venueRenderer(
    'spottr-studio-venue',
    () => 1,
    (ok) => {
      if (!ok) queueMicrotask(() => status('graphics'));
    },
  );
  function paint() {
    bar.style.display = spec.session && spec.zone && spec.mode === 'inspect' ? 'flex' : 'none';
    lower.style.bottom = element.clientWidth < 760 && bar.style.display !== 'none' ? '92px' : '42px';
    const scale = Math.min(3, devicePixelRatio || 1),
      w = element.clientWidth,
      h = element.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const draw = (pts: Point[], close = true) => {
      pts.forEach((v, i) => {
        const p = toScreen(v);
        if (i) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
      });
      if (close) ctx.closePath();
    };
    const area = (shapes: Polygon[], pink: boolean) => {
      for (const { outer, holes } of shapes) {
        ctx.beginPath();
        draw(outer);
        holes.forEach((path) => draw(path));
        ctx.lineWidth = 2;
        ctx.fillStyle = pink ? '#ff00504d' : '#ffffff21';
        ctx.strokeStyle = pink ? '#ff2263' : '#ffffff';
        ctx.fill('evenodd');
        ctx.stroke();
        if (pink) {
          ctx.save();
          ctx.clip('evenodd');
          ctx.strokeStyle = '#ff678f88';
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          for (let i = -h; i < w; i += 10) {
            ctx.moveTo(i, h);
            ctx.lineTo(i + h, 0);
          }
          ctx.stroke();
          ctx.restore();
        }
      }
    };
    const dot = (v: Point, r: number, c: string) => {
      const p = toScreen(v);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
    };
    const d = spec.design;
    if (spec.plan) {
      area(spec.candidate?.polygons ?? d?.host?.polygons ?? [], false);
      if (d && !spec.candidate && spec.mode !== 'select')
        for (const zone of d.zones ?? []) if (zone.id === spec.zone) area(zonePolygons(d, zone), true);
      if (spec.draft?.length) {
        ctx.beginPath();
        draw(spec.draft, false);
        ctx.strokeStyle = '#ff3e7e';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        spec.draft.forEach((p) => dot(p, 5, '#ff0050'));
      }
      if (spec.mode === 'adjust' && spec.ring) {
        const pts = spec.ring.map((v, i) => (drag?.index === i ? drag.point : v));
        ctx.beginPath();
        draw(pts);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        pts.forEach((pt, i) =>
          dot(pt, i === spec.selected ? 8 : 5, i === spec.selected ? '#ff0050' : '#282630'),
        );
      }
      if (spec.showEdges && d?.footprint.length) {
        const labels: Point[] = [];
        const winding = Math.sign(
          d.footprint.reduce((area, p, i, ring) => {
            const q = ring[(i + 1) % ring.length]!;
            return area + p.x * q.y - q.x * p.y;
          }, 0),
        );
        const door = d.entrance ? toScreen(d.entrance.point) : undefined;
        ctx.font = '600 12px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        d.footprint.forEach((v, i) => {
          const a = toScreen(v),
            b = toScreen(d.footprint[(i + 1) % d.footprint.length]!);
          const n = distance(a, b);
          if (n < 31) return;
          const active = i === d.side;
          if (active) {
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.strokeStyle = '#ff0050';
            ctx.lineWidth = 3;
            ctx.stroke();
          }
          const dx = ((a.y - b.y) * winding) / n,
            dy = ((b.x - a.x) * winding) / n;
          const p = { x: (a.x + b.x) / 2 + dx * 26, y: (a.y + b.y) / 2 + dy * 26 };
          if (labels.some((other) => distance(p, other) < 24) || (door && distance(door, p) < 22)) return;
          labels.push(p);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
          ctx.fillStyle = active ? '#e90049' : '#282630';
          ctx.fill();
          ctx.fillStyle = 'white';
          ctx.fillText(String(i + 1), p.x, p.y);
        });
      }
      if (spec.mode === 'door' && drag) dot(drag.point, 9, '#ff0050');
      else if (d?.entrance) dot(d.entrance.point, spec.mode === 'door' ? 9 : 5, '#ff0050');
      if (!d?.footprint.length || spec.mode === 'select') dot({ x: 0, y: 0 }, 6, '#ff0050');
    } else if (!d?.footprint.length || failed) dot({ x: 0, y: 0 }, 7, '#ff0050');
    if (d && spec.mode !== 'visit' && spec.mode !== 'select') {
      const zone = d.zones?.find((z) => z.id === spec.zone);
      if (zone) {
        const { base, top } = zoneHeights(d, zone),
          z = zone.kind === 'indoor' ? base : top;
        const project = (v: Point) => (spec.plan ? toScreen(v) : renderer.project(v, z));
        const poly = (ring: Point[], fill: string, stroke: string, width: number) => {
          const pts = ring.map(project);
          if (pts.some((v) => !v)) return;
          ctx.beginPath();
          pts.forEach((v, i) => (i ? ctx.lineTo(v!.x, v!.y) : ctx.moveTo(v!.x, v!.y)));
          ctx.closePath();
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.strokeStyle = stroke;
          ctx.lineWidth = width;
          ctx.stroke();
        };
        if (spec.plan) {
          for (const [i, p] of (spec.alternatives ?? []).entries())
            poly(p.outer, i ? '#ff306c60' : '#86bdff6b', '#fff', 2);
          for (const room of zone.spaces ?? []) {
            const active = spec.roomId === room.id;
            poly(
              room.footprint.outer,
              room.enclosure === 'open' ? '#27223144' : '#36262ff0',
              active ? '#ff5186' : '#ead5bc',
              room.enclosure === 'closed' ? 4 : 1.5,
            );
            const gap = doorway(room);
            if (gap && room.enclosure === 'closed') {
              const a = toScreen(gap.start),
                b = toScreen(gap.end);
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.strokeStyle = '#493039';
              ctx.lineWidth = 7;
              ctx.stroke();
              dot(gap.point, active ? 6 : 3, '#ffb366');
            }
          }
        }
        handles = [];
        for (const item of venueObjects(d)) {
          if (item.zoneId !== zone.id) continue;
          const selected = spec.objectIds?.includes(item.id!);
          const moving = motion && motion.ids.includes(item.id!) && motion.moved;
          if (!spec.plan && !selected && !moving) continue;
          const ghost = moving
            ? {
                ...item,
                point: { x: item.point.x + motion!.delta.x, y: item.point.y + motion!.delta.y },
                rotation: motion!.rotation ?? item.rotation,
                scale: motion!.scale ?? item.scale,
              }
            : item;
          const ring = footprint(ghost).outer;
          const border = moving && !motion!.valid ? '#ff553e' : selected ? '#ff3276' : '#edd5c1';
          poly(
            ring,
            spec.plan ? (item.kind === 'pool' ? '#287787' : selected ? '#a82b57' : '#775240') : '#ff005018',
            border,
            selected ? 2.3 : 1.1,
          );
          if (selected && !item.locked && spec.objectIds?.length === 1) {
            const pivot = project(ghost.point);
            if (!pivot) continue;
            for (const [i, action] of [
              [1, 'rotate'],
              [2, 'scale'],
            ] as const) {
              const p = project(ring[i]!);
              if (!p) continue;
              const k = 1 + 16 / Math.max(1, distance(p, pivot));
              const x = pivot.x + (p.x - pivot.x) * k,
                y = pivot.y + (p.y - pivot.y) * k;
              handles.push({ x, y, id: item.id!, action });
              ctx.beginPath();
              ctx.arc(x, y, 10, 0, Math.PI * 2);
              ctx.fillStyle = '#ff2263';
              ctx.fill();
              ctx.fillStyle = '#fff';
              ctx.font = '600 14px system-ui';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(action === 'rotate' ? '↻' : '↗', x, y);
            }
          }
        }
      }
    }
  }
  function camera(): CameraState {
    return {
      center: map.getCenter().toArray(),
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
    };
  }
  const buttons = document.createElement('div');
  buttons.style.cssText =
    'position:absolute;top:8px;left:8px;right:8px;display:flex;justify-content:space-between;pointer-events:none;z-index:2';
  const symbols: Record<string, string> = {
    '↶': 'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 6 6v2',
    '↷': 'm15 5 5 5-5 5m5-5H10a6 6 0 0 0-6 6v2',
    '⛶': 'M8 3H4a1 1 0 0 0-1 1v4m13-5h4a1 1 0 0 1 1 1v4M3 16v4a1 1 0 0 0 1 1h4m13-5v4a1 1 0 0 1-1 1h-4',
    '↑': 'm12 3 7 18-7-4-7 4z',
    '◎': 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M12 2v5m0 10v5M2 12h5m10 0h5',
    '⟳': 'M21 5v6h-6m6 0a9 9 0 1 0-2 7',
    '⇥': 'M12 4h7v16h-7M3 12h11m-4-4 4 4-4 4',
    '−': 'M5 12h14',
    '+': 'M5 12h14M12 5v14',
  };
  function group() {
    const parent = document.createElement('div');
    parent.style.cssText =
      'display:flex;pointer-events:auto;background:#202026ed;box-shadow:inset 0 0 0 1px #ffffff28;border-radius:22px;backdrop-filter:blur(16px);';
    buttons.append(parent);
    return (label: string, title: string, action: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.style.cssText =
        'font:600 13px system-ui;color:white;background:none;border:0;height:42px;min-width:40px;border-radius:22px;cursor:pointer;padding:0 8px;vertical-align:middle';
      if (symbols[label]) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const line = document.createElementNS(svg.namespaceURI, 'path');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '18');
        svg.setAttribute('height', '18');
        svg.setAttribute('aria-hidden', 'true');
        line.setAttribute('d', symbols[label]!);
        line.setAttribute('stroke', 'currentColor');
        line.setAttribute('fill', 'none');
        line.setAttribute('stroke-width', '2');
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('stroke-linejoin', 'round');
        svg.append(line);
        b.replaceChildren(svg);
      }
      b.onclick = () => {
        if (parent.parentElement === lower) fitOnResize = false;
        action();
      };
      parent.append(b);
      return b;
    };
  }
  const left = group(),
    right = group();
  const control = (name: Extract<EditorAction, { kind: 'control' }>['control']) => () =>
    send({ kind: 'control', control: name });
  const undo = left('↶', ro ? 'Anulează' : 'Undo', control('undo')),
    redo = left('↷', ro ? 'Refă' : 'Redo', control('redo'));
  const plan = right('3D', ro ? 'Plan sau 3D' : 'Plan or 3D', control('plan'));
  right('⛶', ro ? 'Extinde' : 'Expand', control('expand'));
  element.append(buttons);
  const lower = buttons.cloneNode(false) as HTMLDivElement;
  lower.style.top = 'auto';
  lower.style.bottom = '44px';
  element.append(lower);
  const nav = group(),
    zoom = group();
  lower.append(buttons.children[2]!, buttons.children[3]!);
  // Keep the model framed across rotation until the user moves the camera.
  let fitOnResize = !initial.camera;
  for (const kind of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart'] as const) {
    map.on(kind, (e) => {
      if (e.originalEvent) fitOnResize = false;
    });
  }
  function center(pitch = map.getPitch(), bearing = map.getBearing(), ms = duration) {
    fitOnResize = true;
    const d = spec.design,
      zone = d?.zones?.find((z) => z.id === spec.zone),
      room = zone?.spaces?.find((r) => r.id === spec.roomId);
    const focus = spec.mode !== 'visit' && spec.interior && room && zone && d ? room : undefined;
    const pts =
      focus?.footprint.outer ?? spec.candidate?.polygons.flatMap((p) => p.outer) ?? spec.design?.footprint;
    if (!pts?.length) {
      map.easeTo({ center: origin, zoom: 18.2, pitch, duration });
      return;
    }
    const xs = pts.map((p) => p.x),
      ys = pts.map((p) => p.y);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2,
      y = (Math.min(...ys) + Math.max(...ys)) / 2;
    const height =
      spec.plan || focus
        ? 0
        : (spec.design?.host?.levelHeights.reduce((s, n) => s + n, spec.design.host.base) ?? 0);
    const lift =
      focus && zone && d && !spec.plan
        ? (zone.kind === 'indoor' ? zoneHeights(d, zone).base : zoneHeights(d, zone).top) + 0.8
        : 0;
    const correction = lift * Math.tan((pitch * Math.PI) / 180),
      angle = (bearing * Math.PI) / 180;
    const span = Math.max(
      Math.max(...xs) - Math.min(...xs),
      Math.max(...ys) - Math.min(...ys),
      height * 1.35,
      8,
    );
    const pixels = Math.max(100, Math.min(element.clientWidth * 0.68, element.clientHeight * 0.65));
    map.easeTo({
      center: geographicPoint(spec.anchor, {
        x: x + correction * Math.sin(angle),
        y: y + correction * Math.cos(angle),
      }),
      zoom: Math.min(
        21,
        Math.log2(
          (pixels /
            (span + (lift * pixels) / (element.clientHeight * 1.5 * Math.cos((pitch * Math.PI) / 180)))) *
            78271.5 *
            Math.cos((spec.anchor.latitude * Math.PI) / 180),
        ),
      ),
      offset: [0, height ? ((pixels * height) / span) * 0.38 : 0],
      pitch,
      bearing,
      duration: ms,
    });
  }
  // A rooftop room is above the ground point used as MapLibre's pivot.
  // Recompute the horizontal camera offset for the new bearing.
  function turn(bearing: number) {
    if (spec.interior && spec.roomId && !spec.plan && spec.mode !== 'visit') center(map.getPitch(), bearing);
    else map.rotateTo(bearing, { duration });
  }
  const north = nav('↑', ro ? 'Nord' : 'North', () => turn(0));
  nav('◎', ro ? 'Centrează' : 'Recenter', () => center());
  nav('⟳', ro ? 'Rotește' : 'Rotate', () => turn(map.getBearing() + 45));
  const near = nav('⇥', ro ? 'Intrare' : 'Entrance', () => {
    const door = spec.design?.entrance;
    if (!door) return;
    map.easeTo({
      center: geographicPoint(spec.anchor, door.point),
      zoom: 20.55,
      pitch: spec.plan ? 0 : 63,
      bearing: (Math.atan2(-door.normal.x, -door.normal.y) * 180) / Math.PI,
      duration,
    });
  });
  zoom('−', ro ? 'Micșorează' : 'Zoom out', () => map.zoomOut({ duration }));
  zoom('+', ro ? 'Mărește' : 'Zoom in', () => map.zoomIn({ duration }));

  let pending: { p: Point; tapped: boolean } | undefined, request: AbortController | undefined;
  const actions = group();
  const bar = buttons.lastElementChild as HTMLDivElement;
  bar.style.cssText +=
    ';position:absolute;left:50%;transform:translateX(-50%);bottom:0;white-space:nowrap;box-shadow:0 3px 14px #0006,inset 0 0 0 1px #ffffff28';
  element.appendChild(bar);
  bar.style.zIndex = '2';
  bar.style.bottom = '42px';
  const action = (a: Extract<EditorAction, { kind: 'command' }>['action']) => () =>
    send({ kind: 'command', action: a });
  actions(ro ? '+ Piesă' : '+ Item', ro ? 'Adaugă mobilier' : 'Add furniture', action('add'));
  actions(ro ? 'Încăpere' : 'Room', ro ? 'Adaugă încăpere' : 'Add room', action('room'));
  actions(ro ? 'Obiecte' : 'Objects', ro ? 'Lista obiectelor' : 'Object list', action('objects'));
  const event = right('Live', ro ? 'Simulează eveniment' : 'Simulate event', action('live'));
  const preview = left('◉', ro ? 'Previzualizare publică' : 'Public preview', action('preview'));
  async function query(p: Point, tapped: boolean) {
    if (spec.mode !== 'select' || stopped) return;
    if (!loaded || !map.isSourceLoaded('openmaptiles')) {
      if (!pending?.tapped || tapped) pending = { p, tapped };
      return;
    }
    pending = undefined;
    queried = true;
    request?.abort();
    const current = (request = new AbortController());
    const timeout = setTimeout(() => current.abort(), 6000);
    try {
      let items = buildingCandidates(map, spec.anchor, p);
      if (!items.some((c) => c.inside && !c.incomplete) && items.some((c) => c.incomplete)) {
        status('loading');
        const native = await nativeCandidates(map, spec.anchor, p, current.signal);
        if (native.some((c) => c.inside && !c.incomplete)) items = native;
      }
      if (request !== current || stopped || spec.mode !== 'select') return;
      status('ready');
      send({ kind: 'candidates', items, tapped });
    } catch {
      if (request === current && !stopped) status('error');
    } finally {
      clearTimeout(timeout);
    }
  }
  function render() {
    if (!loaded || stopped) return;
    const { design: d, plan: flat } = spec;
    const zone = d?.zones?.find((z) => z.id === spec.zone);
    const model =
      d?.footprint.length && !flat
        ? {
            id: 'current',
            design: d,
            longitude: spec.anchor.longitude,
            latitude: spec.anchor.latitude,
            live: spec.live,
            detail: true,
            section: spec.cut && spec.mode !== 'visit' ? zone?.level : undefined,
            interior: spec.interior && spec.mode !== 'visit' ? spec.roomId : undefined,
            logo: spec.logo,
          }
        : undefined;
    const signature = JSON.stringify(model ?? null);
    if (last !== signature) {
      last = signature;
      if (!map.getLayer(renderer.layer.id)) map.addLayer(renderer.layer);
      renderer.set(model ? [model] : []);
    }
    paint();
  }
  function update(next: EditorMap) {
    const was = spec;
    if (
      next.mode !== was.mode ||
      next.plan !== was.plan ||
      next.zone !== was.zone ||
      next.session !== was.session ||
      next.roomId !== was.roomId
    ) {
      releaseDrag();
      stopMotion();
    }
    spec = next;
    for (const [button, enabled] of [
      [undo, next.canUndo],
      [redo, next.canRedo],
    ] as const) {
      button.hidden = next.mode === 'visit';
      button.disabled = !enabled;
      button.style.opacity = enabled ? '1' : '.37';
    }
    const sim = next.mode === 'visit' && !!next.session;
    preview.hidden = !next.session || (!sim && (!next.zone || next.mode !== 'inspect'));
    preview.textContent = sim ? (ro ? 'Înapoi' : 'Back') : '◉';
    preview.setAttribute(
      'aria-label',
      sim ? (ro ? 'Înapoi la editare' : 'Back to editing') : ro ? 'Previzualizare publică' : 'Public preview',
    );
    event.hidden = !next.session;
    event.textContent = next.live ? 'Live' : ro ? 'Stins' : 'Off';
    if (sim) event.textContent = (ro ? 'Simulare · ' : 'Preview · ') + event.textContent;
    plan.hidden = sim;
    event.style.color = next.live ? '#ff92ab' : '#c6c5cc';
    event.setAttribute('aria-pressed', String(next.live));
    plan.textContent = next.plan ? '3D' : ro ? 'Plan' : 'Plan';
    near.hidden = !next.design?.entrance;
    if (next.plan !== was.plan) {
      if (next.plan) {
        three = camera();
        map.touchPitch.disable();
        map.stop();
        map.once('moveend', () => {
          if (!stopped && spec.plan) map.setMaxPitch(0);
        });
        map.easeTo({ pitch: 0, duration });
      } else {
        map.setMaxPitch(70);
        map.touchPitch.enable();
        if (three) map.easeTo({ ...three, duration });
        else center(54, map.getBearing() || 22);
      }
    } else if (next === initial && next.plan) {
      map.touchPitch.disable();
      map.setMaxPitch(0);
    }
    if (sim && was.mode !== 'visit' && loaded) {
      // Preview frames the complete building even when the editor was zoomed
      // into a raised room or the inspector resized the map before this update.
      center(52, map.getBearing());
    } else if (was.mode === 'visit' && was.session && next.mode !== 'visit' && next.camera) {
      fitOnResize = false;
      map.easeTo({ ...next.camera, duration });
    } else if (next.plan && !was.plan && loaded) center(0, map.getBearing());
    else if (
      next.interior &&
      next.roomId &&
      (!was.interior || was.plan !== next.plan || was.roomId !== next.roomId) &&
      loaded
    )
      center(next.plan ? 0 : 48, map.getBearing());
    if (!sim && !next.interior && was.interior && loaded && !next.plan) center(52, map.getBearing());
    if (next.candidate && next.candidate.id !== was.candidate?.id && loaded) center(0, 0);
    map.doubleClickZoom[next.mode === 'draw' ? 'disable' : 'enable']();
    if (next.mode !== 'select') {
      request?.abort();
      request = undefined;
      pending = undefined;
    }
    if (next.mode !== was.mode && next.mode === 'select') {
      queried = false;
      query({ x: 0, y: 0 }, false);
    }
    render();
  }
  map.on('error', (e) => {
    if (!loaded || ('sourceId' in e && e.sourceId === 'openmaptiles')) {
      failed = true;
      status('error');
    }
  });
  map.on('load', () => {
    loaded = true;
    failed = failed || !map.getSource('openmaptiles');
    status(failed ? 'error' : 'ready');
    render();
    if (!spec.camera && spec.design?.footprint.length) center();
  });
  map.on('idle', () => {
    if (failed || !loaded) return;
    if (pending) return void query(pending.p, pending.tapped);
    if (!queried && spec.mode === 'select') query({ x: 0, y: 0 }, false);
  });
  map.on('style.load', () => {
    last = '';
    render();
  });
  map.on('webglcontextrestored', () => {
    if (map.getLayer(renderer.layer.id)) map.removeLayer(renderer.layer.id);
    last = '';
    render();
  });
  map.on('render', () => {
    paint();
    north.style.transform = 'rotate(' + -map.getBearing() + 'deg)';
  });
  map.on('moveend', () => {
    if (loaded) send({ kind: 'camera', camera: camera() });
  });
  map.on('click', (e) => {
    if (drag || dropped) {
      dropped = false;
      return;
    }
    const pt = localPoint(spec.anchor, e.lngLat.toArray());
    if (spec.mode === 'inspect' && spec.session && spec.zone) {
      const hit = motionTarget(e.point);
      if (hit?.obj)
        return send({
          kind: 'object',
          id: hit.obj.id!,
          zone: spec.zone,
          session: spec.session,
          multi: e.originalEvent.shiftKey,
        });
      if (hit?.room)
        return send({
          kind: 'room',
          id: hit.room.id,
          zone: spec.zone,
          session: spec.session,
          edge: nearestEdge(hit.room.footprint.outer, hit.pt).i,
        });
      if (spec.objectIds?.length || spec.roomId) return send({ kind: 'command', action: 'cancel' });
    }
    if (spec.mode === 'furnish' && spec.design) {
      const zone = spec.design.zones?.find((z) => z.id === spec.zone);
      if (!zone) return;
      const h = zoneHeights(spec.design, zone);
      const point = local(e.point, zone.kind === 'indoor' ? h.base : h.top);
      if (point) send({ kind: 'point', point });
      return;
    }
    if (spec.mode === 'select') query(pt, true);
    else if (spec.plan && ['draw', 'door', 'furnish'].includes(spec.mode)) send({ kind: 'point', point: pt });
  });
  let dropped = false;
  const target = map.getCanvas();
  function pixel(e: PointerEvent) {
    const r = target.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  type Handle = Point & { action: 'rotate' | 'scale'; id: string };
  let handles: Handle[] = [];
  type Motion = {
    id: number;
    start: Point;
    origin: Point;
    z: number;
    item: Furniture;
    ids: string[];
    action: 'move' | 'rotate' | 'scale' | 'door';
    session: string;
    zone: string;
    delta: Point;
    scale?: number;
    rotation?: number;
    valid: boolean;
    moved: boolean;
    pan: boolean;
    zoom: boolean;
  };
  let motion: Motion | undefined;
  function local(p: Point, z: number) {
    return spec.plan ? fromScreen(p.x, p.y) : renderer.plane(p, z);
  }
  function motionTarget(p: Point) {
    const d = spec.design,
      zone = d?.zones?.find((z) => z.id === spec.zone);
    if (!d || !zone || spec.mode !== 'inspect') return;
    const heights = zoneHeights(d, zone),
      z = zone.kind === 'indoor' ? heights.base : heights.top;
    const pt = local(p, z);
    if (!pt) return;
    const handle = handles.find((h) => distance(p, h) < 14);
    const all = venueObjects(d).filter((o) => o.zoneId === zone.id);
    const hit = spec.plan ? undefined : renderer.pick(p.x, p.y);
    const obj = handle
      ? all.find((o) => o.id === handle.id)
      : spec.plan
        ? [...all].reverse().find((o) => containsPoint(footprint(o), pt))
        : all.find((o) => o.id === hit?.objectId);
    const room = zone.spaces?.find((r) =>
      spec.plan ? containsPoint(r.footprint, pt) : r.id === hit?.spaceId,
    );
    return { pt, obj, handle, zone, room, z };
  }
  function stopMotion() {
    const m = motion;
    if (!m) return;
    motion = undefined;
    if (m.moved && !spec.plan) renderer.move(m.ids, { x: 0, y: 0 });
    if (target.hasPointerCapture(m.id)) target.releasePointerCapture(m.id);
    if (m.pan) map.dragPan.enable();
    if (m.zoom) map.touchZoomRotate.enable();
    dropped = true;
    if (!stopped) paint();
  }
  function objectPointer(e: PointerEvent, p: Point) {
    if (e.type === 'pointerdown' && motion && motion.id !== e.pointerId) {
      stopMotion();
      return false;
    }
    const d = spec.design;
    if (!d || spec.mode !== 'inspect' || !spec.session || !spec.zone) return false;
    if (e.type === 'pointerdown' && !motion && e.button === 0) {
      const hit = motionTarget(p);
      if (!hit) return false;
      const active = hit.zone.spaces?.find((r) => r.id === spec.roomId);
      const gap = active && doorway(active);
      const door = spec.plan && active && gap && distance(toScreen(gap.point), p) < 15;
      const item = door
        ? { id: active!.id, kind: 'door', point: gap!.point, zoneId: hit.zone.id, rotation: 0, scale: 1 }
        : hit.obj;
      if (!item || item.locked || (!door && !spec.objectIds?.includes(item.id!))) return false;
      motion = {
        item,
        id: e.pointerId,
        start: p,
        origin: hit.pt,
        z: hit.z,
        ids: door ? [] : spec.objectIds!,
        action: door ? 'door' : (hit.handle?.action ?? 'move'),
        session: spec.session,
        zone: spec.zone,
        delta: { x: 0, y: 0 },
        valid: true,
        moved: false,
        pan: map.dragPan.isEnabled(),
        zoom: map.touchZoomRotate.isEnabled(),
      };
      map.stop();
      map.dragPan.disable();
      map.touchZoomRotate.disable();
      target.setPointerCapture(e.pointerId);
    }
    const m = motion;
    if (!m || m.id !== e.pointerId) return false;
    e.stopPropagation();
    e.preventDefault();
    if (e.type === 'pointermove' && (m.moved || distance(p, m.start) > (e.pointerType === 'touch' ? 8 : 4))) {
      const pt = local(p, m.z);
      if (!pt) return true;
      const pivot = m.item.point;
      m.moved = true;
      if (m.action === 'rotate') {
        const angle = (a: Point) => Math.atan2(a.y - pivot.y, a.x - pivot.x);
        m.rotation = normalize(
          Math.round((m.item.rotation + ((angle(pt) - angle(m.origin)) * 180) / Math.PI) / 5) * 5,
        );
      } else if (m.action === 'scale') {
        m.scale = Math.max(
          0.4,
          Math.min(2, (m.item.scale * distance(pt, pivot)) / Math.max(0.01, distance(m.origin, pivot))),
        );
      } else {
        m.delta = { x: pt.x - m.origin.x, y: pt.y - m.origin.y };
      }
      const objects = venueObjects(d),
        others = objects.filter((o) => !m.ids.includes(o.id!));
      m.valid = objects
        .filter((o) => m.ids.includes(o.id!))
        .every(
          (o) =>
            !o.locked &&
            !objectIssue(
              d,
              {
                ...o,
                point: { x: o.point.x + m.delta.x, y: o.point.y + m.delta.y },
                rotation: m.rotation ?? o.rotation,
                scale: m.scale ?? o.scale,
              },
              others,
            ),
        );
      if (!spec.plan && m.action === 'move') renderer.move(m.ids, m.delta);
      paint();
    }
    if (e.type === 'pointerup' || e.type === 'pointercancel') {
      stopMotion();
      if (e.type === 'pointerup' && m.moved) {
        const point = { x: m.item.point.x + m.delta.x, y: m.item.point.y + m.delta.y };
        if (m.action === 'door')
          send({ kind: 'room', session: m.session, id: m.item.id!, zone: m.zone, door: point });
        else
          send({
            kind: 'object',
            session: m.session,
            id: m.item.id!,
            zone: m.zone,
            point,
            rotation: m.rotation,
            scale: m.scale,
          });
      }
    }
    return true;
  }
  function keyboard(e: KeyboardEvent) {
    if (spec.mode === 'visit' && e.key === 'Escape' && spec.session) {
      send({ kind: 'command', action: 'cancel' });
      return;
    }
    if (
      spec.mode === 'visit' ||
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      (e.target instanceof HTMLElement && e.target.isContentEditable)
    )
      return;
    const mod = e.ctrlKey || e.metaKey,
      key = e.key.toLowerCase(),
      id = spec.objectIds?.[0];
    if (key === 'escape') send({ kind: 'command', action: 'cancel' });
    else if (mod && key === 'z') control(e.shiftKey ? 'redo' : 'undo')();
    else if (id && mod && key === 'd') send({ kind: 'command', action: 'duplicate' });
    else if (id && key === 'delete') send({ kind: 'command', action: 'delete' });
    else if (id && spec.design && spec.session && spec.zone && key.startsWith('arrow')) {
      const obj = venueObjects(spec.design).find((o) => o.id === id);
      if (!obj) return;
      const step = e.shiftKey ? 0.5 : 0.05;
      send({
        kind: 'object',
        session: spec.session,
        zone: spec.zone,
        id,
        point: {
          x: obj.point.x + step * (key === 'arrowleft' ? -1 : key === 'arrowright' ? 1 : 0),
          y: obj.point.y + step * (key === 'arrowdown' ? -1 : key === 'arrowup' ? 1 : 0),
        },
      });
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
  function releaseDrag() {
    if (!drag) return;
    const { id } = drag;
    drag = undefined;
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    dropped = true;
    map.dragPan.enable();
    map.touchZoomRotate.enable();
    if (!stopped) paint();
  }
  function pointer(e: PointerEvent) {
    if (e.type === 'pointerdown') dropped = false;
    if (objectPointer(e, pixel(e))) return;
    if (drag && e.type === 'pointerdown' && e.pointerId !== drag.id) {
      releaseDrag();
      return;
    }
    if (!spec.plan || !['door', 'adjust'].includes(spec.mode)) return;
    const pts =
      spec.mode === 'adjust' ? spec.ring : spec.design?.entrance ? [spec.design.entrance.point] : [];
    const p = pixel(e);
    if (e.type === 'pointerdown' && !drag) {
      const index = pts?.findIndex((v) => distance(toScreen(v), p) < 19) ?? -1;
      if (index < 0) return;
      drag = { index, id: e.pointerId, point: pts![index]!, start: p };
      target.setPointerCapture(e.pointerId);
      map.dragPan.disable();
      map.touchZoomRotate.disable();
    }
    if (!drag || drag.id !== e.pointerId) return;
    e.stopPropagation();
    e.preventDefault();
    if (e.type === 'pointermove') {
      const v = fromScreen(p.x, p.y),
        d = spec.design;
      drag.point =
        d && spec.mode === 'door' ? (projectDoor(d.footprint, v, d.width)?.point ?? drag.point) : v;
      paint();
    }
    if (e.type === 'pointerup' || e.type === 'pointercancel') {
      const old = drag;
      releaseDrag();
      if (e.type === 'pointerup' && (spec.mode === 'adjust' || distance(p, old.start) > 3))
        send({
          kind: 'point',
          point: distance(p, old.start) > 3 ? old.point : pts![old.index]!,
          index: old.index,
        });
      paint();
    }
  }
  const events = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;
  for (const type of events) target.addEventListener(type, pointer, true);
  window.addEventListener('blur', releaseDrag);
  window.addEventListener('keydown', keyboard, true);
  window.addEventListener('blur', stopMotion);
  target.addEventListener('lostpointercapture', stopMotion);
  target.addEventListener('lostpointercapture', releaseDrag);
  const observer = new ResizeObserver(() => {
    if (stopped || !element.clientWidth || !element.clientHeight) return;
    map.resize();
    if (loaded && fitOnResize && !spec.plan && spec.design?.footprint.length)
      center(map.getPitch(), map.getBearing(), 0);
  });
  observer.observe(element);
  update(initial);
  return {
    update,
    dispose() {
      stopped = true;
      request?.abort();
      observer.disconnect();
      window.removeEventListener('blur', releaseDrag);
      window.removeEventListener('keydown', keyboard, true);
      window.removeEventListener('blur', stopMotion);
      target.removeEventListener('lostpointercapture', stopMotion);
      stopMotion();
      target.removeEventListener('lostpointercapture', releaseDrag);
      releaseDrag();
      for (const type of events) target.removeEventListener(type, pointer, true);
      canvas.remove();
      buttons.remove();
      lower.remove();
      bar.remove();
      map.remove();
      element.classList.remove('spottr-venue-editor');
    },
  };
}

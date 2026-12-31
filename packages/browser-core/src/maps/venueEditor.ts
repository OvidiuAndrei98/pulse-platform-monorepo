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
  projectDoor,
  distance,
  type Polygon,
} from '@packages/app-core/maps/venueGeometry';
import { buildingCandidates } from './venueCandidates';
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
    const pts = spec.candidate?.polygons.flatMap((p) => p.outer) ?? spec.design?.footprint;
    if (!pts?.length) {
      map.easeTo({ center: origin, zoom: 18.2, pitch, duration });
      return;
    }
    const xs = pts.map((p) => p.x),
      ys = pts.map((p) => p.y);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2,
      y = (Math.min(...ys) + Math.max(...ys)) / 2;
    const height = spec.plan ? 0 : (spec.design?.host?.levelHeights.reduce((s, n) => s + n, 0) ?? 0);
    const span = Math.max(
      Math.max(...xs) - Math.min(...xs),
      Math.max(...ys) - Math.min(...ys),
      height * 1.35,
      8,
    );
    const pixels = Math.max(100, Math.min(element.clientWidth * 0.68, element.clientHeight * 0.65));
    map.easeTo({
      center: geographicPoint(spec.anchor, { x, y }),
      zoom: Math.min(
        21,
        Math.log2((pixels / span) * 78271.5 * Math.cos((spec.anchor.latitude * Math.PI) / 180)),
      ),
      offset: [0, height ? ((pixels * height) / span) * 0.38 : 0],
      pitch,
      bearing,
      duration: ms,
    });
  }
  const north = nav('↑', ro ? 'Nord' : 'North', () => map.resetNorth({ duration }));
  nav('◎', ro ? 'Centrează' : 'Recenter', () => center());
  nav('⟳', ro ? 'Rotește' : 'Rotate', () => map.rotateTo(map.getBearing() + 45, { duration }));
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

  function query(p: Point, tapped: boolean) {
    if (!loaded || !map.isSourceLoaded('openmaptiles')) return;
    try {
      queried = true;
      const items = buildingCandidates(map, spec.anchor, p);
      send({ kind: 'candidates', items, tapped });
    } catch {
      status('error');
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
            section: spec.cut ? zone?.level : undefined,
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
    if (next.mode !== was.mode || next.plan !== was.plan) releaseDrag();
    spec = next;
    for (const [button, enabled] of [
      [undo, next.canUndo],
      [redo, next.canRedo],
    ] as const) {
      button.hidden = next.mode === 'visit';
      button.disabled = !enabled;
      button.style.opacity = enabled ? '1' : '.37';
    }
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
    map.doubleClickZoom[next.mode === 'draw' ? 'disable' : 'enable']();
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
    if (!spec.plan || drag || performance.now() - dropped < 280) return;
    const pt = localPoint(spec.anchor, e.lngLat.toArray());
    if (spec.mode === 'select') query(pt, true);
    else if (['draw', 'door', 'furnish'].includes(spec.mode)) send({ kind: 'point', point: pt });
  });
  let dropped = -Infinity;
  const target = map.getCanvas();
  function pixel(e: PointerEvent) {
    const r = target.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function releaseDrag() {
    if (!drag) return;
    const { id } = drag;
    drag = undefined;
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    dropped = performance.now();
    map.dragPan.enable();
    map.touchZoomRotate.enable();
    if (!stopped) paint();
  }
  function pointer(e: PointerEvent) {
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
      observer.disconnect();
      window.removeEventListener('blur', releaseDrag);
      target.removeEventListener('lostpointercapture', releaseDrag);
      releaseDrag();
      for (const type of events) target.removeEventListener(type, pointer, true);
      canvas.remove();
      buttons.remove();
      lower.remove();
      map.remove();
      element.classList.remove('spottr-venue-editor');
    },
  };
}

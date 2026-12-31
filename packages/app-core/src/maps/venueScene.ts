import type { Design, Point, Volume } from './venues';
import {
  distance,
  exteriorFacades,
  upgradeDesign,
  zoneHeights,
  zonePolygons,
  type Polygon,
  type Zone,
} from './venueGeometry';
import {
  doorway,
  edges,
  intervals,
  subtractSpans,
  sizes,
  normalize,
  legacyRotation,
  type Furniture,
  type Space,
} from './venueLayout';
import { containsPoint, mix, unionArea } from './venuePolygons';

export const finishes = ['glass', 'concrete', 'brick', 'stone', 'timber', 'metal'];
export const schemes = [
  {
    style: 'Luxury',
    facade: '#291f29',
    roof: '#1c1722',
    light: '#ff185f',
    intensity: 0.83,
    windows: 10,
    decor: ['canopy', 'plants', 'steps', 'carpet', 'ropes'],
  },
  {
    style: 'Underground',
    facade: '#48464d',
    roof: '#23202b',
    light: '#a568ff',
    intensity: 0.97,
    windows: 4,
    decor: ['steps', 'lamps'],
  },
  {
    style: 'Industrial',
    facade: '#62382f',
    roof: '#322b2d',
    light: '#ff732c',
    intensity: 0.88,
    windows: 7,
    decor: ['steps', 'canopy', 'skylight'],
  },
  {
    style: 'Classic',
    facade: '#806359',
    roof: '#493734',
    light: '#ff3760',
    intensity: 0.84,
    windows: 7,
    decor: ['steps', 'plants', 'canopy', 'ropes'],
  },
  {
    style: 'Rooftop',
    facade: '#795037',
    roof: '#573638',
    light: '#ff185f',
    intensity: 0.92,
    windows: 8,
    decor: ['steps', 'plants', 'pergola', 'bar', 'lounge', 'dj'],
  },
  {
    style: 'Beach club',
    facade: '#795037',
    roof: '#956c4a',
    light: '#36efd2',
    intensity: 0.95,
    windows: 7,
    decor: ['plants', 'palms', 'pool', 'umbrellas', 'chairs', 'bar', 'pergola'],
  },
];
// Small, unlabelled swatches for the catalogue. The actual preview always uses the map.
export function styleGlyph(i: number) {
  const colors = schemes[i]!;
  const glass = i === 0,
    classic = i === 3,
    dark = i === 1;
  const art: { path: string; fill: string }[] = [];
  const paint = (path: string, fill: string) => art.push({ path, fill });
  const block = (x: number, y: number, w: number, h: number, depth: number, fill: string) => {
    const a = depth * 0.76,
      b = depth * 0.45;
    paint(`M${x} ${y}v${h}h${w}v-${h}Z`, fill);
    paint(`M${x + w} ${y}l${a} -${b}v${h}l-${a} ${b}Z`, tint(fill, '#080810', 0.4));
    paint(`M${x} ${y}l${a} -${b}h${w}l-${a} ${b}Z`, tint(fill, '#efe5dd', 0.22));
  };
  const accent = colors.light;
  paint('M6 48L42 28H116L85 55H13Z', '#101015');
  if (i < 4) {
    block(14, 22, 72, 26, 26, tint(colors.facade, '#11101a', 0.28));
    if (i === 2) for (let k = 0; k < 3; k++) block(24 + k * 20, 18, 14, 2, 12, '#8e5b42');
    const n = dark ? 4 : glass ? 10 : 6;
    for (let j = 0; j < n; j++) {
      const x = 17 + j * (68 / n),
        w = 68 / n - 2;
      paint(
        classic ? `M${x} 45V33a${w / 2} ${w / 2} 0 0 1 ${w} 0V45Z` : `M${x} ${dark ? 34 : 27}h${w}V45H${x}Z`,
        tint('#f1ca97', accent, dark ? 0.88 : 0.26 + (j % 3) * 0.15),
      );
      if (i === 2) paint(`M${x + w / 2} 26h1v19h-1Z M${x} 35h${w}v1H${x}Z`, '#462d2a');
    }
    block(12, 21, 76, 3, 26, colors.roof);
    paint('M14 46H86V48H14Z M86 46l20 -12v2L86 48Z', accent);
    block(41, 32, 18, 16, 5, '#251a25');
    block(39, 30, 22, 3, 6, accent);
    paint('M45 37h10v11H45Z M35 54l10-6h10l10 6Z', tint(accent, '#3f1520', 0.32));
  } else {
    block(13, 44, 66, 5, 39, colors.roof);
    for (let j = 0; j < 4; j++) block(30 + j * 13, 27, 1, 13, 1, '#a97655');
    for (let j = 0; j < 8; j++) block(27 + j * 6, 27, 4, 2, 11, '#cc9656');
    block(29, 35, 42, 4, 7, '#ad6447');
    if (i === 5) {
      block(42, 43, 23, 1, 7, '#2baea7');
      for (const x of [25, 75])
        paint(`M${x} 43V26l-10 5 3-6 7-2-8-4 8-1 3 3 6-4 5 2-8 5 7 3 2 6-12-6v16Z`, '#57997b');
    } else for (const x of [19, 64]) block(x, 40, 13, 4, 7, '#dfa796');
    paint('M13 44H79v2H13Z M79 44l30 -18v2L79 46Z', accent);
  }
  return art;
}
export type Surface = {
  a: Point;
  b: Point;
  normal: Point;
  bottom: number;
  top: number;
  texture: 'wall' | 'door' | 'sign' | 'halo';
  color: string;
  count: number;
  lit: boolean;
};
export type Scene = { volumes: Volume[]; faces: Surface[]; unplaced: string[] };
export function tint(a: string, b: string, t: number) {
  return (
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
function frame(center: Point, normal: Point) {
  const at = (u: number, v: number) => ({
    x: center.x - u * normal.y + v * normal.x,
    y: center.y + u * normal.x + v * normal.y,
  });
  const rect = (u: number, v: number, w: number, h: number) => [
    at(u - w / 2, v + h / 2),
    at(u + w / 2, v + h / 2),
    at(u + w / 2, v - h / 2),
    at(u - w / 2, v - h / 2),
  ];
  return { at, rect };
}
type Box = (
  part: string,
  points: Point[],
  base: number,
  height: number,
  color: string,
  holes?: Point[][],
) => void;
function plant(add: Box, p: Point, z: number, size: number, palm = false) {
  const ring = (r: number) =>
    Array.from({ length: 7 }, (_, i) => ({
      x: p.x + Math.cos(i * 0.8976) * r,
      y: p.y + Math.sin(i * 0.8976) * r,
    }));
  add('pot', ring(size * 0.23), z, 0.46 * size, '#6a4631');
  if (palm) add('trunk', ring(0.11), z, 2.4 * size, '#9b7043');
  for (let i = 0; i < 9; i++) {
    const a = i * 2.39996,
      f = frame(p, { x: Math.cos(a), y: Math.sin(a) });
    const reach = size * (0.35 + 0.13 * Math.sin(i * 42));
    add(
      'leaf',
      [p, f.at(-0.105 * size, reach * 0.52), f.at(0, reach), f.at(0.105 * size, reach * 0.52)],
      z + (palm ? 2.36 : 0.4) * size,
      (0.26 + 0.2 * Math.abs(Math.sin(i))) * size,
      i % 2 ? '#507849' : '#2e5438',
    );
  }
}
function legacyItems(d: Design, zone: Zone, shape: Polygon, result: Furniture[]) {
  const a = shape.outer[0]!,
    b = shape.outer[1]!,
    len = distance(a, b),
    normal = { x: (b.y - a.y) / len, y: (a.x - b.x) / len };
  const local = frame(a, normal);
  const coords = shape.outer.map((p) => ({
    x: (p.y - a.y) * normal.x - (p.x - a.x) * normal.y,
    y: (p.x - a.x) * normal.x + (p.y - a.y) * normal.y,
  }));
  const x = Math.min(...coords.map((p) => p.x)),
    y = Math.min(...coords.map((p) => p.y));
  const w = Math.max(...coords.map((p) => p.x)) - x,
    h = Math.max(...coords.map((p) => p.y)) - y;
  const occupied: { point: Point; r: number }[] = [];
  const manual = d.appearance?.objects?.filter((obj) => obj.zoneId === zone.id) ?? [];
  const place = (
    kind: string,
    u: number,
    v: number,
    width: number,
    depth: number,
    manualItem?: (typeof manual)[number],
  ) => {
    if (
      !manualItem &&
      (!d.decor.includes(kind === 'floorTiles' ? 'dj' : kind) || manual.some((o) => o.kind === kind))
    )
      return;
    const scale = manualItem?.scale ?? 1;
    const angle = Math.atan2(normal.y, normal.x) + ((manualItem?.rotation ?? 0) * Math.PI) / 180;
    const facing = { x: Math.cos(angle), y: Math.sin(angle) };
    const r = (Math.min(width, depth) * scale) / 2;
    for (let i = 0; i < (manualItem ? 1 : 13); i++) {
      const shift = i === 0 ? 0 : Math.ceil(i / 4) * 0.085;
      const point =
        manualItem?.point ??
        local.at(
          x +
            w * ((d.appearance?.layout === 1 ? 1 - u : u) + shift * Math.round(Math.cos((i * Math.PI) / 2))),
          y +
            h * ((d.appearance?.layout === 2 ? 1 - v : v) + shift * Math.round(Math.sin((i * Math.PI) / 2))),
        );
      const f = frame(point, facing);
      if (
        occupied.some((o) => distance(point, o.point) < o.r + r + 0.4) ||
        (d.entrance && zone.kind === 'outdoor' && distance(point, d.entrance.point) < r + 2)
      )
        continue;
      const bounds = { outer: f.rect(0, 0, width * scale + 0.32, depth * scale + 0.32), holes: [] };
      if (unionArea([bounds], [shape]) > 1e-5) continue;
      occupied.push({ point, r });
      if (!manualItem)
        result.push({
          id: 'auto-' + result.length,
          zoneId: zone.id,
          kind,
          point,
          scale,
          rotation: normalize((angle * 180) / Math.PI + 90),
        });
      return;
    }
  };
  for (const item of manual)
    if (Object.hasOwn(sizes, item.kind))
      place(item.kind, 0, 0, sizes[item.kind]![0]!, sizes[item.kind]![1]!, item);
  const put = (kind: string, u: number, v: number) => place(kind, u, v, sizes[kind]![0]!, sizes[kind]![1]!);
  put('bar', 0.5, 0.19);
  if (!d.decor.includes('bar')) put('pergola', 0.5, 0.19);
  put('pool', 0.5, 0.56);
  put('dj', 0.5, 0.86);
  if (!d.decor.includes('pool') && d.decor.includes('dj') && w >= 14 && h >= 12)
    place('floorTiles', 0.5, 0.55, 5.3, 4.25);
  for (const u of [0.19, 0.81])
    for (const v of [0.27, 0.71]) {
      for (const k of ['lounge', 'chairs', 'tables']) put(k, u, v);
      put('umbrellas', u, v - 0.17);
      put('plants', u < 0.5 ? 0.06 : 0.94, v);
    }
  for (const u of [0.09, 0.91]) for (const v of [0.11, 0.89]) put('palms', u, v);
}

function pavilion(
  room: Space,
  rooms: Space[],
  floor: number,
  add: Box,
  inside: boolean,
  detail: boolean,
  gold: string,
  d: Design,
) {
  if (room.enclosure === 'open') return;
  const roof = floor + room.clearHeight,
    frameColor = d.style === 'Classic' ? '#9c7959' : '#30282b';
  const footprint = room.footprint,
    opening = doorway(room);
  const closed = room.enclosure === 'closed';
  const finish =
    d.style === 'Underground'
      ? '#48474b'
      : d.style === 'Classic'
        ? '#9b795e'
        : d.style === 'Industrial'
          ? '#743e35'
          : '#522f30';
  const ring = footprint.outer;
  const sides = edges(footprint);
  for (const side of sides) {
    const { len, normal, segment } = side;
    // The frame follows the outward normal even for clockwise input rings.
    const forward = (side.b.y - side.a.y) * normal.x - (side.b.x - side.a.x) * normal.y > 0;
    const [a, b] = forward ? ([side.a, side.b] as const) : ([side.b, side.a] as const);
    const f = frame(mix(a, b, 0.5), normal);
    const profile = room.walls.find((w) => w.segment === segment)?.finish ?? 'glass';
    const covered = rooms
      .filter((r) => r !== room && r.enclosure === 'closed' && r.id < room.id)
      .map((r) => r.footprint);
    const spans = subtractSpans([[0, 1]], intervals(a, b, covered));
    const cut = opening?.edge.segment === segment && closed ? opening : undefined;
    const offset = cut ? ((cut.point.y - a.y) * normal.x - (cut.point.x - a.x) * normal.y) / len : 0;
    const width = (room.door?.width ?? 0) / len;
    const segments = cut ? subtractSpans(spans, [[offset - width / 2, offset + width / 2]]) : spans;
    const strip = (part: string, l: number, r: number, z: number, h: number, depth: number, color: string) =>
      add(part, f.rect(((l + r) / 2 - 0.5) * len, 0, (r - l) * len, depth), floor + z, h, color);
    for (const [l, r] of segments) {
      if ((r - l) * len < 0.01) continue;
      const panel = profile === 'solid';
      const height = room.clearHeight;
      if (closed && profile !== 'open') {
        if (panel) {
          strip('roomWall', l, r, 0, height, 0.14, finish);
          if (detail)
            for (const lift of [1.32, 1.94]) {
              const w = (r - l) * len - 0.32;
              if (w <= 0) continue;
              const center = ((l + r) / 2 - 0.5) * len;
              add('shelf', f.rect(center, -0.22, w, 0.3), floor + lift, 0.06, '#774838');
              add('stripLight', f.rect(center, -0.36, w, 0.035), floor + lift, 0.03, gold);
              for (let i = 0, n = Math.min(24, Math.floor(w / 0.32)); i < n; i++) {
                const x = center + w * ((i + 0.5) / n - 0.5);
                add(
                  'bottle',
                  f.rect(x, -0.23, 0.11, 0.11),
                  floor + lift + 0.06,
                  0.16 + (i % 3) * 0.035,
                  ['#b2783f', '#848251', '#ba5140'][i % 3]!,
                );
              }
            }
        } else {
          const sill = profile === 'sill' ? 0.9 : 0.1;
          strip('roomBase', l, r, 0, sill, 0.14, frameColor);
          strip('pane', l, r, sill, room.clearHeight - sill, 0.036, '#88a4ac');
        }
      }
      const count =
        detail && closed && profile !== 'solid' ? Math.max(1, Math.ceil(((r - l) * len) / 2.1)) : 1;
      for (let i = 0; i <= count; i++) {
        const x = (l + ((r - l) * i) / count - 0.5) * len;
        add('mullion', f.rect(x, 0, 0.085, 0.12), floor, height, frameColor);
      }
    }
    if (!inside)
      for (const [l, r] of spans) strip('roomBeam', l, r, room.clearHeight - 0.15, 0.15, 0.17, frameColor);
    if (cut) {
      strip(
        'lintel',
        offset - width / 2,
        offset + width / 2,
        2.25,
        room.clearHeight - 2.25,
        0.13,
        frameColor,
      );
      strip('stripLight', offset - width / 2, offset + width / 2, 2.22, 0.03, 0.18, gold);
    }
  }
  if (inside) return;
  const mid = ring.reduce((c, p) => ({ x: c.x + p.x / ring.length, y: c.y + p.y / ring.length }), {
    x: 0,
    y: 0,
  });
  const inset = ring.map((p) => mix(p, mid, 0.26));
  const sky =
    room.roof === 'skylight' &&
    unionArea([{ outer: inset, holes: [] }], [footprint]) < 1e-6 &&
    inset.every((p) => containsPoint(footprint, p));
  add('roomRoof', ring, roof, 0.18, frameColor, sky ? [inset] : []);
  if (sky) {
    add('pane', inset, roof + 0.1, 0.045, '#9badaa');
    for (const edge of edges({ outer: inset, holes: [] })) {
      const f = frame(mix(edge.a, edge.b, 0.5), edge.normal);
      add('rim', f.rect(0, 0, edge.len, 0.065), roof + 0.16, 0.066, '#63534a');
    }
  }
}

function fixture(add: Box, o: Furniture, z: number, d: Design, power: number, simple: boolean) {
  const angle = (o.rotation * Math.PI) / 180;
  const f = frame(o.point, { x: Math.sin(angle), y: -Math.cos(angle) }),
    s = o.scale;
  const kind = o.kind;
  const wood = d.style === 'Beach club' ? '#bc8f64' : d.style === 'Industrial' ? '#86503a' : '#905634';
  const dark = d.style === 'Classic' ? '#614438' : '#29222a';
  const fabric =
    (
      {
        Luxury: '#982d49',
        Underground: '#4c4358',
        Industrial: '#735443',
        Classic: '#ba8060',
        'Beach club': '#e0cba3',
      } as Record<string, string>
    )[d.style] ?? '#a64150';
  const top =
    o.finish === 'stone'
      ? '#b8a496'
      : o.finish === 'wood'
        ? wood
        : o.finish === 'brass'
          ? '#ca9252'
          : '#cfaa75';
  const gold = '#b58246',
    light = tint('#806045', '#ffe5ab', o.lit === false ? 0 : power);
  const at = (u: number, v: number) => f.at(u * s, v * s);
  const box = (
    u: number,
    v: number,
    h: number,
    w: number,
    l: number,
    depth: number,
    color: string,
    part = kind,
  ) => add(part, f.rect(u * s, v * s, w * s, l * s), z + h * s, depth * s, color);
  const round = (
    u: number,
    v: number,
    h: number,
    w: number,
    l: number,
    depth: number,
    color: string,
    r = Math.min(w, l) / 2,
    part = kind,
  ) => {
    const points: Point[] = [];
    for (let i = 0; i < 4; i++)
      for (let j = 0; j <= 3; j++) {
        const t = ((i + j / 3) * Math.PI) / 2;
        const p = at(
          u + (i === 0 || i === 3 ? 1 : -1) * (w / 2 - r) + r * Math.cos(t),
          v + (i < 2 ? 1 : -1) * (l / 2 - r) + r * Math.sin(t),
        );
        if (!points.length || distance(points.at(-1)!, p) > 1e-5) points.push(p);
      }
    if (distance(points[0]!, points.at(-1)!) < 1e-5) points.pop();
    add(part, points, z + h * s, depth * s, color);
  };
  const stool = (x: number, y: number) => {
    round(x, y, 0, 0.42, 0.42, 0.06, gold);
    box(x, y, 0.06, 0.105, 0.105, 0.54, gold);
    round(x, y, 0.6, 0.51, 0.51, 0.13, fabric);
  };
  const [w, h] = sizes[kind]!;
  const strip = o.lit === false ? 'inlay' : 'stripLight';
  if (!['plants', 'palms', 'umbrellas', 'floorTiles'].includes(kind))
    box(0, 0, 0.003, w!, h!, 0.012, '#392529', 'contact');
  if (simple) {
    box(0, 0, 0.02, w! * 0.95, h! * 0.95, Math.min(1, sizes[kind]![2]!), kind === 'pool' ? '#368797' : wood);
    return;
  }
  switch (kind) {
    case 'tables':
    case 'lounge':
      if (kind === 'lounge')
        for (const q of [-1, 1]) {
          round(0, q * 1.25, 0, 3, 0.84, 0.32, dark, 0.15);
          for (const j of [-1, 0, 1]) round(j, q * 1.2, 0.32, 0.985, 0.8, 0.2, fabric, 0.11);
          round(0, q * 1.59, 0.48, 3, 0.23, 0.49, fabric, 0.11);
        }
      round(0, 0, 0, 0.69, 0.53, 0.07, gold);
      box(0, 0, 0.07, 0.19, 0.19, 0.51, dark);
      round(0, 0, 0.58, 1.3, 1, 0.085, top, 0.16);
      round(0, 0, 0.665, 0.15, 0.15, 0.12, light, 0.075, 'candle');
      break;
    case 'stool':
      stool(0, 0);
      break;
    case 'bar': {
      const capsule = o.bar === 'oval' || o.bar === 'island',
        r = capsule ? 0.85 : 0.12;
      round(0, 0, 0.015, 5.75, 1.52, 0.17, dark, 0.38);
      round(0, 0, 0.18, 5.9, 1.72, 0.87, wood, r);
      for (const sign of [-1, 1])
        for (let i = -12; i <= 12; i++)
          box(i * (capsule ? 0.17 : 0.225), sign * 0.863, 0.18, 0.065, 0.044, 0.85, '#603626');
      round(0, 0, 1.03, 6.04, 1.84, 0.045, light, r, strip);
      round(0, 0, 1.075, 6.2, 1.96, 0.135, top, r);
      if (o.bar === 'u') for (const q of [-1, 1]) box(q * 2.7, -1.34, 0.02, 0.72, 0.86, 1.18, top);
      round(0, 0, 1.21, 4.7, 0.76, 0.032, '#543535', 0.35);
      for (let i = -6; i <= 6; i++)
        if (i % 3 !== 0)
          round(i * 0.31, 0.06, 1.242, 0.12, 0.12, 0.19 + (i % 2) * 0.04, i % 2 ? '#9d5732' : '#686742');
      for (const q of [-1, 1]) box(q * 1.72, 0, 1.24, 0.045, 0.045, 1.34, gold);
      round(0, 0, 2.58, 4.65, 0.68, 0.09, gold, 0.33);
      round(0, 0, 2.671, 4.58, 0.61, 0.025, light, 0.3, strip);
      round(0, 0, 2.699, 4.41, 0.44, 0.009, dark, 0.21);
      round(0, 0, 2.565, 4.62, 0.65, 0.045, light, 0.32, strip);
      // An open-air bar may carry its own canopy within the same footprint.
      if (
        d.decor.includes('pergola') &&
        !d.zones
          ?.find((z) => z.id === o.zoneId)
          ?.spaces?.some((room) => room.enclosure !== 'open' && containsPoint(room.footprint, o.point)) &&
        d.zones?.find((z) => z.id === o.zoneId)?.kind !== 'indoor'
      ) {
        for (const q of [-1, 1]) {
          for (const i of [-1, 1]) box(q * 3.13, i * 1.35, 0, 0.115, 0.115, 2.72, wood, 'pergola');
          box(0, q * 1.35, 2.65, 6.42, 0.12, 0.11, wood, 'pergola');
        }
        for (let i = -7; i <= 7; i++) box(i * 0.44, 0, 2.76, 0.21, 3.37, 0.085, top, 'pergola');
      }
      const n = o.stools ?? 6;
      for (let j = 0; j < n; j++) stool((j - (n - 1) / 2) * Math.min(0.83, 5.25 / Math.max(1, n - 1)), 1.49);
      break;
    }
    case 'pergola':
      for (const q of [-1, 1]) {
        for (const i of [-1, 1]) box(q * 3, i * 1.36, 0, 0.14, 0.14, 2.77, wood);
        box(0, q * 1.36, 2.76, 6.35, 0.17, 0.16, wood);
      }
      for (let i = -6; i <= 6; i++) box(i * 0.49, 0, 2.92, 0.22, 3.3, 0.12, top);
      break;
    case 'pool':
      round(0, 0, 0, 5.96, 4.16, 0.14, '#debf95', 0.5);
      round(0, 0, 0.14, 5.52, 3.72, 0.032, '#297987', 0.4, 'water');
      break;
    case 'chairs':
      for (const q of [-1, 1]) {
        box(q * 0.51, 0, 0, 0.8, 1.96, 0.2, wood);
        round(q * 0.51, 0, 0.2, 0.77, 1.94, 0.12, '#f4e9d1', 0.065);
        round(q * 0.51, -0.66, 0.32, 0.75, 0.6, 0.21, fabric, 0.1);
      }
      break;
    case 'palms':
    case 'plants':
      plant(add, o.point, z, s * (kind === 'palms' ? 1.9 : 1), kind === 'palms');
      break;
    case 'dj':
      box(0, 0, 0, 3.2, 1, 1, dark);
      for (const q of [-1, 1]) {
        box(q * 1.74, 0, 0, 0.54, 1, 1.46, '#12111a');
        round(q * 0.65, 0, 1, 0.53, 0.53, 0.03, '#92879e');
      }
      break;
    case 'floorTiles':
      for (let j = 0; j < 5; j++)
        for (let k = 0; k < 4; k++)
          box(
            (j - 2) * 1.06,
            (k - 1.5) * 1.06,
            0.02,
            1.02,
            1.02,
            0.04,
            tint('#36242c', d.light, (0.06 + ((7 * j + k) % 5) * 0.045) * power),
          );
      break;
    case 'umbrellas':
      box(0, 0, 0, 0.08, 0.08, 2.4, gold);
      for (let j = 0; j < 12; j++) {
        const p = (i: number) => at(1.09 * Math.cos((i * Math.PI) / 6), 1.09 * Math.sin((i * Math.PI) / 6));
        add('canopyFabric', [o.point, p(j), p(j + 1)], z + 2 * s, 0.42 * s, j % 2 ? '#e7d4b0' : '#b96b52');
      }
      break;
  }
}

// Resolve the old procedural layout once per immutable snapshot. V3 stores
// every instance explicitly, including an intentionally empty arrangement.
const resolved = new WeakMap<Design, Furniture[]>();
export function venueObjects(d: Design): Furniture[] {
  if (d.schemaVersion === 3) return d.appearance?.objects ?? [];
  const cached = resolved.get(d);
  if (cached) return cached;
  const objects: Furniture[] = (d.appearance?.objects ?? []).map((obj, i) => ({
    ...legacyRotation(d, obj),
    id: 'manual-' + i,
  }));
  for (const zone of d.zones ?? [])
    if (zone.kind !== 'indoor')
      for (const shape of zonePolygons(d, zone)) legacyItems(d, zone, shape, objects);
  resolved.set(d, objects);
  return objects;
}
export function explicitLayout(d: Design): Design {
  return d.schemaVersion === 3
    ? d
    : { ...d, schemaVersion: 3, appearance: { ...d.appearance, objects: venueObjects(d) } };
}

export function compileScene(
  source: Design,
  live: boolean,
  detail = true,
  section?: number,
  interior?: string,
): Scene {
  const d =
    source.schemaVersion === 1
      ? upgradeDesign(source, { latitude: 0, longitude: 0, locationRevision: 0 })
      : source;
  const volumes: Volume[] = [],
    faces: Surface[] = [],
    unplaced: string[] = [];
  let objectId: string | undefined, spaceId: string | undefined;
  const add: Box = (part, points, base, height, color, holes) => {
    if (height > 0 && points.length >= 3)
      volumes.push({ part, points, base, top: base + height, color, holes, objectId, spaceId });
  };
  const power = live && d.lights ? d.intensity : 0,
    accent = tint('#4a3646', d.light, power),
    gold = tint('#856743', '#ffd493', power),
    look = d.appearance;
  const levels = d.host?.levelHeights.slice(0, section === undefined ? undefined : section) ?? [];
  const cap = levels.reduce((s, n) => s + n, d.host?.base ?? 0);
  const door = d.entrance;
  const zones = d.zones ?? [];
  const full = zones.filter((z) => z.kind === 'indoor' && z.whole).length === d.levels;
  for (const p of d.host?.polygons ?? []) {
    add(
      full ? 'facade' : 'host',
      p.outer,
      d.host!.base,
      cap - d.host!.base,
      full ? d.facade : '#2a2932',
      p.holes,
    );
    if (section === undefined) add('roof', p.outer, cap, 0.036, full ? d.roof : '#34333d', p.holes);
    if (full && detail && section === undefined && d.decor.includes('skylight')) {
      const center = p.outer.reduce(
        (c, a) => ({ x: c.x + a.x / p.outer.length, y: c.y + a.y / p.outer.length }),
        { x: 0, y: 0 },
      );
      const f = frame(center, { x: 0, y: -1 });
      for (const i of [-1, 0, 1]) {
        const pane = f.rect(i * 4, 0, 3.55, 2.4);
        if (unionArea([{ outer: pane, holes: [] }], [p]) <= 1e-5) {
          add('skylight', pane, cap, 0.35, '#201e23');
          add('glass', f.rect(i * 4, 0, 3.4, 2.25), cap + 0.35, 0.03, tint('#393440', '#ffac75', power));
          for (let j = -1; j < 2; j++)
            add('rib', f.rect(4 * i + j, 0, 0.065, 2.32), cap + 0.38, 0.08, '#221d27');
        }
      }
    }
  }
  const signed = new Set<string>();
  for (const zone of [...zones].sort((a, b) => b.level - a.level)) {
    if (section !== undefined && zone.level > section) continue;
    const { base, top } = zoneHeights(d, zone),
      deck = zone.kind !== 'indoor';
    for (const p of zonePolygons(d, zone)) {
      if (deck || !full || section === zone.level)
        add(
          deck ? 'deck' : 'floor',
          p.outer,
          deck ? base : (section === zone.level ? base : top) - 0.065,
          deck ? 0.35 : 0.065,
          deck ? d.roof : d.facade,
          p.holes,
        );
    }
    const floor = deck ? top : base;
    if (deck || section === zone.level)
      for (const room of zone.spaces ?? []) {
        spaceId = room.id;
        pavilion(room, zone.spaces!, floor, add, room.id === interior, detail, gold, d);
      }
    spaceId = undefined;
    const walls = exteriorFacades(d, zone);
    const primary =
      walls.find((w) => w.segment === look?.signSegment) ??
      walls.find((w) => w.side === d.signSide) ??
      walls[0];
    const back =
      primary &&
      walls
        .filter((w) => w.normal.x * primary.normal.x + w.normal.y * primary.normal.y < -0.7)
        .sort((a, b) => distance(b.start, b.end) - distance(a.start, a.end))[0];
    for (const wall of walls) {
      const { start, end, normal, side, segment } = wall;
      const len = distance(start, end),
        f = frame(mix(start, end, 0.5), normal);
      const attrs = look?.faces?.find((v) => v.segment === segment);
      const color = attrs?.facade ?? d.facade;
      const lit = !!power && (attrs?.lights ?? look?.lightSides?.includes(side) ?? true);
      const strip = (part: string, z: number, h: number, depth: number, fill: string) =>
        add(part, f.rect(0, depth / 2, len, depth), z, h, fill);
      const skin = (
        texture: Surface['texture'],
        u: number,
        v: number,
        w: number,
        bottom: number,
        h: number,
        fill = color,
        count = 0,
      ) =>
        faces.push({
          texture,
          a: f.at(u - w / 2, v),
          b: f.at(u + w / 2, v),
          normal,
          bottom,
          top: bottom + h,
          color: fill,
          count,
          lit,
        });
      if (deck) {
        const entrance =
          door?.zoneId === zone.id && door.segment === segment && door.polygon === wall.polygon
            ? door
            : undefined;
        const center = entrance
          ? (entrance.point.y - start.y) * normal.x -
            (entrance.point.x - start.x) * normal.y -
            ((end.y - start.y) * normal.x - (end.x - start.x) * normal.y) / 2
          : 0;
        const runs = entrance
          ? subtractSpans([[-len / 2, len / 2]], [[center - entrance.width / 2, center + entrance.width / 2]])
          : [[-len / 2, len / 2] as const];
        for (const [a, b] of runs) {
          add('rail', f.rect((a + b) / 2, 0.03, b - a, 0.06), top + 0.96, 0.055, '#74645b');
          if (detail)
            for (let i = 0, n = Math.min(40, Math.ceil((b - a) / 2.7)); i <= n; i++)
              add('post', f.rect(a + ((b - a) * i) / n, 0, 0.05, 0.05), top, 1, '#574b4a');
        }
      } else {
        if (!full) strip('facade', base, top - base, 0.04, color);
        if (detail) {
          const n =
            (attrs?.windows ?? d.windows)
              ? Math.min(32, Math.max(1, Math.round((len * (look?.windowCount ?? 9)) / 28)))
              : 0;
          skin('wall', 0, 0.055, len, base, top - base, color, n);
          if (n) {
            const spacing = len / n,
              style = d.style,
              depth = top - base;
            const beam = (u: number, z: number, w: number, h: number, c: string, out = 0.14) =>
              add('profile', f.rect(u, out / 2, w, out), z, h, c);
            if (style === 'Luxury') {
              for (let i = 0; i < n; i++)
                beam((i + 0.5) * spacing - len / 2, base + 0.14, 0.072, depth - 0.22, '#946d49');
              beam(0, top - 0.24, len, 0.055, gold, 0.19);
            } else if (style === 'Underground') {
              for (let i = 0; i < n * 3; i++)
                beam(((i + 0.5) * spacing) / 3 - len / 2, base + 0.1, 0.135, depth - 0.16, '#302f39', 0.22);
              beam(0, base + 0.13, len, 0.28, '#232129', 0.26);
            } else if (style === 'Industrial') {
              for (let i = 0; i < n; i += 2)
                beam((i + 0.5) * spacing - len / 2, base, 0.18, depth, '#312a2a', 0.28);
              beam(0, top - 0.28, len, 0.22, '#312a2a', 0.26);
              beam(0, base + depth * 0.64, len, 0.052, '#352f31');
            } else if (style === 'Classic' && spacing > 1.3) {
              for (let i = 0; i < n; i++) {
                const x = (i + 0.5) * spacing - len / 2,
                  r = Math.min(spacing * 0.4, depth * 0.29);
                beam(x - r, base + 0.12, 0.14, depth * 0.57, '#ac8c75', 0.2);
                for (let j = 0; j < 12; j++) {
                  const u = ((j + 0.5) * Math.PI) / 12;
                  beam(
                    x + Math.cos(u) * r,
                    base + depth * 0.58 + Math.sin(u) * r,
                    r * 0.28,
                    0.14,
                    '#bc9e81',
                    0.18,
                  );
                }
              }
              beam(0, base + 0.08, len, 0.28, '#755449', 0.21);
            }
          }
          if (zone.level === levels.length - 1 || !full) {
            const classic = d.style === 'Classic';
            strip(
              'cornice',
              top - 0.12,
              classic ? 0.33 : 0.13,
              classic ? 0.3 : 0.12,
              classic ? '#c29776' : d.roof,
            );
            strip('rim', top + 0.015, 0.035, 0.075, tint(color, gold, 0.57));
          }
        }
      }
      const z = deck ? top : base + 0.09;
      if (!deck) strip('trim', z, 0.055, 0.075, lit ? tint(color, accent, 0.45) : '#473546');
      if (!deck && lit && detail) skin('halo', 0, 0.13, len, z - 1.6, 3.3, accent);
      if (
        detail &&
        (d.sign || look?.logoEventId) &&
        (wall === primary || (wall === back && look?.signBack)) &&
        !signed.has(segment)
      ) {
        const width = Math.min(len * 0.68, Math.max(3, Array.from(d.sign).length * d.signSize * 1.12));
        const height = Math.min(d.signSize, deck ? 1.7 : (top - base) * 0.29);
        const isDoor = door && door.segment === segment && base === 0;
        const pos = isDoor
          ? Math.max(
              -len / 2 + width / 2,
              Math.min(
                len / 2 - width / 2,
                (door.point.y - start.y) * normal.x - (door.point.x - start.x) * normal.y - len / 2,
              ),
            )
          : 0;
        const lift = deck
          ? top + 0.05
          : Math.max(base + 0.1, Math.min(top - height - 0.25, isDoor ? 3.14 : top));
        const depth = isDoor && d.decor.includes('canopy') ? 1.52 : 0.21;
        if (look?.signPanel !== false) {
          add('sign', f.rect(pos, depth / 2, width, depth), lift, height, '#211624');
          add('bezel', f.rect(pos, depth, width, 0.05), lift + height, 0.04, gold);
        }
        skin('sign', pos, depth + 0.04, width, lift, height, '#ffffff');
        signed.add(segment);
      }
    }
  }
  if (door && !look?.shared) {
    const f = frame(door.point, door.normal),
      w = door.width;
    const outdoor = !!door.zoneId;
    const h = outdoor ? 2.45 : Math.min(3, (levels[0] ?? 3) - 0.22);
    add('door', f.rect(0, 0.09, w, 0.18), 0, outdoor ? 0.025 : h, '#201526');
    if (detail) {
      if (!outdoor && d.style === 'Underground') {
        for (const q of [-1, 1]) add('portal', f.rect(q * (w / 2 + 0.11), 0.47, 0.22, 0.94), 0, h, '#211d28');
        add('portal', f.rect(0, 0.47, w + 0.44, 0.94), h, 0.18, '#211d28');
        add('stripLight', f.rect(0, 0.945, w, 0.04), h - 0.05, 0.05, accent);
      }
      if (!outdoor)
        faces.push({
          texture: 'door',
          a: f.at(-w / 2, 0.2),
          b: f.at(w / 2, 0.2),
          normal: door.normal,
          bottom: 0,
          top: h,
          lit: true,
          color: gold,
          count: 0,
        });
      for (const s of [-1, 1]) {
        add('jamb', f.rect(s * (w / 2 - 0.05), 0.13, 0.11, 0.32), 0, h, gold);
        if (d.decor.includes('plants')) {
          plant(add, f.at(s * (w / 2 + 0.62), 0.65), 0, 1.72);
          if (d.style === 'Luxury') plant(add, f.at(s * (w / 2 + 1.36), 0.88), 0, 1.4);
        }
        if (d.decor.includes('ropes'))
          for (let i = 0; i < 3; i++) {
            add('stanchion', f.rect((s * w) / 2, 1.2 + i * 1.25, 0.075, 0.075), 0, 1, gold);
            if (i < 2) add('rope', f.rect((s * w) / 2, 1.825 + i * 1.25, 0.048, 1.25), 0.8, 0.07, '#ac163c');
          }
      }
      if (d.decor.includes('steps'))
        for (let i = 0; i < 3; i++)
          add('step', f.rect(0, 0.5 + i * 0.32, w + 0.45, 0.32), 0, 0.12 * (3 - i), '#aa8063');
      if (d.decor.includes('carpet')) add('carpet', f.rect(0, 2.2, w - 0.14, 4.4), 0.01, 0.04, '#660c27');
      if (!outdoor && zones.every((s) => s.level !== 0)) {
        add('awning', f.rect(0, 0.61, w + 0.65, 1.22), h, 0.18, '#8a6544');
        if (d.sign)
          faces.push({
            texture: 'sign',
            a: f.at(-w / 2, 1.23),
            b: f.at(w / 2, 1.23),
            normal: door.normal,
            bottom: h - 0.6,
            top: h + 0.17,
            lit: true,
            color: gold,
            count: 0,
          });
      }
      if (d.decor.includes('canopy') || outdoor)
        add('canopy', f.rect(0, 0.74, w + 0.64, 1.46), h, 0.145, d.roof);
      if (d.decor.includes('lamps'))
        for (const s of [-1, 1]) add('lamp', f.rect((s * w) / 2, 0.22, 0.16, 0.21), 0.12, h - 0.15, accent);
    }
  }
  if (detail) {
    for (const obj of venueObjects(d)) {
      const zone = zones.find((z) => z.id === obj.zoneId);
      if (!zone || !Object.hasOwn(sizes, obj.kind)) {
        unplaced.push(obj.id ?? obj.kind);
        continue;
      }
      if (zone.kind === 'indoor' ? section !== zone.level : section !== undefined && zone.level > section)
        continue;
      objectId = obj.id;
      const heights = zoneHeights(d, zone);
      fixture(add, obj, zone.kind === 'indoor' ? heights.base : heights.top, d, power, volumes.length > 3500);
    }
  }
  return { volumes, faces, unplaced };
}

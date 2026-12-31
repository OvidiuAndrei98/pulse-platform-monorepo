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
import { mix, unionArea } from './venuePolygons';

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
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      f = frame(p, { x: Math.cos(a), y: Math.sin(a) });
    for (let j = 0; j < 5; j++) {
      const h = palm ? 2.34 + 0.16 * Math.sin(0.84 * j) : 0.42 + 0.145 * j - 0.02 * j * j;
      const reach = (palm ? 0.108 : 0.094) * size;
      add(
        'leaf',
        f.rect(0, (j + 0.5) * reach, (0.095 - 0.015 * j) * size, reach * 1.3),
        z + h * size,
        size * (palm ? 0.081 : 0.13),
        i % 2 ? '#467140' : '#28482e',
      );
    }
  }
}
function furniture(
  d: Design,
  zone: Zone,
  shape: Polygon,
  z: number,
  add: Box,
  unplaced: string[],
  power: number,
) {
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
      const box = (u: number, v: number, e: number, W: number, H: number, D: number, c: string) =>
        add(kind, f.rect(u * scale, v * scale, W * scale, H * scale), z + e * scale, D * scale, c);
      const gold = '#e8a860',
        wood = '#925132',
        dark = '#241b28',
        linen = '#eebbb2';
      switch (kind) {
        case 'floorTiles': {
          for (let j = 0; j < 5; j++)
            for (let k = 0; k < 4; k++) {
              const hue = [0.35, 0.17, 0.08, 0.28, 0.13, 0.21][(j * 7 + k * 9) % 6]!;
              box(
                (j - 2) * 1.06,
                (k - 1.5) * 1.06,
                0.02,
                1.02,
                1.02,
                0.04,
                tint('#36242c', d.light, hue * power),
              );
            }
          break;
        }
        case 'bar':
        case 'pergola': {
          if (kind === 'bar') {
            box(0, 0.35, 0, 6, 1, 1.1, wood);
            box(0, 0.35, 1.1, 6.2, 1.1, 0.12, gold);
            for (let j = -3; j <= 3; j++) {
              box(j * 0.77, 1.42, 0, 0.2, 0.2, 0.54, dark);
              box(j * 0.77, 1.42, 0.54, 0.5, 0.5, 0.12, wood);
            }
          }
          if (kind === 'pergola' || d.decor.includes('pergola')) {
            for (const s of [-1, 1]) for (const q of [-1, 1]) box(s * 3, q * 1.3, 0, 0.15, 0.15, 2.8, wood);
            for (const q of [-1, 1]) box(0, q * 1.3, 2.75, 6.3, 0.19, 0.16, wood);
            for (let j = -6; j <= 6; j++) box(j * 0.5, 0, 2.92, 0.29, 3.2, 0.12, gold);
          }
          break;
        }
        case 'pool':
          box(0, 0, 0, 5.9, 4.1, 0.11, '#ccbd99');
          box(0, 0, 0.11, 5.5, 3.7, 0.02, '#129baf');
          break;
        case 'dj':
          box(0, 0, 0, 3.2, 1, 1, dark);
          for (const q of [-1, 1]) {
            box(q * 1.74, 0, 0, 0.54, 1, 1.46, '#12111a');
            box(q * 0.65, 0, 1, 0.53, 0.53, 0.03, '#92879e');
          }
          break;
        case 'palms':
        case 'plants':
          plant(add, point, z, scale * (kind === 'palms' ? 1.9 : 1), kind === 'palms');
          break;
        case 'umbrellas':
          box(0, 0, 0, 0.08, 0.08, 2, gold);
          for (let n = 0; n < 5; n++)
            box(0, 0, 2 + n * 0.08, 2.1 - n * 0.36, 2.1 - n * 0.36, 0.08, n % 2 ? linen : '#fff3df');
          break;
        case 'chairs':
          for (const q of [-1, 1]) {
            box(q * 0.54, 0, 0, 0.85, 2, 0.22, wood);
            box(q * 0.54, 0, 0.22, 0.78, 1.98, 0.14, '#efe3c9');
            box(q * 0.54, -0.66, 0.35, 0.78, 0.62, 0.18, linen);
          }
          break;
        case 'lounge':
          for (const q of [-1, 1]) {
            box(0, q * 1.27, 0, 3, 0.82, 0.39, '#914851');
            for (const j of [-1, 0, 1]) box(j, q * 1.27, 0.39, 0.96, 0.8, 0.2, linen);
            box(0, q * 1.65, 0.58, 3, 0.12, 0.33, linen);
          } // falls through
        default:
          box(0, 0, 0, 1.25, 1, 0.45, wood);
          box(0, 0, 0.45, 1.3, 1, 0.05, gold);
          box(0, 0, 0.5, 0.2, 0.2, 0.2, '#fff5b8');
      }
      return;
    }
    if (!unplaced.includes(kind)) unplaced.push(kind);
  };
  const sizes: Record<string, [number, number]> = {
    bar: [6.5, 3.6],
    pergola: [6.5, 3.6],
    lounge: [3.2, 3.5],
    tables: [1.4, 1.2],
    pool: [6, 4.2],
    dj: [4.1, 1],
    palms: [2.2, 2.2],
    plants: [1.1, 1.1],
    chairs: [2, 2.1],
    umbrellas: [2.2, 2.2],
  };
  for (const item of manual) if (sizes[item.kind]) place(item.kind, 0, 0, ...sizes[item.kind]!, item);
  const put = (kind: string, u: number, v: number) => place(kind, u, v, ...sizes[kind]!);
  put('bar', 0.5, 0.19);
  if (!d.decor.includes('bar')) put('pergola', 0.5, 0.19);
  put('pool', 0.5, 0.56);
  put('dj', 0.5, 0.86);
  if (!d.decor.includes('pool') && d.decor.includes('dj') && !manual.length && w >= 14 && h >= 12)
    place('floorTiles', 0.5, 0.55, 5.3, 4.25);
  for (const u of [0.19, 0.81])
    for (const v of [0.27, 0.71]) {
      for (const k of ['lounge', 'chairs', 'tables']) put(k, u, v);
      put('umbrellas', u, v - 0.17);
      put('plants', u < 0.5 ? 0.06 : 0.94, v);
    }
  for (const u of [0.09, 0.91]) for (const v of [0.11, 0.89]) put('palms', u, v);
}

export function compileScene(source: Design, live: boolean, detail = true, section?: number): Scene {
  const d =
    source.schemaVersion === 1
      ? upgradeDesign(source, { latitude: 0, longitude: 0, locationRevision: 0 })
      : source;
  const volumes: Volume[] = [],
    faces: Surface[] = [],
    unplaced: string[] = [];
  const add: Box = (part, points, base, height, color, holes) => {
    if (height > 0 && points.length >= 3 && volumes.length < 4800)
      volumes.push({ part, points, base, top: base + height, color, holes });
  };
  const power = live && d.lights ? d.intensity : 0,
    accent = tint('#4a3646', d.light, power),
    gold = tint('#856743', '#ffd493', power),
    look = d.appearance;
  const levels = d.host?.levelHeights.slice(0, section === undefined ? undefined : section + 1) ?? [];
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
    add('roof', p.outer, cap, 0.036, full ? d.roof : '#34333d', p.holes);
    if (full && detail && d.decor.includes('skylight')) {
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
      if (deck || !full)
        add(
          deck ? 'deck' : 'floor',
          p.outer,
          deck ? base : top - 0.065,
          deck ? 0.35 : 0.065,
          deck ? d.roof : d.facade,
          p.holes,
        );
      if (deck && detail) {
        furniture(d, zone, p, top, add, unplaced, power);
        // Clip the seams of timber boards to the deck, including inner courts.
        const y0 = Math.min(...p.outer.map((v) => v.y)),
          y1 = Math.max(...p.outer.map((v) => v.y));
        for (let y = y0 + 0.25; y < y1; y += Math.max(0.32, (y1 - y0) / 72)) {
          const xs = [p.outer, ...p.holes]
            .flatMap((ring) =>
              ring.flatMap((a, i) => {
                const b = ring[(i + 1) % ring.length]!;
                return a.y > y !== b.y > y ? [a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)] : [];
              }),
            )
            .sort((a, b) => a - b);
          for (let j = 1; j < xs.length; j += 2) {
            const left = xs[j - 1]! + 0.04,
              right = xs[j]! - 0.04;
            if (right > left)
              add(
                'plank',
                [
                  { x: left, y },
                  { x: right, y },
                  { x: right, y: y + 0.025 },
                  { x: left, y: y + 0.025 },
                ],
                top,
                0.009,
                tint(d.roof, '#20121c', 0.48),
              );
          }
        }
      }
    }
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
        strip('rail', top + 0.96, 0.055, 0.06, gold);
        if (detail)
          for (let i = 0, n = Math.min(40, Math.ceil(len / 2.7)); i <= n; i++)
            add('post', f.rect(len * (i / n - 0.5), 0, 0.05, 0.05), top, 1, gold);
      } else {
        if (!full) strip('facade', base, top - base, 0.04, color);
        if (detail) {
          const n =
            (attrs?.windows ?? d.windows)
              ? Math.min(32, Math.max(1, Math.round((len * (look?.windowCount ?? 9)) / 28)))
              : 0;
          skin('wall', 0, 0.055, len, base, top - base, color, n);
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
      strip('trim', z, 0.09, 0.095, lit ? accent : '#473546');
      if (lit && detail) skin('halo', 0, 0.13, len, z - 1.6, 3.3, accent);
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
  if (door) {
    const f = frame(door.point, door.normal),
      w = door.width;
    const outdoor = !!door.zoneId;
    const h = outdoor ? 2.45 : Math.min(3, (levels[0] ?? 3) - 0.22);
    add('door', f.rect(0, 0.09, w, 0.18), 0, outdoor ? 0.025 : h, '#201526');
    if (detail) {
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
  return { volumes, faces, unplaced };
}

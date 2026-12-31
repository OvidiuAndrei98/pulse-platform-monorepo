import { fitEntrance, projectDoor, volumes, validDesign, type Design, type Point } from '../maps/venues';

export type Preview = {
  design: Design;
  plan: boolean;
  angle: number;
  live: boolean;
  commit?: (d: Design) => void;
};
export function projection({ design: d, plan, angle, live }: Preview) {
  const rad = (angle * Math.PI) / 180,
    cos = Math.cos(rad),
    sin = Math.sin(rad);
  const p = d.footprint,
    extent = Math.max(12, ...p.map((a) => Math.hypot(a.x, a.y)));
  const scale = plan ? 88 / extent : Math.min(134 / extent, 190 / (extent + d.levels * d.height + 6));
  const depth = (a: Point) => (plan ? a.y : a.y * cos + a.x * sin);
  function xy(a: Point, z: number) {
    return {
      x: 160 + (plan ? a.x : a.x * cos - a.y * sin) * scale,
      y:
        (plan ? 106 : 124 + scale * d.levels * d.height * 0.32) -
        scale * (depth(a) * (plan ? 1 : 0.5) + (plan ? 0 : 0.84) * z),
    };
  }
  const faces: { points: string; fill: string; shade: number; order: number }[] = [];
  const polygon = (points: Point[], fill: string, shade: number, order: number) =>
    faces.push({ points: points.map((a) => a.x + ',' + a.y).join(' '), fill, shade, order });
  if (validDesign(d)) {
    for (const v of volumes(d, live)) {
      if (plan && v.part !== 'facade') continue;
      const order = -v.points.reduce((s, a) => s + depth(a), 0) / v.points.length;
      if (!plan)
        v.points.forEach((a, i) => {
          const b = v.points[(i + 1) % v.points.length]!;
          polygon(
            [xy(a, v.base), xy(b, v.base), xy(b, v.top), xy(a, v.top)],
            v.color,
            0.14 + 0.25 * Math.abs((xy(a, 0).y - xy(b, 0).y) / (scale * Math.hypot(a.x - b.x, a.y - b.y))),
            -(depth(a) + depth(b)) / 2 + v.base * 0.58,
          );
        });
      polygon(
        v.points.map((a) => xy(a, v.top)),
        v.color,
        0,
        order + v.top * 0.58 + 0.01,
      );
    }
  } else if (p.length)
    polygon(
      p.map((a) => xy(a, 0)),
      '#761931',
      0,
      0,
    );
  const door = fitEntrance(p, d.side, d.fraction, d.width);
  const visible = (side: number) => {
    const a = p[side]!,
      b = p[(side + 1) % p.length]!;
    const area = p.reduce(
      (sum, v, i) => sum + v.x * p[(i + 1) % p.length]!.y - v.y * p[(i + 1) % p.length]!.x,
      0,
    );
    return ((b.x - a.x) * cos - (b.y - a.y) * sin) * area > 0;
  };
  const sign = fitEntrance(p, d.signSide, 0.5, 1);
  return {
    faces: faces.sort((a, b) => a.order - b.order),
    vertices: plan ? p.map((a) => xy(a, 0)) : [],
    door: door && (plan || visible(d.side)) ? xy(door.point, plan ? 0 : 1.2) : undefined,
    sign: !plan && sign && visible(d.signSide) ? xy(sign.point, d.levels * d.height + 1) : undefined,
    local: (x: number, y: number) => ({ x: (x - 160) / scale, y: (106 - y) / scale }),
  };
}
export function dragPreview(preview: Preview, start: Point, target: Point) {
  const d = preview.design,
    p = projection(preview),
    a = p.local(target.x, target.y);
  if (Math.hypot(target.x-start.x,target.y-start.y)<3) return d;
  const vertex = p.vertices.findIndex((v) => Math.hypot(v.x - start.x, v.y - start.y) < 12);
  if (vertex >= 0) {
    const footprint = d.footprint.map((v, i) =>
      i === vertex ? { x: Math.round(a.x * 10) / 10, y: Math.round(a.y * 10) / 10 } : v,
    );
    return { ...d, footprint, confirmed: false };
  }
  if (!p.door||Math.hypot(p.door.x-start.x,p.door.y-start.y)>14) return d;
  const hit = projectDoor(d.footprint, a, d.width);
  return hit ? { ...d, side: hit.side, fraction: hit.fraction } : d;
}

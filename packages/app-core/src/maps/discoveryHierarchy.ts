import { project, unproject, type Coordinate } from './geometry';

/** Prepared from the complete eligible catalogue. Viewport filtering only selects branches. */
export type GeoNode<T extends Coordinate & { key: string }> = Coordinate & {
  key: string;
  sites: T[];
  ancestorKeys: readonly string[];
  parent?: GeoNode<T>;
  children?: readonly [GeoNode<T>, GeoNode<T>];
};

type Position<T> = { site: T; x: number; y: number };
const leafNodes = new WeakMap<object, GeoNode<Coordinate & { key: string }>>();

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function digest(left: string, right: string) {
  let hash = 2166136261;
  for (const part of [left, right]) {
    for (let i = 0; i < part.length; i++) hash = Math.imul(hash ^ part.charCodeAt(i), 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function prepareMapHierarchy<T extends Coordinate & { key: string }>(sites: readonly T[]) {
  if (!sites.length) return;
  const points = sites.map((site) => ({ site, ...project(site, 0) })).sort((a, b) => a.x - b.x);
  // Cut the longitude circle in its largest empty interval so venues across ±180° are neighbors.
  let start = points[0]!.x,
    gap = start + 256 - points[points.length - 1]!.x;
  for (let i = 1; i < points.length; i++) {
    const distance = points[i]!.x - points[i - 1]!.x;
    if (distance > gap) {
      gap = distance;
      start = points[i]!.x;
    }
  }
  for (const p of points) if (p.x < start) p.x += 256;

  function build(members: Position<T>[]): GeoNode<T> {
    if (members.length === 1) {
      const { site } = members[0]!;
      const node = {
        key: site.key,
        latitude: site.latitude,
        longitude: site.longitude,
        sites: [site],
        ancestorKeys: [],
      };
      leafNodes.set(site, node);
      return node;
    }
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity,
      sumX = 0,
      sumY = 0;
    for (const { x, y } of members) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      sumX += x;
      sumY += y;
    }
    const axis = maxX - minX >= maxY - minY ? 'x' : 'y';
    members.sort((a, b) => a[axis] - b[axis] || compare(a.site.key, b.site.key));
    const middle = members.length / 2;
    // Favor the biggest local gap and break equal gaps near the median. On large
    // catalogues bound the depth even when the data consists of successive outliers.
    const edge = Math.max(1, Math.floor(members.length / 8));
    let cut = Math.floor(middle),
      largest = -1;
    for (let i = edge; i <= members.length - edge; i++) {
      const distance = members[i]![axis] - members[i - 1]![axis];
      if (distance > largest || (distance === largest && Math.abs(i - middle) < Math.abs(cut - middle))) {
        largest = distance;
        cut = i;
      }
    }
    const left = build(members.slice(0, cut)),
      right = build(members.slice(cut));
    const positions = [...left.sites, ...right.sites];
    // This leaf-to-leaf boundary is unique within this tree. The child digest
    // also distinguishes revisions which add/remove points on either side of it.
    const key =
      'geo:' +
      left.sites[left.sites.length - 1]!.key +
      '|' +
      right.sites[0]!.key +
      '|' +
      digest(left.key, right.key);
    const center = unproject({ x: sumX / members.length, y: sumY / members.length }, 0);
    if (center.longitude > 180) center.longitude -= 360;
    const node: GeoNode<T> = { ...center, key, sites: positions, ancestorKeys: [], children: [left, right] };
    left.parent = node;
    right.parent = node;
    return node;
  }
  function link(node: GeoNode<T>, ancestors: readonly string[]) {
    node.ancestorKeys = ancestors;
    if (node.children) {
      const lineage = [node.key, ...ancestors];
      for (const child of node.children) link(child, lineage);
    }
  }
  link(build(points), []);
}

export function mapLeaf<T extends Coordinate & { key: string }>(site: T): GeoNode<T> | undefined {
  return leafNodes.get(site) as GeoNode<T> | undefined;
}

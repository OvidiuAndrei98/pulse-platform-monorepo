import type { Coordinate, Point } from './geometry';

const RADIUS_METRES = 12;
const EARTH_METRES = 6_371_008.8;
const RAD = Math.PI / 180;
const OUTER = [
  [-1, 0], [1, 0], [0, 1], [0, -1],
  [-Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, Math.SQRT1_2],
  [-Math.SQRT1_2, -Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2],
] as const;

function slotOffset(slot: number): Point {
  if (slot < OUTER.length) {
    const [east, north] = OUTER[slot]!;
    return { x: east * RADIUS_METRES, y: north * RADIUS_METRES };
  }
  // Fill the interior with a deterministic sequence, without changing earlier
  // slots or increasing the radius when a catalogue grows.
  const index = slot - OUTER.length + 1;
  const fraction = index.toString(2).split('').reverse().reduce((sum, bit, i) => sum + Number(bit) / 2 ** (i + 1), 0);
  const radius = 9 * Math.sqrt(fraction);
  const angle = index * Math.PI * (3 - Math.sqrt(5));
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
}

function displayPosition(anchor: Coordinate, slot: number | null): Coordinate {
  if (slot === null) return anchor;
  const { x, y } = slotOffset(slot);
  const distance = Math.hypot(x, y) / EARTH_METRES;
  const heading = Math.atan2(x, y);
  const lat = anchor.latitude * RAD;
  const latitude = Math.asin(Math.sin(lat) * Math.cos(distance) + Math.cos(lat) * Math.sin(distance) * Math.cos(heading));
  const longitude = anchor.longitude + Math.atan2(Math.sin(heading) * Math.sin(distance) * Math.cos(lat),
    Math.cos(distance) - Math.sin(lat) * Math.sin(latitude)) / RAD;
  return { latitude: latitude / RAD, longitude: ((longitude + 540) % 360) - 180 };
}

export function createMapDisplaySlots() {
  const anchors = new Map<string, Map<string, number | null>>();
  const anchorById = new Map<string, string>();
  return {
    update(groups: ReadonlyMap<string, readonly { id: string }[]>) {
      for (const [key, events] of groups) for (const { id } of events) {
        const old = anchorById.get(id);
        if (old !== undefined && old !== key) {
          anchors.get(old)?.delete(id);
          if (!anchors.get(old)?.size) anchors.delete(old);
        }
        anchorById.set(id, key);
      }
      for (const [key, events] of groups) {
        let members = anchors.get(key);
        if (!members) anchors.set(key, members = new Map());
        const incoming = events.filter(({ id }) => !members.has(id));
        if (!incoming.length) continue;
        if (members.size + incoming.length === 1) {
          members.set(incoming[0]!.id, null);
          continue;
        }
        // A formerly solitary marker claims the first free slot when its anchor
        // first becomes shared. Hidden members keep their reservations.
        const taken = new Set(members.values());
        let slot = 0;
        for (const id of [...[...members].filter(([, value]) => value === null).map(([id]) => id), ...incoming.map(e => e.id)]) {
          while (taken.has(slot)) slot++;
          members.set(id, slot++);
        }
      }
    },
    get(key: string, id: string, anchor: Coordinate) {
      const slot = anchors.get(key)?.get(id) ?? null;
      return { slot, coordinate: displayPosition(anchor, slot) };
    },
  };
}

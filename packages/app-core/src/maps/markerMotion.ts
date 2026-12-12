import { IOS_EVENT_PIN_OFFSET_Y } from './eventPin';
import { project, unproject, type Coordinate } from './geometry';

type MarkerNode = Coordinate & {
  key: string;
  events: readonly { id: string }[];
};
type Pose = Coordinate & {
  opacity: number;
  offsetY: number;
};
export type MarkerMotionFrame<T extends MarkerNode> = Pose & {
  marker: T;
  active: boolean;
  target: boolean;
};

const DURATION = 200;
type Track<T extends MarkerNode> = {
  marker: T;
  target: boolean;
  from: Pose;
  to: Pose;
  start: number;
  wasOwner: boolean;
  handoff: number;
};

function home(marker: MarkerNode): Pose {
  return {
    latitude: marker.latitude,
    longitude: marker.longitude,
    opacity: 1,
    offsetY: marker.events.length === 1 ? IOS_EVENT_PIN_OFFSET_Y : 0,
  };
}

function sameDestination(a: Pose, b: Pose) {
  return (
    a.latitude === b.latitude &&
    a.longitude === b.longitude &&
    a.offsetY === b.offsetY &&
    a.opacity === b.opacity
  );
}

function ramp(elapsed: number, begin: number, end: number) {
  const x = Math.max(0, Math.min(1, (elapsed - begin) / (end - begin)));
  return x * x * (3 - 2 * x);
}

function blend(a: number, b: number, fraction: number) {
  return a + (b - a) * fraction;
}

function opacityAt<T extends MarkerNode>(track: Track<T>, now: number) {
  const elapsed = now - track.start;
  const fade = track.target ? ramp(elapsed, 32, 132) : ramp(elapsed, 0, 110);
  return blend(track.from.opacity, track.to.opacity, fade);
}

function position<T extends MarkerNode>(track: Track<T>, now: number): Pose {
  const elapsed = now - track.start;
  const { from, to } = track;
  if (elapsed >= DURATION) return to;
  if (elapsed <= 0) return from;
  const progress = elapsed / DURATION;
  const circle = track.marker.events.length > 1;
  // Bring the pins out promptly on split. On merge, keep some geographic
  // separation until most of the pink artwork has already faded.
  const t = !track.target && !circle ? progress ** 2 : 1 - (1 - progress) ** 2;
  let { latitude, longitude } = to;
  if (from.longitude !== longitude || from.latitude !== latitude) {
    const a = project(from, 0),
      b = project(to, 0);
    const dx = b.x - a.x;
    const point = unproject({ x: a.x + (dx - 256 * Math.round(dx / 256)) * t, y: blend(a.y, b.y, t) }, 0);
    latitude = point.latitude;
    longitude = ((point.longitude + 540) % 360) - 180;
  }
  // Apply one envelope to the complete symbol, including count, stroke and LIVE.
  return { latitude, longitude, offsetY: to.offsetY, opacity: opacityAt(track, now) };
}

function owns<T extends MarkerNode>(track: Track<T>, now: number) {
  return now < track.handoff ? track.wasOwner : track.target;
}

function eventOwners<T extends MarkerNode>(markers: Iterable<T>) {
  const owners = new Map<string, T>();
  for (const marker of markers) for (const event of marker.events) owners.set(event.id, marker);
  return owners;
}

function commonOwner<T extends MarkerNode>(marker: T, byEvent: ReadonlyMap<string, T>) {
  const owner = byEvent.get(marker.events[0]!.id);
  if (
    owner &&
    owner.events.length > marker.events.length &&
    marker.events.every((e) => byEvent.get(e.id) === owner)
  )
    return owner;
}

// The old and new partitions can each have several members in one branch. Transfer
// the whole branch at the same instant, when its incoming bodies become dominant.
function handOff<T extends MarkerNode>(
  tracks: Map<string, Track<T>>,
  before: Map<string, T>,
  after: Map<string, T>,
  now: number,
) {
  const visited = new Set<string>();
  for (const track of tracks.values()) {
    if (!track.target || visited.has(track.marker.key)) continue;
    const targets = new Set<T>([track.marker]);
    const sources = new Set<T>();
    for (const marker of targets) {
      visited.add(marker.key);
      for (const event of marker.events) {
        const old = before.get(event.id);
        if (!old || sources.has(old)) continue;
        sources.add(old);
        for (const member of old.events) {
          const next = after.get(member.id);
          if (next) targets.add(next);
        }
      }
    }
    if (
      !sources.size ||
      (targets.size === 1 && sources.size === 1 && sources.values().next().value!.key === track.marker.key)
    )
      continue;
    const peak = (nodes: Set<T>, time: number) => {
      let opacity = 0;
      for (const node of nodes) {
        const entry = tracks.get(node.key);
        if (entry) opacity = Math.max(opacity, opacityAt(entry, time));
      }
      return opacity;
    };
    let lo = now,
      hi = now + DURATION;
    while (hi - lo > 1) {
      const mid = (lo + hi) / 2;
      if (peak(targets, mid) >= peak(sources, mid)) hi = mid;
      else lo = mid;
    }
    for (const marker of targets) {
      const entry = tracks.get(marker.key)!;
      entry.wasOwner = false;
      entry.handoff = hi;
    }
    for (const marker of sources) {
      const entry = tracks.get(marker.key);
      if (entry && !entry.target) {
        entry.wasOwner = true;
        entry.handoff = hi;
      }
    }
  }
}

export function createMarkerMotion<T extends MarkerNode>() {
  let tracks = new Map<string, Track<T>>();
  let latestTime = -Infinity;
  return {
    retarget(
      markers: readonly T[],
      _zoom: number,
      now: number,
      options: { reduced?: boolean; reset?: boolean; dataChanged?: boolean; cameraMoving?: boolean } = {},
    ) {
      now = latestTime = Math.max(latestTime, now);
      if (options.reduced || options.reset) tracks.clear();
      let invalidated = false;
      if (options.dataChanged) {
        const next = eventOwners(markers);
        for (const [key, track] of tracks)
          if (track.marker.events.some((e) => !next.has(e.id))) {
            tracks.delete(key);
            invalidated = true;
          }
      }
      // Camera and selection updates with the same partition only refresh payloads.
      const current = [...tracks.values()].filter((t) => t.target);
      if (
        !invalidated &&
        current.length === markers.length &&
        markers.every((marker) => {
          const track = tracks.get(marker.key);
          return track?.target && sameDestination(track.to, home(marker));
        })
      ) {
        for (const marker of markers) tracks.get(marker.key)!.marker = marker;
        return;
      }

      const next = eventOwners(markers);
      const previous = eventOwners(current.map((t) => t.marker));
      const owners = eventOwners([...tracks.values()].filter((t) => owns(t, now)).map((t) => t.marker));
      const result = new Map<string, Track<T>>();
      for (const marker of markers) {
        const old = tracks.get(marker.key),
          to = home(marker);
        const lostOwner = options.dataChanged && old && marker.events.every((e) => !owners.has(e.id));
        if (old?.target && !lostOwner && sameDestination(old.to, to)) {
          result.set(marker.key, { ...old, marker, wasOwner: true, handoff: now });
          continue;
        }
        const parent = commonOwner(marker, previous);
        const entering = marker.events.some((e) => previous.has(e.id));
        const startPose = parent ? position(tracks.get(parent.key)!, now) : to;
        const from = old ? position(old, now) : { ...startPose, offsetY: to.offsetY, opacity: 0 };
        // The parent can become ineligible before a filter's surviving child
        // has appeared. Show that child immediately, while letting its tip settle.
        const validFrom = lostOwner ? { ...from, opacity: 1 } : from;
        const animate = !!old || entering;
        result.set(marker.key, {
          marker,
          target: true,
          from: animate ? validFrom : to,
          to,
          start: animate ? now : -Infinity,
          wasOwner: !animate,
          handoff: now,
        });
      }
      for (const [key, old] of tracks) {
        if (result.has(key) || !old.marker.events.some((e) => next.has(e.id))) continue;
        const parent = commonOwner(old.marker, next);
        const from = position(old, now);
        if (!old.target && from.opacity === 0) continue;
        const to = { ...(parent ? home(parent) : old.target ? from : old.to), offsetY: from.offsetY, opacity: 0 };
        if (!old.target && sameDestination(to, old.to)) {
          result.set(key, { ...old, wasOwner: false, handoff: now });
        } else {
          result.set(key, {
            marker: old.marker,
            target: false,
            from,
            to,
            start: now,
            wasOwner: false,
            handoff: now,
          });
        }
      }
      handOff(result, owners, next, now);
      tracks = result;
    },
    sample(_zoom: number, now: number, _cameraMoving = false) {
      // The first RAF timestamp can precede a synchronous camera/data update
      // sampled with performance.now() during the same browser frame.
      now = latestTime = Math.max(latestTime, now);
      const frames: MarkerMotionFrame<T>[] = [];
      let moving = false;
      for (const [key, track] of tracks) {
        if (now - track.start < DURATION) moving = true;
        else if (!track.target) {
          tracks.delete(key);
          continue;
        }
        const pose = position(track, now);
        frames.push({
          ...pose,
          marker: track.marker,
          active: owns(track, now),
          target: track.target,
        });
      }
      return { frames, moving };
    },
  };
}

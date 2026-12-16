/** All distances are in layout points (CSS pixels on the web). */
export type EventHeaderMode = "expanded" | "collapsed";
export type EventHeaderPosition = { y: number; mode: EventHeaderMode; intent: number };
export const openEventHeader: EventHeaderPosition = { y: 0, mode: "expanded", intent: 0 };
export const headerSnapMs = 285;

/** Ease into the movement, then coast to rest. Both ends have zero velocity. */
export function easeEventHeader(t: number) {
  "worklet";
  return 1 - (1 - t) ** 3 * (1 + 3 * t);
}

function smoothstep(value: number) {
  "worklet";
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

// The reference actions are 56 units high. Their real size sets the optical
// distances. The actual row position and safe area determine the tabs' travel.
export function eventHeaderFrame(closed: number, y: number, controlHeight: number, reduced: boolean) {
  "worklet";
  const unit = controlHeight / 56;
  const a = 1 - closed;
  return {
    // The title always reaches full size in the same pass as the actions.
    // Scroll depth only affects the backdrop, never the revealed title.
    titleScale: reduced ? 1 : 1 - .40 * closed,
    titleY: reduced ? 0 : -18 * unit * (1 - a),
    titleOpacity: smoothstep((a - .34) / .66),
    buttonScale: reduced ? 1 : .72 + .28 * a,
    buttonY: reduced ? 0 : -16 * unit * (1 - a),
    buttonOpacity: smoothstep((a - .12) / .77),
    blurOpacity: smoothstep(y / (95 * unit)),
  };
}

export function scrollEventHeader(
  previous: EventHeaderPosition, offset: number, maxOffset: number, travel: number, controlHeight: number,
  searching = false,
): EventHeaderPosition {
  "worklet";
  // Neither edge of an iOS rubber-band gesture is a direction change.
  const y = Math.max(0, Math.min(offset, maxOffset));
  const delta = y - previous.y;
  if (!y) return openEventHeader;
  const threshold = 16;
  const intent = delta * previous.intent < 0 ? delta : previous.intent + delta;
  const nearTop = Math.min(travel, 92 * controlHeight / 56) / 2;
  // Keep the search field and close action pinned even with the keyboard
  // dismissed. Closing search must not replay a scroll made in the results.
  if (searching) return { y, mode: "expanded", intent: 0 };
  // Scroll chooses the destination. The UI clock owns the whole transition,
  // even when a finger pauses without releasing the list.
  let mode = previous.mode;
  if (y <= nearTop || intent <= -threshold) mode = "expanded";
  // Let the first poster reach the pinned row before hiding the initial title.
  // Collapsing earlier would expose an empty strip above the first poster.
  else if (intent >= threshold && y >= travel) mode = "collapsed";
  return { y, mode, intent: mode === previous.mode ? Math.max(-threshold, Math.min(threshold, intent)) : 0 };
}

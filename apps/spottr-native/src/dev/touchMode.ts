import { useSyncExternalStore } from "react";

// Session-only. No account data, touch history or coordinates are stored here.
let enabled = process.env.EXPO_PUBLIC_TOUCH_VISUALIZER === "1";
const listeners = new Set<() => void>();

export function toggleTouches() {
  enabled = !enabled;
  listeners.forEach(notify => notify());
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

const read = () => enabled;
export const useTouches = () => useSyncExternalStore(subscribe, read, read);

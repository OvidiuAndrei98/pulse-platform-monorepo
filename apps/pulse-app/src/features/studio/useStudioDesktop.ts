"use client";

import { useSyncExternalStore } from "react";

// Match Studio's wide shell. Keep a phone rotated into landscape on its existing flow.
const wide = "(min-width: 760px) and ((min-height: 540px) or (min-width: 961px))";
function subscribe(notify: () => void) {
  const media = window.matchMedia(wide);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
export function useStudioDesktop() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(wide).matches, () => false);
}

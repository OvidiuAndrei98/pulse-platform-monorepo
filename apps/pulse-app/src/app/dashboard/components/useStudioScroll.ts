"use client";

import { useLayoutEffect } from "react";

// Keep the return position in this tab only. Don't persist searches or event data.
const positions = new Map<string, number>();
export function useStudioScroll(owner: string | undefined, view: string, ready: boolean, retain = false) {
  useLayoutEffect(() => {
    if (!owner || !ready) return;
    const key = owner + ":" + view;
    const offset = positions.get(key);
    const frame = requestAnimationFrame(() => {
      if (offset !== undefined) window.scrollTo({ top: offset, behavior: "instant" });
      // Forward can reopen the same detail without clicking the row again.
      if (!retain) positions.delete(key);
    });
    function remember(event: MouseEvent) {
      if (event.ctrlKey || event.shiftKey || event.metaKey || event.button !== 0) return;
      const link = event.target instanceof Element && event.target.closest("a");
      if (!link || link.target || link.origin !== location.origin) return;
      if (new URL(link.href).searchParams.has("from") || link.hasAttribute("data-studio-drilldown")) {
        positions.set(key, window.scrollY);
        if (positions.size > 12) positions.delete(positions.keys().next().value!);
      }
    }
    document.addEventListener("click", remember, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("click", remember, true);
    };
  }, [owner, view, ready, retain]);
}

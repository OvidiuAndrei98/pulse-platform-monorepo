"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { studioSegments } from "@packages/app-core/studio/operations";

// Offset every column from the same origin. Using a flex gap lets fractional
// CSS pixel truncation build up across the row on displays such as 2.625×.
export function segmentPosition(index: number) {
  return { left: "calc(var(--segment-inset) + " + index + " * (var(--segment-width) + var(--segment-gap)))" };
}

// Keep the same physical width and gap for every segment. Leave any remainder
// at the two edges instead of distributing rounding errors between columns.
export function SegmentRow({ count, className, children, interactive = false }: {
  count: number; className: string; children: ReactNode; interactive?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row || count < 1) return;
    function snap() {
      if (!row) return;
      const bounds = row.getBoundingClientRect();
      if (!bounds.width) return;
      const ratio = window.devicePixelRatio || 1;
      const preferred = parseFloat(getComputedStyle(row).getPropertyValue("--segment-space"));
      const layout = studioSegments(bounds.width, count, preferred, ratio, bounds.left);
      if (!layout) return;
      row.style.setProperty("--segment-width", layout.size + "px");
      row.style.setProperty("--segment-gap", layout.gap + "px");
      row.style.setProperty("--segment-inset", layout.inset + "px");
    }
    snap();
    const observer = new ResizeObserver(snap);
    observer.observe(row, { box: "border-box" });
    window.addEventListener("resize", snap);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", snap);
    };
  }, [count]);
  return <div ref={ref} className={className} data-studio-segments={interactive ? "scans" : "places"}
    aria-hidden={interactive ? undefined : true}>{children}</div>;
}

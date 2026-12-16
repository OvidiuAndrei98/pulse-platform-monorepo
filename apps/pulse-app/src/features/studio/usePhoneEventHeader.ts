"use client";

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import {
  easeEventHeader, eventHeaderFrame, headerSnapMs, openEventHeader, scrollEventHeader, type EventHeaderPosition,
} from "@packages/app-core/studio/eventHeader";
import type { StudioEventsTab } from "@packages/app-core/studio/filters";
import type { User } from "@/core/DataProvider";

const positions = new WeakMap<User, Partial<Record<StudioEventsTab, EventHeaderPosition>>>();
const beforeQuery = new WeakMap<User, Partial<Record<StudioEventsTab, number>>>();
const phone = "(max-width: 759px)";
function subscribe(notify: () => void) {
  const media = window.matchMedia(phone);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export function usePhoneEventHeader(owner: User, tab: StudioEventsTab, searching: boolean, requested: boolean, hasQuery: boolean) {
  const mobile = useSyncExternalStore(subscribe, () => window.matchMedia(phone).matches, () => false);
  const header = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const previous = useRef<StudioEventsTab>(tab);
  const reset = useRef(requested);
  const visual = useRef(0);
  const clear = useRef<(reason: "filters" | "query" | "clear") => void>(undefined);
  useLayoutEffect(() => {
    const node = header.current;
    const tabs = track.current;
    if (!mobile || !node || !tabs) return;
    const memory = positions.get(owner) ?? {};
    positions.set(owner, memory);
    const switching = previous.current !== tab;
    previous.current = tab;
    const origins = beforeQuery.get(owner) ?? {};
    beforeQuery.set(owner, origins);
    if (reset.current) delete origins[tab];
    const saved = reset.current ? openEventHeader : memory[tab] ?? openEventHeader;
    reset.current = false;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let travel = 0;
    let controlHeight = 44;
    let veilHeight = 1;
    let max = 0;
    let frame = 0;
    const measure = () => {
      const inset = parseFloat(getComputedStyle(node, "::before").height);
      travel = Math.max(1, tabs.offsetTop - inset);
      controlHeight = tabs.offsetHeight;
      veilHeight = tabs.offsetTop + controlHeight + 20 + parseFloat(getComputedStyle(node).top);
      node.style.setProperty("--veil-height", veilHeight + "px");
      max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    };
    function paint() {
      if (!node) return;
      const closed = visual.current;
      const value = eventHeaderFrame(closed, memory[tab]?.y ?? 0, controlHeight, reduced.matches);
      const shift = closed * travel;
      const style = node.style;
      style.setProperty("--header-shift", -shift + "px");
      style.setProperty("--title-alpha", String(value.titleOpacity));
      style.setProperty("--title-motion", "translateY(" + value.titleY + "px) scale(" + value.titleScale + ")");
      style.setProperty("--action-alpha", String(value.buttonOpacity));
      style.setProperty("--action-motion", "translateY(" + value.buttonY + "px) scale(" + value.buttonScale + ")");
      style.setProperty("--veil-scale", String(1 - shift / veilHeight));
      style.setProperty("--veil-alpha", String(value.blurOpacity));
      node.toggleAttribute("data-collapsed", value.buttonOpacity === 0);
    }
    const display = (animate: boolean) => {
      cancelAnimationFrame(frame);
      const mode = memory[tab]?.mode;
      const closed = !searching && mode === "collapsed" ? 1 : 0;
      const from = visual.current;
      if (!animate || reduced.matches || from === closed) {
        visual.current = closed;
        paint();
        return;
      }
      const start = performance.now();
      const step = (now: number) => {
        const t = easeEventHeader(Math.max(0, Math.min(1, (now - start) / headerSnapMs)));
        visual.current = from + t * (closed - from);
        paint();
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };
    const scroll = () => {
      const current = memory[tab] ?? openEventHeader;
      const next = scrollEventHeader(current, window.scrollY, max, travel, controlHeight, searching);
      if (current.y === next.y) return;
      memory[tab] = next;
      if (current.mode !== next.mode) display(true);
      else if (Math.min(current.y, next.y) < 95 * controlHeight / 56) paint();
    };
    measure();
    window.scrollTo({ top: saved.y, behavior: "instant" });
    memory[tab] = scrollEventHeader(saved, window.scrollY, max, travel, controlHeight, searching);
    display(switching);
    clear.current = reason => {
      if (reason === "query" && !hasQuery) origins[tab] = window.scrollY;
      // Restore only after React has put the unfiltered posters back into the DOM.
      const restore = reason === "clear" ? origins[tab] ?? 0 : 0;
      if (reason !== "query") delete origins[tab];
      memory[tab] = { ...openEventHeader, y: restore };
      if (!restore) window.scrollTo({ top: 0, behavior: "instant" });
      display(false);
    };
    const remeasure = () => { measure(); scroll(); paint(); };
    const onPreference = () => display(false);
    reduced.addEventListener("change", onPreference);
    const resize = new ResizeObserver(remeasure);
    resize.observe(node);
    if (node.parentElement) resize.observe(node.parentElement);
    window.addEventListener("resize", remeasure);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      reduced.removeEventListener("change", onPreference);
      clear.current = undefined;
      resize.disconnect();
      window.removeEventListener("resize", remeasure);
      window.removeEventListener("scroll", scroll);
    };
  }, [mobile, owner, tab, searching, hasQuery]);

  function resetPosition(reason: "filters" | "query" | "clear") {
    clear.current?.(reason);
  }
  return { track, header, mobile, resetPosition };
}

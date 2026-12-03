"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { defaultEventFilters, eventDateFilters } from "@packages/app-core/events/constants";
import type { EventFilters } from "@packages/app-core/events/types";
import { maximumDistance, normalizeDiscoverySearch, validCalendarDay } from '@packages/app-core/events/discoveryFilters';
import { localHomeEnabled } from "./home/config";
import { readHomeShortcut } from "./home/shortcuts";

type DiscoveryState = { filters: EventFilters; view: "list" | "map"; shortcut?: ReturnType<typeof readHomeShortcut> };
const filterKeys = ["date", "dateFrom", "dateTo", "q", "city", "categories", "vibes", "distance", "view", "home"];
const manualSearch = new Map<string, DiscoveryState>();

export function parseDiscoveryState(query: string): DiscoveryState {
  const params = new URLSearchParams(query);
  const distance = Number(params.get("distance"));
  const date = params.get("date");
  const from=params.get('dateFrom'),to=params.get('dateTo');
  const custom = (!date || date === 'Custom') && validCalendarDay(from) && validCalendarDay(to) && from <= to;
  return {
    shortcut: readHomeShortcut(params),
    view: params.get("view") === "map" ? "map" : "list",
    filters: {
      ...defaultEventFilters,
      date: custom?'Custom':eventDateFilters.includes(date as typeof eventDateFilters[number]) ? date! : defaultEventFilters.date,
      ...(custom?{dateFrom:from,dateTo:to}:{}),
      q: normalizeDiscoverySearch(params.get('q')??''),
      city: params.get("city") ?? "",
      categories: (params.get("categories") ?? "").split(",").filter(Boolean),
      vibes: (params.get("vibes") ?? "").split(",").filter(Boolean),
      distance: Number.isFinite(distance) && distance > 0 ? Math.max(1,Math.min(maximumDistance,distance)) : defaultEventFilters.distance,
    },
  };
}

export function useDiscoveryState(viewer = "guest") {
  const params = useSearchParams();
  // Opening an event changes eventId, but must not reset the active filters.
  // Only explicit discovery links initialize them; local edits stay local.
  const search = new URLSearchParams();
  for (const key of filterKeys) {
    const value = params.get(key);
    if (value !== null) search.set(key, value);
  }
  const query = search.toString();
  const identity = JSON.stringify([viewer, query]);
  const initial = () => !query && localHomeEnabled && manualSearch.has(viewer) ? manualSearch.get(viewer)! : parseDiscoveryState(query);
  const [current, setCurrent] = useState(() => ({ identity, state: initial() }));
  const state = current.identity === identity ? current.state : initial();
  const ready = true;
  useEffect(() => {
    if (current.identity !== identity) setCurrent({identity, state: initial()});
  }, [identity, current.identity]);
  const update = (next: DiscoveryState) => {
    if (JSON.stringify(next.filters) !== JSON.stringify(state.filters)) {
      window.dispatchEvent(new Event("spottr:cancel-scroll-restore"));
      document.querySelector<HTMLElement>('[data-nav-scroll="events-list"]')?.scrollTo({ top: 0 });
    }
    if (localHomeEnabled && !search.has("home")) manualSearch.set(viewer, next);
    setCurrent({ identity, state: next });
  };
  return { ...state, ready,
    setFilters: (filters: EventFilters) => {
      const keep = state.shortcut && filters.city === state.filters.city && filters.date === state.filters.date &&
        filters.dateFrom === state.filters.dateFrom && filters.dateTo === state.filters.dateTo &&
        filters.distance === state.filters.distance &&
        (state.shortcut.kind !== "genre" || filters.categories.join(",") === state.filters.categories.join(","));
      update({ ...state, filters, shortcut: keep ? state.shortcut : null });
    },
    clearShortcut: () => update({ ...state, shortcut: null, filters: { ...defaultEventFilters, q: state.filters.q } }),
    setView: (view: "list" | "map") => update({ ...state, view }) };
}

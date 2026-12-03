import { readHomeValue, rememberHomeValue } from "./deviceStorage";
import { canonicalHomeCity, homeGenres } from "@packages/app-core/events/localHome";
import type { Coordinates } from "@packages/app-core/events/types";
import { localHomeEnabled } from "./config";

export type HomeSection = "live" | "tonight" | "nearby" | "upcoming";
export const sectionLabels: Record<HomeSection, string> = {
  live: "common.liveNow", tonight: "home.tonight", nearby: "home.nearYou", upcoming: "home.upcoming",
};
type Shortcut = { kind: HomeSection | "genre"; city: string; coords: Coordinates | null };
export function homeShortcut(city: string, kind: Shortcut["kind"], genre?: string) {
  const params = new URLSearchParams({ city, home: kind });
  if (genre) params.set("categories", genre);
  if (kind === "nearby") params.set("distance", "25");
  return "/events?" + params.toString();
}
export function rememberNearby(city: string, coords: Coordinates | null) {
  if (coords) rememberHomeValue("spottr:nearby:" + city, JSON.stringify(coords));
}
export function readHomeShortcut(params: URLSearchParams): Shortcut | null {
  if (!localHomeEnabled) return null;
  const kind = params.get("home");
  const city = canonicalHomeCity(params.get("city") || "");
  if (!city || (!Object.hasOwn(sectionLabels, kind || "") && kind !== "genre")) return null;
  if (kind === "genre" && !homeGenres.some(genre => genre === params.get("categories"))) return null;
  let coords: Coordinates | null = null;
  if (kind === "nearby" && typeof window !== "undefined") {
    try {
      const pair = JSON.parse(readHomeValue("spottr:nearby:" + city) || "null");
      if (Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite) && Math.abs(pair[0]) <= 90 && Math.abs(pair[1]) <= 180) coords = [pair[0],pair[1]];
    } catch { /* Missing coordinates leave the nearby context empty. */ }
  }
  return { kind: kind as Shortcut["kind"], city, coords };
}


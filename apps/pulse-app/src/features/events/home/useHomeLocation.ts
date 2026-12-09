import { readHomeValue, rememberHomeValue } from "./deviceStorage";
import { useEffect, useSyncExternalStore } from "react";
import { canonicalHomeCity, resolveHomePosition } from "@packages/app-core/events/localHome";
import { eventDistanceKm } from "@packages/app-core/events/discoveryFilters";
import type { Coordinates } from "@packages/app-core/events/types";
import { requestLocationFix } from "@/lib/native/location";

type Status = "unknown" | "locating" | "confirmed" | "denied" | "unavailable" | "imprecise" | "unresolved";
interface HomeLocation { status: Status; city: string | null; coords: Coordinates | null }
const initial: HomeLocation = { status: "locating", city: null, coords: null };
const cityKey = "spottr:home-city";
const listeners = new Set<() => void>();
let current = initial;
let checkedAt = 0;
let sequence = 0;
let attempted = false;
let locating = false;
function publish(location: HomeLocation) {
  current = location;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function chooseHomeCity(value: string) {
  const city = canonicalHomeCity(value);
  if (!city) return;
  sequence++;
  locating = false;
  checkedAt = Date.now();
  rememberHomeValue(cityKey, city, "localStorage");
  publish({ city, status: "unknown", coords: null });
}
async function locate(force = false) {
  if (locating || (!force && Date.now() - checkedAt < 300_000)) return;
  const ticket = ++sequence;
  locating = true;
  try {
    let permission: PermissionState | undefined;
    try { permission = (await navigator.permissions?.query({name: "geolocation"}))?.state; } catch { /* browser does not expose permission state */ }
    if (ticket !== sequence) return;
    if (permission === "denied") {
      publish({ city: current.city, coords: null, status: "denied" });
      return;
    }
    if (!force && permission !== "granted" && (attempted || readHomeValue("spottr:home-location-requested"))) {
      publish({ city: current.city, coords: null, status: "unknown" });
      return;
    }
    attempted = true;
    rememberHomeValue("spottr:home-location-requested", "1");
    if (!current.city) publish({ city: null, coords: null, status: "locating" });
    const fix = await requestLocationFix({ enableHighAccuracy: false, maximumAge: 300_000, timeout: 8000 });
    if (ticket !== sequence) return;
    const result = resolveHomePosition(fix.latitude, fix.longitude, fix.accuracy);
    if (result.status === "confirmed") {
      if (current.status === "confirmed" && current.city === result.city && current.coords &&
        eventDistanceKm(fix, current.coords) * 1000 <= Math.max(50, fix.accuracy)) return;
      rememberHomeValue(cityKey, result.city, "localStorage");
      publish({ city: result.city, status: "confirmed", coords: [fix.latitude, fix.longitude] });
    } else publish({ city: current.city, coords: null, status: result.status });
  } catch (error) {
    if (ticket !== sequence) return;
    const denied = (error as {code?:number})?.code === 1 || (error as Error)?.message === "LOCATION_PERMISSION_DENIED";
    publish({ city: current.city, coords: null, status: denied ? "denied" : "unavailable" });
  } finally {
    if (ticket === sequence) { locating = false; checkedAt = Date.now(); }
  }
}

export function useHomeLocation() {
  const location = useSyncExternalStore(subscribe, () => current, () => initial);
  useEffect(() => {
    if (current === initial) {
      const city = canonicalHomeCity(readHomeValue(cityKey, "localStorage") || "");
      if (city) publish({ ...initial, city });
    }
    void locate();
    const foreground = () => { if (!document.hidden) void locate(); };
    document.addEventListener("visibilitychange", foreground);
    return () => document.removeEventListener("visibilitychange", foreground);
  }, []);
  return { ...location, retry: () => void locate(true) };
}


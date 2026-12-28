import { DISCOVERY_TIME_ZONE, validCalendarDay } from "./discoveryFilters";

/** Studio dates use the venue's time zone regardless of the device location. */
const wallClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: DISCOVERY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/** Order wall-clock set times from the start of the show, including sets past midnight. */
export function orderedPerformers<T extends { performanceTime?: string }>(lineup: readonly T[] | undefined, starts: string) {
  const origin = starts.slice(11, 16);
  const rank = (time?: string) => !time ? "2" : (time < origin ? "1" : "0") + time;
  return [...(lineup ?? [])].sort((a, b) => rank(a.performanceTime).localeCompare(rank(b.performanceTime)));
}

export function wallTime(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  const parts = wallClock.formatToParts(new Date(value));
  const read = (key: string) => parts.find(part => part.type === key)?.value;
  return read("year") + "-" + read("month") + "-" + read("day") + "T" + read("hour") + ":" + read("minute");
}

/** A missing hour has zero instants. A repeated hour has two in chronological order. */
export function venueInstants(value: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !validCalendarDay(value.slice(0, 10))) return [];
  const local = Date.parse(value + ":00Z");
  if (!Number.isFinite(local)) return [];
  const matches = new Set<string>();
  for (const reference of [local - 86400000, local + 86400000]) {
    const offset = Date.parse(wallTime(new Date(reference).toISOString()) + ":00Z") - reference;
    const candidate = new Date(local - offset).toISOString();
    if (wallTime(candidate) === value) matches.add(candidate);
  }
  return [...matches].sort();
}

/** Match both sides of a clock change, preserving the original instant on unrelated edits. */
export function venueTime(value: string, original?: string | null) {
  if (original && wallTime(original) === value) return original;
  const matches = venueInstants(value);
  return matches.length === 1 ? matches[0]! : "";
}

/** ISO timestamps from the API become local wall-clock values for the picker.
 * Removing the Z from toISOString() would mislabel UTC as local time. */
export function formatToDatetimeLocal(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

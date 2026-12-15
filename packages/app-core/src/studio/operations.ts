import type { components, paths } from "@packages/api-client/schema";

export type StudioOperations = components["schemas"]["StudioOperations"] & {
  /** Set locally only for the unfiltered 60-minute report requested by the summary. */
  summaryHour?: number[];
};

// Unlike individual zones, the operations summary lists active holds separately.
export function studioFreePlaces(desk?: StudioOperations["cloakroom"]) {
  if (!desk?.capacity) return undefined;
  const free = desk.capacity - desk.occupied - desk.reserved;
  return Number.isFinite(free) ? Math.max(0, free) : undefined;
}
export const STUDIO_OPERATIONS_PATH = "/dashboard/events/{id}/operations" satisfies keyof paths;
export const STUDIO_PRESENCE_PATH = "/dashboard/ticket-validation/events/{id}/presence" satisfies keyof paths;
export type StudioStation = "entry" | "desk";

/** Presence expires after 75 seconds on the server. No exit request that could
 * mark a colleague offline while another device is still in use. */
export function watchStudioStation(send: (signal: AbortSignal) => Promise<unknown>) {
  const task = new AbortController();
  async function refresh() {
    try {
      await send(task.signal);
    } catch (error) {
      const status = (error as {status?: number} | null)?.status;
      if (status === 401 || status === 403 || status === 404) return;
      // Connectivity failures do not interfere with a scan or handover.
    }
    if (!task.signal.aborted) timer = setTimeout(refresh, 30000);
  }
  // A phone can briefly mount the station twice while resolving its route.
  // Ignore these transient mounts, including React's development effect replay.
  let timer = setTimeout(refresh, 350);
  return () => {
    task.abort();
    clearTimeout(timer);
  };
}

export function studioOperationsPath(eventId: string) {
  return STUDIO_OPERATIONS_PATH.replace("{id}", encodeURIComponent(eventId));
}

/** Leave spare physical pixels around the series. Distributing them between bars
 * makes the spacing look irregular at fractional display densities. */
export function studioSegments(width: number, count: number, preferredGap: number, ratio: number, left = 0) {
  if (!(width > 0) || count < 1 || !(ratio > 0)) return undefined;
  const pixels = Math.floor(width * ratio + 1e-5);
  const minBar = Math.max(1, Math.round(3 * ratio));
  const limit = Math.floor((pixels - count * minBar) / Math.max(1, count - 1));
  const gap = Math.max(1, Math.min(Math.round(preferredGap * ratio), limit));
  const size = Math.floor((pixels - (count - 1) * gap) / count);
  if (size < 1) return undefined;
  const remainder = pixels - count * size - (count - 1) * gap;
  const origin = left * ratio;
  const inset = Math.round(origin + remainder / 2) - origin;
  return { size: size / ratio, gap: gap / ratio, inset: inset / ratio };
}

/** Epoch times mark the start of each elapsed minute, including across DST changes. */
export function studioScanChart(data: Pick<StudioOperations, "asOf" | "scans">) {
  const { minutes } = data.scans;
  const end = Date.parse(data.asOf);
  if (
    !Number.isFinite(end) ||
    !Array.isArray(minutes) ||
    minutes.length !== 15 ||
    minutes.some((n) => !Number.isSafeInteger(n) || n < 0)
  ) {
    throw new Error("INVALID_STUDIO_SCAN_WINDOW");
  }
  return {
    total: minutes.reduce((sum, count) => sum + count, 0),
    peak: Math.max(...minutes),
    last: minutes[minutes.length - 1]!,
    bars: minutes.map((count, i) => ({ at: end - (minutes.length - i) * 60_000, count })),
  };
}

export { cloakroomMap, matchStored, matchEntries, scanTime, type EntryRow } from "./desktopOperations";

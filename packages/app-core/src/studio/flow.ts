import { isDashboardEventLive } from "../events/dashboardFeatured";
import { dashboardEventCapabilities, isUpcomingDashboardEvent, studioEventMetrics } from "../events/dashboardEvents";
import type { StudioOperations } from "./operations";

export const studioFlowTabs = ["home", "events", "studio"] as const;
export type StudioFlowTab = (typeof studioFlowTabs)[number];
export type StudioHomeMode = "live" | "upcoming" | "draft" | "empty";

type Edition = { id: string; status: string; startTime: string; endTime: string };

/** A previous selection is only sticky within the current organizer's live editions. */
export function studioHome<T extends Edition>(
  events: readonly T[],
  selectedId: string | undefined,
  now: number,
) {
  const live: T[] = [],
    upcoming: T[] = [],
    drafts: T[] = [],
    past: T[] = [];
  for (const event of events) {
    const state = dashboardEventCapabilities(event, now);
    if (state.cancelled || state.past) past.push(event);
    else if (isDashboardEventLive(event, now)) live.push(event);
    else if (event.status === "published" && isUpcomingDashboardEvent(event, now)) upcoming.push(event);
    else if (event.status === "draft") drafts.push(event);
  }
  const byTime = (a: T, b: T) =>
    Date.parse(a.startTime) - Date.parse(b.startTime) || a.id.localeCompare(b.id);
  live.sort(byTime);
  upcoming.sort(byTime);
  past.sort((a, b) => byTime(b, a));
  const mode: StudioHomeMode = live.length
    ? "live"
    : upcoming.length
      ? "upcoming"
      : drafts.length
        ? "draft"
        : "empty";
  const featured: T | undefined =
    live.find((e) => e.id === selectedId) ?? live[0] ?? upcoming[0] ?? drafts[0];
  return { mode, featured, live, upcoming, drafts, past };
}

/** The catalogue is chronological. Different editions at one venue may have the same title. */
export function studioUpNext<T extends { id: string }>(upcoming: readonly T[], featuredId?: string) {
  const seen = new Set([featuredId]);
  const rows: T[] = [];
  for (const event of upcoming) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    rows.push(event);
    if (rows.length === 4) break;
  }
  return rows;
}

export function studioDateParts(startTime: string, language: string) {
  const date = new Date(startTime);
  if (!Number.isFinite(date.getTime())) return { day: "—", month: "", time: "" };
  const zone = { timeZone: "Europe/Bucharest" };
  const locale = language.startsWith("ro") ? "ro-RO" : "en-GB";
  return {
    day: date.toLocaleDateString(locale, { ...zone, day: "numeric" }),
    month: date.toLocaleDateString(locale, { ...zone, month: "short" }).replace(/\.$/, ""),
    time: date.toLocaleTimeString(locale, { ...zone, hour: "2-digit", minute: "2-digit", hour12: false }),
  };
}

// Inter Bold advances in em for the short months returned by studioDateParts.
// Fit the whole word to a typical two-digit day, even for narrow dates like 11.
const monthWidth: Record<string, number> = {
  IAN: 1.79, JAN: 2.07, FEB: 1.86, MAR: 2.33, APR: 2.05, MAI: 1.96, MAY: 2.33,
  IUN: 1.77, JUN: 2.08, IUL: 1.58, JUL: 1.88, AUG: 2.21, SEP: 1.91, SEPT: 2.58,
  OCT: 2.18, NOV: 2.24, NOI: 1.81, DEC: 2.07,
};

export function studioMonthScale(month: string) {
  return 1.2 / (monthWidth[month.toUpperCase()] ?? 2.07);
}

export function studioOverview(event: Parameters<typeof studioEventMetrics>[0], data?: StudioOperations) {
  const fallback = studioEventMetrics(event);
  const desk = data?.cloakroom;
  const sold = data?.totalTicketsSold ?? fallback.sold;
  return {
    sold, capacity: fallback.capacity,
    scanned: data?.scans.totalScanned ?? fallback.scanned,
    eligible: data?.scans.totalTickets ?? sold,
    revenue: data ? data.totalRevenueBani == null ? undefined : data.totalRevenueBani / 100 : fallback.revenue,
    free: desk?.capacity ? Math.max(0, desk.capacity - desk.occupied - desk.reserved) : undefined,
  };
}

/** Presentation capabilities only. The organizer routes still authorize every operation. */
export function studioEdition(event: Edition & { externalTicketUrl?: string | null }, now: number) {
  const state = dashboardEventCapabilities(event, now);
  const internal = !event.externalTicketUrl?.trim();
  const archive = state.past || state.cancelled;
  const draft = event.status === "draft";
  const prepare = state.editable && !state.live && !draft &&
    (event.status === "scheduled" || event.status === "published");
  const editable = state.editable && (prepare || state.live || draft);
  return {
    ...state, internal, archive, draft, prepare, editable,
    promote: editable && event.status === "published",
    canScan: state.live && internal,
    canPrepare: prepare && internal,
    canInspectTickets: internal && (state.live || archive),
    showSales: internal && !draft,
    showSocial: state.live || archive,
  };
}

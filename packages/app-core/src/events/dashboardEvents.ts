import { isDashboardEventLive } from "./dashboardFeatured";

type TimelineEvent = {
  id: string;
  status: string;
  startTime: string;
  endTime: string;
};
export const dashboardEventFilters = [
  "all",
  "upcoming",
  "published",
  "scheduled",
  "draft",
  "completed",
] as const;
export type DashboardEventFilter = (typeof dashboardEventFilters)[number];
export function parseDashboardEventFilter(
  value: unknown,
): DashboardEventFilter {
  return dashboardEventFilters.includes(value as DashboardEventFilter)
    ? (value as DashboardEventFilter)
    : "all";
}
const byStart = (a: TimelineEvent, b: TimelineEvent) =>
  Date.parse(a.startTime) - Date.parse(b.startTime) || a.id.localeCompare(b.id);
export function isUpcomingDashboardEvent(event: TimelineEvent, now: number) {
  return (
    ["published", "scheduled", "draft"].includes(event.status) &&
    Date.parse(event.startTime) > now &&
    Date.parse(event.endTime) > Date.parse(event.startTime)
  );
}
export function isPastDashboardEvent(event: TimelineEvent, now: number) {
  return event.status === "completed" || Date.parse(event.endTime) <= now;
}

export function dashboardEventCapabilities(event: TimelineEvent, now: number) {
  const past = isPastDashboardEvent(event, now);
  const cancellationPending = event.status === "cancel_pending" || event.status === "refunding";
  const cancelled = event.status === "cancelled";
  return {
    past,
    live: isDashboardEventLive(event, now),
    editable: !past && !cancellationPending && !cancelled,
    canUseTemplate: !cancellationPending && (past || cancelled),
    cancellationPending,
    cancelled,
  };
}

export function dashboardEventStatus(event: TimelineEvent, now: number) {
  const state = dashboardEventCapabilities(event, now);
  if (state.cancelled || state.cancellationPending) return "eventCancellation.eventStatus." + event.status;
  if (state.live) return "dashboard.liveEvent";
  if (state.past) return "organizerEvents.completed";
  return "organizerEvents." + event.status;
}

const isCount = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/** Counts are only meaningful for inventory sold here. Never infer receipts from today's price. */
export function studioEventMetrics(event: {
  externalTicketUrl?: string | null;
  ticketTypes?: readonly { capacity?: number; ticketsSold?: number }[];
  stats?: { totalTicketsSold?: number; totalTicketsScanned?: number; totalRevenueRon?: number;
    interestedCount?: number; goingCount?: number; ticketHolderCount?: number };
}) {
  const stats = event.stats;
  const types = event.ticketTypes ?? [];
  const internal = !event.externalTicketUrl?.trim();
  // Inventory also includes pending reservations. Only issued tickets count as sold.
  const capacity = internal && types.length && types.every(type => isCount(type.capacity))
    ? types.reduce((sum, type) => sum + type.capacity!, 0) : undefined;
  const sold = internal && isCount(stats?.totalTicketsSold) ? stats.totalTicketsSold : undefined;
  const revenue = internal && Number.isFinite(stats?.totalRevenueRon) ? stats?.totalRevenueRon : undefined;
  const scanned = internal && isCount(stats?.totalTicketsScanned) ? stats.totalTicketsScanned : undefined;
  const interested = isCount(stats?.interestedCount) ? stats.interestedCount : undefined;
  const going = isCount(stats?.goingCount) ? stats.goingCount : undefined;
  const attendance = sold !== undefined && going !== undefined && isCount(stats?.ticketHolderCount)
    ? sold + Math.max(0, going - stats.ticketHolderCount) : going;
  const estimate = attendance !== undefined && interested !== undefined
    ? { min: attendance + Math.round(interested * .15), max: attendance + Math.round(interested * .20) }
    : undefined;
  return { sold, capacity, revenue, scanned, attendance, interested, estimate };
}

export const dashboardEventSummarySections = ["overview", "lineup", "tickets", "admin"] as const;
export type DashboardEventSummarySection = (typeof dashboardEventSummarySections)[number];
export function dashboardEventGroups<T extends TimelineEvent>(
  events: readonly T[],
  now: number,
) {
  return {
    upcoming: events
      .filter((event) => isUpcomingDashboardEvent(event, now))
      .sort(byStart),
    past: events
      .filter((event) => isPastDashboardEvent(event, now))
      .sort(
        (a, b) =>
          Date.parse(b.endTime) - Date.parse(a.endTime) || -byStart(a, b),
      ),
  };
}
export function filterDashboardEvents<
  T extends TimelineEvent & { title: string },
>(
  events: readonly T[],
  filter: DashboardEventFilter,
  search: string,
  now: number,
): T[] {
  const rank = (event: T) =>
    isDashboardEventLive(event, now)
      ? 0
      : isUpcomingDashboardEvent(event, now)
        ? 1
        : isPastDashboardEvent(event, now)
          ? 2
          : 3;
  const query = search.trim().toLocaleLowerCase();
  return events
    .filter((event) => {
      if (query && !event.title.toLocaleLowerCase().includes(query))
        return false;
      if (filter === "all") return true;
      if (filter === "upcoming") return isUpcomingDashboardEvent(event, now);
      if (filter === "completed") return isPastDashboardEvent(event, now);
      return !isPastDashboardEvent(event, now) && event.status === filter;
    })
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (isPastDashboardEvent(a, now)
          ? Date.parse(b.endTime) - Date.parse(a.endTime) || -byStart(a, b)
          : byStart(a, b)),
    );
}

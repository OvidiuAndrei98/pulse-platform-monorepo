import { isDashboardEventLive } from "../events/dashboardFeatured";
import { dashboardEventCapabilities, isUpcomingDashboardEvent } from "../events/dashboardEvents";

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

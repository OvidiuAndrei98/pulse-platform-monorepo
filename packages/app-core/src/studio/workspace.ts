import { availableSections } from "./desktopEvent";
import { studioEdition } from "./flow";

type WorkspaceEvent = Parameters<typeof studioEdition>[0] & {
  title: string;
  bannerUrl?: string | null;
  locationName?: string | null;
  city?: string | null;
};

export const editionPages = ["summary", "tickets", "guests"] as const;
export type EditionPage = typeof editionPages[number];
export type WorkspacePage = EditionPage | "team" | "scans" | "wardrobe";

export function editionPage(section?: string | null): EditionPage {
  return editionPages.find(page => page === section) ?? "summary";
}

export function workspacePages(event: WorkspaceEvent, now: number): WorkspacePage[] {
  const state = studioEdition(event, now);
  const sections = availableSections(state);
  const pages: WorkspacePage[] = editionPages.filter(page => sections.includes(page));
  if (state.live || state.prepare) {
    pages.push("team");
    if (state.internal) pages.push("scans");
    pages.push("wardrobe");
  }
  return pages;
}

// A deep link must never silently open operations on a different event.
export function studioWorkspace<T extends WorkspaceEvent>(
  events: readonly T[], requested: string | null | undefined, remembered: string | undefined,
  featured: T | undefined, now: number,
) {
  const current = requested ? events.find(event => event.id === requested)
    : events.find(event => event.id === remembered) ?? events.find(event => event.id === featured?.id) ?? events[0];
  const pages = current ? workspacePages(current, now) : [];
  function destination(id: string, page: string) {
    const event = events.find(item => item.id === id);
    if (!event) return;
    return workspacePages(event, now).find(key => key === page) ?? "summary";
  }
  return { current, pages, destination };
}

export function workspaceOptions(events: readonly WorkspaceEvent[], language: string) {
  const format = new Intl.DateTimeFormat(language.startsWith("ro") ? "ro-RO" : "en-GB", {
    timeZone: "Europe/Bucharest", day: "numeric", month: "short", year: "numeric",
  });
  return events.map(event => {
    const start = Date.parse(event.startTime);
    return {
      value: event.id, label: event.title, image: event.bannerUrl ?? undefined,
      subtitle: [event.locationName || event.city, Number.isFinite(start) && format.format(start)].filter(Boolean).join(" · "),
    };
  });
}

export type MobileTab = EditionPage | "more";

const eventActions = [
  { value: "team", label: "railAccess" },
  { value: "scans", label: "scanTools" },
  { value: "history", label: "regLog" },
  { value: "wardrobe", label: "wardrobe" },
  { value: "edit", label: "mEdit" },
] as const;
export type MobileEventAction = typeof eventActions[number]["value"];

export function mobileEventActions(pages: readonly WorkspacePage[], editable: boolean) {
  return eventActions.filter(({ value }) => value === "edit" ? editable : pages.includes(value === "history" ? "scans" : value));
}

export function mobileTabs(pages: readonly WorkspacePage[], showMore = true) {
  const tabs: { value: MobileTab; label: string }[] = [{ value: "summary", label: "quickSummary" }];
  if (pages.includes("tickets")) tabs.push({ value: "tickets", label: "quickTickets" });
  if (pages.includes("guests")) tabs.push({ value: "guests", label: "quickInvites" });
  if (showMore) tabs.push({ value: "more", label: "quickMore" });
  return tabs;
}

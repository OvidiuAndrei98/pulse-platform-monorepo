import { studioTabs, type OrganizerDestination } from "@packages/app-core/navigation/organizerWorkspace";

export type DashboardSection = Exclude<OrganizerDestination, "scanner">
  | "studio" | "new" | "edit" | "event" | "company" | "agreement" | "stripe-info";
export type StudioPage = DashboardSection | "scanner";
export type StudioTab = typeof studioTabs[number];

export function isStudioTab(page: StudioPage): page is StudioTab {
  return studioTabs.some(tab => tab === page);
}

// A direct link has no in-app caller. Keep its fallback inside Studio.
export function studioPath(page: StudioPage, desktop: boolean): StudioPage[] {
  if (isStudioTab(page)) return [page];
  if (page === "event" || page === "edit" || page === "new") return ["events", page];
  const root = desktop ? "overview" : "studio";
  if (page === "company") return [root, "profile", page];
  if (page === "stripe-info" || page === "agreement") return [root, "finance", page];
  return [root, page];
}

export type StudioAction =
  | { type: "push"; page: StudioPage }
  | { type: "root"; page: StudioPage; desktop: boolean }
  | { type: "back" };

export function studioReducer(path: StudioPage[], action: StudioAction): StudioPage[] {
  if (action.type === "back") return path.length > 1 ? path.slice(0, -1) : path;
  // Always enqueue a tab selection, even if it matches the last painted tab.
  // A previous iOS transition may still be waiting to commit.
  if (action.type === "root") {
    const next = studioPath(action.page, action.desktop);
    return next.length === path.length && next.every((p, i) => p === path[i]) ? path : next;
  }
  const previous = path.indexOf(action.page);
  if (previous === path.length - 1) return path;
  return previous < 0 ? [...path, action.page] : path.slice(0, previous + 1);
}

export function acceptsStudioSwipe(x: number, y: number, velocityX: number) {
  "worklet";
  return x > Math.abs(y) * 1.5 && velocityX >= 0 && (x >= 72 || (x >= 32 && velocityX > 550));
}

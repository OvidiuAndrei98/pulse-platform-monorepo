import { isNativePlatform } from "@/lib/native/platform";

export function routeForPlatform(path: string) {
  if (!isNativePlatform()) return path;

  const url = new URL(path, window.location.origin);
  const eventGroupMatch = url.pathname.match(/^\/events\/([^/]+)\/group$/);
  if (eventGroupMatch) return `/events/mobile/group?groupEventId=${encodeURIComponent(eventGroupMatch[1])}${url.search ? `&${url.search.slice(1)}` : ""}`;

  const eventMatch = url.pathname.match(/^\/events\/([^/]+)$/);
  if (eventMatch) return `/events?eventId=${encodeURIComponent(eventMatch[1])}${url.search ? `&${url.search.slice(1)}` : ""}`;

  const profileMatch = url.pathname.match(/^\/users\/([^/]+)$/);
  if (profileMatch && profileMatch[1] !== "me") {
    return `/profiles?userId=${encodeURIComponent(profileMatch[1])}${url.search ? `&${url.search.slice(1)}` : ""}`;
  }

  const editEventMatch = url.pathname.match(/^\/dashboard\/events\/([^/]+)\/edit$/);
  if (editEventMatch) {
    url.searchParams.set("eventId", editEventMatch[1]);
    return `/dashboard/events/edit?${url.searchParams}`;
  }
  const summaryEventMatch = url.pathname.match(/^\/dashboard\/events\/([^/]+)$/);
  if (summaryEventMatch && !["new", "edit", "mobile"].includes(summaryEventMatch[1])) {
    url.searchParams.set("dashboardEventId", summaryEventMatch[1]);
    return `/dashboard/events/mobile?${url.searchParams}`;
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

import type { Event } from "@/core/DataProvider";

export function prepareEventTemplate(event: Event) {
  const hour = 60 * 60 * 1000;
  const duration = Math.max(hour, Date.parse(event.endTime) - Date.parse(event.startTime));
  const now = new Date();
  const start = new Date(now.getTime() + 24 * hour);
  const end = new Date(start.getTime() + duration);
  sessionStorage.setItem("pulse:event-template", JSON.stringify({
    ...event,
    id: undefined,
    ticketTypesRevision: undefined,
    status: "draft",
    publishAt: undefined,
    startTime: start.toISOString(),
    endTime: end.toISOString(),
    stats: undefined,
    ticketTypes: event.ticketTypes.map(({ id: _id, ticketsSold: _sold, ...ticket }) => ({
      ...ticket, startSales: now.toISOString(), endSales: start.toISOString(),
    })),
    lineup: event.lineup.map(({ id: _id, ...artist }) => artist),
  }));
}

import { venueTime, wallTime } from "@packages/app-core/events/dateTimeValues";
import { editorErrors } from "../dashboard/editorModel";
import { emptyEvent, eventPayload, type DashboardEvent, type EventDraft } from "../dashboard/data";

export { venueTime, wallTime };

export function editorDraft(event?: DashboardEvent, template = false): EventDraft {
  if (!event) return { ...emptyEvent(), category: "" };
  // Only form fields may flow into a new edition or an explicit local draft.
  return {
    title: event.title, description: event.description ?? "", category: event.category, vibe: event.vibe,
    bannerUrl: event.bannerUrl, city: event.city, googlePlaceId: event.googlePlaceId,
    locationName: event.locationName, latitude: event.latitude, longitude: event.longitude,
    status: template ? "draft" : event.status, startTime: template ? "" : wallTime(event.startTime),
    endTime: template ? "" : wallTime(event.endTime), publishAt: template ? "" : wallTime(event.publishAt),
    organizerAbsorbsServiceFee: event.organizerAbsorbsServiceFee,
    vatPercentage: event.vatPercentage === 0 || event.vatPercentage === 11 || event.vatPercentage === 21
      ? event.vatPercentage : undefined,
    externalTicketUrl: template ? "" : event.externalTicketUrl,
    ...(!template && { ticketTypesRevision: event.ticketTypesRevision, removedTicketTypeIds: [] }),
    ticketTypes: (event.ticketTypes ?? []).map(ticket => ({
      ...(!template && { id: ticket.id, ticketsSold: ticket.ticketsSold }),
      name: ticket.name, description: ticket.description, capacity: ticket.capacity, priceRon: ticket.priceRon,
      startSales: template ? "" : wallTime(ticket.startSales), endSales: template ? "" : wallTime(ticket.endSales),
    })),
    lineup: (event.lineup ?? []).map(({ name, source, imageUrl, spotifyUrl, stage, performanceTime, isHeadliner }) =>
      ({ name, source, imageUrl, spotifyUrl, stage, performanceTime, isHeadliner })),
  };
}

export function orderedPerformers(lineup: EventDraft["lineup"], starts: string) {
  const origin = starts.slice(11, 16);
  const rank = (time?: string) => !time ? "2" : (time < origin ? "1" : "0") + time;
  return [...(lineup ?? [])].sort((a, b) => rank(a.performanceTime).localeCompare(rank(b.performanceTime)));
}

export function validateEdition(draft: EventDraft, external: boolean, original?: DashboardEvent, now = Date.now()) {
  const invalid: Record<string, string> = {};
  const resolve = (key: string, value: string, previous?: string) => {
    const result = venueTime(value, previous);
    if (value?.length === 16 && !result) invalid[key] = "studioFlow.editor.dst";
    return result;
  };
  const event: EventDraft = {
    ...draft, startTime: resolve("startTime", draft.startTime, original?.startTime),
    endTime: resolve("endTime", draft.endTime, original?.endTime),
    publishAt: draft.status === "scheduled" ? resolve("publishAt", draft.publishAt ?? "", original?.publishAt) : undefined,
    lineup: orderedPerformers(draft.lineup, draft.startTime),
    externalTicketUrl: external ? draft.externalTicketUrl?.trim() : undefined,
    ticketTypes: (draft.ticketTypes ?? []).map((ticket, i) => {
      if (external) return ticket;
      const source = ticket.id ? original?.ticketTypes.find(type => type.id === ticket.id) : undefined;
      return {
        ...ticket,
        startSales: resolve("ticketTypes." + i + ".startSales", ticket.startSales, source?.startSales),
        endSales: resolve("ticketTypes." + i + ".endSales", ticket.endSales, source?.endSales),
      };
    }),
  };
  const errors = editorErrors(event, external, now);
  if (event.status !== "draft" && Date.parse(event.endTime) <= now) errors.endTime = "studioFlow.editor.finished";
  if (event.status === "scheduled" && event.publishAt && Date.parse(event.publishAt) >= Date.parse(event.endTime))
    errors.publishAt = "studioFlow.editor.publishBefore";
  if (external && (event.ticketTypes?.some(t => t.id) || event.removedTicketTypeIds?.length))
    errors.externalTicketUrl = "ticketForm.externalLocked";
  return { errors: { ...errors, ...invalid }, event };
}

export function editionPayload(draft: EventDraft, external: boolean, original?: DashboardEvent, now = Date.now()) {
  const { event, errors } = validateEdition(draft, external, original, now);
  if (Object.keys(errors).length) throw new Error("Invalid event");
  return { ...eventPayload(event, now), ...(original && { expectedUpdatedAt: original.updatedAt ?? null }) };
}

export function stepForError(key: string) {
  if (key === "status" || key === "publishAt") return 3;
  if (["city", "locationName", "latitude", "longitude", "startTime", "endTime"].includes(key)) return 1;
  if (key.startsWith("ticketTypes") || key === "vatPercentage" || key === "externalTicketUrl") return 2;
  return 0;
}

const fieldOrder = ["bannerUrl", "title", "category", "vibe", "description", "lineup", "startTime", "endTime",
  "city", "locationName", "latitude", "longitude", "externalTicketUrl", "ticketTypes", "vatPercentage", "status", "publishAt"];
const tierOrder = ["name", "priceRon", "capacity", "startSales", "endSales", "description"];

/** Match the rendered order even when validation returns errors from several sections. */
export function orderedIssues(errors: Record<string, string>) {
  return Object.keys(errors).sort((a, b) => {
    const [fieldA, indexA, detailA] = a.split(".");
    const [fieldB, indexB, detailB] = b.split(".");
    return stepForError(a) - stepForError(b) ||
      fieldOrder.indexOf(fieldA!) - fieldOrder.indexOf(fieldB!) ||
      Number(indexA ?? 0) - Number(indexB ?? 0) ||
      tierOrder.indexOf(detailA!) - tierOrder.indexOf(detailB!);
  });
}

export function restoreDraft(text: string | null, event?: DashboardEvent) {
  if (!text) return;
  try {
    const { draft, external, updatedAt } = JSON.parse(text);
    if (!draft || typeof external !== "boolean" || updatedAt !== event?.updatedAt ||
      draft.ticketTypesRevision !== event?.ticketTypesRevision ||
      !["title", "category", "locationName", "city", "vibe", "googlePlaceId", "startTime", "endTime"]
        .every(key => typeof draft[key] === "string") ||
      !Array.isArray(draft.ticketTypes) || !Array.isArray(draft.lineup) ||
      !draft.ticketTypes.every((ticket: Record<string, unknown>) => ticket && typeof ticket.name === "string" &&
        typeof ticket.startSales === "string" && typeof ticket.endSales === "string" &&
        (!ticket.id || event?.ticketTypes.some(item => item.id === ticket.id))) ||
      !draft.lineup.every((artist: Record<string, unknown>) => artist && typeof artist.name === "string")) return;
    return { draft: draft as EventDraft, external: external as boolean };
  } catch { return; }
}

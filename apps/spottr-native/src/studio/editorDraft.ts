import { orderedPerformers, venueTime, wallTime } from "@packages/app-core/events/dateTimeValues";
import { dashboardEventCapabilities } from "@packages/app-core/events/dashboardEvents";
import { sameEditorLocation } from "@packages/app-core/events/editorSections";
import { editableProgram, validateProgram } from "@packages/app-core/events/program";
import { resolveAccess } from "@packages/app-core/events/accessSchedule";
import { editableOffers, resolveOffers } from "@packages/app-core/events/ticketOffers";
import { translate } from "@packages/app-core/i18n/translate";
import { editorErrors } from "../dashboard/editorModel";
import { emptyEvent, eventPayload, type DashboardEvent, type EventDraft } from "../dashboard/data";

export { orderedPerformers, venueTime, wallTime };

export function templateSources(events: readonly DashboardEvent[], account: string, now: number) {
  return events.filter(event => event.organizerId === account && event.status !== "draft" &&
    dashboardEventCapabilities(event, now).canUseTemplate);
}

// The scroll viewport ends above the footer at rest. The controller measures
// caret distance from the keyboard, so the footer belongs in bottomOffset only.
export function editorKeyboard(restInset: number, footerHeight: number) {
  const keyboardGap = 8;
  const opened = restInset - keyboardGap;
  return { opened, extraKeyboardSpace: -opened, bottomOffset: footerHeight + keyboardGap + 14 };
}

export function eventDuration(milliseconds: number, language: "ro" | "en") {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return "";
  const hours = Math.floor(milliseconds / 3600000);
  const minutes = Math.floor(milliseconds / 60000) % 60;
  const days = milliseconds % 86400000 === 0;
  const count = days ? hours / 24 : hours;
  const unit = days ? "days" : "hours";
  const prefix = "studioFlow.editor." + unit;
  const few = language === "ro" && count > 1 && count % 100 > 0 && count % 100 < 20;
  return [count && translate(language, few ? prefix + "_few" : prefix, { count }), minutes && minutes + " min"]
    .filter(Boolean).join(" ");
}

// The shared copy resolver selects one/other. Lineup also has a Romanian few form.
export function artistCount(language: "ro" | "en", count: number) {
  const few = language === "ro" && count !== 1 && (count === 0 || (count % 100 > 0 && count % 100 < 20));
  return translate(language, few ? "eventEditor.artistCount_few" : "eventEditor.artistCount", { count });
}

export function editorDraft(event?: DashboardEvent, template = false): EventDraft {
  if (!event) return { ...emptyEvent(), category: "" };
  // Only form fields may flow into a new edition or an explicit local draft.
  return {
    title: event.title, description: event.description ?? "", category: event.category, vibe: event.vibe,
    bannerUrl: event.bannerUrl, city: event.city, googlePlaceId: event.googlePlaceId,
    locationSelection: event.locationSelection, locationAddress: event.locationAddress,
    locationName: event.locationName, latitude: event.latitude ?? NaN, longitude: event.longitude ?? NaN,
    status: template ? "draft" : event.status, startTime: template ? "" : wallTime(event.startTime),
    ...(!template && event.accessStartsAt && event.accessEndsAt && {
      accessStartsAt:wallTime(event.accessStartsAt), accessEndsAt:wallTime(event.accessEndsAt),
    }),
    endTime: template ? "" : wallTime(event.endTime), publishAt: template ? "" : wallTime(event.publishAt),
    organizerAbsorbsServiceFee: event.organizerAbsorbsServiceFee,
    vatPercentage: event.vatPercentage === 0 || event.vatPercentage === 11 || event.vatPercentage === 21
      ? event.vatPercentage : undefined,
    externalTicketUrl: template ? "" : event.externalTicketUrl,
    ...(!template && { ticketTypesRevision: event.ticketTypesRevision, removedTicketTypeIds: [], program:editableProgram(event.program) }),
    ticketTypes: (event.ticketTypes ?? []).map(ticket => ({
      ...editableOffers(ticket,template),
      ...(!template && { id: ticket.id, ticketsSold: ticket.ticketsSold, sessionIds:ticket.sessionIds }),
      name: ticket.name, description: ticket.description, capacity: ticket.capacity, priceRon: ticket.priceRon,
      startSales: template ? "" : wallTime(ticket.startSales), endSales: template ? "" : wallTime(ticket.endSales),
    })),
    lineup: (event.lineup ?? []).map(({ name, source, imageUrl, spotifyUrl, stage, performanceTime, isHeadliner }) =>
      ({ name, source, imageUrl, spotifyUrl, stage, performanceTime, isHeadliner })),
  };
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
      const options=resolveOffers(ticket,source);
      for (const [field,key] of Object.entries(options.errors)) invalid["ticketTypes."+i+"."+field]=key;
      return {
        ...ticket,
        ...options.result,
        startSales: resolve("ticketTypes." + i + ".startSales", ticket.startSales, source?.startSales),
        endSales: resolve("ticketTypes." + i + ".endSales", ticket.endSales, source?.endSales),
      };
    }),
  };
  const errors = editorErrors(event, external, now);
  const checked = validateProgram({ ...event, ticketTypes:external ? [] : event.ticketTypes }, original?.program);
  event.program = checked.program;
  const access = resolveAccess(draft, event, original);
  Object.assign(event, access.limits);
  Object.assign(errors, access.errors);
  Object.assign(errors, checked.errors);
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
  const payload=eventPayload(event,now);
  if (original?.locationSelection && sameEditorLocation(original, payload)) delete payload.locationSelection;
  return { ...payload, ...(original && { expectedUpdatedAt: original.updatedAt ?? null }) };
}

export function stepForError(key: string) {
  if (key === "status" || key === "publishAt") return 3;
  if (["city", "locationName", "latitude", "longitude", "startTime", "endTime", "program"].includes(key)) return 1;
  if (key.startsWith("access") || key.startsWith("ticketTypes") || key === "vatPercentage" || key === "externalTicketUrl") return 2;
  return 0;
}

const fieldOrder = ["bannerUrl", "title", "category", "vibe", "description", "lineup", "startTime", "endTime",
  "program","city", "locationName", "latitude", "longitude", "accessStartsAt", "accessEndsAt", "externalTicketUrl", "ticketTypes", "vatPercentage", "status", "publishAt"];
const tierOrder = ["name", "priceRon", "capacity", "sessionIds", "startSales", "endSales", "groupOffer", "accessCode", "accessPolicy", "description"];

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
      ["accessStartsAt", "accessEndsAt"].some(key => draft[key] != null && typeof draft[key] !== "string") ||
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

import type { FieldPath } from "react-hook-form";
import { orderedPerformers, venueTime, wallTime } from "@packages/app-core/events/dateTimeValues";
import { basicsFields, scheduleFields } from "@packages/app-core/events/editorSections";
import { validateProgram } from "@packages/app-core/events/program";
import { resolveAccess } from "@packages/app-core/events/accessSchedule";
import { editableOffers, resolveOffers } from "@packages/app-core/events/ticketOffers";
import { eventFormSchema, eventSubmission, getDefaultValues, type EventFormValues } from "@/app/dashboard/components/EventsForm";
import type { Event, UpdateEventPayload } from "@/core/DataProvider";
import i18n from "@/i18n";

export type Draft = EventFormValues;
export const steps = ["details","date","tickets","review"] as const;
export type Panel = (typeof steps)[number] | "lineup" | "templates";

export function draftValues(original?: Event, template?: Event) {
  const source = original ?? template;
  const values = getDefaultValues(source && {
    ...source, status: original?.status === "published" || original?.status === "scheduled" ? original.status : "draft",
  }, wallTime);
  if (!template) return values;
  return {
    ...values, startTime:"", endTime:"", publishAt:"", ticketTypesRevision:undefined, program:undefined,
    accessStartsAt:undefined, accessEndsAt:undefined,
    ticketingMode:"spottr" as const, externalTicketUrl:"",
    lineup:values.lineup.map(({ id, ...artist }) => artist),
    ticketTypes:values.ticketTypes.map(({ id, ticketsSold, sessionIds, accessCode, ...ticket }) => ({
      ...ticket,...editableOffers(ticket,true),startSales:"",endSales:"",
    })),
  };
}

function stepOf(field: string): Panel {
  if (basicsFields.some(key => field === key)) return "details";
  if (field.startsWith("program") || scheduleFields.some(key => field === key)) return "date";
  if (field.startsWith("lineup")) return "lineup";
  return field === "status" || field === "publishAt" ? "review" : "tickets";
}

export function editorValidation(values: Draft, original?: Event) {
  const errors = new Map<FieldPath<Draft>, string>();
  function resolve(field: FieldPath<Draft>, time: string, previous?: string) {
    const instant = venueTime(time, previous);
    if (time && !instant) errors.set(field,i18n.t("studioFlow.editor.dst"));
    return instant;
  }
  const normalized = {
    ...values,
    lineup:orderedPerformers(values.lineup,values.startTime),
    title:values.title.trim(), description:values.description.trim(), locationName:values.locationName.trim(),
    externalTicketUrl:values.externalTicketUrl.trim(),
    startTime:resolve("startTime",values.startTime,original?.startTime),
    endTime:resolve("endTime",values.endTime,original?.endTime),
    publishAt:values.status === "scheduled" ? resolve("publishAt",values.publishAt ?? "",original?.publishAt) : undefined,
    ticketTypes:values.ticketingMode === "external" ? [] : values.ticketTypes.map((ticket,index) => {
      const current = ticket.id ? original?.ticketTypes?.find(item => item.id === ticket.id) : undefined;
      const options=resolveOffers(ticket,current);
      for (const [field,key] of Object.entries(options.errors)) errors.set(`ticketTypes.${index}.${field}` as FieldPath<Draft>,i18n.t(key));
      return {...ticket,...options.result,name:ticket.name.trim(),
        startSales:resolve(`ticketTypes.${index}.startSales`,ticket.startSales,current?.startSales),
        endSales:resolve(`ticketTypes.${index}.endSales`,ticket.endSales,current?.endSales)};
    }),
  };
  const checked = validateProgram(normalized, original?.program);
  normalized.program = checked.program;
  const access = resolveAccess(values, normalized, original);
  Object.assign(normalized, access.limits);
  for (const [field, key] of Object.entries(access.errors)) errors.set(field as FieldPath<Draft>,i18n.t(key));
  for (const [field, key] of Object.entries(checked.errors)) errors.set(field as FieldPath<Draft>,i18n.t(key));
  if (!normalized.locationSelection && !normalized.googlePlaceId.trim()) errors.set("locationName",i18n.t("formValidation.locationRequired"));
  if (!Number.isFinite(normalized.latitude) || Math.abs(normalized.latitude)>90) errors.set("latitude",i18n.t("formValidation.latitudeRequired"));
  if (!Number.isFinite(normalized.longitude) || Math.abs(normalized.longitude)>180) errors.set("longitude",i18n.t("formValidation.longitudeRequired"));
  if (normalized.status !== "draft" && Date.parse(normalized.endTime) <= Date.now()) errors.set("endTime",i18n.t("studioFlow.editor.finished"));
  if (normalized.publishAt && Date.parse(normalized.publishAt) >= Date.parse(normalized.endTime)) errors.set("publishAt",i18n.t("studioFlow.editor.publishBefore"));
  const result = eventFormSchema.safeParse(normalized);
  if (!result.success) for (const issue of result.error.issues) {
    const key = issue.path.join(".") as FieldPath<Draft>;
    if (!errors.has(key)) errors.set(key,issue.message);
  }
  const issues = [...errors].map(([key,message]) => ({key,message,step:stepOf(key)}));
  return {issues, data:result.data};
}

export function editorPayload(data: Draft, original?: Event): UpdateEventPayload {
  const payload = eventSubmission(data,!original);
  if(original?.locationSelection&&JSON.stringify(payload.locationSelection)===JSON.stringify(original.locationSelection))delete payload.locationSelection;
  const {status,vatPercentage} = payload;
  if (status === "completed" || (vatPercentage != null && vatPercentage !== 0 && vatPercentage !== 11 && vatPercentage !== 21)) throw new Error("INVALID_EDITION");
  return { ...payload, status, vatPercentage, ...(original && { expectedUpdatedAt:original.updatedAt ?? null }) };
}

/** Rehydrate only the editable fields. Prices and counts are validated again on save. */
export function readEditorDraft(key:string, original?:Event) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const saved = JSON.parse(raw);
    const values:Draft = saved.values;
    if (!values || saved.updatedAt !== original?.updatedAt || values.ticketTypesRevision !== original?.ticketTypesRevision ||
      [values.accessStartsAt,values.accessEndsAt].some(value => value != null && typeof value !== "string") ||
      !["title","locationName","description","category","city","vibe","googlePlaceId","startTime","endTime","externalTicketUrl"].every(field =>
        typeof values[field as keyof Draft] === "string") ||
      !["draft","published","scheduled"].includes(values.status) ||
      (original && original.status !== "draft" && original.status !== values.status) ||
      !Array.isArray(values.ticketTypes) || !Array.isArray(values.lineup) ||
      !values.ticketTypes.every(item => item && typeof item.name === "string" && typeof item.startSales === "string" && typeof item.endSales === "string" &&
        (!item.id || original?.ticketTypes.some(prior=>prior.id===item.id))) ||
      !values.lineup.every(artist => artist && typeof artist.name === "string")) return;
    const data = getDefaultValues(values,time=>time ?? "");
    data.ticketingMode = values.ticketingMode === "external" ? "external" : "spottr";
    data.removedTicketTypeIds = (values.removedTicketTypeIds ?? []).filter(id=>original?.ticketTypes.some(type=>type.id===id));
    for (const ticket of data.ticketTypes) {
      ticket.ticketsSold = ticket.id ? original?.ticketTypes.find(type=>type.id===ticket.id)?.ticketsSold : undefined;
    }
    return data;
  } catch { return; }
}

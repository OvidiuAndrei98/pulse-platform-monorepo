import {validDesign,type Design} from '@packages/app-core/maps/venues';
import type { components } from "@packages/api-client/schema";
import { validEventProgram } from "@packages/app-core/outings/model";

type EventDTO = components["schemas"]["EventResponse"];
export type Ticket = Pick<
  components["schemas"]["TicketTypeResponse"],
  | "id"
  | "name"
  | "priceRon"
  | "capacity"
  | "startSales"
  | "endSales"
  | "ticketsSold"
  | "groupCount"
  | "groupOffer"
  | "accessPolicy"
  | "sessionIds"
  | "description"
>;
export type Artist = Pick<
  components["schemas"]["Artist"],
  "id" | "name" | "imageUrl" | "isHeadliner" | "performanceTime" | "stage" | "spotifyUrl"
>;
export type Event = Pick<
  EventDTO,
  | "id"
  | "title"
  | "category"
  | "vibe"
  | "city"
  | "locationName"
  | "description"
  | "bannerUrl"
  | "startTime"
  | "endTime"
  | "accessStartsAt"
  | "accessEndsAt"
  | "program"
  | "checkProgram"
  | "hasLockedTickets"
  | "organizerId"
  | "organizerAbsorbsServiceFee"
  | "commissionRateBps"
  | "commissionPerTicketBani"
  | "commissionPerOrderBani"
  | "externalTicketUrl"
> & {
  venueId?: string; venueDesign?: Design; locationDisputed?: boolean; locationAddress?:string;
  googlePlaceId?: string;
  status?: string;
  stats?: { isFavorited?: boolean; goingCount?: number };
  ticketCatalogIncomplete?: boolean;
  giftPurchasesAvailable?:boolean;
  ticketTypes: Ticket[];
  lineup: Artist[];
  latitude: number | null;
  longitude: number | null;
};
export type EventPage = { items: Event[]; rawCount: number; page: number };
export type EventFilters = {
  organizerId?: string;
  q?: string;
  category?: string;
  vibe?: string;
  city?: string;
  homeCity?: string;
  startsAfter?: string;
  startsBefore?: string;
  latMin?: number;
  latMax?: number;
  lonMin?: number;
  lonMax?: number;
};

export const categories = [
  "TECHNO",
  "HOUSE",
  "TRANCE",
  "HARDSTYLE",
  "DRUM & BASS",
  "HIP-HOP",
  "POP",
  "ROCK",
  "INDIE",
  "JAZZ",
  "PARTY",
  "FESTIVAL",
  "CONCERT",
  "EXPO",
  "OTHER",
];
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const string = (value: unknown) => (typeof value === "string" ? value : "");
const finite = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
export const isEventId = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value);

export function httpUrl(value: unknown): string | undefined {
  try {
    const url = new URL(string(value));
    return ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

const positive = (value:unknown):value is number => typeof value==="number" && Number.isSafeInteger(value) && value>0;
function offerWindow(value:unknown) {
  const item=record(value);
  const startsAt=string(item.startsAt),endsAt=string(item.endsAt);
  if (!(Date.parse(startsAt)<Date.parse(endsAt)) || !positive(item.limit) || !positive(item.perOrder)) return;
  return {startsAt,endsAt,limit:item.limit,perOrder:item.perOrder};
}
function groupTerms(value:unknown): Ticket["groupOffer"] {
  const item=record(value), window=offerWindow(value);
  if (!window || !positive(item.size) || item.size<2 || item.size>8 || typeof item.individualSales!=="boolean") return;
  const terms={...window,size:item.size,individualSales:item.individualSales};
  if (positive(item.totalPriceRon) && item.discountPercent===undefined) return {...terms,totalPriceRon:item.totalPriceRon};
  if (positive(item.discountPercent) && item.discountPercent<100 && item.totalPriceRon===undefined) return {...terms,discountPercent:item.discountPercent};
}

export function normalizeEvent(value: unknown): Event | null {
  return normalizeCatalogEvent(value, false);
}

export function normalizeCatalogEvent(value: unknown, includeHomeStats: boolean): Event | null {
  const data = record(value);
  if (!isEventId(data.id)) return null;
  if (data.program !== undefined && !validEventProgram(data.program)) return null;
  const program = data.program;
  const tickets = Array.isArray(data.ticketTypes) ? data.ticketTypes : [];
  const artists = Array.isArray(data.lineup) ? data.lineup : [];
  const stats = record(data.stats);
  const lat = finite(data.latitude),
    lon = finite(data.longitude);
  const ticketTypes = tickets.flatMap((value) => {
    const t = record(value), price = finite(t.priceRon), capacity = finite(t.capacity);
    if (!string(t.id) || price === null || price < 0 || capacity === null || capacity < 0) return [];
    const groupOffer=groupTerms(t.groupOffer), accessPolicy=offerWindow(t.accessPolicy), groups=finite(t.groupCount);
    if ((t.groupOffer!==undefined&&!groupOffer) || (t.accessPolicy!==undefined&&!accessPolicy) ||
      (t.groupCount!==undefined&&(groups===null||groups<0||!Number.isSafeInteger(groups)))) return [];
    const sold = finite(t.ticketsSold);
    if (t.ticketsSold != null && (sold === null || sold < 0)) return [];
    if (t.sessionIds !== undefined && (!Array.isArray(t.sessionIds) || !t.sessionIds.every(isEventId))) return [];
    if (program && program.mode !== "single" && (!t.sessionIds?.length ||
      t.sessionIds.some(id => !program.sessions.some(s => s.id === id)))) return [];
    return [{
      id: string(t.id), name: string(t.name), description: string(t.description),
      ...(t.sessionIds && {sessionIds:t.sessionIds}),
      ...(groupOffer && {groupOffer}), ...(accessPolicy && {accessPolicy}),
      ...(groups!==null && {groupCount:groups}),
      priceRon: price, capacity, ticketsSold: sold ?? undefined,
      startSales: string(t.startSales), endSales: string(t.endSales),
    }];
  });
  return {
    id: data.id.toLowerCase(),
    ...(data.hasLockedTickets===true && {hasLockedTickets:true}),
    ...(program && {program}), ...(data.checkProgram === true && {checkProgram:true}),
    status: string(data.status),
    ...(includeHomeStats && data.stats ? { stats: {
      isFavorited: typeof stats.isFavorited === 'boolean' ? stats.isFavorited : undefined,
      goingCount: typeof stats.goingCount === 'number' && Number.isSafeInteger(stats.goingCount) && stats.goingCount >= 0 ? stats.goingCount : undefined,
    } } : {}),
    ...(data.ticketTypes !== null && !Array.isArray(data.ticketTypes) || ticketTypes.length !== tickets.length ? {ticketCatalogIncomplete:true} : {}),
    organizerId: string(data.organizerId),
    title: string(data.title),
    category: string(data.category),
    vibe: string(data.vibe),
    city: string(data.city),
    locationName: string(data.locationName),
    ...(data.locationDisputed===true&&{locationDisputed:true}),
    ...(isEventId(data.venueId)&&{venueId:data.venueId}),
    ...(validDesign(data.venueDesign as Design)&&{venueDesign:data.venueDesign as Design}),
    ...(typeof data.locationAddress==="string"&&{locationAddress:data.locationAddress}),
    googlePlaceId: string(data.googlePlaceId).trim() || undefined,
    description: string(data.description),
    bannerUrl: httpUrl(data.bannerUrl),
    externalTicketUrl: httpUrl(data.externalTicketUrl),
    ...(typeof data.giftPurchasesAvailable==='boolean'?{giftPurchasesAvailable:data.giftPurchasesAvailable}:{}),
    startTime: string(data.startTime),
    endTime: string(data.endTime),
    ...(Number.isFinite(Date.parse(string(data.accessStartsAt))) && Number.isFinite(Date.parse(string(data.accessEndsAt))) && {
      accessStartsAt: string(data.accessStartsAt), accessEndsAt: string(data.accessEndsAt),
    }),
    organizerAbsorbsServiceFee: data.organizerAbsorbsServiceFee === true,
    commissionRateBps: finite(data.commissionRateBps) ?? undefined,
    commissionPerOrderBani: finite(data.commissionPerOrderBani) ?? undefined,
    commissionPerTicketBani: finite(data.commissionPerTicketBani) ?? undefined,
    latitude: lat !== null && Math.abs(lat) <= 90 ? lat : null,
    longitude: lon !== null && Math.abs(lon) <= 180 ? lon : null,
    ticketTypes,
    lineup: artists.flatMap((value) => {
      const a = record(value);
      if (!string(a.id) || !string(a.name)) return [];
      return [
        {
          id: string(a.id),
          name: string(a.name),
          imageUrl: httpUrl(a.imageUrl) || "",
          isHeadliner: a.isHeadliner === true,
          performanceTime: string(a.performanceTime),
          stage: string(a.stage),
          spotifyUrl: httpUrl(a.spotifyUrl),
        },
      ];
    }),
  };
}

export function mergePages(pages: readonly EventPage[] = []): Event[] {
  const events = new Map<string, Event>();
  for (const page of pages)
    for (const event of page.items) events.set(event.id, event);
  return [...events.values()];
}

export function ensurePageProgress(
  page: EventPage,
  previousIds: readonly string[],
) {
  if (page.page <= 1 || page.rawCount === 0) return;
  const ids = new Set(previousIds);
  if (page.items.length === 0 || page.items.every((event) => ids.has(event.id)))
    throw new Error("PAGINATION_STALLED");
}

export { isEventLive as isLive } from '@packages/app-core/events/live';

export function availableTickets(event: Event, now = Date.now()) {
  if (!(Date.parse(event.endTime) > now)) return [];
  return event.ticketTypes
    .filter(
      (t) =>
        t.capacity > (t.ticketsSold ?? 0) &&
        Date.parse(t.startSales) <= now &&
        Date.parse(t.endSales) > now,
    )
    .sort((a, b) => a.priceRon - b.priceRon || a.id.localeCompare(b.id));
}

export function eventUrl(base: string, id: string) {
  return `${base}/events/${encodeURIComponent(id)}`;
}

export function formatDate(value: string, language: "ro" | "en", time = false, options: { year?: boolean; deviceTime?: boolean; timeSeparator?: string } = {}) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  const locale = language === "ro" ? "ro-RO" : "en-GB";
  const zone = options.deviceTime ? {} : { timeZone: "Europe/Bucharest" };
  const clock = { hour: "2-digit", minute: "2-digit", hour12: false } as const;
  const formatter = new Intl.DateTimeFormat(locale, {
    ...zone,
    day: "numeric",
    month: "short",
    ...(options.year ? { year: "numeric" as const } : {}),
    ...(time && options.timeSeparator === undefined ? clock : {}),
  });
  const date = new Date(value);
  if (!time || options.timeSeparator === undefined) return formatter.format(date);
  // Format separately: iOS Hermes can label the time as literals in formatToParts.
  return formatter.format(date) + options.timeSeparator
    + new Intl.DateTimeFormat(locale, { ...zone, ...clock }).format(date);
}

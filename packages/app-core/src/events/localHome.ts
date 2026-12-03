import { getTicketAvailability } from '../checkout/ticketAvailability';
import { eventDistanceKm, otherMusic, primaryMusic } from './discoveryFilters';
import { canonicalHomeCity } from './homeCity';
import { mixFeedPromotionItems } from './promotions';

export { canonicalHomeCity, resolveHomePosition } from './homeCity';

export const homeGenres: string[] = [...primaryMusic, ...otherMusic];

export function defaultHomeGenres(available: readonly string[] = homeGenres) {
  return homeGenres.filter(genre => available.includes(genre)).slice(0, 4);
}

export function validHomeGenres(draft: readonly string[], available: readonly string[] = homeGenres) {
  return draft.length === defaultHomeGenres(available).length && new Set(draft).size === draft.length &&
    draft.every(genre => homeGenres.includes(genre) && available.includes(genre));
}

type HomeTicket = Parameters<typeof getTicketAvailability>[0];
type HomeEvent = {
  id: string;
  startTime: string;
  endTime: string;
  city: string;
  category: string;
  status?: string;
  latitude?: number | null;
  longitude?: number | null;
  stats?: { isFavorited?: boolean; goingCount?: number } | null;
  ticketTypes?: readonly HomeTicket[] | null;
  ticketCatalogIncomplete?: boolean;
};
type Campaign<E> = { event: E; placement: string; campaignId: string; endsAt?: string | null };
export type HomeSection = 'live' | 'tonight' | 'nearby' | 'upcoming';
type Coordinates = readonly [number, number];
export type HomeSlide<E> = {
  event: E;
  key: string;
  label: 'promoted' | 'live' | 'tonight' | 'upcoming';
  soldOut: boolean;
  campaignId?: string;
  endsAt?: string | null;
};

function nextLocalMidnight(now: number) {
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  return midnight.getTime();
}

function localDay(time: number) {
  const day = new Date(time);
  return day.setHours(0, 0, 0, 0);
}

function visible<E extends HomeEvent>(event: E, now: number) {
  const start = Date.parse(event.startTime);
  const end = Date.parse(event.endTime);
  return (!event.status || event.status === 'published') && start < end && now < end;
}

function compareId(a: HomeEvent, b: HomeEvent) {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function homeSectionEvents<E extends HomeEvent>(
  events: readonly E[], kind: HomeSection, coords: Coordinates | null, now: number, signedIn: boolean,
) {
  const midnight = nextLocalMidnight(now);
  const rows = events.filter(event => visible(event, now)).map(event => ({
    event, start: Date.parse(event.startTime),
    distance: kind === 'nearby' && coords ? eventDistanceKm(event, coords) : Infinity,
  })).filter(({ start, distance }) => {
    switch (kind) {
      case 'live': return start <= now;
      case 'tonight': return start > now && start < midnight;
      case 'nearby': return distance <= 25;
      case 'upcoming': return start > now;
    }
  });
  rows.sort((a, b) => {
    if (kind === 'tonight' && signedIn) {
      const favorite = Number(!!b.event.stats?.isFavorited) - Number(!!a.event.stats?.isFavorited);
      const going = (b.event.stats?.goingCount ?? 0) - (a.event.stats?.goingCount ?? 0);
      if (favorite || going) return favorite || going;
    }
    if (kind === 'nearby' && a.distance !== b.distance) return a.distance - b.distance;
    const time = kind === 'live' ? b.start - a.start : a.start - b.start;
    return time || compareId(a.event, b.event);
  });
  return rows.map(row => row.event);
}

function availability(event: HomeEvent, now: number): 'available' | 'unknown' | 'soldOut' {
  const tickets = event.ticketTypes;
  if (!tickets?.length || event.ticketCatalogIncomplete) return 'unknown';
  const validCounts = (ticket: HomeTicket): ticket is HomeTicket & { ticketsSold: number } =>
    Number.isSafeInteger(ticket.capacity) && ticket.capacity > 0 && typeof ticket.ticketsSold === 'number' &&
    Number.isSafeInteger(ticket.ticketsSold) && ticket.ticketsSold >= 0;
  if (tickets.some(ticket => validCounts(ticket) && getTicketAvailability(ticket, now) === 'available')) return 'available';
  return tickets.every(ticket => validCounts(ticket) && ticket.ticketsSold >= ticket.capacity) ? 'soldOut' : 'unknown';
}

export function homeEventSoldOut(event: HomeEvent, now: number): boolean {
  return availability(event, now) === 'soldOut';
}

function organicSlides<E extends HomeEvent>(events: readonly E[], now: number, midnight: number, genres: readonly string[]): HomeSlide<E>[] {
  const candidates = events.map(event => {
    const start = Date.parse(event.startTime);
    const label = start <= now ? 'live' : start < midnight ? 'tonight' : 'upcoming';
    const state = availability(event, now);
    return {
      event, label, start, day: label === 'live' ? 0 : localDay(start), soldOut: state === 'soldOut',
      period: label === 'tonight' ? 0 : label === 'live' ? 1 : 2,
      availability: state === 'available' ? 0 : state === 'unknown' ? 1 : 2,
      preferred: genres.includes(event.category),
    } as const;
  });
  candidates.sort((a, b) => a.period - b.period || a.day - b.day || a.availability - b.availability ||
    Number(b.preferred) - Number(a.preferred) || (a.period === 1 ? b.start - a.start : a.start - b.start) ||
    compareId(a.event, b.event));
  return candidates.slice(0, 5).map(({ event, label, soldOut }) => ({ event, key: 'organic:' + event.id, label, soldOut }));
}

const sections: { kind: HomeSection; limit: number; paid: number }[] = [
  { kind: 'live', limit: 3, paid: 1 }, { kind: 'tonight', limit: 8, paid: 2 },
  { kind: 'nearby', limit: 4, paid: 1 }, { kind: 'upcoming', limit: 4, paid: 1 },
];

export function buildLocalHome<E extends HomeEvent>({ events, campaigns, city, coords, genres, signedIn, now, seed }: {
  events: readonly E[] | undefined;
  campaigns: readonly Campaign<E>[] | undefined;
  city: string;
  coords: Coordinates | null;
  genres: readonly string[];
  signedIn: boolean;
  now: number;
  seed: string;
}) {
  const midnight = nextLocalMidnight(now);
  const venueCity = canonicalHomeCity(city);
  const catalog = new Map<string, E>();
  for (const event of events ?? []) {
    if (venueCity && canonicalHomeCity(event.city) === venueCity && visible(event, now)) catalog.set(event.id, event);
  }
  const local = [...catalog.values()];
  const eligible: Campaign<E>[] = [];
  for (const campaign of campaigns ?? []) {
    const event = catalog.get(campaign.event.id);
    if (event && campaign.campaignId && canonicalHomeCity(campaign.event.city) === venueCity &&
      visible(campaign.event, now) && (campaign.endsAt === undefined || (campaign.endsAt && Date.parse(campaign.endsAt) > now))) {
      eligible.push({ ...campaign, event });
    }
  }
  const rails = sections.flatMap(({ kind, limit, paid }) => {
    const organic = homeSectionEvents(local, kind, coords, now, signedIn);
    if (!organic.length) return [];
    const ids = new Set(organic.map(event => event.id));
    const items = mixFeedPromotionItems(organic, eligible, seed + ':' + kind, event => ids.has(event.id), paid, limit);
    return [{ kind, total: organic.length, items: items.slice(0, limit) }];
  });
  const premiumIds = new Set<string>();
  const premium: HomeSlide<E>[] = [];
  for (const campaign of eligible) {
    if (campaign.placement !== 'home_banner' || premiumIds.has(campaign.event.id)) continue;
    premiumIds.add(campaign.event.id);
    premium.push({ key: 'premium:' + campaign.campaignId, event: campaign.event, campaignId: campaign.campaignId,
      endsAt: campaign.endsAt, label: 'promoted', soldOut: homeEventSoldOut(campaign.event, now) });
  }
  const ready = !!venueCity && events !== undefined && campaigns !== undefined;
  const hero = ready ? (premium.length ? premium : organicSlides(local, now, midnight, genres)) : [];
  const heroState = !ready ? 'pending' : hero.length ? 'ready' : 'empty';
  let nextChangeAt = midnight;
  const consider = (timestamp: string) => {
    const time = Date.parse(timestamp);
    if (time > now && time < nextChangeAt) nextChangeAt = time;
  };
  for (const event of local) {
    consider(event.startTime);
    consider(event.endTime);
    for (const tier of event.ticketTypes ?? []) {
      consider(tier.startSales);
      consider(tier.endSales);
    }
  }
  for (const campaign of eligible) if (campaign.endsAt) consider(campaign.endsAt);
  return { tonightCount: local.filter(event => Date.parse(event.startTime) < midnight).length,
    hero, heroState, rails, nextChangeAt } as const;
}

import { getTicketAvailability } from '../checkout/ticketAvailability';
import { eventDistanceKm, otherMusic, primaryMusic } from './discoveryFilters';
import { canonicalHomeCity } from './homeCity';
import { isEventLive } from './live';
import { promotionOrder } from './promotions';

export { canonicalHomeCity, resolveHomePosition, DEFAULT_HOME_CITY } from './homeCity';

export const homeGenres: string[] = [...primaryMusic, ...otherMusic];

export function defaultHomeGenres(available: readonly string[] = homeGenres) {
  return homeGenres.filter(genre => available.includes(genre)).slice(0, 4);
}

export function validHomeGenres(draft: readonly string[], available: readonly string[] = homeGenres) {
  return draft.length >= 2 && draft.length <= 4 && new Set(draft).size === draft.length &&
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
  events: readonly E[], kind: HomeSection | 'homeTonight', coords: Coordinates | null, now: number, signedIn: boolean,
): E[] {
  if (kind === 'homeTonight') {
    return [...homeSectionEvents(events, 'live', coords, now, signedIn), ...homeSectionEvents(events, 'tonight', coords, now, signedIn)];
  }
  if (kind === 'nearby' && (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1]) ||
    Math.abs(coords[0]) > 90 || Math.abs(coords[1]) > 180)) return [];
  const midnight = nextLocalMidnight(now);
  const rows = events.filter(event => visible(event, now)).map(event => ({
    event, start: Date.parse(event.startTime),
    distance: kind === 'nearby' && coords ? eventDistanceKm(event, coords) : Infinity,
  })).filter(({ event, start, distance }) => {
    switch (kind) {
      case 'live': return isEventLive(event,now);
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

type HomePlacement = 'tonight' | 'upcoming' | 'nearby';
type HomeEntry<E> = {
  event: E; placement: HomePlacement; source: 'organic' | 'standard';
  campaignId?: string; paidInsertion?: true; distanceKm?: number;
};
type HomeRail<E> = { kind: HomeSection; total: number; carousel: boolean; items: HomeEntry<E>[] };

// Keep the number of live cards invariant: each paid candidate can move only inside its own group.
function preview<E extends HomeEvent>(
  ranked: readonly E[], campaigns: ReadonlyMap<string, Campaign<E>>, placement: HomePlacement,
  seed: string, liveCount = 0,
): HomeEntry<E>[] {
  const length = Math.min(ranked.length, placement === 'nearby' ? 4 : 8);
  const candidates = ranked.flatMap((event, index) => {
    const campaign = campaigns.get(event.id);
    if (!campaign) return [];
    const first = index < liveCount ? 0 : liveCount;
    const last = index < liveCount ? Math.min(liveCount, length) - 1 : length - 1;
    if (first > last) return [];
    return [{ campaign, first, last, rank: promotionOrder(seed + ':' + placement, event.id) }];
  });
  candidates.sort((a, b) => a.first - b.first || a.rank - b.rank || compareId(a.campaign.event, b.campaign.event));
  const slots = new Map<number, Campaign<E>>();
  const selectedIds = new Set<string>();
  const maxInsertions = placement === 'nearby' ? 1 : 2;
  let lastPaidPosition = -1;
  for (const { campaign, first, last } of candidates) {
    const position = lastPaidPosition < 0
      ? Math.max(first, Math.min(1, last))
      : Math.max(first, 5, lastPaidPosition + 4);
    if (position > last) continue;
    slots.set(position, campaign);
    lastPaidPosition = position;
    selectedIds.add(campaign.event.id);
    if (slots.size === maxInsertions) break;
  }
  const items: HomeEntry<E>[] = [];
  let next = 0;
  for (let position = 0; position < length; position++) {
    const paid = slots.get(position);
    if (paid) {
      items.push({ event: paid.event, placement, source: 'standard', campaignId: paid.campaignId, paidInsertion: true });
    } else {
      while (next < ranked.length && selectedIds.has(ranked[next]!.id)) next++;
      items.push({ event: ranked[next++]!, placement, source: 'organic' });
    }
  }
  return items;
}

export function buildLocalHome<E extends HomeEvent>({ events, campaigns, campaignsFailed = false, campaignsPending = false, city, coords, genres, signedIn, now, seed }: {
  events: readonly E[] | undefined;
  campaigns: readonly Campaign<E>[] | undefined;
  campaignsFailed?: boolean;
  campaignsPending?: boolean;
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
  const ready = !!venueCity && events !== undefined && campaigns !== undefined;
  const railsReady = ready || (!!venueCity && events !== undefined && campaignsFailed);
  const rails: HomeRail<E>[] = [];
  if (railsReady) {
    const standard = new Map<string, Campaign<E>>();
    for (const campaign of eligible) {
      if (campaign.placement === 'feed' && !standard.has(campaign.event.id)) standard.set(campaign.event.id, campaign);
    }
    const live = homeSectionEvents(local, 'live', coords, now, signedIn);
    const tonight = [...live, ...homeSectionEvents(local, 'tonight', coords, now, signedIn)];
    const first = preview(tonight, standard, 'tonight', seed, live.length);
    if (first.length) {
      const onlyLive = first.length <= live.length;
      rails.push({ kind: onlyLive ? 'live' : 'tonight', total: onlyLive ? live.length : tonight.length, carousel: true, items: first });
    }
    const displayed = new Set(first.map(item => item.event.id));
    const future = homeSectionEvents(local, 'upcoming', coords, now, signedIn);
    const next = preview(future.filter(event => !displayed.has(event.id)), standard, 'upcoming', seed);
    if (next.length) rails.push({ kind: 'upcoming', total: future.length, carousel: true, items: next });
    next.forEach(item => displayed.add(item.event.id));
    if (coords) {
      const nearby = homeSectionEvents(local, 'nearby', coords, now, signedIn);
      const near = preview(nearby, standard, 'nearby', seed);
      if (near.some(item => item.paidInsertion || !displayed.has(item.event.id))) {
        rails.push({ kind: 'nearby', total: nearby.length, carousel: false,
          items: near.map(item => ({ ...item, distanceKm: eventDistanceKm(item.event, coords) })) });
      }
    }
  }
  const premiumIds = new Set<string>();
  const premium: HomeSlide<E>[] = [];
  for (const campaign of eligible) {
    if (campaign.placement !== 'home_banner' || premiumIds.has(campaign.event.id)) continue;
    premiumIds.add(campaign.event.id);
    premium.push({ key: 'premium:' + campaign.campaignId, event: campaign.event, campaignId: campaign.campaignId,
      endsAt: campaign.endsAt, label: 'promoted', soldOut: homeEventSoldOut(campaign.event, now) });
  }
  // When the cached premium expires mid-refresh, wait for the replacement inventory.
  const premiumUnconfirmed = (campaignsPending || campaignsFailed) && premium.length === 0 &&
    campaigns?.some(campaign => campaign.placement === 'home_banner');
  const heroReady = ready && !premiumUnconfirmed;
  const hero = heroReady ? (premium.length ? premium : organicSlides(local, now, midnight, genres)) : [];
  const heroState = !heroReady ? 'pending' : hero.length ? 'ready' : 'empty';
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
    hero, heroState, nextChangeAt, railsReady, rails,
  } as const;
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cityCenters } from '../src/events/constants';
import boundaries from '../src/events/homeCityBoundaries.json';
import {
  buildLocalHome, canonicalHomeCity, defaultHomeGenres, homeEventSoldOut, homeGenres,
  homeSectionEvents, resolveHomePosition, validHomeGenres,
} from '../src/events/localHome';

// Use a local calendar date: Home's day ends at device midnight, including outside Romania.
const now = new Date(2026, 11, 3, 18).getTime();
const hour = 3_600_000;
const time = (hours: number) => new Date(now + hours * hour).toISOString();
const event = (id: string, from = 1, to = 8) => ({
  id, city: 'București', category: 'HOUSE', status: 'published',
  startTime: time(from), endTime: time(to), latitude: 44.43, longitude: 26.10,
});
const base = { now, city: 'Bucuresti', coords: [44.43, 26.10] as const, signedIn: false, genres: ['HOUSE'], seed: 'repeatable' };
const campaign = (e: ReturnType<typeof event>, placement = 'home_banner') => ({
  event: e, campaignId: 'campaign-' + e.id, placement, endsAt: time(1),
});

test('city resolution confirms municipalities and rejects unknown cities, inaccurate readings and boundaries', () => {
  for (const [city, [lat, lon]] of Object.entries(cityCenters)) {
    assert.deepEqual(resolveHomePosition(lat, lon, 20), { city, status: 'confirmed' }, city);
  }
  const [lon, lat] = boundaries.Bucuresti[0][0][0];
  assert.deepEqual(resolveHomePosition(lat, lon, 20), { status: 'imprecise' });
  assert.deepEqual(resolveHomePosition(44.55, 26.07, 15), { status: 'unresolved' }); // Otopeni
  for (const accuracy of [null, 2500, -1, NaN]) assert.deepEqual(resolveHomePosition(44.43, 26.10, accuracy), { status: 'imprecise' });
  assert.equal(canonicalHomeCity('Municipiul Cluj Napoca', 'RO'), 'Cluj-Napoca');
  assert.equal(canonicalHomeCity('București, Sectorul 6', 'România'), 'Bucuresti');
  assert.equal(canonicalHomeCity('Otopeni'), null);
  assert.equal(canonicalHomeCity('Iași', 'MD'), null);
  assert.equal(canonicalHomeCity('Bucuresti Cluj-Napoca'), null);
});

test('unknown, empty and paid inventory are distinct; a stale campaign cannot supply a missing or hidden event', () => {
  const local = event('local');
  const distant = { ...event('distant'), city: 'Sibiu' };
  const draft = { ...event('draft'), status: 'draft' };
  const ended = event('ended', -1, 0);
  const events = [local, local, distant, draft, ended];
  const irrelevant = [campaign(distant), campaign(draft), campaign(ended), campaign(event('missing')),
    { ...campaign(local), endsAt: time(0) }, campaign(local, 'feed')];
  assert.equal(buildLocalHome({ ...base, events, campaigns: undefined }).heroState, 'pending');
  assert.deepEqual(buildLocalHome({ ...base, events, campaigns: undefined }).rails, []);
  const unavailable = buildLocalHome({ ...base, events, campaigns: undefined, campaignsFailed: true });
  assert.equal(unavailable.railsReady, true);
  assert.equal(unavailable.heroState, 'pending');
  assert.deepEqual(unavailable.rails.map(row => row.items.map(i => [i.event.id, i.source])), [[['local', 'organic']]]);
  assert.equal(buildLocalHome({ ...base, events: undefined, campaigns: [campaign(local)] }).heroState, 'pending');
  assert.equal(buildLocalHome({ ...base, events: [], campaigns: [] }).heroState, 'empty');
  const organic = buildLocalHome({ ...base, events, campaigns: irrelevant });
  assert.equal(organic.tonightCount, 1);
  assert.deepEqual(organic.hero.map(s => [s.event.id, s.key, s.label, s.campaignId]), [['local', 'organic:local', 'tonight', undefined]]);
  assert.ok(organic.rails.every(rail => rail.items.length === 1 && rail.items[0].campaignId === 'campaign-local'));
  const paid = buildLocalHome({ ...base, events, campaigns: [campaign(local), campaign(local), ...irrelevant] });
  assert.deepEqual(paid.hero.map(s => s.key), ['premium:campaign-local']);
  assert.equal(paid.nextChangeAt, now + hour);
  const cached = { ...base, events, campaigns: [campaign(local)], campaignsFailed: true };
  assert.equal(buildLocalHome(cached).hero[0].campaignId, 'campaign-local');
  const expiredDuringOutage = buildLocalHome({ ...cached, now: now + hour });
  assert.equal(expiredDuringOutage.heroState, 'pending');
  assert.equal(expiredDuringOutage.railsReady, true);
  assert.equal(buildLocalHome({ ...cached, campaigns: [] }).hero[0].key, 'organic:local');
});

test('refresh keeps valid banner inventory and waits for confirmation when the last premium expires', () => {
  const local = event('local');
  const cached = { ...base, events: [local], campaigns: [campaign(local)], campaignsPending: true };
  assert.equal(buildLocalHome(cached).hero[0].key, 'premium:campaign-local');
  const expired = { ...cached, now: now + hour };
  assert.equal(buildLocalHome(expired).heroState, 'pending');
  assert.equal(buildLocalHome(expired).railsReady, true);
  assert.equal(buildLocalHome({ ...expired, campaignsPending: false }).hero[0].key, 'organic:local');
  assert.equal(buildLocalHome({ ...cached, campaigns: [] }).hero[0].key, 'organic:local');
});

test('organic banner prioritizes tonight, live, then future days; safe inventory classification stays independent of genre', () => {
  const ticket = { id: 'tier', capacity: 5, ticketsSold: 1, startSales: time(-2), endSales: time(2) };
  const sold = { ...event('sold-early'), ticketTypes: [{ ...ticket, ticketsSold: 5 }] };
  const open = { ...event('open-later', 3), category: 'POP', ticketTypes: [ticket] };
  const tomorrow = event('tomorrow', 10, 14);
  const future = event('later', 50, 60);
  const live = event('live', -2);
  const unknown = { ...event('unknown', 2), ticketTypes: [ticket], ticketCatalogIncomplete: true };
  const events = [future, tomorrow, sold, live, unknown, open];
  const read = (rows: typeof events) => buildLocalHome({ ...base, events: rows, campaigns: [] }).hero;
  assert.deepEqual(read(events).map(s => s.event.id), ['open-later', 'unknown', 'sold-early', 'live', 'tomorrow']);
  assert.deepEqual(read([...events].reverse()), read(events));
  assert.equal(homeEventSoldOut(sold, now), true);
  assert.equal(homeEventSoldOut({ ...sold, ticketCatalogIncomplete: true }, now), false);
  assert.equal(homeEventSoldOut({ ...sold, ticketTypes: [ticket, ...sold.ticketTypes] }, now), false);
  const missingSoldCount = { ...sold, ticketTypes: [{ ...ticket, ticketsSold: undefined }] };
  assert.deepEqual(buildLocalHome({ ...base, events: [missingSoldCount, open], campaigns: [] })
    .hero.map(slide => slide.event.id), ['open-later', 'sold-early']);
});

test('live starts inclusively, ends exclusively, and Tonight stops at device midnight', () => {
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const nextDay = { ...event('midnight'), startTime: midnight.toISOString(), endTime: time(16) };
  const rows = [event('ends', -1, 0), event('just-started', 0), event('tonight', 2), nextDay, event('bad', 4, 3)];
  const home = buildLocalHome({ ...base, events: rows, campaigns: [] });
  assert.equal(home.tonightCount, 2);
  const ids = (kind: 'live' | 'tonight' | 'homeTonight' | 'upcoming') => homeSectionEvents(rows, kind, null, now, false).map(e => e.id);
  assert.deepEqual(ids('live'), ['just-started']);
  assert.deepEqual(ids('tonight'), ['tonight']);
  assert.deepEqual(ids('homeTonight'), ['just-started', 'tonight']);
  assert.deepEqual(ids('upcoming'), ['tonight', 'midnight']);
  assert.equal(buildLocalHome({ ...base, events: [], campaigns: [] }).nextChangeAt, midnight.getTime());
});

test('rails keep their organic sort, unique membership and caps after paid insertion', () => {
  const local = Array.from({ length: 25 }, (_, i) => event(String(i), i < 6 ? -1 : 2));
  const far = { ...event('far'), latitude: 46 };
  const rows = [...local, far];
  const home = buildLocalHome({ ...base, events: rows, campaigns: rows.map(e => campaign(e, 'feed')) });
  assert.deepEqual(home.rails.map(r => [r.kind, r.items.length, r.items.filter(i => i.paidInsertion).length]),
    [['tonight', 8, 2], ['upcoming', 8, 2], ['nearby', 4, 1]]);
  for (const rail of home.rails) assert.equal(new Set(rail.items.map(i => i.event.id)).size, rail.items.length);
  for (const rail of home.rails) {
    assert.deepEqual(rail.items.flatMap((item, index) => item.paidInsertion ? [index + 1] : []),
      rail.kind === 'nearby' ? [2] : [2, 6]);
    for (const item of rail.items) {
      assert.equal(item.campaignId, item.paidInsertion ? 'campaign-' + item.event.id : undefined);
      assert.equal(item.source, item.paidInsertion ? 'standard' : 'organic');
    }
  }
  assert.equal(home.tonightCount, 26);
  assert.equal(home.rails.find(r => r.kind === 'nearby')?.total, 25);
  assert.equal(buildLocalHome({ ...base, coords: null, events: rows, campaigns: [] }).rails.some(r => r.kind === 'nearby'), false);
  const favorites = [
    { ...event('favorite', 3), stats: { isFavorited: true, goingCount: 0 } },
    { ...event('crowded', 2), stats: { goingCount: 7 } }, event('early'),
  ];
  assert.deepEqual(homeSectionEvents(favorites, 'tonight', null, now, true).map(e => e.id), ['favorite', 'crowded', 'early']);
  assert.deepEqual(homeSectionEvents(favorites, 'tonight', null, now, false).map(e => e.id), ['early', 'crowded', 'favorite']);
});

test('one contextual preview sits before Upcoming; Near hides a wholly organic repeat', () => {
  const live = event('live', -2, 1), tonight = event('tonight'), later = event('later', 30, 36);
  const kinds = (...events: ReturnType<typeof event>[]) =>
    buildLocalHome({ ...base, events, campaigns: [] }).rails.filter(rail => rail.carousel).map(rail => rail.kind);
  assert.deepEqual(kinds(live, tonight, later), ['tonight', 'upcoming']);
  assert.deepEqual(kinds(live, later), ['live', 'upcoming']);
  assert.deepEqual(kinds(later), ['upcoming']);
  assert.deepEqual(kinds(tonight), ['tonight']);
  assert.deepEqual(kinds(live), ['live']);
  assert.deepEqual(kinds(event('ended', -3, -1), { ...later, city: 'Sibiu' }), []);
  assert.equal(buildLocalHome({ ...base, events: [live, tonight, later], campaigns: [] }).rails.length, 2);
});

test('a later sponsored event only enters after the last live card, and keeps attribution only in that placement', () => {
  const live = Array.from({ length: 8 }, (_, i) => event('live' + i, -i - 1));
  const later = event('later');
  const ads = [campaign(later, 'feed')];
  const build = (count: number) => buildLocalHome({ ...base, events: [later, ...live.slice(0, count)], campaigns: ads });
  const mixed = build(3);
  assert.equal(mixed.rails[0].kind, 'tonight');
  assert.deepEqual(mixed.rails[0].items.map(i => i.event.id), ['live0', 'live1', 'live2', 'later']);
  assert.equal(mixed.rails[0].items[3].source, 'standard');
  assert.ok(mixed.hero.every(i => !i.campaignId));
  const full = build(8);
  assert.equal(full.rails[0].kind, 'live');
  assert.ok(full.rails[0].items.every(i => !i.campaignId && i.placement === 'tonight'));
  assert.deepEqual(full.rails[1].items.map(i => [i.event.id, i.source, i.placement]), [['later', 'standard', 'upcoming']]);
});

test('Upcoming excludes the entire final preview, also paid candidates offscreen, and Discover retains the full future set', () => {
  const events = Array.from({ length: 12 }, (_, i) => event('tonight' + String(i).padStart(2, '0'), 2));
  const weekend = event('weekend', 72, 76);
  events.push(weekend);
  const campaigns = [campaign(events[11], 'feed'), campaign(weekend, 'feed')];
  const model = buildLocalHome({ ...base, events, campaigns });
  const [first, next] = model.rails;
  assert.equal(first.items.length, 8);
  assert.deepEqual(first.items.filter(i => i.paidInsertion).map(i => i.event.id), ['tonight11']);
  assert.equal(next.total, 13);
  assert.equal(next.items.length, 5);
  assert.ok(next.items.every(i => !first.items.some(f => f.event.id === i.event.id)));
  assert.equal(next.items[1].event.id, 'weekend');
  assert.equal(next.items[1].source, 'standard');
  assert.deepEqual(homeSectionEvents(events, 'upcoming', null, now, false).length, 13);
  assert.deepEqual(buildLocalHome({ ...base, events: [...events].reverse(), campaigns: [...campaigns].reverse() }).rails, model.rails);
  const sibiu = buildLocalHome({ ...base, city: 'Sibiu', events: [...events, { ...weekend, city: 'Sibiu' }], campaigns });
  assert.deepEqual(sibiu.rails.map(r => [r.kind, r.items.map(i => i.source)]), [['upcoming', ['organic']]]);
});

test('paid placements need three organics between them and never displace a live card with a future ad', () => {
  for (let live = 0; live <= 10; live++) {
    for (let future = 0; future <= 10; future++) {
      const events = Array.from({ length: live + future }, (_, i) => event('e' + i, i < live ? -1 : 2));
      const campaigns = events.filter((_, i) => i % 2 === 0).map(e => campaign(e, 'feed'));
      const first = buildLocalHome({ ...base, events, campaigns }).rails[0];
      if (!events.length) { assert.equal(first, undefined); continue; }
      assert.equal(first.items.length, Math.min(8, events.length));
      assert.deepEqual(first.items.map(i => Date.parse(i.event.startTime) <= now),
        first.items.map((_, i) => i < live));
      const positions = first.items.flatMap((i, index) => i.paidInsertion ? [index] : []);
      assert.ok(positions.length <= 2 && (positions.length < 2 || positions[1] - positions[0] >= 4));
      assert.equal(new Set(first.items.map(i => i.event.id)).size, first.items.length);
    }
  }
});

test('Near uses real coordinates, preserves its own paid slot and suppresses only completely redundant organic grids', () => {
  const events = Array.from({ length: 12 }, (_, i) => ({ ...event('e' + String(i).padStart(2, '0'), 24 + i, 50),
    latitude: 44.43 + (11 - i) / 1000 }));
  const grid = buildLocalHome({ ...base, events, campaigns: [] }).rails.find(r => r.kind === 'nearby')!;
  assert.deepEqual(grid.items.map(i => i.event.id), ['e11', 'e10', 'e09', 'e08']);
  assert.equal(grid.items[0].distanceKm, 0);
  assert.ok(grid.items[1].distanceKm! > 0 && grid.items[1].distanceKm! < 1);
  const paid = buildLocalHome({ ...base, events, campaigns: [campaign(events[0], 'feed')] }).rails.find(r => r.kind === 'nearby')!;
  assert.deepEqual(paid.items.map(i => i.event.id), ['e11', 'e00', 'e10', 'e09']);
  assert.ok(paid.items[1].distanceKm! > paid.items[2].distanceKm!);
  for (const coords of [null, [95, 10] as const, [44, -181] as const, [NaN, 26] as const]) {
    assert.ok(!buildLocalHome({ ...base, coords, events, campaigns: [] }).rails.some(r => r.kind === 'nearby'));
  }
});

test('start, end, midnight and campaign expiry recompute the model from the same data', () => {
  const e = event('party', 7, 9);
  const campaigns = [{ ...campaign(e, 'feed'), endsAt: time(8) }];
  const at = (hours: number) => buildLocalHome({ ...base, events: [e], now: now + hour * hours, campaigns });
  assert.equal(at(0).rails[0].kind, 'upcoming');
  assert.equal(at(6).rails[0].kind, 'tonight');
  assert.equal(at(7).rails[0].kind, 'live');
  assert.equal(at(7).rails[0].items[0].source, 'standard');
  assert.equal(at(8).rails[0].items[0].source, 'organic');
  assert.deepEqual(at(9).rails, []);
});

test('music preferences preserve ordered choices, ignore event types and handle a smaller taxonomy', () => {
  const defaults = defaultHomeGenres();
  assert.equal(defaults.length, 4);
  assert.equal(validHomeGenres([...defaults].reverse()), true);
  assert.equal(validHomeGenres([defaults[0], defaults[0], ...defaults.slice(2)]), false);
  assert.equal(validHomeGenres(['unknown', ...defaults.slice(1)]), false);
  assert.equal(validHomeGenres(defaults.slice(1)), true);
  assert.equal(validHomeGenres(defaults.slice(2)), true);
  assert.equal(validHomeGenres(defaults.slice(3)), false);
  assert.equal(homeGenres.includes('FESTIVAL'), false);
  assert.deepEqual(defaultHomeGenres(['HOUSE', 'POP', 'FESTIVAL']), ['HOUSE', 'POP']);
  assert.equal(validHomeGenres(['POP', 'HOUSE'], ['HOUSE', 'POP']), true);
});

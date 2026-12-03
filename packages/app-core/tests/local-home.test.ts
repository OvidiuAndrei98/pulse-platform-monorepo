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
  assert.equal(buildLocalHome({ ...base, events: undefined, campaigns: [campaign(local)] }).heroState, 'pending');
  assert.equal(buildLocalHome({ ...base, events: [], campaigns: [] }).heroState, 'empty');
  const organic = buildLocalHome({ ...base, events, campaigns: irrelevant });
  assert.equal(organic.tonightCount, 1);
  assert.deepEqual(organic.hero.map(s => [s.event.id, s.key, s.label, s.campaignId]), [['local', 'organic:local', 'tonight', undefined]]);
  assert.ok(organic.rails.every(rail => rail.items.length === 1 && rail.items[0].campaignId === 'campaign-local'));
  const paid = buildLocalHome({ ...base, events, campaigns: [campaign(local), campaign(local), ...irrelevant] });
  assert.deepEqual(paid.hero.map(s => s.key), ['premium:campaign-local']);
  assert.equal(paid.nextChangeAt, now + hour);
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
  const ids = (kind: 'live' | 'tonight' | 'upcoming') => homeSectionEvents(rows, kind, null, now, false).map(e => e.id);
  assert.deepEqual(ids('live'), ['just-started']);
  assert.deepEqual(ids('tonight'), ['tonight']);
  assert.deepEqual(ids('upcoming'), ['tonight', 'midnight']);
  assert.equal(buildLocalHome({ ...base, events: [], campaigns: [] }).nextChangeAt, midnight.getTime());
});

test('rails keep their organic sort, unique membership and caps after paid insertion', () => {
  const local = Array.from({ length: 25 }, (_, i) => event(String(i), i < 6 ? -1 : 2));
  const far = { ...event('far'), latitude: 46 };
  const rows = [...local, far];
  const home = buildLocalHome({ ...base, events: rows, campaigns: rows.map(e => campaign(e, 'feed')) });
  assert.deepEqual(home.rails.map(r => [r.kind, r.items.length, r.items.filter(i => i.paidInsertion).length]),
    [['live', 3, 1], ['tonight', 8, 2], ['nearby', 4, 1], ['upcoming', 4, 1]]);
  for (const rail of home.rails) assert.equal(new Set(rail.items.map(i => i.event.id)).size, rail.items.length);
  assert.ok(home.rails.every(rail => rail.items.every(i => i.campaignId === 'campaign-' + i.event.id)));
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

test('music preferences preserve ordered choices, ignore event types and handle a smaller taxonomy', () => {
  const defaults = defaultHomeGenres();
  assert.equal(defaults.length, 4);
  assert.equal(validHomeGenres([...defaults].reverse()), true);
  assert.equal(validHomeGenres([defaults[0], defaults[0], ...defaults.slice(2)]), false);
  assert.equal(validHomeGenres(['unknown', ...defaults.slice(1)]), false);
  assert.equal(validHomeGenres(defaults.slice(1)), false);
  assert.equal(homeGenres.includes('FESTIVAL'), false);
  assert.deepEqual(defaultHomeGenres(['HOUSE', 'POP', 'FESTIVAL']), ['HOUSE', 'POP']);
  assert.equal(validHomeGenres(['POP', 'HOUSE'], ['HOUSE', 'POP']), true);
});

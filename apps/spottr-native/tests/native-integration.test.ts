import test from 'node:test';
import assert from 'node:assert/strict';
import { project, unproject, validCoordinate, zoomForDistance } from '@packages/app-core/maps/geometry';
import { layoutMarkers, localMapEvents, mapSites, selectMapGroup } from '@packages/app-core/maps/discoveryMarkers';
import { normalizeEvent } from '../src/data/events';
import { googleLoginUrl, readGoogleToken, GOOGLE_RETURN } from '../src/auth/google';
import { nativePath } from '../src/navigation/links';
import { parseEventSocial } from '../src/data/api';

test('map excludes missing coordinates and gives each eligible event at zero coordinates its own pin', () => {
  const row = (id: number, latitude: unknown, longitude: unknown) => normalizeEvent({ id: `00000000-0000-0000-0000-${String(id).padStart(12, '0')}`, latitude, longitude })!;
  const events = [row(1, 0, 0), row(2, 0, 0), row(3, null, 0), row(4, 91, 0), row(5, 44.4, 26.1)];
  const before = JSON.stringify(events), {markers:clusters} = layoutMarkers(mapSites(events), site => project(site,20), 20, new Map(), ()=>false);
  const pair=clusters.filter(marker=>marker.events[0]!.latitude===0 && marker.events[0]!.longitude===0);
  assert.equal(pair.length,2);
  assert.ok(pair.every(marker=>marker.events.length===1 && marker.longitude !== 0));
  assert.equal(clusters.length,3);
  assert.equal(JSON.stringify(events), before);
  assert.equal(validCoordinate({ latitude: 0, longitude: 0 }), true); assert.equal(validCoordinate({ latitude: NaN, longitude: 0 }), false);
  for (const latitude of [-90, 0, 90]) assert.ok(Number.isFinite(project({ latitude, longitude: 0 }, 20).y));
  assert.ok(zoomForDistance(1) > zoomForDistance(50));
});

test('OAuth token callbacks require the exact destination and initiating nonce', () => {
  const nonce = 'a'.repeat(36), good = GOOGLE_RETURN + '#token=validated-later-by-server&clientNonce=' + nonce;
  assert.equal(readGoogleToken(good, nonce), 'validated-later-by-server');
  for (const url of [good.replace('auth/', 'attacker/'), good.replace('callback', 'callback/evil'), good.replace('spottr-native:', 'https:'), good.replace(nonce, 'b'.repeat(36)), GOOGLE_RETURN + '#token=one']) assert.throws(() => readGoogleToken(url, nonce));
  assert.throws(() => readGoogleToken(good, ''));
  const preview = 'http://localhost:8081/auth/google/callback';
  assert.equal(readGoogleToken(preview + '#token=token&clientNonce=' + nonce, nonce, preview), 'token');
  assert.throws(() => readGoogleToken('https://evil.test/#token=token&clientNonce=' + nonce, nonce, 'https://evil.test/'));
});

test('Google login keeps company values encoded and never accepts an arbitrary preview origin', () => {
  const url = new URL(googleLoginUrl('https://api.example.test/api/v1', 'a'.repeat(36), 'organizer', 'A&B SRL', ' RO123 ', 'https://evil.test'));
  assert.equal(url.searchParams.get('companyName'), 'A&B SRL'); assert.equal(url.searchParams.get('cui'), 'RO123');
  assert.equal(url.searchParams.get('client'), 'native'); assert.equal(url.searchParams.has('previewOrigin'), false);
});

test('original email, dashboard and event links preserve typed parameters', () => {
  assert.equal(nativePath('/reset-password?token=a%2Bb'), 'login?token=a%2Bb&mode=reset');
  assert.equal(nativePath('/dashboard/ticket-validation'), 'ticket-validation');
  assert.equal(nativePath('/dashboard/events/new'), 'dashboard/new');
  assert.equal(nativePath('/dashboard/events/abc'), 'dashboard/event?eventId=abc');
  assert.equal(nativePath('/dashboard/events/abc/edit'), 'dashboard/edit?eventId=abc');
  assert.equal(nativePath('/dashboard/events/edit?eventId=abc'), 'dashboard/edit?eventId=abc');
  assert.equal(nativePath('/events/abc/group'), 'events/abc/group');
  assert.equal(nativePath('/scan?token=a_b'), 'scan?token=a_b');
  assert.equal(nativePath('/scan#token=' + 'a'.repeat(64)), 'scan?token=' + 'a'.repeat(64));
  assert.equal(nativePath('/organizers/agreement'), 'dashboard/agreement');
  assert.equal(nativePath('/organizers/stripe-connect'), 'dashboard/stripe-info');
  assert.equal(nativePath('/dashboard/events/mobile?dashboardEventId=abc'), 'dashboard/event?dashboardEventId=abc&eventId=abc');
  assert.equal(nativePath('/organizer/return?flow=connect&status=refresh'), 'dashboard/overview?organizerReturn=connect&returnStatus=refresh');
  assert.equal(nativePath('/organizer/return?flow=promotion&status=complete&campaignId=invalid'), 'dashboard');
});

test('native normalization preserves real place IDs and all colocated choices at maximum zoom', () => {
  const events = Array.from({ length: 25 }, (_, i) => normalizeEvent({
    id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
    latitude: 44.43, longitude: 26.1, googlePlaceId: i % 2 ? 'place-A' : 'place-B',
  })!);
  const before = JSON.stringify(events);
  const sites = mapSites(events);
  assert.equal(sites.length, 25);
  assert.equal(sites[0]!.localEvents.length, 25);
  assert.deepEqual(new Set(sites.map(site => site.events[0]!.googlePlaceId)), new Set(['place-A', 'place-B']));
  const [group] = layoutMarkers(sites, () => ({x:60,y:70}),20,new Map(),()=>false).markers;
  assert.equal(group!.events.length,25);
  assert.equal(group!.expansion, null);
  const selected = selectMapGroup(events, group!.events.map(e => e.id), 'city',Date.now())!;
  assert.equal(localMapEvents(events, selected, 'city').length, 25);
  assert.equal(JSON.stringify(events), before);
  const roundTrip = unproject(project({ latitude: 44.43, longitude: 26.1 }, 18), 18);
  assert.ok(Math.abs(roundTrip.latitude - 44.43) < .000001);
});

test('home card social preview tolerates null friends and excludes malformed attendee data', () => {
  assert.deepEqual(parseEventSocial({ friends: null }).friends, []);
  const result = parseEventSocial({ ticketsSoldCount: 5, manualGoingCount: 2, goingCount: 90, friends: [null, {}, { id: '00000000-0000-0000-0000-000000000001', username: 'Test', status: 'has_ticket' }] });
  assert.equal(result.goingCount, 7); assert.equal(result.friends.length, 1); assert.equal(result.friends[0]?.status, 'has_ticket');
});

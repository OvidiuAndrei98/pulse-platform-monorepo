import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedVenueBanner, mapVenueLogos } from '../src/map/venueLogo';
import { defaultDesign, type VenueEvent } from '@packages/app-core/maps/venues';

const api = 'https://media.example.invalid/api/v1';
const owner = '11aabbcc-1234-5678-9876-fedcba123456';
const source = api + '/media/events/' + owner + '/1234567890abcdef1234567890abcdef.webp';
const center = { latitude: 44.4, longitude: 26.3 };
const now = Date.parse('2029-01-01T22:00:00Z');
const model = { ...defaultDesign(), confirmed: true, appearance: { logoEventId: 'event' } };
const active: VenueEvent = {
  ...center,
  venueId: 'A',
  id: 'event',
  bannerUrl: source,
  status: 'published',
  startTime: '2029-01-01T21:00:00Z',
  endTime: '2029-01-01T23:00:00Z',
};
const neighbor = { ...active, id: 'other', venueDesign: model, bannerUrl: undefined };

test('only media from the configured API can enter native image conversion', () => {
  assert.equal(allowedVenueBanner(source, api), true);
  for (const invalid of [
    source.replace('https', 'http'),
    source.replace('media.example', 'external.example'),
    source.replace('//', '//name@'),
    source.replace('/events/', '/avatars/'),
    source.replace('webp', 'svg'),
    source + '?extra=1',
    source + '#private',
    'data:image/png;base64,abc',
    'file:///tmp/x.png',
    undefined,
  ])
    assert.equal(allowedVenueBanner(invalid, api), false);
});

test('native map resolves an eligible sibling edition and drops stale or external logos', () => {
  const selected = (event: VenueEvent, zoom = 18) => [
    ...mapVenueLogos([neighbor, event], center, zoom, now, null),
  ];
  assert.deepEqual(selected(active), [['event', source]]);
  assert.deepEqual(selected(active, 14), []);
  for (const row of [
    { ...active, venueId: 'B' },
    { ...active, locationDisputed: true },
    { ...active, status: 'cancelled' },
    { ...active, endTime: '2029-01-01T22:00:00Z' },
    { ...active, association: { status: 'pending' } },
  ])
    assert.deepEqual(selected(row), []);
});

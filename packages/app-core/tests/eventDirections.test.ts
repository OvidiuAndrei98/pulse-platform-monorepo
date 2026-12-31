import test from 'node:test';
import assert from 'node:assert/strict';
import design from '../../../api/internal/venues/testdata/venue_v2.json';
import { eventDirections } from '../src/events/directions';

const now = Date.parse('2027-01-01T10:00:00Z');
const event = {
  venueId: 'v',
  latitude: design.anchor.latitude,
  longitude: design.anchor.longitude,
  venueDesign: design,
  endTime: '2027-01-01T12:00:00Z',
  status: 'published',
};
const destination = (e: Parameters<typeof eventDirections>[0]) =>
  new URL(eventDirections(e, now)!).searchParams.get('destination');
const pin = event.latitude + ',' + event.longitude;

test('uses the confirmed entrance while preserving the original coordinates', () => {
  assert.equal(destination(event), design.entrance.latitude + ',' + design.entrance.longitude);
  assert.notEqual(destination(event), pin);
  assert.equal(destination({ ...event, venueId: undefined }), pin);
  assert.equal(destination({ ...event, venueDesign: undefined }), pin);
  assert.equal(destination({ ...event, association: { status: 'pending' } }), pin);
  assert.equal(destination({ ...event, status: 'cancelled' }), pin);
  assert.equal(destination({ ...event, endTime: new Date(now).toISOString() }), pin);
});

test('ignores stale anchors, malformed entrances and unpublished models', () => {
  for (const venueDesign of [
    { ...design, confirmed: false },
    { ...design, entrance: { ...design.entrance, latitude: 0 } },
    { ...design, anchor: { ...design.anchor, latitude: 30 } },
    { ...design, host: { polygons: [null] } },
  ])
    assert.equal(destination({ ...event, venueDesign }), pin);
});

test('never links to a disputed location or invents missing coordinates', () => {
  assert.equal(eventDirections({ ...event, locationDisputed: true }, now), undefined);
  assert.equal(eventDirections({ ...event, association: { status: 'disputed' } }, now), undefined);
  assert.equal(eventDirections({ latitude: 45 }), undefined);
  assert.equal(eventDirections({ latitude: NaN, longitude: 25 }), undefined);
  assert.equal(destination({ latitude: 0, longitude: 0 }), '0,0');
});

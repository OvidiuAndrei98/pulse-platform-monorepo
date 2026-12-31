import { ApiClient } from '@packages/api-client/client';
import { createVenueApi, placeSession } from '@packages/app-core/events/places';
import type { Places, Transport } from '@packages/app-core/venues/domain';

export const directory: Transport['directory'] = (q, cursor, signal, bounds) =>
  ApiClient.instance.get('/venues', { params: { query: { q, cursor, ...bounds } }, signal, cache: 'no-store' });

export const places: Places = {
  nonce: placeSession,
  api: createVenueApi({
    autocomplete: (query, signal) => ApiClient.instance.get('/dashboard/places/autocomplete', {
      params: { query }, signal, cache: 'no-store',
    }),
    details: (query, signal) => ApiClient.instance.get('/dashboard/places/details', {
      params: { query }, signal, cache: 'no-store',
    }),
  }),
};

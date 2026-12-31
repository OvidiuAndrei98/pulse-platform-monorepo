import { getRandomValues } from 'expo-crypto';
import { placeSession } from '@packages/app-core/events/places';
import type { Places, Transport } from '@packages/app-core/venues/domain';
import { accountApi } from '../auth/AuthProvider';
import { createPlacesApi } from '../dashboard/places';

export const directory: Transport['directory'] = (q, cursor, signal, bounds) => {
  const params = new URLSearchParams({ q, cursor: cursor ?? '' });
  for (const [k,v] of Object.entries(bounds ?? {})) params.set(k, String(v));
  return accountApi('/venues?' + params, { signal });
};

export const places: Places = {
  nonce: () => placeSession(getRandomValues(new Uint8Array(16))),
  api: createPlacesApi(accountApi),
};

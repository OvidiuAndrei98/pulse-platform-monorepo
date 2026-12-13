import { createVenueApi } from "@packages/app-core/events/places";
import type { createHttp } from "../data/http";

export function createPlacesApi(request: ReturnType<typeof createHttp>) {
  return createVenueApi({
    autocomplete: (query, signal) => request(`/dashboard/places/autocomplete?${new URLSearchParams(query)}`, { signal }),
    details: (query, signal) => request(`/dashboard/places/details?${new URLSearchParams(query)}`, { signal }),
  });
}

import type { ReadableSchema } from "@packages/api-client/schema-types";

export type PlacePrediction = ReadableSchema<"VenuePrediction">;
export type Venue = ReadableSchema<"VenueDetails">;
export type PlaceSearchState = {
  query: string;
  predictions: PlacePrediction[];
  loading: boolean;
  selecting: boolean;
  error: boolean;
  searched: boolean;
};

export const initialPlaceState: PlaceSearchState = {
  query: "", predictions: [], loading: false, selecting: false, error: false, searched: false,
};

export function venueMessage(state: PlaceSearchState) {
  if (state.error) return state.predictions.length ? "studioFlow.editor.venueDetailsError" : "studioFlow.editor.venueError";
  if (state.loading || state.selecting) return "common.loading";
  if (!state.searched) return "studioFlow.editor.venueHint";
  return state.predictions.length ? null : "studioFlow.editor.venueEmpty";
}

export function venueAddress({ name, description }: PlacePrediction) {
  if (description === name) return "";
  return description.startsWith(name + ",") ? description.slice(name.length + 1).trim() : description;
}

// A fresh, URL-safe token per autocomplete session. getRandomValues also works on LAN previews.
export function placeSession(bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(16))) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

const validId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,255}$/.test(value);
const row = (value: unknown): Record<string, unknown> => value && typeof value === "object" ? value as Record<string, unknown> : {};
export function parsePredictions(value: unknown): PlacePrediction[] {
  if (!Array.isArray(value)) throw new Error("INVALID_VENUE_RESPONSE");
  return value.slice(0, 5).map(value => {
    const p = row(value);
    if (!validId(p.placeId) || typeof p.name !== "string" || !p.name.trim() || typeof p.description !== "string") throw new Error("INVALID_VENUE_RESPONSE");
    return { placeId: p.placeId, name: p.name, description: p.description };
  });
}
export function parseVenue(value: unknown, placeId: string): Venue {
  const p = row(value);
  if (!validId(p.placeId) || p.placeId !== placeId || typeof p.name !== "string" || !p.name.trim() ||
    typeof p.lat !== "number" || !Number.isFinite(p.lat) || Math.abs(p.lat) > 90 ||
    typeof p.lng !== "number" || !Number.isFinite(p.lng) || Math.abs(p.lng) > 180) throw new Error("INVALID_VENUE_RESPONSE");
  return { placeId: p.placeId, name: p.name, lat: p.lat, lng: p.lng };
}

type Session = { session: string; language: "ro" | "en" };
type PlaceTransport = {
  autocomplete(query: Session & { q: string }, signal: AbortSignal): Promise<unknown>;
  details(query: Session & { placeId: string }, signal: AbortSignal): Promise<unknown>;
};

export function createVenueApi(transport: PlaceTransport) {
  function params(session: string, language: string): Session {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(session)) throw new Error("Invalid Places session");
    return { session, language: language === "ro" ? "ro" : "en" };
  }
  return {
    async search(query: string, session: string, language: string, signal: AbortSignal) {
      const trimmed = query.trim();
      if (Array.from(trimmed).length < 2) return [];
      if (Array.from(trimmed).length > 120 || /[\r\n\u0000]/.test(trimmed)) throw new Error("Invalid Places query");
      return parsePredictions(await transport.autocomplete({ ...params(session, language), q: trimmed }, signal));
    },
    async details(placeId: string, session: string, language: string, signal: AbortSignal) {
      if (!validId(placeId)) throw new Error("Invalid place ID");
      return parseVenue(await transport.details({ ...params(session, language), placeId }, signal), placeId);
    },
  };
}

/** One debounced autocomplete session; outdated suggestions/details never update a newer edit. */
export function createPlaceSearch({ api, nonce, language, onState, onSelect, delay = 300 }: {
  api: ReturnType<typeof createVenueApi>;
  nonce: () => string;
  language: string;
  onState: (state: PlaceSearchState) => void;
  onSelect: (venue: Venue) => void;
  delay?: number;
}) {
  let state = initialPlaceState;
  let generation = 0, session = "", controller: AbortController | undefined, disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const update = (patch: Partial<PlaceSearchState>) => { if (!disposed) { state = { ...state, ...patch }; onState(state); } };
  const cancel = () => { generation++; clearTimeout(timer); controller?.abort(); controller = undefined; };
  async function search(query: string, version: number) {
    controller = new AbortController(); const pending = controller;
    try {
      if (!session) session = nonce();
      const predictions = await api.search(query, session, language, pending.signal);
      if (!disposed && generation === version) update({ predictions, loading: false, searched: true });
    } catch {
      if (!disposed && generation === version && !pending.signal.aborted) update({ loading: false, error: true, searched: true });
    }
  }
  function change(value: string) {
    if (disposed) return;
    cancel();
    const query = Array.from(value).slice(0, 120).join("");
    const enabled = Array.from(query.trim()).length >= 2;
    if (!enabled) session = "";
    update({ query, predictions: [], loading: enabled, selecting: false, error: false, searched: false });
    if (enabled) { const version = generation; timer = setTimeout(() => void search(query, version), delay); }
  }
  async function select(prediction: PlacePrediction) {
    if (disposed || state.selecting || !state.predictions.some(p => p.placeId === prediction.placeId)) return;
    cancel(); const version = generation;
    controller = new AbortController(); const pending = controller;
    const selectionSession = session;
    // Details completes the Google billing session even if the next edit starts before it returns.
    session = "";
    update({ selecting: true, loading: false, error: false });
    try {
      const venue = await api.details(prediction.placeId, selectionSession || nonce(), language, pending.signal);
      if (disposed || version !== generation || pending.signal.aborted) return;
      update({ query: venue.name, predictions: [], selecting: false, searched: false });
      onSelect(venue);
    } catch {
      if (!disposed && generation === version && !pending.signal.aborted) update({ selecting: false, error: true });
    }
  }
  return { change, select, retry: () => change(state.query), dispose: () => { disposed = true; cancel(); }, getState: () => state };
}

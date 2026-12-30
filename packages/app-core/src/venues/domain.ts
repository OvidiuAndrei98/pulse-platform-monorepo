import type { components } from '@packages/api-client/schema';
import type { Preview } from './preview';
type S = components['schemas'];
export type Venue = S['SpottrVenueSummary'];
export type Account = S['VenueAccount'];
export type Workspace = S['VenueWorkspace'];
export type Command = S['VenueAction'] | S['VenueReview'];
export type Input = Omit<S['VenueAction'], 'idempotencyKey' | 'action'> & {
  action: Command['action'];
  internalReason?: string;
};
export type Response = S['VenueResult'];
export type Profile = S['VenueProfile'];
export type Claim = S['VenueClaimSelf'];
export type Review = S['VenueReviewDetail'];
export type Public = S['SpottrVenuePublic'];
export type Selection = S['LocationSelection'];
export type Directory = {
  items: Venue[];
  nextCursor?: string;
  selection: boolean;
  management: boolean;
  render: boolean;
};
export type Transport = {
  directory: (q: string, cursor?: string) => Promise<Directory>;
  public: (id: string) => Promise<Public>;
  mine: () => Promise<Account>;
  space: (id: string, cursor?: string) => Promise<Workspace>;
  queue: (status: string, city: string, cursor?: string) => Promise<{ items: Review[]; nextCursor?: string }>;
  change: (input: Command, admin: boolean) => Promise<Response>;
  uuid: () => string;
  leave: () => void;
  event: (id: string) => void;
  organize: (venue: Venue) => void;
  remember: (id: string) => void;
};
export type Control =
  | { kind: 'heading' | 'hint' | 'status' | 'warning'; text: string }
  | {
      kind: 'row' | 'action' | 'danger' | 'plain';
      text: string;
      note?: string;
      press: () => void;
      picture?: string;
      active?: boolean;
    }
  | { kind: 'field'; text: string; value: string; change: (v: string) => void }
  | { kind: 'chips'; compact?: boolean; items: { label: string; active: boolean; press: () => void }[] }
  | {
      kind: 'range';
      text: string;
      value: number;
      min: number;
      max: number;
      step: number;
      change: (n: number) => void;
    }
  | {
      kind: 'pin';
      ro: boolean;
      center: { latitude: number; longitude: number };
      zoom: number;
      select: (lat: number, lng: number) => void;
    }
  | { kind: 'preview'; preview: Preview };
export const profileFields = {
  name: ['Nume', 'Name'],
  category: ['Categorie', 'Category'],
  city: ['Oraș', 'City'],
  address: ['Adresă', 'Street address'],
  floor: ['Etaj sau zonă', 'Floor or area'],
  latitude: ['Latitudine', 'Latitude'],
  longitude: ['Longitudine', 'Longitude'],
  description: ['Descriere', 'Description'],
  directions: ['Acces public', 'How to get in'],
};
export function readProfile(v: Record<string, string>): Profile | undefined {
  const lat = Number(v.latitude?.replace(',', '.')),
    lng = Number(v.longitude?.replace(',', '.'));
  if (
    !v.name?.trim() ||
    !v.address?.trim() ||
    !v.city?.trim() ||
    !v.latitude?.trim() ||
    !v.longitude?.trim() ||
    !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)
  )
    return;
  return {
    name: v.name.trim(),
    city: v.city.trim(),
    address: v.address.trim(),
    category: v.category || 'Club',
    floor: v.floor || '',
    description: v.description || '',
    directions: v.directions || '',
    latitude: lat,
    longitude: lng,
    ...(v.coverEventId && { coverEventId: v.coverEventId }),
  };
}
export type LocationPatch = {
  locationName: string;
  locationAddress: string;
  locationSelection: Selection;
  googlePlaceId: string;
  city: string;
  latitude: number;
  longitude: number;
};
export function venuePatch(v: Venue | Profile): LocationPatch {
  const { name, address, city, latitude, longitude } = v;
  const locationSelection: Selection =
    'id' in v
      ? { kind: 'venue', venueId: v.id, expectedLocationRevision: v.locationRevision }
      : { kind: 'manual', name, address, city, latitude, longitude };
  return {
    locationName: name,
    city,
    latitude,
    longitude,
    googlePlaceId: '',
    locationSelection,
    locationAddress: address,
  };
}
export function message(e: unknown, ro: boolean) {
  const code = e instanceof Error ? e.message : String(e);
  const known = [
    ['VENUE_REAUTH', 'Autentifică-te din nou pentru a continua.', 'Sign in again to continue.'],
    [
      'DESIGN_VERSION_CONFLICT',
      'Planul a fost modificat. Reîncarcă înainte de a continua.',
      'The design changed. Reload before continuing.',
    ],
    ['VENUE_DUPLICATE_REVIEW', 'Verifică locația deja înregistrată.', 'Review the matching venue first.'],
    ['INVITATION_EXPIRED', 'Invitația a expirat sau a fost retrasă.', 'Invitation expired or withdrawn.'],
    ['VENUE_FORBIDDEN', 'Nu mai ai acces la această operațiune.', 'You cannot perform this action.'],
    [
      'VENUE_CHANGED',
      'Datele s-au schimbat. Verifică ultima versiune.',
      'The record changed. Check the latest version.',
    ],
    ['INVALID', 'Verifică datele și încearcă din nou.', 'Check your details and try again.'],
    ['429', 'Prea multe cereri. Încearcă mai târziu.', 'Too many requests. Try again later.'],
  ];
  return (
    known.find(([k]) => code.includes(k!))?.[ro ? 1 : 2] ??
    (ro
      ? 'Nu am putut confirma rezultatul. Verifică starea înainte de a reîncerca.'
      : 'Could not confirm the result. Check the status before retrying.')
  );
}

export function pinControl(form: Record<string, string>, ro: boolean, refresh: () => void): Control {
  const lat = Number(form.latitude?.replace(',', '.')),
    lng = Number(form.longitude?.replace(',', '.'));
  const known =
    form.latitude?.trim() && form.longitude?.trim() && Math.abs(lat) <= 85 && Math.abs(lng) <= 180;
  return {
    kind: 'pin',
    ro,
    center: known ? { latitude: lat, longitude: lng } : { latitude: 45.94, longitude: 24.96 },
    zoom: known ? 17 : 5,
    select: (lat, lng) => {
      form.latitude = lat.toFixed(6);
      form.longitude = lng.toFixed(6);
      refresh();
    },
  };
}

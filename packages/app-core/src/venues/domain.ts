import type { components } from '@packages/api-client/schema';
import type { Preview } from './preview';
type S = components['schemas'];
export type Venue = S['SpottrVenueSummary'];
export type Account = S['VenueAccount'];
export type Workspace = S['VenueWorkspace'];

export function activeMemberships(account: Account | undefined, userId: string) {
  if (!userId || account?.userId !== userId) return [];
  return (account.memberships ?? []).filter(({ venue }) => venue.status === 'active');
}

export function ownedVenues(account: Account | undefined, userId: string) {
  if (account?.selection === false) return [];
  return activeMemberships(account, userId)
    .filter(({ role }) => role === 'owner')
    .map(({ venue }) => venue)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function clubEntry(account: Account | undefined, userId: string, ro: boolean, organizer: boolean) {
  const valid = userId && account?.userId === userId ? account : undefined;
  if (valid?.hasInvitations || valid?.invitations?.length) return ro ? 'Invitații la cluburi' : 'Club invitations';
  if (valid?.hasApplications || valid?.claims?.some(claim => claim.status === 'pending' || claim.status === 'needs_info'))
    return ro ? 'Cereri de înregistrare' : 'Club applications';
  if (valid?.memberships?.length) return organizer
    ? (ro ? 'Cluburile mele' : 'My clubs')
    : (ro ? 'Acces la cluburi' : 'Club access');
  if (organizer && !valid) return ro ? 'Cluburi' : 'Clubs';
  if (organizer && valid?.management !== false) return ro ? 'Înregistrează un club' : 'Register a club';
}

export function clubTools(role: string, ro: boolean) {
  const links: { key: 'requests' | 'profile' | 'team' | 'design'; title: string }[] = [];
  if (!['owner', 'manager', 'designer'].includes(role)) return links;
  if (role !== 'designer') {
    links.push({ key: 'requests', title: ro ? 'Ediții și cereri' : 'Editions & requests' });
    links.push({ key: 'profile', title: ro ? 'Profilul clubului' : 'Club profile' });
  }
  links.push({ key: 'design', title: ro ? 'Editor 3D' : '3D studio' });
  if (role === 'owner') links.push({ key: 'team', title: ro ? 'Echipă și parteneri' : 'Team & partners' });
  return links;
}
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
  reviews: () => void;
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
// Only for new editions. Existing editions keep their original location and revision.
export function withStudioVenue<T extends { locationSelection?: Selection; googlePlaceId?: string }>(
  draft: T,
  venues: readonly Venue[],
  preferred?: string | null,
  restoring = false,
): T {
  if (!venues.length) return draft;
  const selection = draft.locationSelection;
  const previous = selection?.kind === 'venue' ? selection.venueId : undefined;
  const saved = venues.find(v => v.id === previous);
  if (restoring && !saved && (selection || draft.googlePlaceId)) return draft;
  const venue = (restoring ? saved : venues.find(v => v.id === preferred) ?? saved)
    ?? (venues.length === 1 ? venues[0] : undefined);
  if (venue) return { ...draft, ...venuePatch(venue) };
  // No default for multiple clubs, including a template from an unrelated location.
  return {
    ...draft, locationName: '', locationAddress: undefined, locationSelection: undefined,
    googlePlaceId: '', city: '', latitude: 0, longitude: 0,
  };
}

export function studioVenueOptions(venues: readonly Venue[], selection?: Selection, googlePlaceId?: string) {
  const selected = selection?.kind === 'venue' ? venues.find(v => v.id === selection.venueId) : undefined;
  // A local draft may predate club ownership. Keep its explicit location editable.
  const visible = selected || (!selection && !googlePlaceId) ? venues : [];
  return {
    selected,
    options: visible.map(v => ({ value: v.id, label: [v.name, v.city, v.address].join(' · ') })),
  };
}

export function message(e: unknown, ro: boolean) {
  const code = e instanceof Error ? e.message : String(e);
  const known = [
    ['preview proxy', 'Repornește serverul local Expo pentru a încărca rutele de cluburi.', 'Restart the local Expo server to load club routes.'],
    ['VENUE_ORGANIZER_REQUIRED', 'Înregistrează clubul din contul de organizator în Studio.', 'Register your club in Studio with an organizer account.'],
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

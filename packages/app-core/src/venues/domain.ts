import type { components } from '@packages/api-client/schema';
import type { createVenueApi } from '../events/places';
import type { Coordinate } from '../maps/geometry';
import type { EditorMapProps } from './editorMap';
import type { Design } from '../maps/venues';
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
  if (valid?.hasDisputes) return ro ? 'Contestații la cluburi' : 'Club disputes';
  if (valid?.hasPendingActions) return ro ? 'Cereri la cluburi' : 'Club requests';
  if (valid?.memberships?.length) return organizer
    ? (ro ? 'Cluburile mele' : 'My clubs')
    : (ro ? 'Acces la cluburi' : 'Club access');
  if (valid?.hasPartnerships || valid?.partnerships?.length) return ro ? 'Cluburi partenere' : 'Partner clubs';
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
export type Bounds = { west: number; east: number; north: number; south: number };
export type Places = { api: ReturnType<typeof createVenueApi>; nonce: () => string };
export type Transport = {
  drafts?: {
    read:(key:string)=>Promise<string|null>;
    write:(key:string,value:string|null)=>Promise<void>;
  };
  invalidate?:()=>void;
  directory: (q: string, cursor?: string, signal?: AbortSignal, bounds?: Bounds) => Promise<Directory>;
  places?: Places;
  contact?: string;
  public: (id: string) => Promise<Public>;
  mine: () => Promise<Account>;
  space: (id: string, cursor?: string, programCursor?: string) => Promise<Workspace>;
  reloadSession?: () => Promise<unknown>;
  reviews: () => void;
  change: (input: Command, admin: boolean) => Promise<Response>;
  uuid: () => string;
  leave: () => void;
  event: (id: string) => void;
  organize: (venue: Venue) => void;
  remember: (id: string) => void;
};
export type Control = { testID?: string } & (
  | { kind: 'heading' | 'hint' | 'status' | 'warning'; text: string }
  | {
      kind: 'row' | 'action' | 'danger' | 'plain';
      text: string;
      note?: string;
      press: () => void;
      picture?: string;
      active?: boolean;
      toggle?:boolean;
    }
  | { kind: 'field'; text: string; placeholder?: string; value: string; change: (v: string) => void }
  | { kind: 'chips'; variant?: 'steps' | 'styles'; compact?: boolean; items: { label: string; active: boolean; press: () => void }[] }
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
      center: Coordinate;
      zoom: number;
      select?: (point: Coordinate, zoom: number) => void;
    }
  | { kind: 'preview'; preview: EditorMapProps & {design?:Design;commit?:(design:Design)=>void} });
export const profileFields = {
  name: ['Nume', 'Name'],
  category: ['Categorie', 'Category'],
  city: ['Oraș', 'City'],
  address: ['Adresă', 'Street address'],
  floor: ['Etaj sau zonă', 'Floor or area'],
  description: ['Descriere', 'Description'],
  directions: ['Acces public', 'How to get in'],
};
export function readProfile(v: Record<string, string>, point?: Coordinate): Profile | undefined {
  if (
    !v.name?.trim() ||
    !v.address?.trim() ||
    !v.city?.trim() ||
    !point || !(Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180)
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
    latitude: point.latitude,
    longitude: point.longitude,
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
export function withStudioVenue<T extends { locationSelection?: Selection; googlePlaceId?: string; locationName?: string }>(
  draft: T,
  venues: readonly Venue[],
  preferred?: string | null,
  restoring = false,
): T {
  if (restoring || draft.locationSelection || draft.googlePlaceId || draft.locationName) return draft;
  const venue = venues.find(v => v.id === preferred) ?? (venues.length === 1 ? venues[0] : undefined);
  return venue ? { ...draft, ...venuePatch(venue) } : draft;
}

export function studioVenueOptions(venues: readonly Venue[], selection?: Selection, _googlePlaceId?: string) {
  const selected = selection?.kind === 'venue' ? venues.find(v => v.id === selection.venueId) : undefined;
  return {
    selected,
    changed: !!selected && selection?.kind === 'venue' && selected.locationRevision !== selection.expectedLocationRevision,
    options: venues.map(v => ({ value: v.id, label: [v.name, v.city, v.address].join(' · ') })),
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

export function pinControl(center: Coordinate, ro: boolean): Control {
  return { kind: 'pin', ro, center, zoom: 17 };
}

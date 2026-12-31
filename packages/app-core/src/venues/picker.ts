import { resolveHomePosition } from '../events/homeCity';
import { createPlaceSearch, initialPlaceState, venueAddress, type Venue as Place } from '../events/places';
import { validCoordinate, type Coordinate } from '../maps/geometry';
import {
  readProfile, venuePatch,
  type Control, type Directory, type LocationPatch, type Places, type Transport, type Venue,
} from './domain';

export type LocationValue = Partial<LocationPatch>;
type Options = {
  places?: Places;
  ro?: boolean;
  current?: LocationValue;
  owned?: readonly Venue[];
  mode?: 'event' | 'register' | 'profile';
  management?: boolean;
  selection?: boolean;
  openClub?: (venue: Venue) => void;
  clubAction?: (venue: Venue) => string;
};

export function locationLabel(ro: boolean) {
  return ro ? 'Unde are loc?' : 'Where is it happening?';
}
export function locationPlaceholder(ro: boolean) {
  return ro ? 'Caută un club sau o adresă' : 'Search for a club or address';
}

function cityAt(point: Coordinate) {
  const resolved = resolveHomePosition(point.latitude, point.longitude, 0);
  return resolved.status === 'confirmed' ? resolved.city : '';
}
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const hasStreet = (s: string) => /^(str(ada)?\.?|bulevardul|bd\.?|calea|aleea|șoseaua|soseaua|piața|piata|intrarea)\s|\d+\b/i.test(s);
const distance = (a: Coordinate, b: Coordinate) => 111320 * Math.hypot(
  a.latitude - b.latitude, (a.longitude - b.longitude) * Math.cos(a.latitude * Math.PI / 180),
);
const overview = { latitude: 45.94, longitude: 24.96 };
const usable = (point: Coordinate) => validCoordinate(point) &&
  (point.latitude !== 0 || point.longitude !== 0);
type Draft = {
  form: Record<string, string>;
  point?: Coordinate;
  placeId?: string;
  original?: LocationValue;
  suggested?: string[];
  adjusting: boolean;
  center: Coordinate;
  zoom: number;
  cityEdited?: boolean;
  error?: string;
};

// A pending camera, an explicitly placed point and the saved value are separate.
// Only the final choose callback is allowed to change the event or club form.
export class VenuePicker {
  private result?: Directory;
  private search = '';
  private sequence = 0;
  private request?: AbortController;
  private failed = false;
  private loading = false;
  private limit = 5;
  private draft?: Draft;
  private places?: ReturnType<typeof createPlaceSearch>;
  private nearby: Venue[] = [];
  private confirmedSelection?: boolean;
  private confirmedManagement?: boolean;
  constructor(
    private load: Transport['directory'],
    private refresh: () => void,
    private timer: (f: () => void, ms: number) => void,
    private options: Options = {},
  ) {}
  get onMap() { return !!this.draft; }
  get queryText() { return this.search; }
  start(query = '') {
    this.places?.dispose();
    if (this.options.places) {
      this.places = createPlaceSearch({
        ...this.options.places, language: this.options.ro ? 'ro' : 'en',
        onState: this.refresh, onSelect: place => this.openMap(place),
      });
    }
    this.query(query);
  }
  dispose() {
    this.sequence++;
    this.request?.abort();
    this.places?.dispose();
  }
  cancel = () => {
    this.draft = undefined;
    this.nearby = [];
    this.start(this.search);
  };
  private query(q: string, cursor?: string) {
    const n = ++this.sequence;
    this.request?.abort();
    this.search = q;
    this.failed = false;
    this.loading = true;
    if (!cursor) {
      this.result = undefined;
      this.limit = 5;
      this.places?.change(q);
    }
    this.refresh();
    this.timer(() => {
      if (n !== this.sequence) return;
      const request = this.request = new AbortController();
      void this.load(q, cursor, request.signal).then(result => {
        if (n !== this.sequence) return;
        if (!Array.isArray(result.items)) throw Error('INVALID_DIRECTORY');
        this.confirmedSelection = result.selection;
        this.confirmedManagement = result.management;
        this.result = cursor && this.result ? { ...result, items: [...this.result.items, ...result.items] } : result;
      }).catch(() => {
        if (n === this.sequence) this.failed = true;
      }).finally(() => {
        if (n !== this.sequence) return;
        this.loading = false;
        this.refresh();
      });
    }, q ? 240 : 0);
  }
  private get allowClubs() {
    return this.options.mode === 'register'
      ? this.confirmedManagement !== false && this.options.management !== false
      : this.options.mode !== 'profile' && this.confirmedSelection !== false && this.options.selection !== false;
  }
  private matches(point: Coordinate) {
    if (!this.allowClubs) return;
    this.request?.abort();
    const n = ++this.sequence;
    const match = (items: Venue[]) => items.filter(v => distance(v, point) <= 35);
    this.nearby = match(this.result?.items ?? []);
    const { latitude, longitude } = point;
    const y = 35 / 111320, x = y / Math.max(.001, Math.cos(latitude * Math.PI / 180));
    this.timer(() => {
      if (n !== this.sequence) return;
      const request = this.request = new AbortController();
      void this.load('', undefined, request.signal, {
        west: Math.max(-180, longitude - x), east: Math.min(180, longitude + x),
        south: Math.max(-90, latitude - y), north: Math.min(90, latitude + y),
      }).then(result => {
        if (n !== this.sequence) return;
        this.nearby = match(result.items);
        this.refresh();
      }).catch(() => { /* An optional match must never prevent manual placement. */ });
    }, 250);
  }
  private openMap(place?: Place, adjust = false) {
    const current = adjust ? this.options.current : undefined;
    const position = place ? { latitude: place.lat, longitude: place.lng }
      : usable(current as Coordinate) ? { latitude: current!.latitude!, longitude: current!.longitude! } : undefined;
    const point = position && usable(position) ? position : undefined;
    this.dispose();
    // Only the user's own query, Spottr boundaries and organizer edits provide
    // public text. Provider predictions stay in the attributed list, off the map.
    const term = this.search.trim();
    const street = hasStreet(term);
    this.draft = {
      point, original: current,
      placeId: place?.placeId || current?.googlePlaceId, adjusting: !point || !place,
      center: point ?? overview, zoom: point ? 17 : 5,
      form: {
        name: current?.locationName || (this.options.mode === 'profile' ? this.options.current?.locationName : undefined)
          || (street && this.options.mode === 'register' ? '' : term),
        city: current?.city || (point ? cityAt(point) : ''),
        address: current?.locationAddress || (street ? term : ''),
      },
    };
    if (this.options.mode === 'register') {
      this.draft.suggested = ['name', 'address', 'city'].filter(key =>
        (this.draft!.form[key]?.trim().length ?? 0) >= (key === 'address' ? 3 : 2));
    }
    if (point) this.matches(point);
    this.refresh();
  }
  private moved(draft: Draft, center: Coordinate, zoom: number) {
    if (this.draft !== draft || !draft.adjusting || !usable(center) || !Number.isFinite(zoom)) return;
    const changed = distance(draft.center, center) >= .01;
    if (!changed && Math.abs(zoom - draft.zoom) < .001) return;
    if (changed) {
      draft.center = center;
      draft.placeId = undefined;
      draft.original = undefined;
      if (!draft.cityEdited && zoom < 14) draft.form.city = '';
    }
    draft.zoom = zoom;
    draft.error = undefined;
    draft.point = zoom >= 14 && distance(overview, draft.center) >= .01 ? draft.center : undefined;
    if (draft.point) {
      if ((changed || !draft.form.city) && !draft.cityEdited) draft.form.city = cityAt(draft.point);
      this.matches(draft.point);
    } else {
      this.nearby = [];
      this.request?.abort();
      this.sequence++;
    }
    this.refresh();
  }
  controls(ro: boolean, choose: (v: LocationPatch) => void): Control[] {
    const t = (r: string, en: string) => (ro ? r : en);
    const rows: Control[] = [];
    const registering = this.options.mode === 'register';
    const current = this.options.current;
    const club = (v: Venue, suggestion = false) => {
      const action = this.options.clubAction?.(v);
      rows.push({
        kind: 'row', picture: v.photo, testID: 'venue-club-' + v.id,
        text: suggestion ? t('Te referi la ', 'Did you mean ') + v.name + '?' : v.name,
        note: [v.address, v.city, v.floor, action || (v.status === 'unclaimed' ? t('Nerevendicat', 'Unclaimed') : '')]
          .filter(Boolean).join(' · '),
        press: () => {
          // A delayed provider detail must not replace the chosen club on Back.
          if (this.places?.getState().selecting && !this.onMap) this.places.change(this.search);
          if (this.options.openClub) this.options.openClub(v);
          else choose(venuePatch(v));
        },
      });
    };
    const draft = this.draft;
    if (draft) {
      const { form, point, adjusting } = draft;
      rows.push({
        kind: 'pin', ro, center: draft.center, zoom: draft.zoom,
        select: adjusting ? (p, zoom) => this.moved(draft, p, zoom) : undefined,
      });
      if (adjusting) rows.push({
        kind: 'hint', text: draft.zoom < 14
          ? t('Apropie puțin harta pentru a fixa pinul.', 'Zoom in a little to place your pin.')
          : t('Mută harta sub pin până la locul dorit.', 'Move the map under the pin to choose the spot.'),
      });
      else rows.push({
        kind: 'plain', testID: 'venue-adjust', text: t('Ajustează pinul', 'Adjust pin'),
        press: () => { draft.adjusting = true; this.refresh(); },
      });
      const suggested = (draft.suggested ?? []).filter(key => form[key]?.trim());
      if (suggested.length) {
        rows.push({ kind: 'row', testID: 'venue-edit-text', text: suggested.map(key => form[key]).join(' · '),
          note: t('Schimbă', 'Change'), press: () => { draft.suggested = undefined; this.refresh(); } });
      }
      const field = (key: string, text: string) => !suggested.includes(key) && rows.push({
        kind: 'field', text, testID: 'venue-' + key, value: form[key] ?? '',
        change: value => {
          if (draft.suggested) draft.suggested = draft.suggested.filter(item => item !== key);
          form[key] = value;
          if (key === 'city') draft.cityEdited = !!value.trim();
          draft.error = undefined;
          this.refresh();
        },
      });
      field('name', registering || this.options.mode === 'profile'
        ? t('Numele clubului', 'Club name') : t('Numele locului sau al zonei', 'Place or area name'));
      field('address', t('Adresă sau reper public', 'Address or public landmark'));
      field('city', t('Oraș sau localitate', 'City or town'));
      for (const venue of this.nearby) club(venue, true);
      if (draft.error) rows.push({ kind: 'warning', text: draft.error });
      rows.push({
        kind: 'action', text: adjusting ? t('Confirmă locația', 'Confirm location') : t('Folosește locația', 'Use location'),
        testID: 'venue-confirm',
        press: () => {
          const profile = readProfile(form, point);
          const invalid = !point ? t('Alege un loc pe hartă.', 'Choose a place on the map.')
            : !form.name?.trim() || (registering && form.name.trim().length < 2)
              ? t('Completează numele.', 'Enter a name.')
            : !form.address || form.address.trim().length < 3
              ? t('Adaugă strada sau un reper pentru sosire.', 'Enter a street or a landmark for arrival.')
            : !form.city?.trim() ? t('Completează localitatea.', 'Enter the city or town.') : undefined;
          if (!profile || invalid) {
            draft.error = invalid ?? t('Verifică locația.', 'Check the location.');
            this.refresh();
            return;
          }
          const patch = venuePatch(profile);
          const original = draft.original;
          if (original?.locationSelection?.kind === 'venue' && original.locationName === patch.locationName &&
              original.locationAddress === patch.locationAddress && original.city === patch.city) {
            patch.locationSelection = original.locationSelection;
          } else if (draft.placeId) {
            patch.googlePlaceId = draft.placeId;
            patch.locationSelection = { kind: 'google', googlePlaceId: draft.placeId };
          }
          choose(patch);
        },
      });
      rows.push({ kind: 'plain', testID: 'venue-cancel', text: t('Anulează', 'Cancel'), press: this.cancel });
      return rows;
    }
    rows.push({
      kind: 'field', text: registering || this.options.mode === 'profile'
        ? t('Nume sau adresă', 'Name or address') : locationLabel(ro),
      placeholder: locationPlaceholder(ro), testID: 'event-venue-input',
      value: this.search, change: q => this.query(Array.from(q).slice(0, 120).join('')),
    });
    if (current?.locationName && usable(current as Coordinate))
      rows.push({ kind: 'plain', testID: 'venue-adjust', text: t('Ajustează pinul', 'Adjust pin'), press: () => this.openMap(undefined, true) });
    if (!registering || this.allowClubs)
      rows.push({
        kind: registering ? 'action' : 'plain', testID: 'venue-map',
        text: registering ? t('Adaugă clubul', 'Add club') : t('Alege pe hartă', 'Choose on map'),
        press: () => this.openMap(),
      });
    const q = normalize(this.search);
    const owned = (this.options.owned ?? []).filter(v => normalize([v.name, v.city, v.address].join(' ')).includes(q));
    const all = this.result?.items ?? [];
    const found = this.allowClubs ? [
      ...owned.map(v => all.find(fresh => fresh.id === v.id) ?? v),
      ...all.filter(v => !owned.some(o => o.id === v.id)),
    ] : [];
    if (this.failed) {
      rows.push({ kind: 'warning', text: t('Nu am putut încărca lista de cluburi.', 'Could not load clubs.') });
      rows.push({ kind: 'plain', testID: 'venue-directory-retry', text: t('Reîncearcă', 'Retry'), press: () => this.query(this.search) });
    }
    if (found.length) {
      rows.push({ kind: 'heading', text: 'Spottr' });
      for (const venue of found.slice(0, this.limit)) club(venue);
      if (found.length > this.limit || this.result?.nextCursor)
        rows.push({ kind: 'plain', text: t('Mai multe', 'Load more'), press: () => {
          this.limit += 5;
          if (this.limit > found.length && this.result?.nextCursor) this.query(this.search, this.result.nextCursor);
          else this.refresh();
        } });
    }
    const places = this.places?.getState() ?? initialPlaceState;
    if (this.loading || places.loading || places.selecting)
      rows.push({ kind: 'hint', text: t('Se caută…', 'Searching…') });
    else if (!this.failed && !places.error && q.length >= 2 && !found.length && !places.predictions.length)
      rows.push({ kind: 'hint', testID: 'event-venue-empty', text: t('Niciun rezultat. Alege pe hartă.', 'Nothing found. Choose on map.') });
    if (places.error) {
      rows.push({ kind: 'warning', text: t('Nu am putut încărca adresele.', 'Could not load addresses.') });
      rows.push({ kind: 'plain', testID: 'event-venue-retry', text: t('Reîncearcă', 'Retry'), press: () => this.places?.retry() });
    }
    if (places.predictions.length) {
      rows.push({ kind: 'heading', text: 'Google Maps' });
      for (const item of places.predictions) rows.push({
        kind: 'row', testID: 'event-venue-' + item.placeId, text: item.name, note: venueAddress(item),
        press: () => void this.places?.select(item),
      });
    }
    return rows;
  }
}

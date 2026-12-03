import { defaultHomeGenres, homeGenres, validHomeGenres } from './localHome';

export type HomeGenrePreferences = {
  genres: string[];
  largeGenreId: string | null;
  customized: boolean;
};

export type HomeGenreUpdate = HomeGenrePreferences & { customized: true };
export type HomeGenreDraft = Pick<HomeGenrePreferences, 'genres' | 'largeGenreId'>;

/** Older APIs and guest storage may only have a list. A retired ID stays
 * visible to validation until the user saves a replacement. */
export function readHomeGenres(value: unknown): HomeGenrePreferences {
  const record = Array.isArray(value) ? { genres: value } : value;
  if (!record || typeof record !== 'object' || !('genres' in record) ||
      !Array.isArray(record.genres) || !record.genres.every(id => typeof id === 'string')) {
    throw new Error('INVALID_HOME_GENRES');
  }
  const genres = record.genres.length ? record.genres : defaultHomeGenres();
  const large = 'largeGenreId' in record ? record.largeGenreId : null;
  return {
    genres,
    largeGenreId: typeof large === 'string' && genres.includes(large) && homeGenres.includes(large) ? large : null,
    customized: 'customized' in record && record.customized === true,
  };
}

export function resolveLargeGenre({ genres, largeGenreId }: HomeGenreDraft) {
  if (genres.length !== 3) return null;
  return largeGenreId ?? genres[1]!;
}

export function createHomeGenreDraft(saved: HomeGenrePreferences): HomeGenreDraft {
  return { genres: [...new Set(saved.genres.filter(id => homeGenres.includes(id)))].slice(0, 4), largeGenreId: saved.largeGenreId };
}

export function toggleHomeGenre(draft: HomeGenreDraft, initial: HomeGenrePreferences, id: string): HomeGenreDraft {
  const selected = draft.genres.includes(id);
  if (!selected && (draft.genres.length >= 4 || !homeGenres.includes(id))) return draft;
  const next = selected ? draft.genres.filter(genre => genre !== id) : [...draft.genres, id];
  const genres = [...initial.genres.filter(genre => next.includes(genre)), ...next.filter(genre => !initial.genres.includes(genre))];
  const largeGenreId = draft.largeGenreId && genres.includes(draft.largeGenreId) ? draft.largeGenreId
    : initial.largeGenreId && genres.includes(initial.largeGenreId) ? initial.largeGenreId : null;
  return { genres: [...new Set(genres)], largeGenreId };
}

export function chooseHomeLargeGenre(draft: HomeGenreDraft, initial: HomeGenrePreferences, id: string): HomeGenreDraft {
  if (draft.genres.length !== 3 || !draft.genres.includes(id)) return draft;
  const revertingToFallback = initial.largeGenreId === null && resolveLargeGenre(initial) === id && sameOrder(initial.genres, draft.genres);
  return { ...draft, largeGenreId: revertingToFallback ? null : id };
}

function sameOrder(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((genre, index) => genre === right[index]);
}

export function homeGenreUpdate(draft: HomeGenreDraft, initial: HomeGenrePreferences): HomeGenreUpdate | null {
  if (!validHomeGenres(draft.genres) || (draft.largeGenreId !== null && !draft.genres.includes(draft.largeGenreId))) return null;
  const originalChoice = initial.largeGenreId ?? resolveLargeGenre(initial);
  if (sameOrder(draft.genres, initial.genres) && (draft.largeGenreId === null || draft.largeGenreId === originalChoice)) return null;
  return { genres: draft.genres, largeGenreId: resolveLargeGenre(draft) ?? draft.largeGenreId, customized: true };
}

export function sameHomeGenres(left: HomeGenrePreferences | null | undefined, right: HomeGenrePreferences) {
  return !!left && left.customized === right.customized && left.largeGenreId === right.largeGenreId && sameOrder(left.genres, right.genres);
}

export class HomeGenreSaveUnconfirmed extends Error {}

/** Reconcile a lost write response against the account that sent it. */
export async function confirmHomeGenreSave(
  expected: HomeGenreUpdate,
  write: () => Promise<HomeGenrePreferences>,
  read: () => Promise<HomeGenrePreferences>,
): Promise<HomeGenrePreferences> {
  try {
    const stored = await write();
    if (sameHomeGenres(stored, expected)) return stored;
  } catch {
    // Transport failure may occur after the update committed.
  }
  let stored: HomeGenrePreferences;
  try {
    stored = await read();
  } catch {
    throw new HomeGenreSaveUnconfirmed();
  }
  if (!sameHomeGenres(stored, expected)) throw new Error('HOME_GENRES_NOT_SAVED');
  return stored;
}

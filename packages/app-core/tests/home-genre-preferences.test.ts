import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseHomeLargeGenre, confirmHomeGenreSave, createHomeGenreDraft, homeGenreUpdate, HomeGenreSaveUnconfirmed,
  readHomeGenres, resolveLargeGenre, toggleHomeGenre,
} from '../src/events/homeGenrePreferences';

const initial = readHomeGenres(['HOUSE', 'TECHNO', 'POP', 'TRANCE']);

test('legacy lists preserve order and do not imply personalization', () => {
  assert.deepEqual(initial, { genres: ['HOUSE', 'TECHNO', 'POP', 'TRANCE'], largeGenreId: null, customized: false });
  const legacy = readHomeGenres({ genres: ['HOUSE', 'RETIRED', 'POP'], largeGenreId: 'RETIRED', customized: true });
  assert.deepEqual(homeGenreUpdate(createHomeGenreDraft(legacy), legacy), {
    genres: ['HOUSE', 'POP'], largeGenreId: null, customized: true,
  });
});

test('a temporary fallback and restoring a deselected genre do not dirty a saved configuration', () => {
  let draft = createHomeGenreDraft(initial);
  draft = toggleHomeGenre(draft, initial, 'TECHNO');
  assert.equal(resolveLargeGenre(draft), 'POP');
  assert.equal(homeGenreUpdate(draft, initial)?.largeGenreId, 'POP');
  draft = toggleHomeGenre(draft, initial, 'TECHNO');
  assert.deepEqual(draft, createHomeGenreDraft(initial));
  assert.equal(homeGenreUpdate(draft, initial), null);
  assert.equal(toggleHomeGenre(draft, initial, 'JAZZ'), draft);
  draft = toggleHomeGenre(draft, initial, 'TECHNO');
  draft = toggleHomeGenre(draft, initial, 'JAZZ');
  assert.deepEqual(draft.genres, ['HOUSE', 'POP', 'TRANCE', 'JAZZ']);
});

test('explicit featured choices preserve order and survive changing the number of cards', () => {
  const oldThree = readHomeGenres(['HOUSE', 'TECHNO', 'POP']);
  const draft = createHomeGenreDraft(oldThree);
  assert.equal(resolveLargeGenre(draft), 'TECHNO');
  assert.equal(homeGenreUpdate({ ...draft, largeGenreId: 'TECHNO' }, oldThree), null);
  const explicit = chooseHomeLargeGenre(draft, oldThree, 'POP');
  assert.equal(chooseHomeLargeGenre(explicit, oldThree, 'TECHNO').largeGenreId, null);
  const four = toggleHomeGenre(explicit, oldThree, 'JAZZ');
  const saved = homeGenreUpdate(four, oldThree)!;
  assert.deepEqual(saved, { genres: ['HOUSE', 'TECHNO', 'POP', 'JAZZ'], largeGenreId: 'POP', customized: true });
  const three = toggleHomeGenre(createHomeGenreDraft(saved), saved, 'JAZZ');
  assert.equal(resolveLargeGenre(three), 'POP');
  const two = toggleHomeGenre(three, saved, 'POP');
  assert.equal(two.largeGenreId, null);
  assert.equal(homeGenreUpdate(two, saved)?.largeGenreId, null);
  assert.equal(homeGenreUpdate(toggleHomeGenre(two, saved, 'TECHNO'), saved), null);
  assert.equal(toggleHomeGenre(two, saved, 'POP').largeGenreId, 'POP');
});

test('lost write responses require an exact confirmed read and never repeat the write', async () => {
  const expected = homeGenreUpdate(toggleHomeGenre(createHomeGenreDraft(initial), initial, 'HOUSE'), initial)!;
  let writes = 0;
  const write = async () => { writes++; throw new Error('TIMEOUT'); };
  assert.deepEqual(await confirmHomeGenreSave(expected, write, async () => expected), expected);
  assert.equal(writes, 1);
  await assert.rejects(confirmHomeGenreSave(expected, write, async () => initial), /HOME_GENRES_NOT_SAVED/);
  await assert.rejects(confirmHomeGenreSave(expected, write, async () => { throw new Error('offline'); }), HomeGenreSaveUnconfirmed);
});

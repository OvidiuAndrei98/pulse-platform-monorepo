import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeMemberships,
  clubEntry,
  clubTools,
  ownedVenues,
  studioVenueOptions,
  venuePatch,
  withStudioVenue,
  type Account,
  type Transport,
  type Venue,
  type Workspace,
} from '../src/venues/domain';
import { ClubFlow } from '../src/venues/flow';

const club: Venue = {
  id: 'one',
  slug: 'one',
  name: 'Atelier',
  city: 'Brașov',
  address: 'Test 3',
  latitude: 45,
  longitude: 25,
  category: 'club',
  status: 'active',
  locationRevision: 4,
  revision: 6,
  floor: '',
  description: '',
  directions: '',
};
const other = { ...club, name: 'Night', id: 'two' };
const empty: Account = {
  userId: 'ana',
  organizer: 'organizer',
  claims: [],
  invitations: [],
  memberships: [],
  partnerships: [],
};
const member = (role: string): Account => ({ ...empty, memberships: [{ role, venue: club }] });

test('personal accounts have no generic club action and another user’s access cannot leak', () => {
  assert.equal(clubEntry(empty, 'ana', false, false), undefined);
  assert.equal(clubEntry(member('owner'), 'dana', false, false), undefined);
  assert.deepEqual(ownedVenues(member('owner'), 'dana'), []);
  assert.equal(clubEntry(empty, 'ana', true, true), 'Înregistrează un club');
  assert.equal(clubEntry({ ...empty, management: false }, 'ana', true, true), undefined);
  assert.equal(clubEntry({ ...empty, hasApplications: true }, 'ana', false, false), 'Club applications');
  assert.equal(clubEntry({ ...empty, hasInvitations: true }, 'ana', false, false), 'Club invitations');
  const pending = {
    id: 'c',
    proposal: club,
    kind: 'new',
    status: 'pending',
    revision: 1,
    reason: '',
    createdAt: '',
  };
  assert.equal(clubEntry({ ...empty, claims: [pending] }, 'ana', false, false), 'Club applications');
  assert.equal(
    clubEntry({ ...empty, claims: [{ ...pending, status: 'rejected' }] }, 'ana', false, false),
    undefined,
  );
});

test('only active owners get automatic venue selection and team management', () => {
  for (const role of ['manager', 'designer']) {
    assert.equal(ownedVenues(member(role), 'ana').length, 0);
    assert.ok(!clubTools(role, false).some((link) => link.key === 'team'));
  }
  assert.deepEqual(
    clubTools('designer', false).map((t) => t.key),
    ['design'],
  );
  assert.deepEqual(clubTools('visitor', true), []);
  const suspended = { ...empty, memberships: [{ venue: { ...club, status: 'suspended' }, role: 'owner' }] };
  assert.deepEqual(activeMemberships(suspended, 'ana'), []);
  assert.deepEqual(ownedVenues(member('owner'), 'ana'), [club]);
  assert.deepEqual(ownedVenues({ ...member('owner'), selection: false }, 'ana'), []);
});

test('only empty new editions get a default. Templates and restored drafts retain their address and revision', () => {
  const draft = { googlePlaceId: 'old', title: 'Night' };
  const expected = { title: 'Night', ...venuePatch(club) };
  assert.deepEqual(withStudioVenue({ ...draft, googlePlaceId: '' }, [club]), expected);
  assert.equal(withStudioVenue(draft, [club]), draft);
  assert.equal(draft.googlePlaceId, 'old');
  assert.deepEqual(expected.locationSelection, {
    kind: 'venue',
    venueId: 'one',
    expectedLocationRevision: 4,
  });
  assert.equal(withStudioVenue(draft, []), draft);
  assert.equal(withStudioVenue(draft, [club], null, true), draft);
  assert.equal(studioVenueOptions([club], undefined, 'old').options[0]?.value, club.id);
  const saved = venuePatch({ ...club, address: 'Old address', locationRevision: 2 });
  assert.equal(withStudioVenue(saved, [club, other], other.id, true), saved);
  assert.equal(withStudioVenue(saved, [club], other.id), saved);
  assert.equal(studioVenueOptions([club], saved.locationSelection).changed, true);
});

test('multiple owned venues require a choice unless a valid preference is available', () => {
  const venues = [club, other];
  const draft = { googlePlaceId: 'old', locationSelection: undefined };
  assert.deepEqual(
    studioVenueOptions(venues).options.map((o) => o.value),
    ['one', 'two'],
  );
  assert.equal(withStudioVenue(draft, venues, 'unknown').googlePlaceId, 'old');
  assert.equal(withStudioVenue(draft, venues, 'unknown').locationSelection, undefined);
  assert.equal(withStudioVenue(draft, venues, other.id), draft);
  assert.deepEqual(withStudioVenue({googlePlaceId:''}, venues, other.id), venuePatch(other));
});

function fixture(organizer: boolean, role = 'owner', initial = member('owner')) {
  let account = initial;
  let exited = false;
  const api: Transport = {
    mine: async () => account,
    space: async () =>
      ({
        venue: club,
        role,
        requests: [],
        team: [],
        partners: [],
        pending: 0,
        designRevision: 0,
        versions: [],
      }) satisfies Workspace,
    directory: async () => ({ items: [], management: true, selection: true, render: true }),
    leave: () => {
      exited = true;
    },
    remember: () => {},
    reviews: () => {},
    organize: () => {},
    event: () => {},
    public: async () => ({ ...club, events: [] }),
    uuid: () => 'id',
    change: async () => assert.fail('Navigation must not mutate club data'),
  };
  const flow = new ClubFlow(api, false, 'ana', false, (fn) => fn(), organizer);
  return {
    flow,
    revoke: () => {
      account = empty;
    },
    exited: () => exited,
  };
}
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test('Studio links open tools directly, Back exits, and a refreshed permission overrides a stale list', async () => {
  for (const { key } of clubTools('owner', false)) {
    const test = fixture(true);
    test.flow.start('', club.id, key);
    await settle();
    assert.equal(test.flow.page, key);
    assert.equal(test.flow.key, key === 'design' ? 'design/' + club.id : key);
    test.flow.back();
    assert.equal(test.exited(), true);
  }
  const denied = fixture(true, 'designer');
  denied.flow.start('', club.id, 'team');
  await settle();
  assert.equal(denied.flow.page, 'home');
  assert.ok(denied.flow.controls().some((c) => c.kind === 'warning'));
  const current = fixture(true);
  current.flow.start('', club.id, 'requests');
  await settle();
  current.revoke();
  current.flow.resume();
  await settle();
  assert.equal(current.flow.page, 'home');
});

test('a pending invitation takes precedence over a previously opened club, except for explicit tools', async () => {
  const account = {
    ...member('owner'),
    invitations: [
      {
        id: 'invite',
        name: 'Team',
        role: 'designer',
        kind: 'member',
        revision: 1,
        venueId: other.id,
        venueName: other.name,
      },
    ],
  };
  for (const tool of [undefined, 'team']) {
    const { flow } = fixture(true, 'owner', account);
    flow.start('', club.id, tool);
    await settle();
    assert.equal(flow.page, tool ?? 'home');
    if (!tool)
      assert.ok(flow.controls().some((c) => c.kind === 'heading' && c.text === 'Invitations & access'));
  }
});

test('only organizers can begin a new application', async () => {
  for (const organizer of [false, true]) {
    const { flow } = fixture(organizer);
    flow.start();
    await settle();
    assert.equal(
      flow.controls().some((c) => c.kind === 'action' && c.text === 'Add club'),
      organizer,
    );
  }
});

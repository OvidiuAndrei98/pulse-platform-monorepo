import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as tick } from 'node:timers/promises';
import { createVenueApi } from '../src/events/places';
import { changedLocationError, EventAssociation } from '../src/venues/association';
import { ClubFlow } from '../src/venues/flow';
import { VenuePicker } from '../src/venues/picker';
import {
  venuePatch,
  type Account, type Command, type Control, type LocationPatch, type Transport, type Venue, type Workspace,
} from '../src/venues/domain';

const venue: Venue = {
  id: 'one', slug: 'one', name: 'Atelier', city: 'București', address: 'Test 3',
  latitude: 44.43210987654, longitude: 26.10611234567, category: 'club', status: 'active',
  locationRevision: 4, revision: 6, floor: '', description: '', directions: '',
};
const directory = { items: [venue], management: true, selection: true, render: true };
const account: Account = {
  userId: 'ana', organizer: 'organizer', claims: [], invitations: [], memberships: [], partnerships: [],
};
const workspace: Workspace = {
  venue, role: 'owner', team: [], requests: [], partners: [], pending: 0, designRevision: 0, versions: [],
};
const noop = () => {};
const immediate = (fn: () => void) => fn();
function control(rows: Control[], id: string) {
  const match = rows.find(row => row.testID === id || ('text' in row && row.text === id));
  assert.ok(match, 'Expected visible control ' + id);
  return match;
}
function click(rows: Control[], id: string) {
  const row = control(rows, id);
  assert.ok('press' in row);
  row.press();
}
function field(rows: Control[], id: string) {
  const row = control(rows, id);
  assert.ok(row.kind === 'field');
  return row;
}
function pin(rows: Control[]) {
  const row = rows.find(c => c.kind === 'pin');
  assert.ok(row && row.kind === 'pin');
  return row;
}
function chip(rows: Control[], text: string) {
  const target = rows.flatMap(row => row.kind === 'chips' ? row.items : []).find(item => item.label === text);
  assert.ok(target);
  target.press();
}
function privateFlow(initial: Account, options: Partial<Transport> = {}, organizer = true) {
  const sent: Command[] = [];
  const api: Transport = {
    mine: async () => initial,
    space: async () => workspace,
    directory: async () => directory,
    public: async () => ({ ...venue, events: [] }),
    contact: 'contact@example.test', uuid: () => 'key',
    leave: noop, remember: noop, reviews: noop, organize: noop, event: noop,
    change: async command => {
      sent.push(command);
      return { id: 'claim', revision: 1, status: 'pending' };
    },
    ...options,
  };
  return { flow: new ClubFlow(api, false, 'ana', false, immediate, organizer), sent };
}

test('directory outage offers retry and a manual pin. Zooming the overview never selects it', async () => {
  for (const ro of [true, false]) {
    const picked: LocationPatch[] = [];
    let n = 0;
    const search = new VenuePicker(async () => {
      if (++n === 1) throw Error();
      return directory;
    }, noop, immediate);
    const rows = () => search.controls(ro, value => picked.push(value));
    search.start();
    await tick(0);
    click(rows(), 'venue-directory-retry');
    await tick(0);
    control(rows(), 'venue-club-one');
    click(rows(), 'venue-map');
    const map = pin(rows());
    map.select!(map.center, 17);
    field(rows(), 'venue-name').change('Festival');
    field(rows(), 'venue-address').change('North gate');
    field(rows(), 'venue-city').change('București');
    click(rows(), 'venue-confirm');
    assert.equal(picked.length, 0);
    map.select!({ latitude: 0, longitude: 0 }, 17);
    click(rows(), 'venue-confirm');
    assert.equal(picked.length, 0);
    map.select!(venue, 10);
    click(rows(), 'venue-confirm');
    assert.equal(picked.length, 0);
    map.select!(venue, 17);
    await tick(0);
    control(rows(), ro ? 'Te referi la Atelier?' : 'Did you mean Atelier?');
    assert.equal(picked.length, 0);
    assert.deepEqual(rows().filter(c => c.kind === 'field').map(c=>c.testID), ['venue-name', 'venue-address', 'venue-city']);
    click(rows(), 'venue-confirm');
    assert.equal(picked[0]?.locationSelection.kind, 'manual');
    assert.equal(picked[0]?.latitude, venue.latitude);
    assert.equal(picked[0]?.locationName, 'Festival');
    search.dispose();
  }
});

test('one owner can switch directly to another club, and cancel a move without changing the saved location', async () => {
  const current = venuePatch(venue);
  const external = { ...venue, id: 'two', name: 'External' };
  const search = new VenuePicker(async () => ({ ...directory, items: [external] }), noop, immediate,
    { owned:[venue], current });
  const selected: LocationPatch[] = [];
  const rows = () => search.controls(false, v => selected.push(v));
  search.start();
  await tick(0);
  assert.deepEqual(rows().filter(c=>c.kind==='row').map(c=>c.testID), ['venue-club-one','venue-club-two']);
  click(rows(), 'venue-adjust');
  const map = pin(rows());
  map.select!({ ...venue, latitude: venue.latitude + 0.01 }, 17);
  click(rows(), 'venue-cancel');
  assert.deepEqual(current, venuePatch(venue));
  assert.equal(selected.length, 0);
  await tick(0);
  click(rows(), 'venue-club-two');
  assert.deepEqual(selected,[venuePatch(external)]);
  search.dispose();
});

test('Google predictions stay separate. A moved pin drops the provider id and retains editable public text', async () => {
  const placeId = 'ChIJ-test';
  const places = {
    nonce: () => '0123456789abcdef',
    api: createVenueApi({
      autocomplete: async () => [{ placeId, name:'Provider name', description:'Provider name, Provider address' }],
      details: async () => ({placeId, name: 'Provider name', lat: venue.latitude, lng: venue.longitude}),
    }),
  };
  const search = new VenuePicker(async () => directory, noop, immediate, { places, ro: true });
  const selected: LocationPatch[] = [];
  const rows = () => search.controls(true, v => selected.push(v));
  search.start('Strada Test 7');
  await tick(340);
  click(rows(), 'event-venue-' + placeId);
  await tick(0);
  assert.equal(pin(rows()).select, undefined);
  assert.equal(field(rows(),'venue-address').value,'Strada Test 7');
  assert.ok(field(rows(),'venue-city').value);
  assert.ok(!JSON.stringify(rows()).includes('Provider'));
  click(rows(),'venue-adjust');
  pin(rows()).select!({ ...venue, latitude: venue.latitude + 0.001 }, 17);
  click(rows(),'venue-confirm');
  assert.equal(selected[0]?.locationSelection.kind,'manual');
  assert.equal(selected[0]?.googlePlaceId,'');
  assert.equal(selected[0]?.latitude,venue.latitude + 0.001);
  search.dispose();
});

test('choosing a club while details load prevents a late address from replacing it', async () => {
  const placeId = 'street';
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const places = {
    nonce: () => '0123456789abcdef',
    api: createVenueApi({
      autocomplete: async () => [{ placeId, name:'Street', description:'Street' }],
      details: async () => {
        await waiting;
        return {placeId, name:'Street', lat:venue.latitude, lng:venue.longitude};
      },
    }),
  };
  let chosen: Venue | undefined;
  const search = new VenuePicker(async () => directory, noop, immediate, {
    places, mode:'register', openClub: value => { chosen = value; },
  });
  const rows = () => search.controls(false,noop);
  search.start('Test');
  await tick(340);
  click(rows(),'event-venue-' + placeId);
  click(rows(),'venue-club-one');
  release();
  await tick(0);
  assert.equal(chosen, venue);
  assert.equal(search.onMap,false);
  search.dispose();
});

test('adding a club at a known street in a recognized city only asks for the missing club name', async () => {
  const placeId = 'street';
  const places = {
    nonce: () => '0123456789abcdef',
    api: createVenueApi({
      autocomplete: async () => [{ placeId, name:'Street', description:'Street' }],
      details: async () => ({placeId, name:'Street', lat:venue.latitude, lng:venue.longitude}),
    }),
  };
  const search = new VenuePicker(async () => directory, noop, immediate, { places, ro: true, mode:'register' });
  const rows = () => search.controls(true,noop);
  search.start('Strada Test 7');
  await tick(340);
  click(rows(),'event-venue-' + placeId);
  await tick(0);
  assert.deepEqual(rows().filter(c => c.kind === 'field').map(c=>c.testID), ['venue-name']);
  click(rows(),'venue-edit-text');
  assert.equal(field(rows(),'venue-address').value,'Strada Test 7');
  assert.ok(field(rows(),'venue-city').value);
  search.dispose();
});

test('claiming an unclaimed venue inherits its exact pin and requires private proof only once', async () => {
  const { flow, sent } = privateFlow(account, { directory: async () => ({
    ...directory, items: [{ ...venue, status: 'unclaimed' }],
  }) });
  flow.start();
  await tick(0);
  click(flow.controls(), 'venue-club-one');
  assert.equal(flow.page, 'claim');
  assert.equal(pin(flow.controls()).center.latitude, venue.latitude);
  assert.equal(field(flow.controls(), 'Business contact').value, 'contact@example.test');
  assert.equal(field(flow.controls(), 'Website or official page').value,'');
  click(flow.controls(), 'Submit application');
  await tick(0);
  assert.equal(sent.length,0);
  field(flow.controls(), 'Website or official page').change('https://venue.example.test');
  chip(flow.controls(),'Owner');
  click(flow.controls(), 'Submit application');
  await tick(0);
  assert.equal(sent.length,1);
  assert.equal(sent[0]?.action,'claim');
  assert.equal(sent[0]?.venueId,venue.id);
  assert.equal(sent[0]?.profile?.latitude,venue.latitude);
  assert.equal(flow.page,'home');
  flow.stop();
});

test('needs_info restores only this claim’s private answers and sends a revisioned resubmission', async () => {
  const proof = { contact: 'office@example.test', relation: 'Manager', channel: 'https://club.example.test' };
  const { flow, sent } = privateFlow({ ...account, claims: [{
    ...proof, id: 'c', proposal: venue, kind: 'new', status:'needs_info', revision: 3, reason:'Official page?', createdAt:'',
  }] });
  flow.start();
  await tick(0);
  click(flow.controls(), venue.name);
  control(flow.controls(),'Official page?');
  assert.equal(field(flow.controls(),'Business contact').value, proof.contact);
  assert.equal(field(flow.controls(),'Website or official page').value,proof.channel);
  field(flow.controls(),'Website or official page').change('https://new.example.test');
  click(flow.controls(),'Submit application');
  await tick(0);
  assert.equal(sent.length,1);
  assert.equal(sent[0]?.action,'resubmit');
  assert.equal(sent[0]?.revision,3);
  assert.equal(sent[0]?.id,'c');
  assert.ok('relation' in sent[0]! && sent[0].relation===proof.relation);
  flow.stop();
});

test('description-only edits keep coordinate precision and cannot trigger address review', async () => {
  const { flow, sent } = privateFlow({ ...account, memberships: [{ venue, role:'owner' }] });
  flow.start('',venue.id,'profile');
  await tick(0);
  field(flow.controls(),'Description').change('Evenings only');
  click(flow.controls(),'Save profile');
  await tick(0);
  assert.equal(sent[0]?.action,'profile');
  assert.equal(sent[0]?.profile?.longitude,venue.longitude);
  assert.equal(sent[0]?.profile?.latitude,venue.latitude);
  assert.equal(sent[0]?.revision,venue.revision);
  assert.ok(!('contact' in sent[0]!));
  flow.stop();
});

test('access requests become role-specific invitations. Personal transfer requires explicit organizer setup', async () => {
  const invitation = { id:'one', kind:'access', venueId:venue.id, venueName:venue.name, name:'New', role:'designer', revision:1 };
  const {flow,sent} = privateFlow({ ...account, invitations:[invitation] });
  flow.start();
  await tick(0);
  chip(flow.controls(),'Manager');
  click(flow.controls(),'Invite as manager');
  click(flow.controls(),'Confirm');
  await tick(0);
  assert.equal(sent[0]?.action,'accept');
  assert.ok('role' in sent[0]! && sent[0].role === 'manager');
  flow.stop();
  let refreshed = false;
  const setup = privateFlow({ ...account, invitations:[{...invitation, kind:'transfer'}] },
    { reloadSession: async () => { refreshed = true; } }, false);
  setup.flow.start();
  await tick(0);
  const controls = () => setup.flow.controls();
  assert.ok(!controls().some(row => 'text' in row && row.text==='Accept transfer'));
  field(controls(),'Company name').change('QA');
  field(controls(),'Tax ID').change('TEST');
  click(controls(),'Continue as organizer');
  click(controls(),'Confirm');
  await tick(0);
  assert.equal(setup.sent[0]?.action,'organize');
  assert.equal(setup.sent[0]?.id, invitation.id);
  assert.equal(setup.sent[0]?.venueId,venue.id);
  assert.equal(refreshed,true);
  setup.flow.stop();
});

test('paginated club program and pending requests stay separate. Self editions cannot be disputed', async () => {
  const edition = (id:string) => ({
    id, eventId: id, venueId: venue.id, revision:1, status:'confirmed', origin:'owner', canDecide:false,
    event:{ id, title:id, organizer:'Ana', startTime:'2035-01-03T22:00:00Z', endTime:'2035-01-04T02:00:00Z', isLive:false },
  });
  const {flow} = privateFlow({ ...account, memberships:[{ role:'owner',venue }] }, {
    space: async (_id, _cursor, programCursor) => ({
      ...workspace, pending:1, requests:[{ ...edition('invited'), status:'pending', canDecide:true }],
      program: programCursor ? [edition('tomorrow')] : [edition('today')],
      nextProgramCursor: programCursor ? undefined : 'next',
    }),
  });
  flow.start('',venue.id,'requests');
  await tick(0);
  control(flow.controls(),'Confirm this edition');
  chip(flow.controls(),'Club schedule');
  click(flow.controls(),'More events');
  await tick(0);
  control(flow.controls(),'today');
  control(flow.controls(),'tomorrow');
  assert.ok(!flow.controls().some(row => row.kind==='field'));
  flow.stop();
});

test('a banner beyond page one can be selected without a change of address or affiliation', async () => {
  const {flow,sent} = privateFlow({ ...account, memberships:[{ role:'owner',venue }] }, {
    space: async (_id, _cursor, programCursor) => ({
      ...workspace, program: programCursor ? [{
        id:'link', eventId:'cover', venueId:venue.id, revision:1, status:'confirmed', origin:'owner', canDecide:false,
        event:{ id:'cover', title:'Second page', organizer:'Ana', startTime:'2035-01-03T22:00:00Z',
          endTime:'2035-01-04T02:00:00Z', isLive:false, bannerUrl:'https://example.test/cover.webp' },
      }] : [],
      nextProgramCursor: programCursor ? undefined : 'next',
    }),
  });
  flow.start('',venue.id,'profile');
  await tick(0);
  click(flow.controls(),'More events');
  await tick(0);
  click(flow.controls(),'Second page');
  click(flow.controls(),'Save profile');
  await tick(0);
  assert.equal(sent[0]?.action,'profile');
  assert.equal(sent[0]?.profile?.coverEventId,'cover');
  assert.equal(sent[0]?.profile?.latitude,venue.latitude);
  flow.stop();
});

test('reviewing a dispute requires a decision reason and never grants partnership', async () => {
  const {flow,sent} = privateFlow({ ...account, memberships:[{ role:'manager',venue }] }, {
    space: async () => ({
      ...workspace, role:'manager', pending:1, requests:[{
        id:'link', eventId:'show', venueId:venue.id, revision:4, status:'disputed',
        origin:'user', canDecide:true, reviewRequested:true, appealReason:'Booking verified',
        event:{ id:'show', title:'Pending review', organizer:'Ana', startTime:'2035-01-03T22:00:00Z',
          endTime:'2035-01-04T02:00:00Z', isLive:false },
      }],
    }),
  });
  flow.start('',venue.id,'requests');
  await tick(0);
  control(flow.controls(),'Booking verified');
  assert.ok(!flow.controls().some(row=>row.kind==='action'));
  field(flow.controls(),'Reason for this decision').change('Checked with team');
  assert.ok(!flow.controls().some(row=>'text' in row && row.text.includes('trust organizer')));
  click(flow.controls(),'Confirm this edition');
  click(flow.controls(),'Confirm');
  await tick(0);
  assert.equal(sent[0]?.action,'accept_once');
  assert.equal(sent[0]?.reason,'Checked with team');
  assert.equal(sent[0]?.revision,4);
  flow.stop();
});

test('stale and disputed addresses offer a human-readable recovery path in both clients', () => {
  assert.match(changedLocationError({ data:{error:'LOCATION_DISPUTED'} },true) ?? '', /reverificarea/);
  assert.match(changedLocationError(Error('VENUE_LOCATION_CHANGED'),false) ?? '', /review the current address/);
  assert.equal(changedLocationError(Error('EVENT_CONFIGURATION_CHANGED'),true), undefined);
});

test('only the organizer may appeal. The same retry key is reused after interruption and success is terminal', async () => {
  const association = new EventAssociation(noop);
  const link = {id:'a', eventId:'e', venueId:venue.id, revision:4, status:'disputed', origin:'user', canAppeal:true};
  const event = {id:'e', organizerId:'me', locationName:venue.name, association:link, status:'published' as const};
  const sent: Command[] = [];
  let count = 0;
  const rows = (userId='me') => association.controls(event,userId,false,noop,()=>String(++count),
    async command => { sent.push(command); if(sent.length===1) throw Error(); },async()=>{});
  assert.deepEqual(rows('other'),[]);
  click(rows(),'association-appeal');
  field(rows(),'association-reason').change('Check booking');
  click(rows(),'association-appeal');
  await tick(0);
  click(rows(),'association-appeal');
  await tick(0);
  assert.equal(sent.length,2);
  assert.equal(sent[0]?.action,'appeal');
  assert.deepEqual(sent[0],sent[1]);
  control(rows(),'Review requested');
  assert.ok(!rows().some(row=>row.testID==='association-appeal'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { adminSection, canOpenSection, groups } from '../src/admin/navigation';
import { VenueReviews, type ReviewAPI } from '../src/admin/venues';
import type { Review } from '../src/venues/domain';

const claim: Review = {
  id: '11111111-1111-4111-8111-111111111111',
  applicant: 'ana',
  kind: 'new',
  relation: 'Owner',
  contact: 'qa@example.invalid',
  channel: 'example.invalid',
  internalReason: '',
  reason: '',
  status: 'pending',
  revision: 4,
  history: [],
  createdAt: '2026-12-30T12:00:00Z',
  proposal: {
    name: 'Example',
    address: 'Example road',
    city: 'București',
    latitude: 44,
    longitude: 26,
    description: '',
    floor: '',
    directions: '',
    category: 'Club',
  },
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
function scenario(overrides: Partial<ReviewAPI> = {}, user = 'other') {
  const changes: Parameters<ReviewAPI['decide']>[0][] = [];
  const model = new VenueReviews(
    {
      list: async () => ({ items: [claim] }),
      candidates: async () => ({ items: [] }),
      decide: async (change) => {
        changes.push(change);
      },
      uuid: () => crypto.randomUUID(),
      ...overrides,
    },
    false,
    user,
  );
  const buttons = () => model.blocks().flatMap((b) => (b.kind === 'buttons' ? b.buttons : []));
  const press = (label: string) => {
    const b = buttons().find((x) => x.label === label);
    assert.ok(b, label);
    b.press();
  };
  const open = () => {
    const row = model.blocks().find((b) => b.kind === 'row');
    assert.ok(row);
    row.press();
  };
  const text = () =>
    model
      .blocks()
      .flatMap((b) => ('text' in b ? [b.text] : []))
      .join(' ');
  return { model, changes, buttons, press, open, text };
}
test('club review section belongs to Partners and requires the dedicated permission', () => {
  assert.equal(adminSection('venues'), 'venues');
  assert.equal(groups.find((g) => g.items.includes('verifications'))?.items.includes('venues'), true);
  assert.equal(canOpenSection('venues', ['verifications', 'venues']), false);
  assert.equal(canOpenSection('venues', ['venueVerifications']), true);
});
test('reviewing a request opens the queue directly, checks the revision and submits once', async () => {
  const { model, open, press, buttons, changes } = scenario();
  await model.load();
  open();
  press('Approve');
  assert.equal(changes.length, 0);
  const confirm = buttons().find((b) => b.label === 'Confirm')!;
  confirm.press();
  confirm.press();
  await tick();
  assert.equal(changes.length, 1);
  assert.equal(changes[0]?.id, claim.id);
  assert.equal(changes[0]?.revision, 4);
  assert.ok(changes[0]?.reason);
  assert.ok(changes[0]?.idempotencyKey);
  assert.equal(model.screen, 'list');
});
test('a blocked preview route or list permission must not imply a reviewer conflict', async () => {
  for (const [code, copy] of [
    ['This endpoint is not available in the preview proxy.', /Expo/],
    ['ADMIN_FORBIDDEN', /access/],
  ] as const) {
    const { model, text } = scenario({
      list: async () => {
        throw Object.assign(Error(code), { status: 403 });
      },
    });
    await model.load();
    assert.doesNotMatch(text(), /independent|applicant/);
    assert.match(text(), copy);
  }
});
test('own application is read-only and explains independent review', async () => {
  const { model, open, buttons, text } = scenario({}, 'ana');
  await model.load();
  open();
  assert.deepEqual(
    buttons().map((b) => b.label),
    ['Back to requests'],
  );
  assert.match(text(), /Another Owner/);
});
test('more information and rejection require a reason and keep private notes distinct', async () => {
  for (const [label, action] of [
    ['Request more information', 'needs_info'],
    ['Reject', 'reject'],
  ] as const) {
    const { model, open, press, changes } = scenario();
    await model.load();
    open();
    press(label);
    assert.equal(model.screen, 'review');
    const inputs = model.blocks().filter((b) => b.kind === 'input');
    inputs[0]!.change('Provide the public page');
    inputs[1]!.change('Private');
    press(label);
    press('Confirm');
    await tick();
    assert.equal(changes[0]?.action, action);
    assert.equal(changes[0]?.reason, 'Provide the public page');
    assert.equal(changes[0]?.internalReason, 'Private');
  }
});
test('reloading after a stale decision or reauthentication does not replay a write', async () => {
  for (const [status, code, copy] of [
    [409, 'VENUE_CHANGED', /changed/],
    [403, 'VENUE_REAUTH', /Sign in again/],
  ] as const) {
    let attempts = 0;
    const { model, open, press, text } = scenario({
      decide: async () => {
        attempts++;
        throw Object.assign(Error(code), { status });
      },
    });
    await model.load();
    open();
    press('Approve');
    press('Confirm');
    await tick();
    assert.match(text(), copy);
    assert.equal(model.screen, 'list');
    press('Try again');
    await tick();
    assert.equal(attempts, 1);
  }
});
test('a failed refresh after approval keeps the success notice and retries only the list', async () => {
  let reads = 0;
  const { model, open, press, text, changes } = scenario({
    list: async () => {
      if (++reads === 2) throw Error();
      return { items: reads === 1 ? [claim] : [] };
    },
  });
  await model.load();
  open();
  press('Approve');
  press('Confirm');
  await tick();
  assert.match(text(), /Decision saved/);
  assert.match(text(), /Could not load/);
  press('Try again');
  await tick();
  assert.match(text(), /No pending requests/);
  assert.equal(changes.length, 1);
});

test('edition disputes require a separate reasoned decision on the current association', async () => {
  const review = {
    id: '22222222-2222-4222-8222-222222222222',
    venueId: '33333333-3333-4333-8333-333333333333',
    venueName: 'Club',
    openedAt: claim.createdAt,
    event: {
      id: claim.id,
      organizer: 'guest',
      title: 'Party',
      startTime: claim.createdAt,
      endTime: claim.createdAt,
      isLive: false,
    },
    canConfirm: true,
    urgent: true,
    revision: 9,
    tickets: 2,
    reason: 'wrong date',
    appealReason: 'verified',
    history: [{ at: claim.createdAt, action: 'appeal', reason: 'Proof received' }],
  };
  const { model, open, press, text, changes } = scenario({ cases: async () => ({ items: [review] }) });
  await model.load('cases');
  open();
  assert.match(text(), /Proof received/);
  press('Confirm location');
  assert.match(text(), /Enter a reason/);
  const input = model.blocks().find((b) => b.kind === 'input');
  assert.ok(input);
  input.change('Evidence checked');
  press('Confirm location');
  press('Confirm');
  await tick();
  assert.equal(changes.length, 1);
  assert.equal(changes[0]?.action, 'confirm_location');
  assert.equal(changes[0]?.id, review.id);
  assert.equal(changes[0]?.revision, 9);
  assert.equal(changes[0]?.venueId, review.venueId);
  assert.equal(changes[0]?.reason, 'Evidence checked');
});

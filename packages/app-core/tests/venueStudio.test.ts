import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultDesign } from '../src/maps/venues';
import { ClubFlow } from '../src/venues/flow';
import type { Command, Response, Transport, Venue, Workspace } from '../src/venues/domain';

const venue: Venue = {
  id: 'one',
  name: 'Atelier',
  slug: 'one',
  city: 'Cluj',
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
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const response = (revision: number) => ({ id: venue.id, revision, status: 'draft' }) as Response;

async function fixture(version?: number) {
  let exits = 0,
    keys = 0,
    revoke = false,
    rev = 3;
  const writes: Command[] = [];
  const timers: (() => void)[] = [];
  const store = new Map<string, string>();
  const api: Transport = {
    mine: async () => ({
      userId: 'owner',
      organizer: 'organizer',
      claims: [],
      invitations: [],
      partnerships: [],
      memberships: revoke ? [] : [{ role: 'owner', venue }],
    }),
    space: async (): Promise<Workspace> => ({
      venue: { ...venue, designVersion: version },
      role: 'owner',
      requests: [],
      team: [],
      partners: [],
      pending: 0,
      versions: [],
      designRevision: rev,
      draft: defaultDesign(),
    }),
    directory: async () => ({ items: [], selection: true, management: true, render: true }),
    change: async (command) => {
      writes.push(command);
      return response(++rev);
    },
    public: async () => ({ ...venue, events: [] }),
    leave: () => {
      exits++;
    },
    uuid: () => String(++keys),
    organize: () => {},
    event: () => {},
    remember: () => {},
    reviews: () => {},
    drafts: {
      read: async (key) => store.get(key) ?? null,
      write: async (key, value) => {
        if (value === null) store.delete(key);
        else store.set(key, value);
      },
    },
  };
  const flow = new ClubFlow(api, false, 'owner', false, (fn) => timers.push(fn), true);
  const open = async () => {
    flow.start('', venue.id, 'design');
    await settle();
  };
  await open();
  function press(name: string) {
    for (const c of flow.controls()) {
      if (c.kind === 'chips') {
        const button = c.items.find((i) => i.label === name);
        if (button) return button.press();
      }
      if ('text' in c && c.text === name && 'press' in c) return c.press();
    }
    assert.fail('Missing action ' + name);
  }
  function preview() {
    const item = flow.controls().find((c) => c.kind === 'preview');
    assert.ok(item?.kind === 'preview');
    return item.preview;
  }
  return {
    api,
    flow,
    open,
    press,
    preview,
    writes,
    store,
    exits: () => exits,
    revoke: () => {
      revoke = true;
    },
    save: async () => {
      timers.splice(0).forEach((fn) => fn());
      await settle();
    },
  };
}

test('Expanding, rotating and previewing live do not change a model. Back collapses then exits once', async () => {
  const t = await fixture();
  t.preview().onAction({ kind: 'control', control: 'expand' });
  t.preview().onAction({ kind: 'camera', camera: { center: [25, 45], bearing: 12, pitch: 54, zoom: 19 } });
  t.press('Simulate live event');
  assert.equal(t.flow.interceptBack, true);
  t.flow.back();
  assert.equal(t.exits(), 0);
  assert.equal(t.preview().spec.expanded, false);
  assert.equal(t.flow.interceptBack, false);
  assert.equal(t.flow.protecting, false);
  t.flow.back();
  await t.save();
  assert.equal(t.exits(), 1);
  assert.equal(t.writes.length, 0);
});

test('Switch styles without moving the entrance, then undo, redo, save and exit exactly once', async () => {
  const t = await fixture();
  const before = t.preview().design!;
  t.press('Luxury');
  const after = t.preview().design!;
  assert.equal(after.style, 'Luxury');
  assert.deepEqual(after.entrance, before.entrance);
  assert.deepEqual(after.anchor, before.anchor);
  t.preview().onAction({ kind: 'control', control: 'undo' });
  assert.equal(t.preview().design!.style, before.style);
  t.preview().onAction({ kind: 'control', control: 'redo' });
  assert.deepEqual(t.preview().design, after);
  t.flow.back();
  assert.equal(t.exits(), 0);
  t.press('Save and exit');
  await t.save();
  assert.equal(t.exits(), 1);
  assert.equal(t.flow.interceptBack, false);
  assert.equal(t.writes.length, 1);
  assert.equal(t.writes[0]!.action, 'draft');
});

test('Retry of a lost response keeps the original key, then saves later edits against the returned revision', async () => {
  const t = await fixture();
  t.api.change = async (command) => {
    t.writes.push(command);
    if (t.writes.length === 1) throw Error('offline');
    return response(2 + t.writes.length);
  };
  t.press('Luxury');
  await t.save();
  t.press('Industrial');
  t.press('Retry save');
  await t.save();
  assert.equal(t.writes.length, 3);
  assert.deepEqual(t.writes[0], t.writes[1]);
  assert.notEqual(t.writes[1]!.idempotencyKey, t.writes[2]!.idempotencyKey);
  assert.equal((t.writes[2] as { revision?: number }).revision, 4);
  assert.equal(t.flow.protecting, false);
});

test('Local draft survives unmount. Review after a conflict does not overwrite a newer copy', async () => {
  const t = await fixture();
  t.press('Classic');
  t.flow.stop();
  await settle();
  await t.open();
  t.press('Recover for editing');
  assert.equal(t.preview().design!.style, 'Classic');
  t.api.change = async (command) => {
    t.writes.push(command);
    throw Object.assign(Error('CONFLICT'), { status: 409 });
  };
  t.press('Luxury');
  await t.save();
  assert.equal(t.writes.length, 1);
  t.press('Reload to review versions');
  await settle();
  await t.save();
  assert.equal(t.writes.length, 1);
  assert.equal(t.flow.protecting, true);
});

test('Revocation removes editor, queued write and private recovery copy', async () => {
  const t = await fixture();
  t.press('Luxury');
  t.revoke();
  t.flow.resume();
  await settle();
  await t.save();
  assert.equal(t.flow.page, 'home');
  assert.equal(t.flow.interceptBack, false);
  assert.equal(t.store.size, 0);
  assert.equal(t.writes.length, 0);
});

test('Comparison reads the published version without editing it or losing the private draft', async () => {
  const t = await fixture(4);
  t.api.public = async () => ({ ...venue, designVersion: 4, events: [], design: defaultDesign() });
  t.press('Luxury');
  t.press('Review');
  t.press('Compare with published version v4');
  await settle();
  assert.equal(t.preview().spec.mode, 'visit');
  assert.equal(t.preview().spec.design?.style, 'Underground');
  t.flow.back();
  assert.equal(t.preview().spec.design?.style, 'Luxury');
  assert.equal(t.writes.length, 0);
  assert.equal(t.exits(), 0);
});

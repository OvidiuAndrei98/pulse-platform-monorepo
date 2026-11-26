const assert = require('node:assert/strict');
const test = require('node:test');
const { deferred, find, hooks, modules, settle } = require('./helpers/qaHarness.cjs');
const groupId = '00000000-0000-4000-8000-000000000001';

function fixture(component, store, outingId = 'outing') {
  const ui = hooks();
  const requests = [];
  const state = {
    current: 'unanswered', canVote: true,
    choices: [{ value: 'yes', members: [], count: 0 }, { value: 'no', members: [], count: 0 }],
  };
  const { [component]: Control } = modules({
    react: ui.react,
    'react-i18next': { useTranslation: () => ({ t: key => key }) },
    '@packages/app-core/social/groupPresentation': { decisionState: () => state },
    '@packages/app-core/social/groups': { GroupActionError: class extends Error {} },
    '@/features/outings/OutingPrimitives': { MemberAvatar: 'MemberAvatar' },
    './groups.module.css': { default: {} },
  }).load('features/groups/DecisionPoll.tsx');
  const props = {
    plan: { id: outingId, decisionRound: 1, chosenEventId: 'event' }, actor: 'member',
    testId: 'choice', eventId: 'event', onChange: async value => {
      if (store) {
        await store.planAction(groupId, outingId, 'attendance', { answer: value, decisionRound: 1 }, { feedback: 'inline' });
      } else {
        const reply = deferred();
        requests.push({ value, reply });
        await reply.promise;
      }
      state.current = typeof value === 'string' ? value : value ? 'yes' : 'unanswered';
      return true;
    },
  };
  const render = () => ui.render(() => Control({ ...props, disabled: store?.getSnapshot().busy }));
  const button = name => find(render(), node => node.props?.['data-testid'] === 'choice-' + name);
  return { button, requests, render, ui };
}

test('two response cards in one conversation display only their own pending choices', async () => {
  const { GroupsStore } = modules({}, { AbortController }).load('@packages/app-core/social/groups');
  const saved = deferred(), secondSaved = deferred(), requests = [];
  const store = new GroupsStore(async (path, method) => {
    if (method === 'POST') {
      requests.push(path);
      return requests.length === 1 ? saved.promise : secondSaved.promise;
    }
    if (path.endsWith('/messages')) return { items: [], hasMore: false };
    return { id: groupId, name:'Test', ownerId:groupId, status:'accepted', revision:1, lastSeq:0, unread:0, members:[], outings:[] };
  }, () => true, () => 'request');
  const first = fixture('DecisionPoll', store, 'first'), second = fixture('DecisionPoll', store, 'second');
  first.button('yes').props.onClick();
  assert.equal(first.button('yes').props['aria-pressed'], true);
  assert.equal(second.button('yes').props['aria-pressed'], false);
  assert.ok(!second.button('no').props.disabled);
  second.button('no').props.onClick();
  assert.equal(second.button('no').props['aria-pressed'], true);
  assert.equal(first.button('yes').props['aria-pressed'], true);
  assert.deepEqual(requests, ['/outings/plans/first/attendance']);
  saved.reject(new Error('offline'));
  await settle();
  assert.deepEqual(requests, ['/outings/plans/first/attendance', '/outings/plans/second/attendance']);
  assert.equal(first.button('yes').props['aria-pressed'], false);
  assert.equal(second.button('no').props['aria-pressed'], true);
  assert.ok(find(first.render(), node => node.props?.role === 'alert'));
  assert.equal(find(second.render(), node => node.props?.role === 'alert'), undefined);
  secondSaved.resolve({ ok: true });
  await settle();
  first.ui.unmount(); second.ui.unmount();
});

test('attendance switches immediately and keeps the same labels during both saves', async () => {
  const f = fixture('DecisionPoll');
  const first = f.button('yes');
  first.props.onClick();
  assert.equal(f.button('yes').props['aria-pressed'], true);
  assert.equal(f.button('yes').props.children, first.props.children);
  f.button('no').props.onClick();
  assert.equal(f.button('no').props['aria-pressed'], true);
  assert.deepEqual(f.requests.map(request => request.value), ['yes']);
  f.requests[0].reply.resolve();
  await settle();
  assert.equal(f.button('no').props['aria-pressed'], true);
  assert.deepEqual(f.requests.map(request => request.value), ['yes', 'no']);
  f.requests[1].reply.reject(new Error('offline'));
  await settle();
  assert.equal(f.button('yes').props['aria-pressed'], true);
  assert.ok(find(f.render(), node => node.props?.role === 'alert'));
  f.ui.unmount();
});

test('tapping a pending event preference again immediately withdraws support', async () => {
  const f = fixture('EventPreference');
  const first = f.button('toggle');
  first.props.onClick();
  assert.equal(f.button('toggle').props['aria-pressed'], true);
  assert.equal(f.button('toggle').props.children, first.props.children);
  f.button('toggle').props.onClick();
  assert.equal(f.button('toggle').props['aria-pressed'], false);
  f.requests[0].reply.resolve();
  await settle();
  assert.equal(f.button('toggle').props['aria-pressed'], false);
  assert.deepEqual(f.requests.map(request => request.value), [true, false]);
  f.requests[1].reply.resolve();
  await settle();
  assert.equal(f.button('toggle').props['aria-pressed'], false);
  f.ui.unmount();
});

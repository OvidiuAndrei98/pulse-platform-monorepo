import test from 'node:test';
import assert from 'node:assert/strict';
import { groupNotifications, parseNotifications, markNotificationRead, removeNotifications, notificationDestination } from '../src/notifications/data';
import { venueDestination, notificationText, formatNotificationTime, reconcileFriendRequestNotices } from '@packages/app-core/notifications/content';
import { productCopy } from '../src/copy';
import { formatDate } from '../src/data/events';

const notification = (extra: Record<string, unknown> = {}) => ({ id: 'notice-1', type: 'friend_request', title: 'New friend', body: 'Alex sent a request', createdAt: '2026-10-07T16:00:00Z', isRead: false, ...extra });

test('schedule notices keep the event, the actual edit and the current language', () => {
  const eventChange = { en: 'On 12 January, the event starts at 23:00 instead of 22:00.', ro: 'Pe 12 ianuarie, evenimentul începe la 23:00 în loc de 22:00.' };
  for (const type of ['ticket_program_changed', 'order_program_changed']) {
    const item = parseNotifications({ items: [notification({ type, eventTitle: 'After Dark', eventId: 'after-dark', eventChange })] }).items[0]!;
    for (const language of ['ro', 'en'] as const) {
      const message = notificationText(item, (key, values) => productCopy(language, key, values), language);
      assert.equal(message.title, 'After Dark');
      assert.equal(message.body, eventChange[language]);
    }
    assert.deepEqual(notificationDestination(item), { kind: 'event', id: 'after-dark' });
    const legacy = parseNotifications({ items: [notification({ type, eventChange: { en: 123 } })] }).items[0]!;
    assert.equal(legacy.eventChange, undefined);
    assert.equal(notificationText(legacy, key => productCopy('en', key)).body, 'Event details are no longer available.');
    assert.equal(notificationText(legacy, key => productCopy('ro', key), 'ro').body, 'Detaliile evenimentului nu mai sunt disponibile.');
    assert.equal(notificationDestination(legacy), null);
    const linked = { ...legacy, eventId: 'original', eventTitle: 'Before Midnight' };
    assert.equal(notificationText(linked, key => productCopy('en', key)).title, 'Before Midnight');
    assert.deepEqual(notificationDestination(linked), { kind: 'event', id: 'original' });
  }
});

test('inbox periods use local calendar days, newest first, without changing cached notifications', () => {
  const now = new Date(2026, 10, 3, 12).getTime();
  const at = (days: number, hour = 12) => new Date(2026, 10, 3 - days, hour).toISOString();
  const items = parseNotifications({ items: [
    notification({ id: 'month', createdAt: at(29) }), notification({ id: 'yesterday', createdAt: at(1, 23) }),
    notification({ id: 'earlier', createdAt: at(30) }), notification({ id: 'morning', createdAt: at(0, 1) }),
    notification({ id: 'week', createdAt: at(6) }), notification({ id: 'recent', createdAt: at(0, 11) }),
  ] }).items;
  const previous = JSON.stringify(items);
  const groups = groupNotifications(items, now);
  assert.deepEqual(groups.map(group => [group.key, group.data.map(item => item.id)]), [
    ['today', ['recent', 'morning']], ['yesterday', ['yesterday']], ['week', ['week']], ['month', ['month']], ['earlier', ['earlier']],
  ]);
  assert.equal(JSON.stringify(items), previous);
  assert.deepEqual(groupNotifications([], now), []);
});

test('calendar grouping stays correct across daylight-saving changes and omits empty periods', () => {
  const now = new Date(2026, 9, 26, 0, 5).getTime();
  const rows = parseNotifications({ items: [notification({ createdAt: new Date(2026, 9, 25, 0, 10).toISOString() })] }).items;
  assert.deepEqual(groupNotifications(rows, now).map(group => group.key), ['yesterday']);
});

test('unlinked notices stay hidden while unrelated notices and the read snapshot are preserved', async () => {
  const inbox = parseNotifications({ unreadCount: 4, readSnapshot: 'observed', items: [
    notification({ id: 'old', actorId: 'a' }),
    notification({ id: 'latest', actorId: 'a', createdAt: '2026-10-08T16:00:00Z' }),
    notification({ id: 'resolved', actorId: 'b' }),
    notification({ id: 'other-kind', type: 'ticket_purchased', actorId: 'a' }),
  ] });
  const latest = await reconcileFriendRequestNotices(inbox, async () => [{id: 'a'}]);
  assert.deepEqual(latest.items.map(item => item.id), ['other-kind']);
  assert.equal(latest.unreadCount, 1);
  assert.equal(latest.readSnapshot, 'observed');
  const unavailable = await reconcileFriendRequestNotices(inbox, async () => { throw Error('Could not verify requests'); });
  assert.deepEqual(unavailable.items.map(item => item.id), ['other-kind']);
});

test('a new friend request does not make a different request from the same sender visible', async () => {
  const oldId = '11111111-1111-4111-8111-111111111111', newId = '22222222-2222-4222-8222-222222222222';
  const inbox = parseNotifications({ items: [
    notification({ id: 'old', actorId: 'a', friendRequestId: oldId, createdAt: '2026-10-08T16:00:00Z' }),
    notification({ id: 'current', actorId: 'a', friendRequestId: newId }),
    notification({ id: 'unlinked', actorId: 'a' }),
  ] });
  const visible = await reconcileFriendRequestNotices(inbox, async () => [{id: 'a', friendRequestId: newId}]);
  assert.deepEqual(visible.items.map(item => item.id), ['current']);
  const retired = await reconcileFriendRequestNotices(inbox, async () => []);
  assert.equal(retired.items.length, 0);
  assert.equal(retired.unreadCount, 0);
});

test('declining removes only the server-confirmed interaction and adjusts unread count exactly once', () => {
  const original = parseNotifications({ unreadCount: 20, items: [
    notification({ id: 'declined', actorId: 'same-friend' }),
    notification({ id: 'older-interaction', actorId: 'same-friend', isRead: true }),
    notification({ id: 'other-kind', actorId: 'same-friend', type: 'friend_accepted' }),
    notification({ id: 'someone-else', actorId: 'another-friend' }),
  ] });
  const updated = removeNotifications(original, ['declined', 'declined'])!;
  assert.deepEqual(updated.items.map(item => item.id), ['older-interaction', 'other-kind', 'someone-else']);
  assert.equal(updated.unreadCount, 19);
  assert.equal(original.items.length, 4);
  assert.equal(removeNotifications(updated, ['declined']), updated);
  assert.equal(removeNotifications(undefined, ['declined']), undefined);
});
test('notification responses handle empty lists and reject malformed envelopes', () => {
  for (const items of [[], null, undefined]) assert.deepEqual(parseNotifications({ items, unreadCount: 0 }), { items: [], unreadCount: 0 });
  for (const value of [null, undefined, [], 'bad', { items: 'bad' }]) assert.throws(() => parseNotifications(value));
  assert.deepEqual(parseNotifications({ items: [null, notification({ id: null }), notification({ type: undefined }), notification({ createdAt: 'bad' }), notification({ isRead: 'false' })] }).items, []);
});
test('notification read count includes unread rows outside the current page and never goes negative', () => {
  const data = parseNotifications({ items: [notification(), notification({ id: 'notice-2', isRead: true }), notification()], unreadCount: 50 });
  assert.equal(data.items.length, 2);
  const next = markNotificationRead(data, 'notice-1')!;
  assert.equal(next.unreadCount, 49); assert.equal(next.items[0]!.isRead, true);
  assert.equal(data.items[0]!.isRead, false, 'Keep previous cache immutable');
  assert.equal(markNotificationRead(next, 'notice-1'), next, 'Concurrent completion cannot decrement twice');
  assert.equal(markNotificationRead(next, 'missing'), next);
  assert.equal(markNotificationRead(undefined, 'notice-1'), undefined);
  for (const unreadCount of [null, undefined, NaN, -1, Infinity, 0.1, '8']) {
    const safe = parseNotifications({ items: [notification()], unreadCount });
    assert.equal(safe.unreadCount, 1); assert.equal(markNotificationRead(safe, 'notice-1')!.unreadCount, 0);
  }
});

test('inbox keeps the newest activity and preserves the bulk-read snapshot after local changes', () => {
  const inbox = parseNotifications({ readSnapshot: 'observed', items: [
    notification({ type: 'friend_event_tickets', activityVersion: 8 }),
    notification({ type: 'friend_event_tickets', activityVersion: 7, isRead: true }),
    notification({ id: 'retired-request' }),
  ] });
  assert.equal(inbox.items.length, 2);
  assert.equal(markNotificationRead(inbox, 'notice-1', 7), inbox);
  const read = markNotificationRead(inbox, 'notice-1', 8)!;
  assert.equal(read.items[0]!.isRead, true);
  assert.equal(read.readSnapshot, 'observed');
  assert.equal(removeNotifications(read, ['retired-request'])?.readSnapshot, 'observed');
});
test('retired event chat is excluded; permanent groups have canonical private destinations', () => {
  const parse = (extra: Record<string, unknown>) => parseNotifications({ items: [notification(extra)] }).items[0]!;
  for (const type of ['safety_group_invite', 'safety_help', 'safety_help_resolved']) assert.equal(parseNotifications({items:[notification({type,eventId:'event-1'})]}).items.length,0);
  const groupId='11111111-1111-4111-8111-111111111111',outingPlanId='22222222-2222-4222-8222-222222222222';
  assert.deepEqual(notificationDestination(parse({type:'friend_group_invite',groupId})),{kind:'group',id:groupId});
  assert.deepEqual(notificationDestination(parse({type:'friend_group_outing',groupId,outingPlanId})),{kind:'outing',id:outingPlanId,groupId});
  assert.deepEqual(notificationDestination(parse({ type: 'ticket_purchased', eventId: 'event-1', actorId: 'actor-1' })), { kind: 'event', id: 'event-1' });
  assert.deepEqual(notificationDestination(parse({ actorId: 'actor-1' })), { kind: 'profile', id: 'actor-1' });
  assert.equal(notificationDestination(parse({ actorId: null, eventId: [] })), null);
});
test('shared notification copy and elapsed time use the currently selected language', () => {
  const now = Date.parse('2026-10-07T16:00:00Z'), item = parseNotifications({ items: [notification({ type: 'ticket_purchased' })] }).items[0]!;
  for (const language of ['ro', 'en'] as const) {
    const copy = (key: string, values?: Record<string, string | number>) => productCopy(language, key, values);
    assert.equal(notificationText(item, copy).title, language === 'ro' ? 'Biletele tale sunt confirmate' : 'Your tickets are confirmed');
    const date = (value: string) => formatDate(value, language, false, { deviceTime: true });
    const relative = (elapsed: number) => formatNotificationTime(new Date(now - elapsed).toISOString(), copy, date, now);
    assert.equal(relative(-1000), language === 'ro' ? 'acum' : 'now');
    assert.equal(relative(60_000), '1m'); assert.equal(relative(3_600_000), '1h');
    const old = '2026-03-07T16:00:00Z';
    assert.equal(formatNotificationTime(old, copy, date, now), date(old));
    const full = formatDate(old, language, false, { year: true, deviceTime: true });
    assert.match(full, /2026/); assert.match(full, language === 'ro' ? /mar/ : /Mar/);
    const midnight = '2026-03-07T22:30:00Z';
    assert.equal(date(midnight), new Intl.DateTimeFormat(language === 'ro' ? 'ro-RO' : 'en-GB', { day: 'numeric', month: 'short' }).format(new Date(midnight)), 'Social dates use device time like the original app');
  }
});

test('venue notices use the exact authenticated target after cold start or in the inbox', () => {
  const venueId='11111111-1111-4111-8111-111111111111';
  const eventId='22222222-2222-4222-8222-222222222222';
  const venueObjectId='33333333-3333-4333-8333-333333333333';
  const target=(action:string,patch:Record<string,string>={})=>venueDestination(parseNotifications({
    items:[notification({type:'venue_update',venueId,eventId,venueObjectId,venueAction:action,...patch})]
  }).items[0]!);
  for (const action of ['invitation','claim']) {
    assert.deepEqual(target(action),{kind:'clubs',params:{inbox:'1',object:venueObjectId}});
  }
  for(const action of ['request','club']) {
    assert.deepEqual(target(action),{kind:'clubs',params:{workspace:venueId,tool:'requests',object:venueObjectId}});
  }
  assert.deepEqual(target('edition'),{kind:'edition',eventId});
  assert.deepEqual(target('request',{venueId:'?spoof=1',venueObjectId:'../'}),{kind:'clubs',params:{inbox:'1',object:undefined}});
  assert.equal(target('edition',{eventId:'https://example.invalid'}).kind,'clubs');
});

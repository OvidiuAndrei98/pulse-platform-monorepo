import type { components } from '@packages/api-client/schema';
import {isOutingId} from '@packages/app-core/outings/model';
import { isEventChange } from '@packages/app-core/notifications/content';
export type Notification = components['schemas']['NotificationResponse'];
export type NotificationList = components['schemas']['NotificationListResponse'];
export type NotificationPeriod = 'today' | 'yesterday' | 'week' | 'month' | 'earlier';

export function groupNotifications(items: readonly Notification[], now = Date.now()) {
  const date = new Date(now);
  const boundary = (days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - days).getTime();
  const periods = [
    ['today', boundary(0)], ['yesterday', boundary(1)], ['week', boundary(6)], ['month', boundary(29)], ['earlier', -Infinity],
  ] as const;
  const rows = new Map<NotificationPeriod, Notification[]>(periods.map(([key]) => [key, []]));
  for (const item of [...items].sort((a, b) => Date.parse(b.activityAt ?? b.createdAt) - Date.parse(a.activityAt ?? a.createdAt) || b.id.localeCompare(a.id))) {
    const timestamp = Date.parse(item.activityAt ?? item.createdAt);
    if (!Number.isFinite(timestamp)) continue;
    const period = periods.find(([, start]) => timestamp >= start)![0];
    rows.get(period)!.push(item);
  }
  return periods.flatMap(([key]) => rows.get(key)!.length ? [{ key, data: rows.get(key)! }] : []);
}

export function parseNotifications(value: unknown): NotificationList {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid notifications');
  const row = value as Record<string, unknown>;
  if (row.items != null && !Array.isArray(row.items)) throw new Error('Invalid notifications');
  const unique = new Map<string, Notification>();
  for (const item of (row.items ?? []) as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Notification;
    if (entry.type?.startsWith('safety_')) continue;
    if (typeof entry.id !== 'string' || !entry.id || typeof entry.type !== 'string' || typeof entry.title !== 'string' || typeof entry.body !== 'string' || typeof entry.createdAt !== 'string' || !Number.isFinite(Date.parse(entry.createdAt)) || typeof entry.isRead !== 'boolean') continue;
    const text = (value: unknown) => typeof value === 'string' && value ? value : undefined;
    const version = Number.isSafeInteger(entry.activityVersion) && entry.activityVersion > 0 ? entry.activityVersion : 0;
    if ((unique.get(entry.id)?.activityVersion ?? 0) > version) continue;
    unique.set(entry.id, { id: entry.id, type: entry.type, title: entry.title, body: entry.body, createdAt: entry.createdAt, isRead: entry.isRead,
      activityAt: entry.activityAt && Number.isFinite(Date.parse(entry.activityAt)) ? entry.activityAt : entry.createdAt,
      activityVersion: version, friendRequestId: isOutingId(entry.friendRequestId) ? entry.friendRequestId : undefined,
      venueAction: ['edition','request','invitation','claim','club'].includes(entry.venueAction ?? '') ? entry.venueAction : undefined,
      venueId: isOutingId(entry.venueId) ? entry.venueId : undefined,
      venueObjectId: isOutingId(entry.venueObjectId) ? entry.venueObjectId : undefined,
      eventTitle: text(entry.eventTitle), eventImageUrl: text(entry.eventImageUrl),
      eventChange: text(entry.eventChange?.ro) && text(entry.eventChange?.en) ? entry.eventChange : undefined,
      friendCount: Number.isSafeInteger(entry.friendCount) && entry.friendCount! > 0 ? entry.friendCount : undefined,
      friends: Array.isArray(entry.friends) ? entry.friends.filter(friend => friend && text(friend.id) && text(friend.username)).slice(0, 2) : undefined,
      actorId: text(entry.actorId), actorUsername: text(entry.actorUsername), actorAvatarUrl: text(entry.actorAvatarUrl), eventId: text(entry.eventId),groupId:isOutingId(entry.groupId)?entry.groupId:undefined,outingPlanId:isOutingId(entry.outingPlanId)?entry.outingPlanId:undefined });
  }
  const items = [...unique.values()];
  const visibleUnread = items.filter(item => !item.isRead).length;
  return { items, ...(typeof row.readSnapshot === 'string' ? {readSnapshot: row.readSnapshot} : {}),
    unreadCount: typeof row.unreadCount === 'number' && Number.isSafeInteger(row.unreadCount) ? Math.max(visibleUnread, row.unreadCount) : visibleUnread };
}

export function markNotificationRead(current: NotificationList | undefined, id: string, version?: number): NotificationList | undefined {
  if (!current || !current.items.some(item => item.id === id && !item.isRead && (item.activityVersion ?? 0) === (version ?? 0))) return current;
  return { ...current, items: current.items.map(item => item.id === id ? { ...item, isRead: true } : item), unreadCount: Math.max(0, current.unreadCount - 1) };
}

export function removeNotifications(current: NotificationList | undefined, ids: readonly string[]): NotificationList | undefined {
  if (!current || !ids.length) return current;
  const removed = new Set(ids), items = current.items.filter(item => !removed.has(item.id));
  const unreadRemoved = current.items.filter(item => removed.has(item.id) && !item.isRead).length;
  return items.length === current.items.length ? current : { ...current, items, unreadCount: Math.max(0, current.unreadCount - unreadRemoved) };
}

export function notificationDestination(item: Notification) {
  if (item.groupId) return item.outingPlanId?{kind:'outing' as const,id:item.outingPlanId,groupId:item.groupId}:{kind:'group' as const,id:item.groupId};
  if (item.type.startsWith('safety_')) return null;
  if (item.eventId) return { kind:'event' as const,id:item.eventId };
  if (isEventChange(item.type)) return null;
  return item.actorId ? { kind: 'profile' as const, id: item.actorId } : null;
}

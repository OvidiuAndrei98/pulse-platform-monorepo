import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useIsFocused } from '@react-navigation/native';
import { reconcileFriendRequestNotices } from '@packages/app-core/notifications/content';
import { accountApi, useAuth } from '../auth/AuthProvider';
import { queryClient } from '../data/queries';
import { parseFriends } from '../social/data';
import { parseNotifications, markNotificationRead, type Notification, type NotificationList } from './data';

export function useNotifications() {
  const { user, controller } = useAuth('account'), focused = useIsFocused(), id = user?.id;
  const key = ['notifications', id];
  const query = useQuery({ queryKey: key, enabled: !!id, staleTime: 30_000, refetchInterval: focused ? 30_000 : false, refetchIntervalInBackground: false,
    queryFn: async ({ signal }) => reconcileFriendRequestNotices(
      parseNotifications(await accountApi('/notifications', { signal })),
      async () => parseFriends(await accountApi('/friends/requests', { signal })),
    ) });
  const [actionError, setActionError] = useState(false), pending = useRef(new Set<string>()), revision = useRef(0);
  const [markingAll, setMarkingAll] = useState(false), allPending = useRef<object | null>(null);
  useEffect(() => { revision.current++; pending.current = new Set(); allPending.current = null; setMarkingAll(false); setActionError(false); return () => { revision.current++; allPending.current = null; }; }, [id]);
  const markRead = async (item: Notification) => {
    const token = controller.getToken(), generation = revision.current, running = pending.current;
    const observation = item.id + ':' + (item.activityVersion ?? 0);
    if (!id || !token || item.isRead || running.has(observation)) return;
    running.add(observation); setActionError(false);
    const currentSession = () => revision.current === generation && controller.getToken() === token && controller.getSnapshot().user?.id === id;
    try {
      await accountApi('/notifications/' + encodeURIComponent(item.id) + '/read', { method: 'POST', token,
        body: { activityVersion: item.activityVersion ?? 0 } });
      if (!currentSession()) return;
      // An older poll cannot revert a successful read or decrement it twice.
      await queryClient.cancelQueries({ queryKey: key });
      if (!currentSession()) return;
      queryClient.setQueryData<NotificationList>(key, current => markNotificationRead(current, item.id, item.activityVersion));
      void queryClient.invalidateQueries({ queryKey: key });
    } catch { if (currentSession()) setActionError(true); }
    finally { running.delete(observation); }
  };
  const markAllRead = async () => {
    const token = controller.getToken(), generation = revision.current;
    const snapshot = query.data?.readSnapshot;
    if (!id || !token || allPending.current) return;
    const currentSession = () => revision.current === generation && controller.getToken() === token;
    const operation = {};
    allPending.current = operation; setMarkingAll(true); setActionError(false);
    try {
      await accountApi('/notifications/read-all', { method: 'POST', token, body: snapshot ? { snapshot } : undefined });
      if (!currentSession()) return;
      await queryClient.cancelQueries({ queryKey: key });
      if (!currentSession()) return;
      // Refetch the authoritative count: new notifications may have arrived
      // during this write, and the unread total can extend beyond the first page.
      await query.refetch({ throwOnError: true });
    } catch { if (currentSession()) setActionError(true); }
    finally { if (allPending.current === operation) { allPending.current = null; setMarkingAll(false); } }
  };
  return { ...query, actionError, markRead, markingAll, markAllRead };
}

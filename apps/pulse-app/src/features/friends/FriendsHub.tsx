"use client";
import { useRef, useState } from 'react';
import { SquarePen, UsersRound } from 'lucide-react';
import { useHydratedTranslation as useTranslation } from '@/lib/useHydratedTranslation';
import type { LinkProps } from 'next/link';
import { User, type PublicProfile } from '@/core/DataProvider';
import { useDataProvider } from '@/core/DataProviderContext';
import { useCachedClientQuery } from '@/lib/useCachedClientQuery';
import { useFeedbackAction } from '@/lib/useFeedbackAction';
import {GroupsSection} from '@/features/groups/GroupRows';
import { ActionLink, IconButton } from '@/components/ui/ActionButton';
import { StatusNotice } from '@/components/ui/StatusNotice';
import { FriendsSheet } from '@/components/social/FriendsSheet';
import s from './friends.module.css';

export default function FriendsHub() {
  const auth = useDataProvider();
  return <FriendsContent key={auth.user?.properties.id ?? 'guest'} />;
}
function FriendsContent() {
  const {user, loading, isOrganizer, getToken} = useDataProvider(), {t} = useTranslation();
  const friends = User.useFriends(isOrganizer ? undefined : user);
  const requests = useCachedClientQuery<PublicProfile[]>(user && !isOrganizer ? 'friend-requests:' + user.properties.id : null, () => user!.getFriendRequests(), []);
  const [open, setOpen] = useState(false), [responding, setResponding] = useState<string | null>(null);
  const feedback = useFeedbackAction(), busy = useRef(false), current = useRef({user, getToken}); current.current = {user, getToken};
  const requestCount = requests.data.length;
  const lastNavigation = useRef(0);
  const guardNavigation: LinkProps['onNavigate'] = event => {
    const now = performance.now();
    if (lastNavigation.current && now - lastNavigation.current < 500) event.preventDefault();
    else lastNavigation.current = now;
  };
  const friendListLabel = requestCount ? `${t('friendsHub.manage')}, ${t('friendsHub.requests', {count: requestCount})}` : t('friendsHub.manage');
  const respond = async (request: PublicProfile, status: 'accepted' | 'declined') => {
    if (!user || busy.current) return;
    const id = request.id;
    const actor = user.properties.id, token = getToken(); busy.current = true; setResponding(id);
    await feedback.run(async () => {
      try {
        await user.respondToFriendRequest(id, status, request.friendRequestId);
        if (current.current.user?.properties.id !== actor || current.current.getToken() !== token) return;
        requests.setData(rows => rows.filter(row => row.id !== id)); friends.refresh();
      } catch (error) { void requests.retry(); throw error; } finally { busy.current = false; setResponding(null); }
    });
  };
  return <main className={s.page} data-testid="friends-hub">
    <header className={s.header}>
      <h1>{t('friendsHub.title')}</h1>
      {user && !isOrganizer && <div className={s.headerActions}>
        <IconButton label={friendListLabel} className={s.circle} onClick={() => setOpen(true)} data-testid="friends-manage">
          <UsersRound size={21} aria-hidden />
          {requestCount > 0 && <span className={s.requestDot} aria-hidden />}
        </IconButton>
        <ActionLink tone="secondary" className={`ui-icon-button ${s.circle} ${s.compose}`} data-testid="friends-new-plan" href="/groups?new=1" aria-label={t('groups.create')} onNavigate={guardNavigation}>
          <SquarePen size={21} aria-hidden />
        </ActionLink>
      </div>}
    </header>
    {loading ? <StatusNotice kind="loading" title={t('common.loading')} /> : !user ? <div className={s.empty}><p>{t('friendsHub.guestHint')}</p><ActionLink href="/login?returnTo=%2Ffriends">{t('social.signIn')}</ActionLink></div> : isOrganizer ? <div className={s.empty}><p>{t('friendsHub.organizer')}</p><ActionLink href="/feed">{t('nav.feed')}</ActionLink></div> : <>
      <GroupsSection onNavigate={guardNavigation}/>
      <FriendsSheet open={open} onOpenChange={setOpen} friends={friends.friends} loading={friends.friendsLoading} error={!!friends.friendsError} onRetry={friends.refresh} requests={requests.data} requestsLoading={requests.pending} requestsError={!!requests.error} onRetryRequests={requests.retry} respondingId={responding} onRespond={respond} />
    </>}
  </main>;
}

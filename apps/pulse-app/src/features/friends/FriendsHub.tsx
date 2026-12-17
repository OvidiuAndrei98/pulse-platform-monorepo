"use client";
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, SquarePen, UsersRound } from 'lucide-react';
import { useHydratedTranslation as useTranslation } from '@/lib/useHydratedTranslation';
import type { LinkProps } from 'next/link';
import { User, type PublicProfile } from '@/core/DataProvider';
import { useDataProvider } from '@/core/DataProviderContext';
import { useCachedClientQuery } from '@/lib/useCachedClientQuery';
import { useFeedbackAction } from '@/lib/useFeedbackAction';
import {GroupAvatars,GroupsSection} from '@/features/groups/GroupRows';
import {GroupSheet} from '@/features/groups/GroupSheet';
import {pickerPath} from '@/features/groups/GroupManagement';
import {useGroups} from '@/features/groups/useGroups';
import {friendsAlerts,friendsPromptKey,isFriendsInboxEmpty,shouldOfferFriendsProposal,singleFriendsGroup} from '@packages/app-core/social/friendsOutings';
import {conversationTitle} from '@packages/app-core/social/groupPresentation';
import { ActionButton, ActionLink, IconButton } from '@/components/ui/ActionButton';
import { StatusNotice } from '@/components/ui/StatusNotice';
import { FriendsSheet } from '@/components/social/FriendsSheet';
import {FriendsProposal,FriendsStarter,OutingHighlight} from './FriendsHighlights';
import s from './friends.module.css';

export default function FriendsHub() {
  return <FriendsEntry manage={false}/>;
}

export function FriendListLink() {
  return <FriendsEntry manage/>;
}

function FriendsEntry({manage}: {manage:boolean}) {
  const auth = useDataProvider();
  return <FriendsContent key={auth.user?.properties.id ?? 'guest'} manage={manage} />;
}
function FriendsContent({manage}: {manage: boolean}) {
  const {user, loading, isOrganizer, getToken} = useDataProvider(), {t} = useTranslation();
  const model=useGroups(undefined,undefined,true),router=useRouter(),actor=user?.properties.id;
  const friends = User.useFriends(isOrganizer ? undefined : user);
  const requests = useCachedClientQuery<PublicProfile[]>(user && !isOrganizer ? 'friend-requests:' + user.properties.id : null, () => user!.getFriendRequests(), []);
  const [open, setOpen] = useState(manage), [responding, setResponding] = useState<string | null>(null);
  const [panel,setPanel]=useState<'outings'|'chooseGroup'|null>(null),[dismissed,setDismissed]=useState<boolean>();
  useEffect(()=>{
    if(!actor)return;
    try{setDismissed(!!localStorage.getItem(friendsPromptKey(actor)))}catch{setDismissed(false)}
  },[actor]);
  const feedback = useFeedbackAction(), busy = useRef(false), current = useRef({user, getToken}); current.current = {user, getToken};
  const requestCount = requests.data.length;
  const lastNavigation = useRef(0);
  const guardNavigation: LinkProps['onNavigate'] = event => {
    const now = performance.now();
    if (lastNavigation.current && now - lastNavigation.current < 500) event.preventDefault();
    else lastNavigation.current = now;
  };
  const friendListLabel = requestCount ? `${t('friendsHub.manage')}, ${t('friendsHub.requests', {count: requestCount})}` : t('friendsHub.manage');
  const summary=model.friendsSummary,next=summary.items[0],accepted=model.groups.filter(group=>group.status==='accepted');
  const now=model.store.now(),alerts=friendsAlerts(summary.alerts);
  const single=singleFriendsGroup(model);
  const inboxEmpty=!!user&&!loading&&!isOrganizer&&isFriendsInboxEmpty(model.groups.length,model.hasLoadedList,model.groupsHasMore,model.listError,!!next);
  const proposed=shouldOfferFriendsProposal(model.groups.length,accepted.length,model.hasLoadedList&&!model.groupsHasMore&&!model.listError&&summary.loaded&&!summary.error&&dismissed!==undefined,!!next,dismissed===true);
  const dismiss=()=>{setDismissed(true);try{if(actor)localStorage.setItem(friendsPromptKey(actor),'1')}catch{/* Storage is optional in private mode. */}};
  const openPicker=(id:string)=>router.push(pickerPath(id,'friends'));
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
  const removeFriend = async (id: string) => {
    if (!user || busy.current) return;
    busy.current = true;
    setResponding(id);
    try {
      await feedback.run(() => user.removeFriend(id), t('friends.removeFailed'));
    } finally {
      busy.current = false;
      setResponding(null);
    }
  };
  return <main className={inboxEmpty?`${s.page} ${s.emptyPage}`:s.page} data-testid="friends-hub">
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
      {alerts.length>0&&<div className={s.section} data-testid="friends-private-alerts">
        {alerts.map(alert=><ActionLink key={alert.key} tone="ghost" size="compact" onNavigate={guardNavigation}
          href={alert.orders?'/users/me/invoices':'/users/me/tickets'}>{t(alert.label)}</ActionLink>)}
      </div>}
      {!summary.loaded&&!summary.error&&model.hasLoadedList&&accepted.length>0&&<SummaryPlaceholder/>}
      {!!next&&actor&&<section className={s.section} data-testid="friends-next-outing">
        <div className={s.sectionHead}><h2>{t('friendsHub.nextOuting')}</h2>
          {(summary.hasMore||summary.items.length>1)&&<ActionButton tone="ghost" size="compact" data-testid="friends-see-all-outings" onClick={()=>setPanel('outings')}>{t('friendsHub.seeAll')}</ActionButton>}
        </div>
        <OutingHighlight item={next} actor={actor} now={now} onNavigate={guardNavigation}/>
      </section>}
      {summary.error&&!inboxEmpty&&model.hasLoadedList&&<StatusNotice kind="error" title={t('friendsHub.couldntLoadOutings')} action={()=>void model.store.loadFriendsOutings()} actionLabel={t('common.retry')}/>}
      {inboxEmpty?<FriendsStarter withoutFriends={!friends.friendsLoading&&!friends.friendsError&&!friends.friends.length} onNavigate={guardNavigation}/>
        :<GroupsSection model={model} onNavigate={guardNavigation} single={!!single}/>}
      {single ? summary.loaded&&!summary.error&&!next&&<FriendsProposal group={conversationTitle(single,actor,true)}
        open={()=>router.push('/groups/'+single.id+'/outings/new?from=friends')}/>
        : proposed&&<FriendsProposal open={()=>accepted.length===1?openPicker(accepted[0]!.id):setPanel('chooseGroup')} dismiss={dismiss}/>}
      {panel&&actor&&<GroupSheet title={t(panel==='outings'?'friendsHub.outings':'friendsHub.chooseGroup')}
        testId={panel==='outings'?'friends-outings-sheet':'friends-proposal-groups'} onClose={()=>setPanel(null)}>
        {panel==='outings'?<>
          {summary.items.map(item=><OutingHighlight key={item.groupId+'/'+item.outingId} item={item} actor={actor} now={now} compact onNavigate={guardNavigation}/>)}
          {summary.hasMore&&<ActionButton tone="ghost" disabled={summary.loadingMore} onClick={()=>void model.store.loadMoreFriendsOutings()}>{t('feed.loadMore')}</ActionButton>}
          {summary.error&&<StatusNotice kind="error" title={t('friendsHub.couldntLoadOutings')} action={()=>void model.store.loadFriendsOutings()} actionLabel={t('common.retry')}/>}
          {!summary.loaded&&!summary.error&&<SummaryPlaceholder/>}
          {summary.loaded&&!summary.items.length&&!summary.error&&<p className={s.meta}>{t('outings.empty')}</p>}
        </>:accepted.map(group=><ActionLink key={group.id} tone="ghost" href={pickerPath(group.id,'friends')}
            className={s.chooseGroup} data-testid={'friends-proposal-group-'+group.id} onNavigate={guardNavigation}>
            <GroupAvatars group={group}/><span>{conversationTitle(group,actor,true)}</span><ChevronRight size={18} aria-hidden/>
          </ActionLink>)}
      </GroupSheet>}
      <FriendsSheet open={open} onOpenChange={value => {
        setOpen(value);
        if (!value && manage) router.replace('/friends');
      }} onRemove={removeFriend} friends={friends.friends} loading={friends.friendsLoading} error={!!friends.friendsError} onRetry={friends.refresh} requests={requests.data} requestsLoading={requests.pending} requestsError={!!requests.error} onRetryRequests={requests.retry} respondingId={responding} onRespond={respond} />
    </>}
  </main>;
}

function SummaryPlaceholder() {
  const {t}=useTranslation();
  return <div role="status" aria-label={t('common.loading')} className={s.summaryPlaceholder}/>;
}

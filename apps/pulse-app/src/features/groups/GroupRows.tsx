"use client";
import Link, {type LinkProps} from 'next/link';
import {useTranslation} from 'react-i18next';
import type {FriendGroup} from '@packages/app-core/social/groups';
import {groupMembershipCounts} from '@packages/app-core/social/groups';
import {conversationTitle,conversationPreview,friendsInboxGroups} from '@packages/app-core/social/groupPresentation';
import {useDataProvider} from '@/core/DataProviderContext';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import {ActionButton,ActionLink} from '@/components/ui/ActionButton';
import {StatusNotice} from '@/components/ui/StatusNotice';
import {useGroups} from './useGroups';
import s from './groups.module.css';

export function GroupAvatars({group}:{group:FriendGroup}){
 const {user}=useDataProvider();
 const members=[...group.members.filter(member=>member.status==='accepted'&&member.userId!==user?.properties.id),...group.members.filter(member=>member.status==='pending')];
 if(!members.length)members.push(...group.members);
 return <span className={s.avatarStack} aria-hidden>{members.slice(0,2).map(member=><MemberAvatar key={member.userId} name={member.username} uri={member.avatarUrl} userId={member.userId}/>)}</span>;
}
export function GroupMemberCaption({group}:{group:FriendGroup}){const {t}=useTranslation(),counts=groupMembershipCounts(group);return <>{t('groups.members',{count:counts.accepted})}{counts.pending>0?' · '+t('groups.invitedCount',{count:counts.pending}):''}</>}
export function GroupRow({group,href,overview=false,onNavigate}:{group:FriendGroup;href?:string;overview?:boolean;onNavigate?:LinkProps['onNavigate']}){
 const {t,i18n}=useTranslation(),{user}=useDataProvider(),time=Date.parse(group.activityAt??''),today=new Date().toDateString();
 const stamp=Number.isFinite(time)?new Intl.DateTimeFormat(i18n.language,new Date(time).toDateString()===today?{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}:{day:'numeric',month:'short'}).format(time):'';
 return <Link className={s.groupRow} data-overview={overview||undefined} data-unread={group.status==='accepted'&&group.unread>0} href={href??'/groups/'+group.id} scroll={overview?false:undefined} onNavigate={onNavigate} data-testid={'group-row-'+group.id}><GroupAvatars group={group}/><span className={s.grow}><span className={s.conversationTop}><strong className={s.ellipsis}>{conversationTitle(group,user?.properties.id,overview)}</strong>{group.status==='accepted'&&stamp&&<time data-testid={overview?'friends-group-time':undefined} dateTime={group.activityAt}>{stamp}</time>}</span><span className={`${s.muted} ${s.ellipsis}`} style={{display:'block'}}>{conversationPreview(group,i18n.language,(key,values)=>String(t(key,values)))}</span></span>{group.status==='accepted'&&group.unread>0&&<span className={s.badge}>{group.unread>99?'99+':group.unread}</span>}</Link>;
}
export function GroupsSection({model,onNavigate,single}:{model:ReturnType<typeof useGroups>;onNavigate:LinkProps['onNavigate'];single?:boolean}){
 const {t}=useTranslation();
 const preview=friendsInboxGroups(model.groups);
 const waitingForGroupList=!model.hasLoadedList;
 return <section className={s.friendsGroups} aria-label={t('friendsHub.conversations')}>
  {waitingForGroupList
    ? model.listError
      ? <StatusNotice kind="error" title={t(model.listError)} action={()=>void model.store.load()} actionLabel={t('common.retry')}/>
      : <div role="status" aria-label={t('common.loading')} className={s.friendsGroupPlaceholder} data-testid="friends-groups-loading"><span/><span><i/><i/></span></div>
    : preview.length>0
      ? <>{!single&&<h2 data-testid="friends-conversations-title" className={s.conversationsTitle}>{t('friendsHub.conversations')}</h2>}<div className={s.friendsInbox} data-testid="friends-conversations">
          {preview.map(group=><GroupRow key={group.id} group={group} overview onNavigate={onNavigate}/>)}
          {model.groupsHasMore&&<ActionButton tone="ghost" disabled={model.groupsLoadingMore} onClick={()=>void model.store.loadMoreGroups()}>{t('feed.loadMore')}</ActionButton>}
        </div>{model.listError&&<StatusNotice kind="error" title={t(model.listError)} action={()=>void model.store.load()} actionLabel={t('common.retry')}/>}</>
      : model.listError?<StatusNotice kind="error" title={t(model.listError)} action={()=>void model.store.load()} actionLabel={t('common.retry')}/>:null}
 </section>;
}

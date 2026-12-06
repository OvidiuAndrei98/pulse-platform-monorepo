"use client";
import {useState} from 'react';
import Link,{type LinkProps} from 'next/link';
import {ArrowRight,CalendarDays,ChevronRight,X} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {FriendsOuting} from '@packages/app-core/social/friendsOutings';
import {friendsOutingPresentation} from '@packages/app-core/social/groupPresentation';
import {ActionButton,ActionLink,IconButton} from '@/components/ui/ActionButton';
import {SearchPopover} from '@/components/SearchPopover';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import s from './friends.module.css';

export function OutingHighlight({item,actor,compact=false,onNavigate}:{item:FriendsOuting;actor:string;compact?:boolean;onNavigate?:LinkProps['onNavigate']}){
  const {t,i18n}=useTranslation(),content=friendsOutingPresentation(item,actor,i18n.language,(key,values)=>String(t(key,values)));
  const [failed,setFailed]=useState<string>(),src=item.destination?.imageUrl;
  const photo=!compact&&src&&failed!==src,live=item.stage==='ongoing';
  return <Link href={'/groups/'+item.groupId+'/outings/'+item.outingId+'?from=friends'}
    data-testid={compact?'friends-outing-'+item.outingId:'friends-next-outing-card'} onNavigate={onNavigate}
    className={s.outingCard} data-compact={compact||undefined} data-chosen={!compact&&!!item.destination} data-photo={!!photo}
    aria-label={[live?t('friendsHub.happening'):'',content.title,content.date,content.group].filter(Boolean).join(', ')}>
    {photo?<><img className={s.outingPhoto} src={src} alt="" onError={()=>setFailed(src)}/><span className={s.outingFade} aria-hidden/></>
      :<span className={s.symbol}><CalendarDays size={20} aria-hidden/></span>}
    <span className={s.outingCopy}>
      <span className={s.meta}>{[live?t('friendsHub.happening'):'',content.date].filter(Boolean).join(' · ')}</span>
      <strong>{content.title}</strong>
      <span className={s.groupLine}>
        {!compact&&item.members.length>0&&<span className={s.friendAvatars} aria-label={t('friendsHub.groupMembers')+': '+content.members}>
          {item.members.slice(0,3).map(member=><MemberAvatar key={member.userId} name={member.username} uri={member.avatarUrl}/>)}
        </span>}
        <span className={s.meta}>{content.group}</span>
      </span>
      {!compact&&item.stage==='replace_destination'&&<span className={s.meta}>{t('friendsHub.replaceHint')}</span>}
    </span>
    <ChevronRight className={s.chevron} size={19} aria-hidden/>
  </Link>;
}

export function FriendsStarter({withoutFriends,onNavigate}:{withoutFriends:boolean;onNavigate:LinkProps['onNavigate']}){
  const {t}=useTranslation();
  return <div className={s.starterSlot}>
    <section className={s.starter} data-testid="friends-empty">
      <svg width="132" height="118" viewBox="0 0 132 118" aria-hidden="true" focusable="false">
        <path d="M59 13H97Q119 13 119 35V53Q119 75 97 75H91L100 87Q102 90 98 89L75 75H59Q37 75 37 53V35Q37 13 59 13Z" fill="var(--ui-surface)" stroke="var(--border)"/>
        <path d="M35 38H74Q96 38 96 60V76Q96 98 74 98H52L32 108Q29 110 30 106L33 98Q13 97 13 76V60Q13 38 35 38Z" fill="var(--ui-raised)" stroke="var(--border)"/>
        <circle cx="40" cy="68" r="3.5" fill="var(--muted-foreground)"/><circle cx="54" cy="68" r="3.5" fill="var(--muted-foreground)"/><circle cx="68" cy="68" r="3.5" fill="var(--primary)"/>
      </svg>
      <h2>{t('friendsHub.emptyTitle')}</h2>
      <p>{t(withoutFriends?'friendsHub.emptyNoFriends':'friendsHub.emptyHint')}</p>
      <div className={s.starterAction}>{withoutFriends?<SearchPopover triggerLabel={t('friendsHub.find')}/>:<ActionLink href="/groups?new=1" data-testid="friends-create-empty" onNavigate={onNavigate}>{t('groups.create')}</ActionLink>}</div>
    </section>
  </div>;
}

export function FriendsProposal({open,dismiss}:{open:()=>void;dismiss:()=>void}){
  const {t}=useTranslation();
  return <section className={s.prompt} data-testid="friends-proposal-prompt">
    <div className={s.promptHead}><div><h2>{t('friendsHub.planTitle')}</h2><p>{t('friendsHub.planHint')}</p></div>
    <IconButton data-testid="friends-dismiss-proposal" tone="ghost" label={t('friendsHub.dismiss')} className={s.dismiss} onClick={dismiss}><X size={18}/></IconButton></div>
    <ActionButton tone="ghost" size="compact" className={s.promptAction} data-testid="friends-propose-event" onClick={open}>{t('friendsHub.propose')} <ArrowRight size={16} aria-hidden/></ActionButton>
  </section>;
}

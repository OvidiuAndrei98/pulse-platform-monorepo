"use client";
import {useState} from 'react';
import Link,{type LinkProps} from 'next/link';
import {ArrowRight,CalendarDays,CalendarPlus,ChevronRight,ImageIcon,Plus,Ticket,X} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {FriendsOuting} from '@packages/app-core/social/friendsOutings';
import {friendsHighlight} from '@packages/app-core/social/friendsOutings';
import {ActionButton,ActionLink,IconButton} from '@/components/ui/ActionButton';
import {SearchPopover} from '@/components/SearchPopover';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import s from './friends.module.css';

function OutingCover({uri}:{uri?:string}){
  const [failed,setFailed]=useState<string>();
  return <span className={s.outingThumb} data-testid="friends-outing-cover">
    {uri&&failed!==uri?<img src={uri} alt="" onError={()=>setFailed(uri)}/>:<ImageIcon size={18}/>}
  </span>;
}

export function OutingHighlight({item,actor,now,compact=false,onNavigate}:{item:FriendsOuting;actor:string;now:number;compact?:boolean;onNavigate?:LinkProps['onNavigate']}){
  const {t,i18n}=useTranslation(),content=friendsHighlight(item,actor,i18n.language,(key,values)=>String(t(key,values)),now);
  const [failed,setFailed]=useState<string>(),src=item.destination?.imageUrl;
  const hero=!compact&&!!item.destination;
  const href='/groups/'+item.groupId+'/outings/'+item.outingId+'?from=friends';
  return <Link href={href} data-testid={compact?'friends-outing-'+item.outingId:'friends-next-outing-card'}
    onNavigate={onNavigate} className={s.highlight} aria-label={content.label}>
    {hero?<><span className={s.poster}>
      {src&&failed!==src&&<img className={s.outingPhoto} src={src} alt="" onError={()=>setFailed(src)}/>}
      <span className={s.outingFade} aria-hidden/>
      <span className={s.pills}>
        <span><CalendarDays size={14} aria-hidden/>{content.date}</span>
        {content.ticket&&<span><Ticket size={15} aria-hidden/>{content.ticket}</span>}
      </span>
      <span className={s.posterTitle}>
        <span className={s.outingCopy}><strong>{content.title}</strong>{content.venue&&<span>{content.venue}</span>}</span>
        <ChevronRight className={s.chevron} size={19} aria-hidden/>
      </span>
    </span>
    <span className={s.groupLine}>
      {content.avatars.length>0&&<span className={s.friendAvatars} aria-hidden>
        {content.avatars.map(person=><MemberAvatar key={person.userId} name={person.username} uri={person.avatarUrl} userId={person.userId}/>)}
      </span>}
      <span className={s.meta}>{content.groupLine}</span><span className={s.accent}>{content.action}</span>
    </span>
    {content.conflict&&<span className={s.meta}>{content.conflict}</span>}</>:<span className={s.outingCard} data-compact={compact||undefined}>
      {content.covers.length ? <span data-testid="friends-outing-covers" aria-hidden className={s.outingCovers}>
        {content.covers.map((uri,index)=><OutingCover key={index} uri={uri}/>)}
      </span>:<span className={s.symbol} aria-hidden><span>{content.weekday}</span><strong>{content.day}</strong></span>}
      <span className={s.outingCopy}>
        <span className={s.meta}>{content.groupLine}</span>
        <strong>{content.title}</strong>
        {compact&&item.destination?<span className={s.meta}>{[content.date,content.ticket,item.needsReconfirmation&&content.action,content.conflict].filter(Boolean).join(' · ')}</span>:<span className={s.accent}>
          {content.propose&&<Plus size={14} aria-hidden/>}{content.action}
        </span>}
      </span>
      <ChevronRight className={s.chevron} size={19} aria-hidden/>
    </span>}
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

export function FriendsProposal({open,dismiss,group}:{open:()=>void;dismiss?:()=>void;group?:string}){
  const {t}=useTranslation();
  if(group!==undefined)return <section className={s.solo} data-testid="friends-proposal-prompt">
    <CalendarPlus size={23} aria-hidden/>
    <h2>{t('groups.whereNext')}</h2>
    <p>{t('groups.nextIdea',{group})}</p>
    <ActionButton data-testid="friends-propose-event" onClick={open}>{t('groups.newOutingAction')}</ActionButton>
  </section>;
  return <section className={s.prompt} data-testid="friends-proposal-prompt">
    <div className={s.promptHead}><div><h2>{t('friendsHub.planTitle')}</h2><p>{t('friendsHub.planHint')}</p></div>
    <IconButton data-testid="friends-dismiss-proposal" tone="ghost" label={t('friendsHub.dismiss')} className={s.dismiss} onClick={dismiss}><X size={18}/></IconButton></div>
    <ActionButton tone="ghost" size="compact" className={s.promptAction} data-testid="friends-propose-event" onClick={open}>{t('friendsHub.propose')} <ArrowRight size={16} aria-hidden/></ActionButton>
  </section>;
}

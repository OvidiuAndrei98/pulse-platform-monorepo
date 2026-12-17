"use client";
import type {ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import Link from 'next/link';
import {ArrowRight, CalendarDays, ChevronRight, Plus} from 'lucide-react';
import {groupEventDate, type SharedEventEntry} from '@packages/app-core/social/groupPresentation';
import {sharedCover, type OutingCollectionRow, type CollectionMonth} from '@packages/app-core/social/groupCollections';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import {GroupSheet} from './GroupSheet';
import s from './groupCollections.module.css';

export function MonthHeading({month}: {month: CollectionMonth}) {
  return month ? <div className={s.month}><h2>{month.month}</h2><span>{month.year}</span></div> : null;
}

function Poster({uri}: {uri?: string}) {
  return uri ? <img src={uri} alt="" onError={e=>{e.currentTarget.hidden=true}}/> : null;
}

type RowProps={row:OutingCollectionRow; href:string; picker:string};
export function OutingRow({row,href,picker}:RowProps) {
  const {t}=useTranslation();
  const {plan,calendar,chosen,label,caption,compare,photos}=row;
  return <article className={s.card} style={row.primary?{boxShadow:"inset 0 0 0 1px #ff3a7370"}:undefined}>
    <Link href={href} data-testid={'group-outing-row-'+plan.id} className={s.outing}
      aria-label={[row.date,label,caption,...photos.map(p=>p.option.title+' '+p.votes)].filter(Boolean).join(', ')}>
      <span className={s.row}>
        {chosen?.imageUrl ? <span className={s.thumbnail}><Poster uri={chosen.imageUrl}/></span> :
          calendar ? <span className={s.calendar}>{calendar.weekday}<b>{calendar.day}</b></span> :
            <CalendarDays size={28} aria-hidden/>}
        <span className={s.copy}><strong>{label}</strong>
          <small>{[chosen?.imageUrl&&row.date,caption].filter(Boolean).join(' · ')}</small>
        </span>
        <ChevronRight size={17} aria-hidden/>
      </span>
      {compare&&<>
        <span className={s.photos}>
          {photos.map(({option,votes})=><span className={s.option} key={option.eventId+':'+option.sessionId}>
            <Poster uri={option.imageUrl}/><b>{option.title}</b><small>{votes}</small>
          </span>)}
        </span>
        <span className={s.row}>
          <span className={s.avatars}>
            {row.members.map(member=><MemberAvatar key={member.userId} name={member.username} uri={member.avatarUrl} userId={member.userId}/>)}
          </span>
          <span className={s.link}>{t('groups.infoVote')}<ArrowRight size={16} aria-hidden/></span>
        </span>
      </>}
    </Link>
    {row.suggest&&<Link href={picker} className={s.suggest} data-testid={'group-outing-suggest-'+plan.id}>
      <Plus size={16} aria-hidden/>{t('groups.proposeEvent')}
    </Link>}
  </article>;
}

type PosterProps = {
  entry: SharedEventEntry; cover: ReturnType<typeof sharedCover>; actions: ReactNode; restriction?: string;
  root: string; showSources: ()=>void;
};
export function SharedPoster({entry,cover,actions,restriction,root,showSources}: PosterProps) {
  const {t}=useTranslation();
  const event=entry.event!;
  return <div className={s.card}>
    <div className={s.event}>
      <Poster uri={event.imageUrl}/>
      <Link href={'/events/'+event.id} data-testid="group-shared-preview" className={s.preview}
        aria-label={[event.title,cover.date,cover.place,restriction].filter(Boolean).join(', ')}/>
      <div className={s.toolbar}>
        <span>{[cover.date,restriction].filter(Boolean).join(' · ')}</span>
        {actions}
      </div>
      <div className={s.title}><strong>{event.title}</strong><small>{cover.place}</small></div>
    </div>
    <div className={s.caption}>
      <button onClick={showSources} type="button" aria-label={t('groups.infoSources')+', '+cover.by} data-testid={'group-shared-by-'+entry.id}>
        <span className={s.avatars}>{cover.authors.map(author=>
          <MemberAvatar key={author.senderId} name={author.username} uri={author.avatarUrl} userId={author.senderId}/>)}</span>
        {cover.by}
      </button>
      {entry.outingId&&<Link href={root+'/outings/'+entry.outingId+'?from=events'} className={s.link}
        data-testid={'group-shared-outing-'+entry.id}>{t('groups.viewOuting')}<ChevronRight size={16} aria-hidden/></Link>}
    </div>
  </div>;
}

export function SharedSources({entry,close}:{entry: SharedEventEntry; close:()=>void}) {
  const {t,i18n}=useTranslation();
  return <GroupSheet title={t('groups.infoSources')} testId="group-shared-sources" onClose={close}>
    {(entry.sources??[entry]).map(message=><div key={message.id} className={s.row} data-testid={'group-source-'+message.id}>
      <MemberAvatar name={message.username||'–'} uri={message.avatarUrl} userId={message.senderId}/>
      <div className={s.copy}>
        <strong>{message.username||t('groups.infoUnknownSource')}</strong>
        <small>{groupEventDate(message.createdAt,i18n.language)}</small>
        {message.event&&<p>{message.event.title}</p>}
        {message.content&&<p>{message.content}</p>}
      </div>
    </div>)}
  </GroupSheet>;
}

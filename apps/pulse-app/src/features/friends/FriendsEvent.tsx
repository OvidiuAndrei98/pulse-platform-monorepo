"use client";
import {useTranslation} from 'react-i18next';
import type {FeedGroup} from '@packages/app-core/social/feedTypes';
import {friendsEventParticipation} from '@packages/app-core/social/groupPresentation';
import type {LinkProps} from 'next/link';
import {EventPreview} from '@/features/groups/EventPreview';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import s from './friends.module.css';

/** Only the authorized public social feed is used here, never a private group roster. */
export function FriendsEvent({item,feedLength,onNavigate}:{item:FeedGroup;feedLength:number;onNavigate:LinkProps['onNavigate']}){
 const {t}=useTranslation();
 const participation=friendsEventParticipation(item,feedLength,(key,values)=>String(t(key,values)));
 const id='friends-event-'+item.eventId;
 return <article className={s.friendEvent} data-testid={id}>
  <EventPreview variant="social" photoTestId={id+'-photo'} title={item.eventTitle} startTime={item.eventStartTime} imageUrl={item.eventBannerUrl} location={item.eventLocation} city={item.eventCity} href={'/events/'+item.eventId} onNavigate={onNavigate}>
   {participation&&<span className={s.friendContext}><span className={s.friendAvatars} aria-hidden>{item.actors.slice(0,3).map(actor=><MemberAvatar key={actor.actorId} name={actor.actorUsername} uri={actor.actorAvatarUrl} userId={actor.actorId}/>)}</span><span>{participation}</span></span>}
  </EventPreview>
 </article>;
}

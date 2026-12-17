"use client";
import {useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {CalendarPlus,Clock3,History,Ticket,UsersRound} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {chatEventCard} from '@packages/app-core/social/chatEventCard';
import {groupEventDate,groupNightDate} from '@packages/app-core/social/groupPresentation';
import {GroupActionError,type FriendGroup,type GroupMessage,type SharedEvent} from '@packages/app-core/social/groups';
import type {PlanningSession} from '@packages/app-core/outings/model';
import {ActionButton} from '@/components/ui/ActionButton';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import {PlanTicketRecipients} from '@/features/outings/PlanTicketRecipients';
import {DecisionPoll,EventPreference} from './DecisionPoll';
import {GroupSheet} from './GroupSheet';
import {useGroups} from './useGroups';
import s from './groups.module.css';
import previous from './previousPlan.module.css';

type Model=ReturnType<typeof useGroups>;
export function GroupEventReference({collectionView,event,message,group,model,compact=false,wasChosen=false}:{collectionView?:(actions:React.ReactNode,restriction?:string)=>React.ReactNode;event:SharedEvent;message?:GroupMessage;group:FriendGroup;model:Model;compact?:boolean;wasChosen?:boolean}){
 const {t:copy,i18n:{language}}=useTranslation(),router=useRouter(),actor=model.user?.properties.id,store=model.store;
 const [buying,setBuying]=useState(false),[broken,setBroken]=useState('');
 const onOuting=(id:string,action?:'move'|'reopen')=>router.push('/groups/'+group.id+'/outings/'+id+(action?'?action='+action:''));
 const pending=useRef(false),guard=useRef(0);
 const [working,setWorking]=useState(false),[slow,setSlow]=useState(false),[failure,setFailure]=useState(''),[choose,setChoose]=useState(false);

 const association=message?.outingId,hasPlan=group.outings.some(p=>p.id===association);
 const card=chatEventCard({event,message,group,actor,compact,wasChosen,language,copy,now:store.now(),timeZone:'Europe/Bucharest',offline:!!store.getSnapshot().readErrors[group.id]});
 useEffect(()=>{if(association&&!hasPlan)void store.loadPlan(group.id,association)},[association,hasPlan,group.id,store]);
 useEffect(()=>{if(!working)return;const timer=setTimeout(()=>setSlow(true),380);return()=>clearTimeout(timer)},[working]);
 const propose=async(night?:PlanningSession)=>{
  if(!card?.propose||!event||pending.current)return;
  if(card.matching?.chosenEventId){onOuting(card.matching.id);return}
  if(!night&&card.nights.length>1){setChoose(true);return}
  const when=night??card.nights[0];if(!when)return;
  pending.current=true;setWorking(true);setFailure('');
  try{
   const saved=await store.proposeFriendsEvent(group.id,event.id,when.date,when.id,message?.id);
   if(!saved)throw new GroupActionError('groups.failed');
   if(compact||saved.chosenEventId&&saved.chosenEventId!==event.id)onOuting(saved.id);
  }catch(error){setFailure(error instanceof GroupActionError?error.key:'groups.failed')}
  finally{guard.current=Date.now()+400;pending.current=false;setWorking(false);setSlow(false)}
 };
 if(!card)return <p className={s.muted}>{copy('groups.eventUnavailable')}</p>;
 const {plan,stamp,access,state,chosen,coming,compare,restriction}=card;
 const details=()=>router.push('/events/'+event.id);
 const open=()=>association&&!card.cancelled?onOuting(association):details();
 const personal=()=>{
  if(pending.current||Date.now()<guard.current||!access)return;
  switch(access.route){
   case 'wallet':router.push('/users/me/tickets');return;
   case 'order':if(plan?.myOrderId)router.push('/users/me/invoices?orderId='+encodeURIComponent(plan.myOrderId));return;
   case 'event':details();return;
   case 'plan':if(association)onOuting(association);return;
   case 'tickets':setBuying(true);
  }
 };
 const proposal=card.propose&&<button type="button" className={s.glassTag} data-testid="group-create-outing" data-event-id={event.id} aria-busy={working} disabled={working} onClick={()=>void propose()}><CalendarPlus size={16} aria-hidden/>{slow?copy('common.loading'):failure?copy('common.retry'):card.propose}</button>;
 const accessButton=access&&<button type="button" className={s.glassTag} data-testid="group-reference-tickets" onClick={personal}><Ticket size={16} aria-hidden/>{access.label}</button>;
 const image=card.imageUrl&&broken!==card.imageUrl?<img alt="" src={card.imageUrl} onError={()=>setBroken(card.imageUrl!)}/>:null;
 return <article className={s.chatCard} data-testid="group-event-reference" data-reference-state={state} data-reference-message={message?.referenceMessageId??message?.id} data-event-id={event.id} data-plan-id={association}>
 {collectionView?collectionView(proposal||accessButton,restriction):state==='previous'&&!card.cancelled?<div className={previous.row}>
  <button type="button" className={previous.link} data-testid="group-previous-event" onClick={details}>
   <span className={previous.cover}>{image}</span>
   <span className={previous.text}>
    <span className={previous.label}><History size={13} aria-hidden/>{copy('groups.previousPlan')}</span>
    <strong>{card.title}</strong>
    {card.previousMeta&&<span>{card.previousMeta}</span>}
   </span>
  </button>
  {access&&<button type="button" className={previous.ticket} aria-label={access.label} data-testid="group-reference-tickets" onClick={personal}><Ticket size={20} aria-hidden/></button>}
 </div>:card.primary||card.idea&&!compact?<div className={s.chatPoster} data-expanded={chosen||compare} data-cancelled={card.cancelled}>
  {image}
  <button type="button" className={s.posterLink} data-testid="group-shared-preview" aria-label={card.accessibleLabel} onClick={details}/>
  <div className={s.tagBar}>
   {restriction&&<span className={s.glassTag}>{restriction}</span>}
   {chosen&&<button type="button" className={s.glassTag} onClick={open} data-testid="group-reference-members">
    {coming.length?<><span className={s.tagAvatars}>{coming.slice(0,2).map(m=><MemberAvatar key={m.userId} userId={m.userId} name={m.username} uri={m.avatarUrl}/>)}</span>{copy('groups.comingCount',{count:coming.length})}</>:<><UsersRound size={16} aria-hidden/>{copy('groups.whoComing')}</>}
   </button>}
   {proposal}{!card.cancelled&&accessButton}
  </div>
  <div className={s.posterInfo}>
   <div className={s.posterDetails} data-testid="group-poster-details">
    <strong>{card.title}</strong>
    <span>{card.location}{stamp&&card.location?' · ':''}{card.oldTime?<><del>{card.oldTime}</del> <b>{stamp?.time}</b></>:stamp?.time}</span>
   </div>
   {stamp&&<div className={s.posterDay} data-testid="group-poster-date">
    <strong>{stamp.day}</strong>
    <span style={{transform:`scale(${1.6*stamp.monthScale}, var(--month-stretch))`}}>{stamp.monthLabel}</span>
   </div>}
  </div>
  {card.notice&&<p className={s.cardNotice} role="status"><Clock3 size={16} aria-hidden/>{card.notice}</p>}
  {plan&&card.canRespond&&<DecisionPoll store={store} plan={plan} group={group} actor={actor} testId="group-message-response" disabled={model.busy} onChange={answer=>store.planAction(group.id,plan.id,'attendance',{answer,decisionRound:plan.decisionRound},{feedback:'inline'})}/>}
  {plan&&compare&&<div className={s.tagBar}><EventPreference plan={plan} group={group} actor={actor} eventId={event.id} testId={'group-preference-'+event.id} disabled={model.busy||!card.canSupport} onChange={supported=>store.planAction(group.id,plan.id,'vote',{eventId:event.id,revision:plan.revision,...(supported?{answer:'yes'}:{remove:true})},{feedback:'inline'})}/><button type="button" className={s.glassTag} onClick={open} data-testid="group-reference-compare">{copy('groups.compareShort')}</button></div>}
  {(card.cancelled||card.alternative)&&<div className={s.tagBar}>
   {card.canMove&&<ActionButton data-testid="group-move-plan" onClick={()=>plan&&onOuting(plan.id,'move')}>{copy('groups.movePlan')}</ActionButton>}
   {card.cancelled&&<ActionButton data-testid="group-cancelled-action" onClick={access?personal:details}>{access?.label??copy('groups.detailsLink')}</ActionButton>}
   {card.alternative&&<ActionButton tone="secondary" onClick={()=>plan&&onOuting(plan.id,'reopen')}>{copy('groups.otherEvent')}</ActionButton>}
  </div>}
 </div>:<div className={s.savedReference}>
  <button type="button" onClick={open}>{image}<span><strong>{card.title}</strong>{restriction??(compact?groupEventDate(event.startTime,language):copy(card.captionKey))}</span></button>
  {proposal}{accessButton}
 </div>}
 {failure&&card.idea&&<p className={s.error} role="alert">{copy(failure)}</p>}
 {choose&&card.idea&&<GroupSheet title={copy('groups.chooseNight')} onClose={()=>setChoose(false)}>
  {card.nights.map(night=><ActionButton key={night.id??night.date} onClick={()=>{setChoose(false);void propose(night)}}>{copy('groups.proposeFor',{date:groupNightDate(night.date,language)})}</ActionButton>)}
 </GroupSheet>}
 {buying&&actor&&plan&&card.access?.route==='tickets'&&<PlanTicketRecipients key={actor+':'+plan.id+':'+plan.decisionRound} plan={plan} actor={actor} open={buying} pendingCount={group.members.filter(m=>m.status==='pending').length} onClose={()=>setBuying(false)}/>}
 </article>;
}

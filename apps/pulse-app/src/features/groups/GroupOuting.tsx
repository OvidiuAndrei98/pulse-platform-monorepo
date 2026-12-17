"use client";
import {useEffect,useRef,useState} from 'react';
import {useRouter,useSearchParams} from 'next/navigation';
import Link from 'next/link';
import {ArrowLeft,CalendarDays,MoreHorizontal,Plus,RotateCcw,Ticket} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {ApiClient,type ReadableSchema} from '@packages/api-client/client';
import {OutingCoordination} from './OutingCoordination';
import {coordination,isPast} from '@packages/app-core/social/groupCoordination';
import {groupEventDate} from '@packages/app-core/social/groupPresentation';
import {groupTicketAvailability,groupTicketLabel,groupTicketReadiness} from '@packages/app-core/social/groups';
import {ActionButton,ActionLink} from '@/components/ui/ActionButton';
import {StatusNotice} from '@/components/ui/StatusNotice';
import {useCachedClientQuery} from '@/lib/useCachedClientQuery';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import {PlanTicketRecipients} from '@/features/outings/PlanTicketRecipients';
import {CheckoutReservationRecovery} from '@/features/outings/CheckoutReservationRecovery';
import {useOutings} from '@/features/outings/useOutings';
import {outingTicketActions} from '@packages/app-core/outings/experience';
import {TicketPreview} from '@/components/tickets/TicketPreview';
import {useGroups} from './useGroups';
import {DecisionPoll} from './DecisionPoll';
import {EventPreview} from './EventPreview';
import {confirmedSelection,outingComparison,saveComparison,type Selection} from '@packages/app-core/social/groupComparison';
import {GroupBallot} from './GroupBallot';
import {EventProposal} from './EventProposal';
import {groupNightDate} from '@packages/app-core/social/groupPresentation';
import {ActionMenu} from './ActionMenu';
import {ProposeNight} from './GroupDialogs';
import {GroupSheet,GroupPageFooter} from './GroupSheet';
import {pickerPath,ScrollMemory} from './GroupManagement';
import s from './groups.module.css';
import ts from '../outings/recipients.module.css';
export default function GroupOuting({groupId,planId}:{groupId:string;planId:string}){
 const model=useGroups(groupId,planId),{t,i18n}=useTranslation(),router=useRouter(),params=useSearchParams(),group=model.groups.find(g=>g.id===groupId),plan=group?.outings.find(p=>p.id===planId),actor=model.user?.properties.id;
 const [panel,setPanel]=useState<'reconsider'|'edit'|null>(null),[buying,setBuying]=useState(false),[ticketEditor,setTicketEditor]=useState(false),[selected,setSelected]=useState(''),[selection,setSelection]=useState<Selection>({}),submitting=useRef(false);
 const [purchaseTarget,setPurchaseTarget]=useState<string>();
 const openTickets=(friendId?:string)=>{setPurchaseTarget(friendId);setTicketEditor(true);setBuying(true)};
 const [attempted,setAttempted]=useState(''),[choiceRevision,setChoiceRevision]=useState(0),[showAlternatives,setShowAlternatives]=useState(false);
 const transfers=useOutings('transfers'),tickets=useCachedClientQuery<ReadableSchema<'UserTicketResponse'>[]>(actor?'night-tickets:'+actor:null,()=>ApiClient.instance.get('/users/me/tickets',{cache:'no-store'}),[]);
 useEffect(()=>{if(group?.status!=='accepted'||plan)return;let cancelled=false;void model.store.loadPlan(groupId,planId).finally(()=>{if(!cancelled)setAttempted(groupId+':'+planId)});return()=>{cancelled=true}},[group?.status,!!plan,groupId,planId,model.store]);
 useEffect(()=>{if(plan?.members.find(m=>m.userId===actor)?.ticketState==='valid')tickets.retry()},[plan?.members.find(m=>m.userId===actor)?.ticketState,tickets.retry]);
 const historicalId=params.get('history');
 useEffect(()=>{if(historicalId&&group?.status==='accepted')void model.store.loadMessages(groupId)},[historicalId,group?.status,groupId,model.store]);
 const handledAction=useRef(false);
 useEffect(()=>{
  const request=params.get('action');
  if(!request||!plan||handledAction.current)return;
  handledAction.current=true;
  if(!actor||plan.ownerId!==actor||!plan.chosenEventId||plan.lifecycle==='completed')return;
  if(request==='move'&&plan.destinationInvalid&&plan.lifecycle!=='cancelled')setPanel('edit');
  if(request==='reopen'&&(plan.destinationInvalid||plan.lifecycle==='cancelled')){
   setChoiceRevision(plan.revision??0);
   setPanel('reconsider');
  }
 },[plan,params,actor]);
 const back=params.get('from')==='friends'?'/friends':'/groups/'+groupId+(params.get('from')==='events'?'/events':params.get('from')==='outings'?'/outings?from='+(params.get('origin')==='chat'?'chat':'info'):''),path='/groups/'+groupId+'/outings/'+planId;
 if(!model.ready||model.loading&&!group||group?.status==='accepted'&&!plan&&attempted!==groupId+':'+planId)return <main className={s.page}><StatusNotice kind="loading" title={t('common.loading')}/></main>;
 if(!plan||!group||group.status!=='accepted'||model.revoked.includes(groupId))return <main className={s.page}><ActionLink href={back}>{t('common.back')}</ActionLink><StatusNotice kind="error" title={t(model.error??'groups.accessLost')}/></main>;
 const now=model.store.now(),rights=coordination(plan,actor,now);
 const owner=plan.ownerId===actor,chosen=plan.options.find(e=>e.eventId===plan.chosenEventId&&e.sessionId===plan.sessionId),completed=isPast(plan,now),cancelled=plan.lifecycle==='cancelled',closed=completed||cancelled;
 const access=outingTicketActions(plan,actor,tickets.data,transfers.transfers,now);
 const {owned,blocked,incoming}=access,ticket=owned.find(t=>t.id===selected);
 const sale=groupTicketAvailability(chosen),members=plan.members.filter(member=>member.status==='accepted');
 const action=(type:string,payload:unknown)=>model.store.planAction(groupId,planId,type,type==='attendance'?payload:{revision:plan.revision,...(payload as object)},['attendance','vote'].includes(type)?{feedback:'inline'}:undefined);
 const readiness=groupTicketReadiness(plan,actor,model.loading?'loading':model.error?'error':'ready',model.groups);
 const add=()=>router.push(pickerPath(groupId,'outing',planId)+'&returnFrom='+encodeURIComponent(params.get('from')??'chat'));
 const removal=(option:typeof plan.options[number])=>!closed&&(owner||option.proposedBy===actor)?<ActionMenu testId={'group-proposal-menu-'+option.eventId} label={t('groups.outingMenu')} icon={<MoreHorizontal size={19}/>} items={[{key:'remove',testId:'group-remove-proposal-'+option.eventId,label:t('groups.remove'),destructive:true,disabled:model.busy,onSelect:()=>void action('remove-proposal',{eventId:option.eventId})}]}/>:undefined;
 const ballot=outingComparison(group,plan,actor,i18n.language,t,now,!!model.readErrors[groupId]||!!model.readErrors[groupId+'/'+planId]);
 const decision=confirmedSelection(ballot,selection.choice);
 const confirm=async()=>{
  if(!decision||submitting.current||model.busy||selection.pending)return;
  submitting.current=true;
  setSelection({...selection,pending:true});
  const error=await saveComparison(model.store,groupId,planId,actor,ballot,decision.key,'choose');
  submitting.current=false;
  setSelection({error});
 };
 const reconsider=()=>{setChoiceRevision(plan.revision??0);setPanel('reconsider')};
 const header=<header className={s.header}><ActionLink data-testid="group-outing-back" scroll={false} className={s.circle} tone="secondary" href={back} aria-label={t('common.back')}><ArrowLeft size={20}/></ActionLink><h1 style={{fontSize:20}}>{t(!chosen&&plan.outingDate?'groups.ballotTitle':'groups.outingTitleLabel')}</h1>{!plan.chosenEventId&&!closed&&plan.outingDate&&<ActionButton data-testid="group-add-proposal" tone="ghost" size="compact" onClick={add}><Plus size={17}/>{t('groups.addShort')}</ActionButton>}{rights.reopen&&!closed&&chosen&&!historicalId&&<ActionMenu testId="group-outing-menu" className={s.circle} label={t('groups.outingMenu')} icon={<MoreHorizontal size={20}/>} items={[{key:'reopen',testId:'group-menu-reconsider',label:t('groups.reopen'),icon:<RotateCcw size={18}/>,onSelect:reconsider}]}/>}</header>;
 return <main className={s.page+' '+s.detail} data-testid="group-outing"><ScrollMemory scope={actor+':'+groupId+':outing:'+planId+':'+group.joinedAt} ready/>{header}
 <section className={s.outingContext}>{!completed&&!plan.chosenEventId&&ballot.date?<div className={s.voteDate}>
   <h2>{ballot.date}</h2><p>{[plan.city,t('groups.suggestionsCount',{count:ballot.options.length})].filter(Boolean).join(' · ')}</p>
  </div>:<><CalendarDays size={17} aria-hidden/><p>{[groupNightDate(plan.outingDate??'',i18n.language),plan.city].filter(Boolean).join(' · ')}</p></>}{rights.edit&&!closed&&<ActionButton data-testid="group-edit-date" tone="ghost" size="compact" onClick={()=>setPanel('edit')}>{t('groups.change')}</ActionButton>}</section>
 {model.error&&<StatusNotice kind="error" title={t(model.error)} action={()=>void model.store.load(groupId)} actionLabel={t('common.retry')}/>}
 {plan.title!==plan.outingDate&&!!plan.title&&<h2>{plan.title}</h2>}
 <OutingCoordination key={[actor,plan.membershipId,plan.id,plan.decisionRound,plan.revision].join(':')}
   {...{groupId,plan,actor,store:model.store,busy:model.busy||!!model.readError}} open={id=>router.push('/groups/'+groupId+'/outings/'+id)}/>
 {cancelled&&!completed&&<p className={s.error}>{t('groups.cancelled')}</p>}
 {rights.reopen&&(cancelled||plan.destinationInvalid)&&<><p className={s.muted}>{t('friendsHub.replaceHint')}</p>
   {owner&&<ActionButton tone="secondary" onClick={reconsider}>{t('friendsHub.replaceDestination')}</ActionButton>}</>}
 {chosen?<>
  <section className={s.outingPass}><EventPreview variant="cover" title={chosen.title.trim()||t('groups.eventUnavailable')} imageUrl={chosen.imageUrl} startTime={chosen.startTime} location={chosen.location} city={plan.city} href={'/events/'+chosen.eventId}/>
  {!closed&&plan.canRespond!==false&&!plan.destinationInvalid&&<DecisionPoll store={model.store} plan={plan} group={group} actor={actor} testId="group-attendance" disabled={model.busy} onChange={answer=>action('attendance',{answer,decisionRound:plan.decisionRound})}/>}</section>
  {readiness.scheduleConflict&&<p data-testid="group-schedule-conflict" className={s.muted}>{t('groups.scheduleConflict')}</p>}
  <section className={s.roster} aria-label={t('groups.participants')}><div className={s.participantHeading}><div className={s.sectionHead}><h2>{t('groups.participants')}</h2>{readiness.unknown>0&&sale!=='unavailable'&&<ActionButton tone="ghost" size="compact" onClick={()=>void model.store.loadPlan(groupId,planId)}>{t('common.retry')}</ActionButton>}</div>{members.length>1&&<p data-testid="group-readiness" className={s.muted}>{t(readiness.summaryKey,readiness.values)}</p>}</div><div className={s.memberList}>{members.map(member=>{
    const ticketState=member.ticketState??(member.hasTicket===true?'valid':member.hasTicket===false?'none':'unknown');
    const self=member.userId===actor;
       const attendance=t(member.attendance==='yes'?(self?'groups.comingYes':'groups.attending'):member.attendance==='no'?(self?'groups.comingNo':'groups.declined'):'groups.unanswered');
    return <div className={s.rosterRow} key={member.userId}><MemberAvatar name={member.username} uri={member.avatarUrl} userId={member.userId}/><div className={s.grow}><strong>{self?t('groups.youShort'):member.username}</strong><p className={s.memberStatus}>{attendance} · {t(member.reserved&&ticketState==='none'?'groups.ticketReserved':self&&member.myAccessStatus?'groups.access_'+member.myAccessStatus:groupTicketLabel(ticketState))}</p></div>
     {(access.friendIds.has(member.userId)||self&&access.canBuyExtra)&&
      <button type="button" className={ts.getTicket} data-extra={self} data-testid={self?'outing-self-extra':'group-get-ticket-'+member.userId}
       aria-label={self?t('groups.selfExtra'):t('groups.getNamedTicket',{name:member.username})}
       onClick={()=>openTickets(member.userId)}><span>{t(self?'groups.extraTicket':'groups.getFriendTicket')}</span></button>}
     {(ticketState==='valid'||ticketState==='used')&&<Ticket size={17} aria-hidden/>}</div>;
   })}
   {group.members.filter(m=>m.status==='pending'&&!members.some(p=>p.userId===m.userId)).map(invite=>
    <div key={invite.userId} className={s.rosterRow}>
     <MemberAvatar name={invite.username} uri={invite.avatarUrl} userId={invite.userId}/>
     <div className={s.grow}><strong>{invite.username}</strong><p className={s.memberStatus}>{t('groups.invitationPending')}</p></div>
    </div>)}
   </div></section>
  {tickets.data.some(ticket=>plan.previousEvents?.some(event=>event.eventId===ticket.eventId)&&(!ticket.assignedRecipientId||ticket.assignedRecipientId===actor))&&<p className={s.muted}>{t('groups.reopenImpact')}</p>}
  <div className={s.sectionHead}>{!closed&&!plan.locked&&!plan.serverNow&&<ActionButton tone="ghost" size="compact" onClick={add}><Plus size={16}/>{t('groups.alternative')}</ActionButton>}{plan.options.some(option=>option.eventId!==plan.chosenEventId)&&<ActionButton tone="ghost" size="compact" aria-expanded={showAlternatives} onClick={()=>setShowAlternatives(value=>!value)}>{t('groups.earlierPreferences')}</ActionButton>}</div>
  {showAlternatives&&plan.options.filter(option=>option.eventId!==plan.chosenEventId).map(option=><EventPreview key={option.eventId} title={option.title} imageUrl={option.imageUrl} startTime={option.startTime} location={option.location} href={'/events/'+option.eventId} action={removal(option)}/>)}
  <GroupPageFooter>
   {blocked&&<p role="status" className={s.muted}>{t(blocked.blockedReason==='offline_snapshot'?'outings.v2.offlineTransferClosed':'outings.v2.eventTransferClosed')}</p>}
   {access.entryClosed&&<p className={s.muted}>{t('groups.admissionClosed')}</p>}
   {access.otherSessionStart&&<p className={s.muted}>{t('groups.otherSessionTicket',{date:groupEventDate(access.otherSessionStart,i18n.language,now)})}</p>}
   {owned.length>0&&<ActionButton data-testid="group-my-ticket" onClick={()=>setSelected(owned[0]!.id)}>{t('groups.myTicket')}</ActionButton>}
   {incoming?<><p className={s.muted}>{t('outings.v2.giftFrom',{name:incoming.senderName,event:chosen.title})}</p><ActionButton data-testid="group-accept-ticket" tone={owned.length?'secondary':'primary'} disabled={transfers.working} aria-busy={transfers.working} onClick={()=>void transfers.store.respondTransfer(incoming.id,'accepted').then(ok=>{if(ok){tickets.retry();void model.store.load(groupId)}})}>{t('outings.v2.acceptTicket')}</ActionButton><ActionButton tone="ghost" onClick={()=>void transfers.store.respondTransfer(incoming.id,'declined')}>{t('outings.decline')}</ActionButton></>:null}
   {plan.myPendingPayment?.sessionId?<ActionLink data-testid="group-check-payment" tone={owned.length?'secondary':'primary'} href={'/checkout/success?event_id='+chosen.eventId+'&session_id='+encodeURIComponent(plan.myPendingPayment.sessionId)}>{t('outings.v2.checkingPayment')}</ActionLink>:plan.myPendingPayment||plan.myCheckoutReservation?<CheckoutReservationRecovery {...(plan.myPendingPayment??plan.myCheckoutReservation!)} attempted={!!plan.myPendingPayment} eventId={chosen.eventId} onResolved={async()=>{await model.store.loadPlan(groupId,planId);await tickets.retry();await transfers.store.load()}}/>:null}
   {access.checkStatus&&<div data-testid="group-verify-access"><p role="status" className={s.muted}>{t(access.checkStatus)}</p><ActionButton tone="secondary" size="compact" onClick={()=>{void model.store.loadPlan(groupId,planId);tickets.retry();void transfers.store.load()}}>{t('groups.refreshRecipients')}</ActionButton></div>}
   {(cancelled||completed||plan.destinationInvalid)&&access.hasOrder&&plan.myOrderId&&<ActionLink data-testid="group-my-order" tone="secondary" href={'/users/me/invoices?orderId='+encodeURIComponent(plan.myOrderId)}>{t('groups.viewOrder')}</ActionLink>}
   {!access.active&&access.person?.ticketState==='valid'&&<p data-testid="group-ticket-status" className={s.muted}>{t('groups.ticketStatus')} · {t(cancelled?'groups.cancelled':access.entryClosed?'groups.admissionClosed':completed?'groups.completed':'groups.verifyingAccess')}</p>}
   {access.canBuySelf&&<ActionButton data-testid="group-buy" onClick={()=>openTickets()}>{t('groups.buy')}</ActionButton>}
   {access.purchaseAllowed&&sale==='external'&&<ActionLink tone="secondary" href={'/events/'+chosen.eventId}>{t('outings.viewEvent')}</ActionLink>}
   {access.active&&sale!=='on_sale'&&sale!=='external'&&!plan.myPendingPayment&&!plan.myCheckoutReservation&&<div data-testid="group-sales-status" className={s.salesStatus}><Ticket size={17} aria-hidden/><span>{t('outings.availability.'+sale)}</span>{sale==='unavailable'&&<ActionButton data-testid="group-sales-retry" tone="secondary" className={s.circle} aria-label={t('common.retry')} onClick={()=>void model.store.loadPlan(groupId,planId)}><RotateCcw size={17}/></ActionButton>}</div>}
   {!!tickets.error&&<ActionButton tone="ghost" onClick={tickets.retry}>{t('groups.ticket_unknown')} · {t('common.retry')}</ActionButton>}{transfers.error&&<p className={s.error} role="alert">{t(transfers.error)}</p>}
  </GroupPageFooter>
 </>:plan.chosenEventId?<StatusNotice kind="error" title={t('groups.eventUnavailable')} action={()=>void model.store.loadPlan(groupId,planId)} actionLabel={t('common.retry')}/>:completed?null:<>
  {!plan.outingDate?<div className={s.stack}><p className={s.muted}>{t(owner?'groups.chooseNightContext':'groups.creatorChoosingNight')}</p></div>:!ballot.options.length&&!closed&&<p className={s.muted}>{t('groups.eventsEmptyHint')}</p>}
  {ballot.options.length>0&&<GroupBallot key={ballot.round} {...{ballot,groupId,actor,plan}} busy={model.busy} store={model.store} page={{selection,setSelection,menu:removal}} onEvent={id=>router.push('/events/'+id)}/>}
  {plan.options.filter(o=>!ballot.options.some(item=>item.option===o)).map(option=><EventProposal key={option.eventId} plan={plan} group={group} actor={actor} eventId={option.eventId} disabled onChange={async()=>undefined} actions={removal(option)}/>)}
  {ballot.canDecide&&<GroupPageFooter><ActionButton data-testid="group-confirm-choice" aria-busy={selection.pending} disabled={!decision||model.busy||selection.pending} onClick={()=>void confirm()}>{decision?t('groups.pickEvent',{event:decision.option.title+' · '+decision.slot}):t('groups.ballotSelect')}</ActionButton></GroupPageFooter>}
 </>}
 {panel==='edit'&&rights.edit&&<ProposeNight group={group} model={model} plan={plan} onClose={()=>setPanel(null)} onSaved={()=>setPanel(null)}/>}
 {panel==='reconsider'&&rights.reopen&&<GroupSheet title={t('groups.reopen')} onClose={()=>setPanel(null)} busy={model.busy} footer={<ActionButton aria-busy={model.busy} disabled={model.busy} onClick={()=>void action('reopen',{revision:choiceRevision,reason:cancelled?'cancelled':'other'}).then(ok=>{if(ok)setPanel(null)})}>{t('groups.reopen')}</ActionButton>}><p className={s.muted}>{t('groups.reopenImpact')}</p>{model.error&&<p role="alert" className={s.error}>{t(model.error)}</p>}</GroupSheet>}
 {ticketEditor&&actor&&access.purchaseAllowed&&sale==='on_sale'&&<PlanTicketRecipients key={[actor,plan.membershipId,plan.id,plan.decisionRound,plan.sessionId,purchaseTarget].join(':')} purchaseTarget={purchaseTarget} open={buying} plan={plan} actor={actor} pendingCount={group.members.filter(m=>m.status==='pending').length} onClose={()=>setBuying(false)}/>}{ticket&&<TicketPreview ticket={ticket} tickets={owned} onSelect={ticket=>setSelected(ticket.id)} onClose={()=>setSelected('')}/>}
 </main>;
}

"use client";
import {useEffect,useRef,useState} from 'react';
import {useRouter,useSearchParams} from 'next/navigation';
import Link from 'next/link';
import {ArrowLeft,CalendarDays,MoreHorizontal,Plus,RotateCcw,Ticket} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {ApiClient,type ReadableSchema} from '@packages/api-client/client';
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
import {EventProposal} from './EventProposal';
import {groupNightDate} from '@packages/app-core/social/groupPresentation';
import {ActionMenu} from './ActionMenu';
import {ProposeNight} from './GroupDialogs';
import {GroupSheet,GroupPageFooter} from './GroupSheet';
import {pickerPath,ScrollMemory} from './GroupManagement';
import s from './groups.module.css';
export default function GroupOuting({groupId,planId}:{groupId:string;planId:string}){
 const model=useGroups(groupId,planId),{t,i18n}=useTranslation(),router=useRouter(),params=useSearchParams(),group=model.groups.find(g=>g.id===groupId),plan=group?.outings.find(p=>p.id===planId),actor=model.user?.properties.id;
 const [panel,setPanel]=useState<'reconsider'|'edit'|'destination'|null>(null),[buying,setBuying]=useState(false),[ticketEditor,setTicketEditor]=useState(false),[selected,setSelected]=useState(''),[confirmChoice,setConfirmChoice]=useState('');
 const openTickets=()=>{setTicketEditor(true);setBuying(true)};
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
 const back=params.get('from')==='friends'?'/friends':'/groups/'+groupId+(params.get('from')==='outings'?'/outings?from='+(params.get('origin')==='chat'?'chat':'info'):''),path='/groups/'+groupId+'/outings/'+planId;
 if(!model.ready||model.loading&&!group||group?.status==='accepted'&&!plan&&attempted!==groupId+':'+planId)return <main className={s.page}><StatusNotice kind="loading" title={t('common.loading')}/></main>;
 if(!plan||!group||group.status!=='accepted'||model.revoked.includes(groupId))return <main className={s.page}><ActionLink href={back}>{t('common.back')}</ActionLink><StatusNotice kind="error" title={t(model.error??'groups.accessLost')}/></main>;
 const owner=plan.ownerId===actor,chosen=plan.options.find(e=>e.eventId===plan.chosenEventId&&e.sessionId===plan.sessionId),completed=plan.lifecycle==='completed',cancelled=plan.lifecycle==='cancelled',closed=completed||cancelled;
 const access=outingTicketActions(plan,actor,tickets.data,transfers.transfers,Date.now());
 const {owned,blocked,incoming}=access,ticket=owned.find(t=>t.id===selected);
 const sale=groupTicketAvailability(chosen),members=plan.members.filter(member=>member.status==='accepted');
 const action=(type:string,payload:unknown)=>model.store.planAction(groupId,planId,type,type==='attendance'?payload:{revision:plan.revision,...(payload as object)},['attendance','vote'].includes(type)?{feedback:'inline'}:undefined);
 const readiness=groupTicketReadiness(plan,actor,model.loading?'loading':model.error?'error':'ready',model.groups),destination=plan.options.find(event=>event.eventId===confirmChoice);
 const add=()=>router.push(pickerPath(groupId,'outing',planId)+'&returnFrom='+encodeURIComponent(params.get('from')??'chat'));
 const removal=(option:typeof plan.options[number])=>!closed&&(owner||option.proposedBy===actor)?<ActionMenu testId={'group-proposal-menu-'+option.eventId} label={t('groups.outingMenu')} icon={<MoreHorizontal size={19}/>} items={[{key:'remove',testId:'group-remove-proposal-'+option.eventId,label:t('groups.remove'),destructive:true,disabled:model.busy,onSelect:()=>void action('remove-proposal',{eventId:option.eventId})}]}/>:undefined;
 const singleChoice=plan.options.length===1?plan.options[0]:undefined;
 const reconsider=()=>{setChoiceRevision(plan.revision??0);setPanel('reconsider')};
 const header=<header className={s.header}><ActionLink data-testid="group-outing-back" scroll={false} className={s.circle} tone="secondary" href={back} aria-label={t('common.back')}><ArrowLeft size={20}/></ActionLink><h1 style={{fontSize:20}}>{t('groups.outingTitleLabel')}</h1>{owner&&!closed&&chosen&&!historicalId&&<ActionMenu testId="group-outing-menu" className={s.circle} label={t('groups.outingMenu')} icon={<MoreHorizontal size={20}/>} items={[{key:'reopen',testId:'group-menu-reconsider',label:t('groups.reopen'),icon:<RotateCcw size={18}/>,onSelect:reconsider}]}/>}</header>;
 return <main className={s.page+' '+s.detail} data-testid="group-outing"><ScrollMemory scope={actor+':'+groupId+':outing:'+planId+':'+group.joinedAt} ready/>{header}
 <section className={s.outingContext}><CalendarDays size={17} aria-hidden/><p>{[groupNightDate(plan.outingDate??'',i18n.language),plan.city].filter(Boolean).join(' · ')}</p>{owner&&!closed&&<ActionButton data-testid="group-edit-date" tone="ghost" size="compact" onClick={()=>setPanel('edit')}>{t('groups.change')}</ActionButton>}</section>
 {model.error&&<StatusNotice kind="error" title={t(model.error)} action={()=>void model.store.load(groupId)} actionLabel={t('common.retry')}/>}
 {completed&&<p className={s.state}>{t('groups.completed')}</p>}{cancelled&&<p className={s.error}>{t('groups.cancelled')}</p>}
 {(cancelled||plan.destinationInvalid)&&Date.parse(plan.expiresAt)>Date.now()&&<><p className={s.muted}>{t('friendsHub.replaceHint')}</p>
   {owner&&<ActionButton tone="secondary" onClick={reconsider}>{t('friendsHub.replaceDestination')}</ActionButton>}</>}
 {chosen?<>
  <section className={s.outingPass}><EventPreview variant="cover" title={chosen.title} imageUrl={chosen.imageUrl} startTime={chosen.startTime} location={chosen.location} city={plan.city} href={'/events/'+chosen.eventId}/>
  {!closed&&!plan.destinationInvalid&&<DecisionPoll store={model.store} plan={plan} group={group} actor={actor} testId="group-attendance" disabled={model.busy} onChange={answer=>action('attendance',{answer,decisionRound:plan.decisionRound})}/>}</section>
  {readiness.scheduleConflict&&<p data-testid="group-schedule-conflict" className={s.muted}>{t('groups.scheduleConflict')}</p>}
  <section className={s.roster} aria-label={t('groups.participants')}><div className={s.participantHeading}><div className={s.sectionHead}><h2>{t('groups.participants')}</h2>{readiness.unknown>0&&sale!=='unavailable'&&<ActionButton tone="ghost" size="compact" onClick={()=>void model.store.loadPlan(groupId,planId)}>{t('common.retry')}</ActionButton>}</div>{members.length>1&&<p data-testid="group-readiness" className={s.muted}>{t(readiness.summaryKey,readiness.values)}</p>}</div><div className={s.memberList}>{members.map(member=>{
    const ticketState=member.ticketState??(member.hasTicket===true?'valid':member.hasTicket===false?'none':'unknown');
    const self=member.userId===actor;
       const attendance=t(member.attendance==='yes'?(self?'groups.comingYes':'groups.attending'):member.attendance==='no'?(self?'groups.comingNo':'groups.declined'):'groups.unanswered');
    return <div className={s.rosterRow} key={member.userId}><MemberAvatar name={member.username} uri={member.avatarUrl} userId={member.userId}/><div className={s.grow}><strong>{self?t('groups.youShort'):member.username}</strong><p className={s.memberStatus}>{attendance} · {t(self&&member.myAccessStatus?'groups.access_'+member.myAccessStatus:groupTicketLabel(ticketState))}</p></div>{(ticketState==='valid'||ticketState==='used')&&<Ticket size={17} aria-hidden/>}</div>;
   })}</div></section>
  {tickets.data.some(ticket=>plan.previousEvents?.some(event=>event.eventId===ticket.eventId)&&(!ticket.assignedRecipientId||ticket.assignedRecipientId===actor))&&<p className={s.muted}>{t('groups.reopenImpact')}</p>}
  <div className={s.sectionHead}>{!closed&&<ActionButton tone="ghost" size="compact" onClick={add}><Plus size={16}/>{t('groups.alternative')}</ActionButton>}{plan.options.some(option=>option.eventId!==plan.chosenEventId)&&<ActionButton tone="ghost" size="compact" aria-expanded={showAlternatives} onClick={()=>setShowAlternatives(value=>!value)}>{t('groups.earlierPreferences')}</ActionButton>}</div>
  {showAlternatives&&plan.options.filter(option=>option.eventId!==plan.chosenEventId).map(option=><EventPreview key={option.eventId} title={option.title} imageUrl={option.imageUrl} startTime={option.startTime} location={option.location} href={'/events/'+option.eventId} action={removal(option)}/>)}
  <GroupPageFooter>
   {blocked&&<p role="status" className={s.muted}>{t(blocked.blockedReason==='offline_snapshot'?'outings.v2.offlineTransferClosed':'outings.v2.eventTransferClosed')}</p>}
   {access.entryClosed&&<p className={s.muted}>{t('groups.admissionClosed')}</p>}
   {access.otherSession&&<p className={s.muted}>{t('groups.otherSessionTicket',{date:groupNightDate(new Date(access.otherSession.startTime).toLocaleDateString('sv-SE',{timeZone:'Europe/Bucharest'}),i18n.language)})}</p>}
   {owned.length>0&&<ActionButton data-testid="group-my-ticket" onClick={()=>setSelected(owned[0]!.id)}>{t('groups.myTicket')}</ActionButton>}
   {incoming?<><p className={s.muted}>{t('outings.v2.giftFrom',{name:incoming.senderName,event:chosen.title})}</p><ActionButton data-testid="group-accept-ticket" tone={owned.length?'secondary':'primary'} disabled={transfers.working} aria-busy={transfers.working} onClick={()=>void transfers.store.respondTransfer(incoming.id,'accepted').then(ok=>{if(ok){tickets.retry();void model.store.load(groupId)}})}>{t('outings.v2.acceptTicket')}</ActionButton><ActionButton tone="ghost" onClick={()=>void transfers.store.respondTransfer(incoming.id,'declined')}>{t('outings.decline')}</ActionButton></>:null}
   {plan.myPendingPayment?.sessionId?<ActionLink data-testid="group-check-payment" tone={owned.length?'secondary':'primary'} href={'/checkout/success?event_id='+chosen.eventId+'&session_id='+encodeURIComponent(plan.myPendingPayment.sessionId)}>{t('outings.v2.checkingPayment')}</ActionLink>:plan.myPendingPayment||plan.myCheckoutReservation?<CheckoutReservationRecovery {...(plan.myPendingPayment??plan.myCheckoutReservation!)} attempted={!!plan.myPendingPayment} eventId={chosen.eventId} onResolved={async()=>{await model.store.loadPlan(groupId,planId);await tickets.retry();await transfers.store.load()}}/>:null}
   {access.checkStatus&&<div data-testid="group-verify-access"><p role="status" className={s.muted}>{t(access.checkStatus)}</p><ActionButton tone="secondary" size="compact" onClick={()=>{void model.store.loadPlan(groupId,planId);tickets.retry();void transfers.store.load()}}>{t('groups.refreshRecipients')}</ActionButton></div>}
   {access.hasOrder&&<ActionLink data-testid="group-my-order" tone="secondary" href="/users/me/invoices">{t('groups.viewOrder')}</ActionLink>}
   {!access.active&&access.person?.ticketState==='valid'&&<p data-testid="group-ticket-status" className={s.muted}>{t('groups.ticketStatus')} · {t(cancelled?'groups.cancelled':access.entryClosed?'groups.admissionClosed':completed?'groups.completed':'groups.verifyingAccess')}</p>}
   {access.purchaseAllowed&&sale==='on_sale'&&<ActionButton data-testid={owned.length?'group-buy-more':'group-buy'} tone={owned.length?'secondary':'primary'} onClick={openTickets}>{t(owned.length?'groups.friendTickets':'groups.buy')}</ActionButton>}
   {access.purchaseAllowed&&sale==='external'&&<ActionLink tone="secondary" href={'/events/'+chosen.eventId}>{t('outings.viewEvent')}</ActionLink>}
   {access.active&&sale!=='on_sale'&&sale!=='external'&&!plan.myPendingPayment&&!plan.myCheckoutReservation&&<div data-testid="group-sales-status" className={s.salesStatus}><Ticket size={17} aria-hidden/><span>{t('outings.availability.'+sale)}</span>{sale==='unavailable'&&<ActionButton data-testid="group-sales-retry" tone="secondary" className={s.circle} aria-label={t('common.retry')} onClick={()=>void model.store.loadPlan(groupId,planId)}><RotateCcw size={17}/></ActionButton>}</div>}
   {!!tickets.error&&<ActionButton tone="ghost" onClick={tickets.retry}>{t('groups.ticket_unknown')} · {t('common.retry')}</ActionButton>}{transfers.error&&<p className={s.error} role="alert">{t(transfers.error)}</p>}
  </GroupPageFooter>
 </>:<>
  <div className={s.sectionHead}><h2>{t('groups.proposalsTitle')}</h2>{!closed&&plan.outingDate&&<ActionButton data-testid="group-add-proposal" tone="ghost" size="compact" onClick={add}><Plus size={17}/>{t('groups.addShort')}</ActionButton>}</div>
  {!plan.outingDate?<div className={s.stack}><p className={s.muted}>{t(owner?'groups.chooseNightContext':'groups.creatorChoosingNight')}</p><p className={s.muted}>{plan.candidateDates?.map(day=>groupNightDate(day.date,i18n.language)).join(' · ')}</p></div>:!plan.options.length?<p className={s.muted}>{t('groups.eventsEmptyHint')}</p>:<p className={s.muted}>{t('groups.multiSupport')}</p>}
  {plan.options.map(option=><EventProposal key={option.eventId} plan={plan} group={group} actor={actor} eventId={option.eventId} disabled={model.busy} onChange={supported=>action('vote',{eventId:option.eventId,...(supported?{answer:'yes'}:{remove:true})})} actions={removal(option)}/>)}
  {owner&&!closed&&plan.options.length>0&&<GroupPageFooter><ActionButton data-testid="group-choose-destination" disabled={!plan.options.some(option=>option.available)} onClick={()=>{setChoiceRevision(plan.revision??0);setConfirmChoice(singleChoice?.eventId??'');setPanel('destination')}}>{singleChoice?t('groups.pickEvent',{event:singleChoice.title}):t('groups.chooseDestination')}</ActionButton></GroupPageFooter>}
 </>}
 {panel==='edit'&&<ProposeNight group={group} model={model} plan={plan} onClose={()=>setPanel(null)} onSaved={()=>setPanel(null)}/>}
 {panel==='destination'&&<GroupSheet title={t('groups.chooseDestination')} testId="group-destination-sheet" busy={model.busy} onClose={()=>setPanel(null)} footer={<ActionButton data-testid="group-confirm-choice" aria-busy={model.busy} disabled={model.busy||closed||!destination?.available} onClick={()=>void action('choose',{eventId:confirmChoice,revision:choiceRevision}).then(ok=>{if(ok){setPanel(null);setConfirmChoice('')}})}>{t('groups.confirmDestination')}</ActionButton>}>
  <p className={s.muted}>{t('groups.destinationHint')}</p><div role="radiogroup" aria-label={t('groups.chooseDestination')}>{plan.options.map(option=><label className={s.destinationChoice} key={option.eventId}><input data-testid={'group-destination-'+option.eventId} type="radio" name="destination" checked={confirmChoice===option.eventId} disabled={!option.available||model.busy} onChange={()=>setConfirmChoice(option.eventId)}/><EventPreview title={option.title} startTime={option.startTime} imageUrl={option.imageUrl} location={option.location}/></label>)}</div>{model.error&&<p role="alert" className={s.error}>{t(model.error)}</p>}
 </GroupSheet>}
 {panel==='reconsider'&&owner&&!completed&&<GroupSheet title={t('groups.reopen')} onClose={()=>setPanel(null)} busy={model.busy} footer={<ActionButton aria-busy={model.busy} disabled={model.busy} onClick={()=>void action('reopen',{revision:choiceRevision,reason:cancelled?'cancelled':'other'}).then(ok=>{if(ok)setPanel(null)})}>{t('groups.reopen')}</ActionButton>}><p className={s.muted}>{t('groups.previous')}</p>{model.error&&<p role="alert" className={s.error}>{t(model.error)}</p>}</GroupSheet>}
 {ticketEditor&&actor&&access.purchaseAllowed&&sale==='on_sale'&&<PlanTicketRecipients key={actor+':'+plan.id+':'+plan.decisionRound} open={buying} plan={plan} actor={actor} pendingCount={group.members.filter(m=>m.status==='pending').length} onClose={()=>setBuying(false)}/>}{ticket&&<TicketPreview ticket={ticket} tickets={owned} onSelect={ticket=>setSelected(ticket.id)} onClose={()=>setSelected('')}/>}
 </main>;
}

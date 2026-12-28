"use client";
import {useState,useEffect,useRef,useLayoutEffect,useCallback} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslation} from 'react-i18next';
import {ApiClient} from '@packages/api-client/client';
import {parsePlans,type OutingPlan,type PlanFriend} from '@packages/app-core/outings/model';
import {recipientReview,type RecipientMode,selectTicketRecipients,recipientStatusKey,planTicketOffers,ticketRights,purchaseScopeChanged,currentTicketReview,giftWindowOpen,ticketCheckoutSelection,type RecipientPromo,outingCheckoutRecovery,type OutingCheckoutRecovery} from '@packages/app-core/outings/experience';
import styles from './recipients.module.css';
import {Check,ChevronRight,Clock,Ticket} from 'lucide-react';
import {getRemainingTicketCapacity,groupTicketOfferReason} from '@packages/app-core/checkout/ticketAvailability';
import {TicketOptions,GroupPromoNotice} from "@/features/checkout/TicketOptions";
import {useTicketAccess} from "@/features/checkout/useTicketAccess";
import {groupKey,checkoutItem} from "@packages/app-core/checkout/offers";
import {isTicketSelectionAvailable} from "@packages/app-core/checkout/ticketAvailability";
import {checkoutTotals} from '@packages/app-core/checkout/totals';
import {formatRon} from '@packages/app-core/events/serviceFee';
import type {Event} from '@/core/DataProvider';
import {useDataProvider} from '@/core/DataProviderContext';
import {useCachedClientQuery} from '@/lib/useCachedClientQuery';
import {GroupSheet} from '@/features/groups/GroupSheet';
import gs from '@/features/groups/groups.module.css';
import {ActionButton} from '@/components/ui/ActionButton';
import {EventPreview} from '@/features/groups/EventPreview';
import {TicketCheckoutDrawer} from '@/features/checkout/TicketCheckoutDrawer';
import {MemberAvatar} from './OutingPrimitives';
import {CheckoutReservationRecovery} from './CheckoutReservationRecovery';
import s from './outings.module.css';

type Props={plan?:OutingPlan;eventId?:string;actor:string;onClose:()=>void;friendsOnly?:boolean;purchaseTarget?:string;open?:boolean;pendingCount?:number};
export function PlanTicketRecipients({plan:sourcePlan,eventId,actor,onClose,purchaseTarget,friendsOnly=!!purchaseTarget&&purchaseTarget!==actor,open=true,pendingCount=0}:Props){
 const {t}=useTranslation(),auth=useDataProvider(),router=useRouter(),[reviewedPlan,setReviewedPlan]=useState<OutingPlan>(),[recovery,setRecovery]=useState<OutingCheckoutRecovery>(),plan=reviewedPlan??sourcePlan,id=plan?.chosenEventId??eventId??'';
 useEffect(()=>setReviewedPlan(undefined),[sourcePlan?.id,sourcePlan?.revision,sourcePlan?.decisionRound]);
 const query=useCachedClientQuery<Event|null>(open?'plan-purchase:'+actor+':'+id:null,()=>ApiClient.instance.get('/events/{id}',{params:{path:{id}},cache:'no-store'}),null);
 const people=useCachedClientQuery<PlanFriend[]>(plan||!open?null:'gift-friends:'+actor,()=>ApiClient.instance.get('/friends',{cache:'no-store'}),[]);
 const access=useTicketAccess(open?query.data:null);
 const event=query.data?access.withOffers(query.data):null,friends:OutingPlan['members']=people.data.map(friend=>({userId:friend.id,username:friend.username,avatarUrl:friend.avatarUrl,status:'accepted'}));
 const [chosen,setChosen]=useState<string[]|undefined>(friendsOnly&&purchaseTarget?[purchaseTarget]:undefined),[tier,setTier]=useState(''),[checkout,setCheckout]=useState(false),[extra,setExtra]=useState<string>(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [review,setReview]=useState(false),[promo,setPromo]=useState<RecipientPromo>();
 const [choosingType,setChoosingType]=useState(false),[checkingPlan,setCheckingPlan]=useState(!!sourcePlan),[planError,setPlanError]=useState(false);
 const body=useRef<HTMLDivElement>(null),bodyScroll=useRef(0),planSource=useRef(sourcePlan);planSource.current=sourcePlan;
 const request=useRef<{fingerprint:string;key:string}|null>(null),submitting=useRef(false),alive=useRef(true),current=useRef(auth);current.current=auth;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{if(!open){setDeclinedApproval('');if(purchaseTarget){setSelectionMode('explicit')}if(purchaseTarget){setChosen(friendsOnly?[purchaseTarget]:undefined);setConfirmedTier('');setTier('');setPromo(undefined);setReview(false)}setChoosingType(false);setCheckout(false);setExtra(undefined);setRecovery(undefined);setError('')}},[open]);
 // Every new opening rechecks membership and ticket state. Closing keeps the
 // local selection in this mounted, account/outing-scoped editor, never storage.
 useEffect(()=>{
  if(!open||!planSource.current)return;let stale=false;const original=planSource.current,token=auth.getToken();setCheckingPlan(true);setPlanError(false);
  void ApiClient.instance.get('/outings/plans/{planID}',{params:{path:{planID:original.id}},cache:'no-store'}).then(value=>{if(stale||current.current.getToken()!==token)return;const fresh=parsePlans([value])[0]!;setReviewedPlan(fresh);if(fresh.chosenEventId!==original.chosenEventId||fresh.decisionRound!==original.decisionRound){setError('groups.ticketSelectionUnavailable');setRecovery({kind:'review_outing',messageKey:'groups.ticketSelectionUnavailable',actionKey:'groups.viewOuting'})}}).catch(()=>{if(!stale)setPlanError(true)}).finally(()=>{if(!stale)setCheckingPlan(false)});
  return()=>{stale=true};
 },[open,sourcePlan?.id,sourcePlan?.decisionRound,actor]);
 useLayoutEffect(()=>{if(body.current)body.current.scrollTop=choosingType?0:bodyScroll.current},[choosingType]);
 const now=Date.now(),extraOnly=purchaseTarget===actor;
 const [confirmedTier,setConfirmedTier]=useState('');
 const mode=extraOnly?'extra':friendsOnly?'friends':'standard';
 const {offers,types,needsChoice,unavailable:modeUnavailable}=planTicketOffers(event,plan,now,mode);
 const selected=types.find(type=>type.id===tier);
 const inlineTypes=!!purchaseTarget;
 const typeIdentity=selected?JSON.stringify([selected.id,ticketRights(selected),selected.priceRon]):'';
 const chooseExplicitly=inlineTypes&&needsChoice&&confirmedTier!==typeIdentity;
 useEffect(()=>{if(!tier&&types[0])setTier(types[0].id)},[tier,types]);
 const transferable=!!event&&giftWindowOpen(event,selected??types[0],plan,now);
 const [selectionMode,setSelectionMode]=useState<RecipientMode>('explicit');
 const [declinedApproval,setDeclinedApproval]=useState(''),[noLongerGoing,setNoLongerGoing]=useState('');
 const cart=selectTicketRecipients({plan,people:friends,actor,transferable,ids:chosen,friendsOnly,selectionMode});
 const {selectable}=cart;
 const eligible=friendsOnly&&plan?cart.available:cart.roster;
 const unit=event&&selected?checkoutTotals(event,{[selected.id]:1},promo?.discountPercent):undefined;
 const supplement=cart.supplement&&selected&&selected.priceRon>0?cart.supplement:undefined;
 const confirmation=supplement&&JSON.stringify([actor,id,plan?.sessionId,tier,unit?.total,supplement]);
 const selfOnly=extraOnly||!!confirmation&&confirmation===extra;
 const ids=selfOnly?[actor]:cart.selected;
 const [packs,setPacks]=useState<{key:string;count:number}>();
 const packKey=JSON.stringify([id,tier,ids,selected?.groupOffer]);
 const groups=packs?.key===packKey?packs.count:0;
 const quantities=selected?{[selected.id]:ids.length,...(groups>0&&{[groupKey(tier)]:groups})}:{};
 const totals=event&&selected&&ids.length?checkoutTotals(event,quantities,promo?.discountPercent):undefined;
 const reviewTerms=recipientReview(plan,ids,selectionMode,typeIdentity,totals?.total);
 const declinedApproved=declinedApproval===reviewTerms.signature;
 const requiresApproval=!selfOnly&&reviewTerms.declined.length>0&&!declinedApproved;
 const selection=ticketCheckoutSelection(plan,ids,selfOnly?{accessVersion:supplement!,ticketTypeId:tier}:undefined,
  selectionMode,declinedApproved?reviewTerms.declined.map(m=>m.userId):[]);
 const removed=cart.removed.length>0;
 const changed=review||removed;
 const [conflictId,setConflictId]=useState<string>();
 const pendingName=cart.roster.find(m=>m.userId===conflictId&&(m.ticketState==='processing'||m.reserved))?.username;
 const needsRefresh=!!plan&&eligible.some(m=>!m.ticketState||m.ticketState==='unknown'||m.reserved||m.ticketState==='offered'||m.ticketState==='processing');
 const showContinue=!!ids.length&&!!totals&&(!selfOnly||!!confirmation);
 const savedOption=plan?.options?.find(option=>option.eventId===id&&option.sessionId===plan.sessionId);
 const summary=event??(savedOption&&{title:savedOption.title,startTime:savedOption.startTime,bannerUrl:savedOption.imageUrl,locationName:savedOption.location});
 const startTime=savedOption?.startTime??summary?.startTime;
 const offerReason=event?groupTicketOfferReason({...event,ticketTypes:offers},actor):undefined;
 const contextChanged=purchaseScopeChanged(sourcePlan,plan);
 const lowStock=!!selected&&getRemainingTicketCapacity(selected)<ids.length;
 const stillValid=!!selected&&isTicketSelectionAvailable(types,quantities,now)&&ids.length>0&&ids.length<=8&&!lowStock&&(!plan||!!plan.decisionRound)&&!contextChanged&&!chooseExplicitly&&(!selfOnly||!!confirmation);
 const canChooseType=!inlineTypes&&(types.length>1||!selected&&types.length>0);
 const hasFriend=ids.some(userId=>userId!==actor);
 const choose=(ids:string[],mode:RecipientMode='explicit')=>{
  setSelectionMode(mode);setDeclinedApproval('');setNoLongerGoing('');setChosen(ids);setExtra(undefined);
 };
 const chooseConfirmed=()=>{
  const next=cart.toggleAll();
  choose(next,next.length&&next.every(id=>cart.automatic.includes(id))?'confirmed':'explicit');
 };
 const changeType=(id:string)=>{
  const type=types.find(t=>t.id===id);
  if(!type||busy)return;
  setConfirmedTier(JSON.stringify([id,ticketRights(type),type.priceRon]));
  setTier(id);if(id!==tier)setPromo(undefined);setExtra(undefined);setError('');
 };
 useEffect(()=>{if(extra!==confirmation)setExtra(undefined)},[confirmation]);
 const resetExtra=()=>setExtra(undefined);
 const refreshable=recovery&&recovery.kind!=='uncertain'&&recovery.kind!=='existing_payment'&&recovery.kind!=='review_outing';
 const checking=query.pending||checkingPlan||query.refreshing&&(!event||!!offerReason);
 const unavailable=checking?'groups.ticketChecking':plan&&!selfOnly&&!reviewTerms.complete?'groups.ticketCheckFailed':query.error||query.refreshError||planError||!event?'groups.ticketCheckFailed':contextChanged?'outings.v2.destinationChanged':offerReason??modeUnavailable??(extraOnly&&!cart.supplement?'groups.selectionChanged':undefined);
 const blocked=!!unavailable||!!recovery;
 // A removed recipient never comes back silently when a reservation expires.
 useEffect(()=>{
  if(!open||blocked||!removed||!selected||!plan||selfOnly)return;
  setReview(true);setChosen(cart.selected);setDeclinedApproval('');
  if(selectionMode==='confirmed')setNoLongerGoing(cart.roster.filter(m=>cart.removed.includes(m.userId)&&m.attendance!=='yes').map(m=>m.username).join(', '));
  setConflictId(eligible.find(m=>cart.removed.includes(m.userId)&&(m.ticketState==='processing'||m.reserved))?.userId);
  if(body.current)body.current.scrollTop=0;
 },[open,blocked,removed,selected,plan,cart.selected,cart.removed,eligible]);
 useEffect(()=>{if(blocked&&choosingType)setChoosingType(false)},[blocked,choosingType]);
 const valid=!blocked&&!removed&&!requiresApproval&&(selfOnly||reviewTerms.complete)&&!query.refreshing&&stillValid&&auth.user?.properties.id===actor;
 const basket=JSON.stringify([selection,quantities,totals?.total]);
 const confirmed=useRef('');
 useEffect(()=>{if(checkout&&confirmed.current!==basket){setCheckout(false);setReview(true)}},[basket,checkout]);
 const continuePurchase=async()=>{
  if(valid&&!selfOnly)setChosen(ids);
  if(!valid||!selected||busy||submitting.current)return;
  if(plan&&event){
   submitting.current=true;setBusy(true);setError('');
   const token=auth.getToken();
   try{
    const [fresh,raw]=await Promise.all([
     ApiClient.instance.get('/events/{id}',{params:{path:{id}},cache:'no-store'}),
     ApiClient.instance.get('/outings/plans/{planID}',{params:{path:{planID:plan.id}},cache:'no-store'}),
    ]);
    if(!alive.current||current.current.getToken()!==token||current.current.user?.properties.id!==actor)return;
    const verified=parsePlans([raw])[0]!;
    const before=currentTicketReview(event,plan,actor,ids,tier,promo?.discountPercent,selfOnly,now);
    const updated=access.withOffers(fresh);
    const updatedSelection=updated.ticketTypes?.find(t=>t.id===tier);
    const samePricing=updatedSelection && isTicketSelectionAvailable(updated.ticketTypes??[],quantities)
      && checkoutTotals(updated,quantities,promo?.discountPercent).total===totals?.total
      && JSON.stringify(updatedSelection.groupOffer)===JSON.stringify(selected.groupOffer);
    const after=samePricing&&currentTicketReview(updated,verified,actor,ids,tier,promo?.discountPercent,selfOnly,Date.now());
    if(!before||before!==after||purchaseScopeChanged(plan,verified)||purchaseScopeChanged(plan,planSource.current)){
     setReviewedPlan(verified);query.setData(()=>fresh);
     setDeclinedApproval('');setReview(true);setError('groups.selectionChanged');setConfirmedTier('');return;
    }
   }catch{if(alive.current)setError('groups.ticketCheckFailed');return}
   finally{submitting.current=false;if(alive.current)setBusy(false)}
  }
  if(selected.priceRon>0){confirmed.current=basket;setCheckout(true);return}
  submitting.current=true;setBusy(true);setError('');const token=auth.getToken(),body={items:[checkoutItem(selected,quantities,access.tokenFor(selected.id))],outing:selection},fingerprint=JSON.stringify(body);
  if(request.current?.fingerprint!==fingerprint)request.current={fingerprint,key:crypto.randomUUID()};
  try{await ApiClient.instance.post('/events/{id}/tickets/book',{params:{path:{id}},body,idempotencyKey:request.current.key});if(!alive.current||current.current.getToken()!==token||current.current.user?.properties.id!==actor)return;onClose();router.push(ids.every(person=>person!==actor)?'/ticket-transfers':'/users/me/tickets')}
  catch(cause){if(alive.current){const issue=outingCheckoutRecovery(cause);setRecovery(issue);setError(issue?.messageKey??'outings.v2.recipientChanged')}}finally{submitting.current=false;if(alive.current)setBusy(false)}
 };
 const reviewSelection=async()=>{
  if(busy)return;setBusy(true);const token=auth.getToken();try{
   if(plan){const fresh=parsePlans([await ApiClient.instance.get('/outings/plans/{planID}',{params:{path:{planID:plan.id}},cache:'no-store'})])[0]!;
    if(!alive.current||current.current.getToken()!==token)return;
    if(fresh.chosenEventId!==id||fresh.decisionRound!==plan.decisionRound||recovery?.kind==='review_outing'){onClose();router.push(fresh.groupId?'/groups/'+fresh.groupId+'/outings/'+fresh.id:'/outings/'+fresh.id);return}
    setReviewedPlan(fresh);
    if(recovery?.kind==='uncertain'){
     const own=fresh.myPendingPayment??fresh.myCheckoutReservation;
     if(own)setRecovery({kind:'existing_payment',messageKey:'outings.v2.existingPayment',actionKey:'outings.v2.checkingPayment',orderId:own.orderId});
     return;
    }
   }else if(recovery?.kind==='uncertain'){onClose();router.push('/users/me/invoices');return}
   const refreshed=await query.retryResult();if(!alive.current||current.current.getToken()!==token)return;if(!refreshed){setError('feedback.loadFailed');return}setPlanError(false);resetExtra();if(recovery)setReview(true);setRecovery(undefined);setError('');
  }catch{setError('feedback.loadFailed')}finally{if(alive.current)setBusy(false)}
 };
 // A rejected reservation never falls through to a smaller checkout.
 useEffect(()=>{if(refreshable&&open&&!busy)void reviewSelection()},[recovery,open]);
 const closeCheckout=useCallback(()=>setCheckout(false),[]),keepQuantities=useCallback(()=>{},[]);
 const summaryContent=summary&&<EventPreview title={summary.title} imageUrl={summary.bannerUrl} startTime={startTime!} location={summary.locationName}>
  {!blocked&&!inlineTypes&&<small className={styles.price}>{selected?.name??t('groups.selectTicketType')}{unit?' · '+t('groups.priceWithFees',{price:formatRon(unit.total)}):''}</small>}
 </EventPreview>;
 const title=choosingType?'groups.selectTicketType':selfOnly?'groups.selfExtra':friendsOnly?'groups.forFriends':'groups.ticketRecipients';
 return <><GroupSheet panelClassName={inlineTypes?styles.ticketPanel:undefined} open={open&&!checkout} title={t(title)} onBack={choosingType?()=>setChoosingType(false):selfOnly&&!extraOnly?resetExtra:undefined} onClose={onClose} bodyRef={body} busy={busy} testId="group-ticket-recipients" footer={choosingType||blocked?undefined:<>
  {lowStock&&<p data-testid="outing-stock-warning" role="alert" className={s.error}>{t('groups.notEnoughTickets')}</p>}
  {totals&&showContinue&&<>
   <div className={styles.total} data-testid="group-ticket-total"><span>{ids.length} × {selected?.name}</span><strong>{formatRon(totals.total)}</strong></div>
   {totals.total>0&&<p className={gs.sheetFee} data-testid="group-ticket-breakdown">{t('groups.ticketFeeDetail',{subtotal:formatRon(totals.subtotal-totals.discount),fee:formatRon(totals.fee)})}</p>}
  </>}
  {chooseExplicitly&&<p className={gs.sheetFee}>{t('groups.selectTicketType')}</p>}
  {showContinue&&<ActionButton data-testid="outing-recipients-continue" disabled={!valid} busy={busy} onClick={()=>void continuePurchase()}>{selfOnly?t('groups.confirmSelfExtra',{type:selected?.name,price:formatRon(unit!.total)}):selected?.priceRon===0?t('groups.confirmFreeTickets'):t(changed?'groups.reviewRecipients':'groups.continueTickets')+' · '+formatRon(totals!.total)}</ActionButton>}
  {!ids.length&&cart.available.length>0&&<p role="status" className={gs.sheetFee}>{t('groups.ticketSelectionRequired')}</p>}
  {supplement&&!selfOnly&&<button type="button" className={styles.extra} data-testid="outing-self-extra" onClick={()=>setExtra(confirmation)} disabled={busy}>{t('groups.selfExtra')}</button>}
 </>}>
 {choosingType&&!blocked?<div className={gs.ticketTypes} role="radiogroup" aria-label={t('groups.selectTicketType')}>{types.map(ticket=><button type="button" role="radio" aria-checked={tier===ticket.id} key={ticket.id} className={gs.ticketTypeOption} data-testid={'group-ticket-type-'+ticket.id} onClick={()=>{changeType(ticket.id);setChoosingType(false)}}><span><strong>{ticket.name}</strong>{ticket.description&&<small>{ticket.description}</small>}</span><span className={gs.ticketTypePrice}>{formatRon(checkoutTotals(event!,{[ticket.id]:1}).total)}<span className={gs.ticketChoiceMark} aria-hidden>{tier===ticket.id&&<Check size={14}/>}</span></span></button>)}</div>:<>
 {summaryContent&&<section className={styles.summary} data-testid="group-ticket-type-summary">{summaryContent}
  {!blocked&&!selfOnly&&canChooseType&&<button type="button" className={styles.choose} data-testid="group-ticket-type-open" aria-label={t('groups.selectTicketType')+' '+selected?.name} onClick={()=>{bodyScroll.current=body.current?.scrollTop??0;setChoosingType(true)}}><ChevronRight size={18}/></button>}
 </section>}
 {access.field(busy||checkout||!!recovery||checking)}
 {!blocked&&selected?.groupOffer&&!selfOnly&&<div className="space-y-3">
   <TicketOptions ticket={selected} tickets={types} nowMs={now} prefix="outing" recipients={ids.length}
     quantities={quantities} disabled={busy} onChange={update=>{
       setPacks({key:packKey,count:update(quantities)[groupKey(tier)]??0});setPromo(undefined);
     }}/>
   {groups>0&&<GroupPromoNotice/>}
 </div>}
 {blocked?<section className={gs.ticketUnavailable} data-testid="outing-ticket-status">
   {recovery?.kind==='existing_payment'&&recovery.orderId?<CheckoutReservationRecovery orderId={recovery.orderId} eventId={id} sessionId={plan?.myPendingPayment?.sessionId??plan?.myCheckoutReservation?.sessionId} attempted={!!plan?.myPendingPayment} onResolved={reviewSelection}/>:<>
    {!(event?.hasLockedTickets&&!recovery&&['groups.ticketNotListed','groups.ticketSoldOut'].includes(unavailable??''))&&<p role={recovery||unavailable==='groups.ticketCheckFailed'?'alert':'status'}>{t(error||recovery?.messageKey||unavailable!)}</p>}
    {(recovery||unavailable==='groups.ticketCheckFailed'||contextChanged)&&<ActionButton data-testid={recovery?'group-review-selection':'outing-ticket-retry'} tone="secondary" size="compact" busy={busy} onClick={()=>void reviewSelection()}>{t(recovery?.actionKey??'common.retry')}</ActionButton>}
   </>}
 </section>:!selfOnly&&<>
 {changed&&<div role="alert" data-testid="outing-revised-selection" className={styles.notice}>{pendingName&&<strong>{t('groups.anotherBuyer',{name:pendingName})}</strong>}{noLongerGoing?t('groups.noLongerGoing',{name:noLongerGoing}):t('groups.selectionChanged')}</div>}
 <section className={gs.ticketSection}>
  {!inlineTypes&&<div className={styles.heading}><h3>{t('checkout.ticketCount',{count:ids.length})}</h3>
   {!!cart.automatic.length&&<button type="button" data-testid="group-ticket-select-without" disabled={busy} onClick={()=>chooseConfirmed()}>{t(cart.allSelected?'groups.clearRecipients':'groups.allWithoutTicket')}</button>}
  </div>}
  <div className={gs.ticketPeople}>{eligible.map(member=>{
   const checked=ids.includes(member.userId),disabled=busy||!selectable(member)||!checked&&ids.length>=8;
   return <label key={member.userId} className={gs.ticketPerson} aria-disabled={disabled}>
    <MemberAvatar name={member.username} uri={member.avatarUrl} userId={member.userId}/>
    <span className={gs.ticketPersonText}><strong>{member.userId===actor?t('groups.ticketsYou'):member.username}</strong><small>{t(inlineTypes?(member.attendance==='yes'?'groups.attending':member.attendance==='no'?'groups.declined':'groups.unanswered'):plan?recipientStatusKey(member,actor):'groups.manualGift')}</small></span>
    <input type="checkbox" data-testid={'outing-recipient-'+member.userId} disabled={disabled} checked={checked} onChange={()=>choose(cart.toggle(member.userId))}/>
    {selectable(member)?<span className={gs.ticketChoiceMark} aria-hidden>{checked&&<Check size={14}/>}</span>:member.ticketState==='valid'?<Ticket size={18} aria-hidden/>:<Clock size={18} aria-hidden/>}
   </label>
  })}</div>
  {requiresApproval&&<div className={styles.notice} data-testid="outing-declined-gift">
    {reviewTerms.declined.map(m=><p key={m.userId} role="alert">{m.userId===actor?t('groups.declinedSelf'):t('groups.declinedGift',{name:m.username})}</p>)}
    <ActionButton tone="secondary" size="compact" disabled={busy} onClick={()=>setDeclinedApproval(reviewTerms.signature)}>{t('groups.confirmDeclinedGift')}</ActionButton>
  </div>}
  {!cart.available.length&&<p className={gs.sheetFee}>{t('groups.ticketNoRecipients')}</p>}
  {needsRefresh&&<ActionButton tone="ghost" size="compact" disabled={busy} onClick={()=>void reviewSelection()}>{t('groups.refreshRecipients')}</ActionButton>}
  {!inlineTypes&&pendingCount>0&&<p className={gs.sheetFee}>{t('groups.invitedCount',{count:pendingCount})}</p>}
  {hasFriend&&<p className={gs.sheetFee}>{t('groups.friendTicketDelivery')}</p>}
  {eligible.length>8&&<p className={gs.sheetFee}>{t('groups.ticketRecipientLimit',{count:8})}</p>}
  {!plan&&!!people.error&&<ActionButton onClick={people.retry}>{t('common.retry')}</ActionButton>}
 </section>
 {!transferable&&eligible.some(m=>m.userId!==actor)&&<p className={gs.sheetFee}>{t('outings.v2.giftWindowClosed')}</p>}
 </>}
 {!blocked&&inlineTypes&&(selfOnly||cart.available.length>0)&&<div className={styles.tiers} role="radiogroup" aria-label={t('groups.selectTicketType')}>
  {types.map(type=><button type="button" key={type.id} role="radio" aria-checked={tier===type.id} data-testid={'outing-tier-'+type.id}
    disabled={busy} onClick={()=>changeType(type.id)}>
    <span>{type.name}</span>
    <strong>{formatRon(checkoutTotals(event!,{[type.id]:1},tier===type.id?promo?.discountPercent:undefined).total)}</strong>
  </button>)}
 </div>}
 {!blocked&&inlineTypes&&!!selected?.description&&<p className={gs.sheetFee}>{selected.description}</p>}
 {!blocked&&!!error&&(!changed||selfOnly||error!=='groups.selectionChanged')&&<p role="alert" className={s.error}>{t(error)}</p>}
 {!blocked&&!!tier&&!selected&&<p role="alert" className={s.muted}>{t('groups.ticketSelectionUnavailable')}</p>}
 </>}
 </GroupSheet>
 {open&&checkout&&confirmed.current===basket&&event&&<TicketCheckoutDrawer event={event} tokenFor={access.tokenFor} quantities={quantities} onQuantitiesChange={keepQuantities} open onClose={closeCheckout} historyBack={false} outing={selection} recipientNames={ids.map(id=>eligible.find(member=>member.userId===id)?.username??'')} initialPromo={promo} onOutingRecovery={(issue,discount)=>{setCheckout(false);setPromo(discount);setRecovery(issue)}}/>}
 </>;
}

import React,{useState,useEffect,useRef} from 'react';
import {StyleSheet,View} from 'react-native';
import type {BottomSheetScrollViewMethods} from '@gorhom/bottom-sheet';
import {useNavigation} from '@react-navigation/native';
import {useQuery} from '@tanstack/react-query';
import {randomUUID} from 'expo-crypto';
import {Check,ChevronRight,Clock,Ticket} from 'lucide-react-native';
import {recipientReview,type RecipientMode,selectTicketRecipients,recipientStatusKey,planTicketOffers,ticketRights,purchaseScopeChanged,currentTicketReview,giftWindowOpen,ticketCheckoutSelection,type RecipientPromo,outingCheckoutRecovery,type OutingCheckoutRecovery} from '@packages/app-core/outings/experience';
import {parsePlans} from '@packages/app-core/outings/model';
import {getRemainingTicketCapacity,groupTicketOfferReason} from '@packages/app-core/checkout/ticketAvailability';
import {checkoutTotals} from '@packages/app-core/checkout/totals';
import {formatRon} from '@packages/app-core/events/serviceFee';
import type {OutingPlan,PlanFriend} from '@packages/app-core/outings/model';
import {useEvent,queryClient} from '../data/queries';
import {accountApi,useAuth} from '../auth/AuthProvider';
import {GroupActionSheet} from '../groups/GroupActionSheet';
import {EventImage} from '../ui/common';
import {groupEventDate} from '@packages/app-core/social/groupPresentation';
import {Text} from '../ui/Text';
import {usePreferences} from '../usePreferences';
import {MemberAvatar,OutingPressable,OutingAction} from './OutingPrimitives';
import {o} from './outingsStyles';
import {colors} from '../ui/theme';
import {openAccountPage} from '../navigation/accountNavigation';

export type RecipientTaskDraft={scope:string;ids:string[];tier:string;selectionMode?:RecipientMode};
type Props={plan?:OutingPlan;eventId?:string;actor:string;onClose:(continued?:boolean)=>void;reviewCheckout?:{selectionMode?:RecipientMode;ids:string[];tier:string;promo?:RecipientPromo};onReviewSelection?:()=>void;onRecoverCheckout?:(orderId:string)=>Promise<void>;friendsOnly?:boolean;purchaseTarget?:string;draftRef?:React.MutableRefObject<RecipientTaskDraft|null>;pendingInvitations?:number};
export function PlanTicketRecipients({plan:sourcePlan,reviewCheckout,eventId,actor,onClose,onReviewSelection,onRecoverCheckout,purchaseTarget,friendsOnly=!!purchaseTarget&&purchaseTarget!==actor,draftRef,pendingInvitations}:Props){
 const {copy,language}=usePreferences(),navigation=useNavigation<any>(),auth=useAuth('account');
 const id=sourcePlan?.chosenEventId??eventId??'',query=useEvent(id),event=query.data;
 const people=useQuery({queryKey:['gift-friends',actor],enabled:!sourcePlan,queryFn:({signal})=>accountApi<PlanFriend[]>('/friends',{signal})});
 const verified=useQuery({queryKey:['ticket-recipients',actor,sourcePlan?.membershipId,sourcePlan?.id,sourcePlan?.decisionRound,sourcePlan?.revision],enabled:!!sourcePlan,refetchOnMount:'always',retry:false,gcTime:0,
   queryFn:async({signal})=>parsePlans([await accountApi('/outings/plans/'+sourcePlan!.id,{signal})])[0]!});
 const plan=verified.data??sourcePlan;
 const friends:OutingPlan['members']=(people.data??[]).map(friend=>({userId:friend.id,username:friend.username,avatarUrl:friend.avatarUrl,status:'accepted'}));
 const taskScope=[actor,sourcePlan?.membershipId,sourcePlan?.id,sourcePlan?.decisionRound,sourcePlan?.sessionId,id,friendsOnly].join(':');
 const cached=reviewCheckout??(draftRef?.current?.scope===taskScope?draftRef.current:undefined);
 const [chosen,setChosen]=useState<string[]|undefined>(cached?.ids??(friendsOnly&&purchaseTarget?[purchaseTarget]:undefined)),[tier,setTier]=useState(cached?.tier??''),[extra,setExtra]=useState<string>(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [review,setReview]=useState(!!reviewCheckout),[promo,setPromo]=useState<RecipientPromo|undefined>(reviewCheckout?.promo);
 const [page,setPage]=useState<'main'|'types'>('main'),scroll=useRef<BottomSheetScrollViewMethods>(null),mainOffset=useRef(0),restoring=useRef(false),restoreFrame=useRef<number|null>(null),purchasePending=useRef(false);
 const freeKey=useRef<{fingerprint:string;key:string}|null>(null),alive=useRef(true);
 const [closing,setClosing]=useState(false),afterDismiss=useRef<null|(()=>void)>(null),dismissed=useRef(false),closeRequested=useRef(false),scopeToken=useRef(auth.controller.getToken());
 const [recovery,setRecovery]=useState<OutingCheckoutRecovery>();
 const currentTask=useRef(taskScope);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(restoreFrame.current!==null)cancelAnimationFrame(restoreFrame.current)}},[]);
 const showPage=(next:'main'|'types')=>{restoring.current=true;setPage(next);if(restoreFrame.current!==null)cancelAnimationFrame(restoreFrame.current);restoreFrame.current=requestAnimationFrame(()=>{scroll.current?.scrollTo({y:next==='main'?mainOffset.current:0,animated:false});restoreFrame.current=requestAnimationFrame(()=>{restoring.current=false;restoreFrame.current=null})})};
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
 const [selectionMode,setSelectionMode]=useState<RecipientMode>(cached?.selectionMode??'explicit');
 const [declinedApproval,setDeclinedApproval]=useState(''),[noLongerGoing,setNoLongerGoing]=useState('');
 const cart=selectTicketRecipients({plan,people:friends,actor,transferable,ids:chosen,friendsOnly,selectionMode});
 const {selectable}=cart;
 const eligible=friendsOnly&&plan?cart.available:cart.roster;
 const unit=event&&selected?checkoutTotals(event,{[selected.id]:1},promo?.discountPercent):undefined;
 const supplement=cart.supplement&&selected&&selected.priceRon>0?cart.supplement:undefined;
 const confirmation=supplement&&JSON.stringify([actor,id,plan?.sessionId,tier,unit?.total,supplement]);
 const selfOnly=extraOnly||!!confirmation&&confirmation===extra;
 const ids=selfOnly?[actor]:cart.selected;
 const quantities=selected?{[selected.id]:ids.length}:{};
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
 const stillValid=!!selected&&ids.length>0&&ids.length<=8&&!lowStock&&(!plan||!!plan.decisionRound)&&!contextChanged&&!chooseExplicitly&&(!selfOnly||!!confirmation);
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
 const checking=query.isPending||!!sourcePlan&&verified.isFetching||query.isFetching&&(!event||!!offerReason);
 const unavailable=checking?'groups.ticketChecking':plan&&!selfOnly&&!reviewTerms.complete?'groups.ticketCheckFailed':query.isError||!!sourcePlan&&verified.isError||!event?'groups.ticketCheckFailed':contextChanged?'outings.v2.destinationChanged':offerReason??modeUnavailable??(extraOnly&&!cart.supplement?'groups.selectionChanged':undefined);
 const blocked=!!unavailable||!!recovery;
 // A removed recipient never comes back silently when a reservation expires.
 useEffect(()=>{
  if(blocked||!removed||!selected||!plan||selfOnly)return;
  setReview(true);setChosen(cart.selected);setDeclinedApproval('');
  if(selectionMode==='confirmed')setNoLongerGoing(cart.roster.filter(m=>cart.removed.includes(m.userId)&&m.attendance!=='yes').map(m=>m.username).join(', '));
  setConflictId(eligible.find(m=>cart.removed.includes(m.userId)&&(m.ticketState==='processing'||m.reserved))?.userId);
  scroll.current?.scrollTo({y:0,animated:false});
 },[blocked,removed,selected,plan,cart.selected,cart.removed,eligible]);
 const valid=!blocked&&!removed&&!requiresApproval&&(selfOnly||reviewTerms.complete)&&!query.isFetching&&stillValid;
 useEffect(()=>{if(currentTask.current===taskScope)return;currentTask.current=taskScope;setSelectionMode("explicit");setDeclinedApproval("");setChosen(undefined);setTier('');setExtra(undefined);setRecovery(undefined);setError('outings.v2.destinationChanged')},[taskScope]);
 useEffect(()=>{if(draftRef&&!checking&&!blocked)draftRef.current={scope:taskScope,ids:[...cart.selected],tier,selectionMode}},[selectionMode,taskScope,cart.selected.join(','),tier,draftRef,checking,blocked]);
 const refresh=async()=>{
  if(busy)return;
  setBusy(true);
  try{
   const [offer,roster]=await Promise.all([query.refetch(),sourcePlan?verified.refetch():people.refetch()]);
   if(!alive.current||auth.controller.getToken()!==scopeToken.current)return;
   if(offer.isError||roster.isError){setError('feedback.loadFailed');return}
   if(recovery)setReview(true);
   resetExtra();setRecovery(undefined);setError('');
  }catch{if(alive.current)setError('feedback.loadFailed')}finally{if(alive.current)setBusy(false)}
 };
 useEffect(()=>{if(refreshable&&!busy)void refresh()},[recovery]);
 const continuePurchase=async()=>{
  if(valid&&!selfOnly)setChosen(ids);
  if(!valid||!selected||busy||purchasePending.current||recovery||closeRequested.current||auth.controller.getToken()!==scopeToken.current)return;
  if(plan&&event){
   purchasePending.current=true;setBusy(true);setError('');
   try{
    const [offer,roster]=await Promise.all([query.refetch(),verified.refetch()]);
    if(!alive.current||closeRequested.current||auth.controller.getToken()!==scopeToken.current)return;
    if(offer.isError||roster.isError||!offer.data||!roster.data){setError('groups.ticketCheckFailed');return}
    const before=currentTicketReview(event,plan,actor,ids,tier,promo?.discountPercent,selfOnly,now);
    const after=currentTicketReview(offer.data,roster.data,actor,ids,tier,promo?.discountPercent,selfOnly,Date.now());
    if(!before||before!==after||purchaseScopeChanged(plan,roster.data)){
     setDeclinedApproval('');setReview(true);setError('groups.selectionChanged');setConfirmedTier('');return;
    }
   }catch{if(alive.current)setError('groups.ticketCheckFailed');return}
   finally{purchasePending.current=false;if(alive.current)setBusy(false)}
  }
  if(selected.priceRon>0){closeRequested.current=true;afterDismiss.current=()=>{const params={eventId:id,quantities,outing:selection,recipientNames:ids.map(id=>eligible.find(m=>m.userId===id)!.username),recipientPromo:promo,recipientActor:actor};if(reviewCheckout)navigation.replace('Checkout',params);else navigation.navigate('Checkout',params)};setClosing(true);return}
  purchasePending.current=true;setBusy(true);setError('');const token=auth.controller.getToken(),body={items:[{ticketTypeId:selected.id,quantity:ids.length}],outing:selection},fingerprint=JSON.stringify(body);
  if(freeKey.current?.fingerprint!==fingerprint)freeKey.current={fingerprint,key:randomUUID()};
  try{await accountApi('/events/'+id+'/tickets/book',{method:'POST',body,token,idempotencyKey:freeKey.current.key});if(!alive.current||closeRequested.current||auth.controller.getToken()!==token)return;
   void queryClient.invalidateQueries({queryKey:['tickets']});void queryClient.invalidateQueries({queryKey:['ticket-transfers']});closeRequested.current=true;afterDismiss.current=()=>{if(ids.every(person=>person!==actor))navigation.navigate('TicketTransfers');else openAccountPage(navigation,'Tickets')};setClosing(true);
  }catch(cause){if(alive.current&&!closeRequested.current&&auth.controller.getToken()===token){const action=outingCheckoutRecovery(cause);setRecovery(action);setError(action?.messageKey??'eventSheet.purchaseError')}}finally{purchasePending.current=false;if(alive.current)setBusy(false)}
 };
 const pendingCount=pendingInvitations??plan?.members.filter(member=>member.status==='pending').length??0;
 const recoveryButton=recovery?<OutingAction testID="outing-recipient-recovery" title={copy(recovery.actionKey)} busy={busy} onPress={()=>{if(refreshable){void refresh();return}closeRequested.current=true;afterDismiss.current=recovery.kind==='existing_payment'&&recovery.orderId?()=>onRecoverCheckout?void onRecoverCheckout(recovery.orderId!):navigation.navigate('CheckoutReturn',{eventId:id,nativeOrderId:recovery.orderId}):()=>{void queryClient.invalidateQueries({queryKey:['event',id]});onReviewSelection?.()};setClosing(true)}}/>:undefined;
 const footer=<View style={{gap:6}}>
   {lowStock&&<Text testID="outing-stock-warning" accessibilityRole="alert" style={o.error}>{copy('groups.notEnoughTickets')}</Text>}
   {!!totals&&showContinue&&<View testID="outing-ticket-total" style={{gap:3}}>
    <View style={s.totalRow}><Text style={[o.label,{flexShrink:1}]}>{ids.length} × {selected?.name}</Text><Text style={s.amount}>{formatRon(totals.total)}</Text></View>
    {totals.total>0&&<Text style={o.caption}>{copy('groups.ticketFeeDetail',{subtotal:formatRon(totals.subtotal-totals.discount),fee:formatRon(totals.fee)})}</Text>}
   </View>}
   {chooseExplicitly&&<Text style={o.caption}>{copy('groups.selectTicketType')}</Text>}
   {showContinue&&<OutingAction testID="outing-recipients-continue" title={selfOnly?copy('groups.confirmSelfExtra',{type:selected?.name??'',price:formatRon(unit!.total)}):selected?.priceRon===0?copy('groups.confirmFreeTickets'):copy(changed?'groups.reviewRecipients':'groups.continueTickets')+' · '+formatRon(totals!.total)} disabled={!valid||closing||page!=='main'} busy={busy} onPress={()=>void continuePurchase()}/>}
   {!ids.length&&cart.available.length>0&&<Text accessibilityLiveRegion="polite" style={o.caption}>{copy('groups.ticketSelectionRequired')}</Text>}
   {supplement&&!selfOnly&&<OutingPressable testID="outing-self-extra" disabled={busy} style={s.extra} onPress={()=>setExtra(confirmation)}><Text style={o.body}>{copy('groups.selfExtra')}</Text></OutingPressable>}
 </View>;
 const choosingType=page==='types'&&!blocked;
 useEffect(()=>{if(blocked&&page==='types')setPage('main')},[blocked,page]);
 const ticketSummary=summary&&<View testID="outing-ticket-context" style={s.eventRow}>
  <EventImage uri={summary.bannerUrl} fallback="neutral" style={s.photo}/>
  <View style={s.identity}><Text style={s.eventName}>{summary.title}</Text>
   <Text style={o.caption}>{[groupEventDate(startTime!,language),summary.locationName].filter(Boolean).join(' · ')}</Text>
   {!blocked&&!inlineTypes&&<Text style={o.caption}>{selected?.name??copy('groups.selectTicketType')}{unit?' · '+copy('groups.priceWithFees',{price:formatRon(unit.total)}):''}</Text>}
  </View>
  {!blocked&&!selfOnly&&canChooseType&&<ChevronRight size={18} color={colors.muted}/>}
 </View>;
 return <GroupActionSheet testID="group-recipient-sheet" title={copy(choosingType?'groups.selectTicketType':selfOnly?'groups.selfExtra':friendsOnly?'groups.forFriends':'groups.ticketRecipients')} onBack={choosingType?()=>showPage('main'):selfOnly&&!extraOnly?resetExtra:undefined} scrollRef={scroll} onScroll={event=>{if(page==='main'&&!restoring.current)mainOffset.current=event.nativeEvent.contentOffset.y}} closing={closing} contentEstimate={blocked?88:190+Math.min(8,eligible.length)*56} onRequestClose={()=>{closeRequested.current=true;afterDismiss.current=null;setClosing(true)}} onDismiss={()=>{if(dismissed.current||!alive.current)return;dismissed.current=true;const action=afterDismiss.current;afterDismiss.current=null;onClose(!!action);if(auth.controller.getToken()===scopeToken.current)action?.()}} footer={choosingType||blocked?undefined:footer}>
  {choosingType?<View testID="outing-ticket-types" accessibilityRole="radiogroup" accessibilityLabel={copy('groups.selectTicketType')} style={s.pass}>{types.map(type=><OutingPressable key={type.id} testID={'outing-ticket-type-'+type.id} accessibilityRole="radio" aria-checked={selected?.id===type.id} accessibilityState={{checked:selected?.id===type.id,disabled:busy}} disabled={busy} onPress={()=>{changeType(type.id);showPage('main')}} style={s.typeOption}><View style={s.identity}><Text style={o.label}>{type.name}</Text>{!!type.description&&<Text style={o.caption}>{type.description}</Text>}</View><Text style={s.unitPrice}>{formatRon(checkoutTotals(event!,{[type.id]:1}).total)}</Text><View style={[s.mark,selected?.id===type.id&&s.selectedMark]}>{selected?.id===type.id&&<Check size={14} color={colors.onAction}/>}</View></OutingPressable>)}</View>:<View testID="outing-ticket-main" style={{gap:12}}>
   {!blocked&&!selfOnly&&canChooseType?<OutingPressable testID="outing-select-ticket-type" accessibilityLabel={[copy('groups.selectTicketType'),selected?.name,unit&&copy('groups.priceWithFees',{price:formatRon(unit.total)})].filter(Boolean).join(', ')} disabled={busy} onPress={()=>showPage('types')}>{ticketSummary}</OutingPressable>:ticketSummary}
   {blocked?<View testID="outing-ticket-status" style={{gap:10,alignItems:'flex-start'}}><Text accessibilityRole={recovery||unavailable==='groups.ticketCheckFailed'?'alert':undefined} accessibilityLiveRegion="polite" style={o.body}>{copy(error||recovery?.messageKey||unavailable!)}</Text>
    {recoveryButton??(unavailable==='groups.ticketCheckFailed'?<OutingAction testID="outing-ticket-retry" size="compact" tone="secondary" title={copy('common.retry')} busy={busy} onPress={()=>void refresh()}/>:null)}
   </View>:!selfOnly&&<>
   {changed&&<View accessibilityRole="alert" testID="outing-revised-selection" style={s.notice}>{!!pendingName&&<Text style={o.label}>{copy('groups.anotherBuyer',{name:pendingName})}</Text>}<Text style={o.body}>{noLongerGoing?copy('groups.noLongerGoing',{name:noLongerGoing}):copy('groups.selectionChanged')}</Text></View>}
   <View style={{gap:4}}>
    {!inlineTypes&&<View style={[o.row,{justifyContent:'space-between',gap:8,flexWrap:'wrap',minHeight:44}]}><Text style={o.label}>{copy('checkout.ticketCount',{count:ids.length})}</Text>
     {!!cart.automatic.length&&<OutingPressable testID="group-ticket-select-without" disabled={busy} style={s.extra} onPress={()=>chooseConfirmed()}><Text style={[o.label,{color:colors.accent}]}>{copy(cart.allSelected?'groups.clearRecipients':'groups.allWithoutTicket')}</Text></OutingPressable>}
    </View>}
    {eligible.map(member=>{
     const checked=ids.includes(member.userId),disabled=busy||!selectable(member)||ids.length>=8&&!checked;
     const name=member.userId===actor?copy('groups.ticketsYou'):member.username,status=copy(inlineTypes?(member.attendance==='yes'?'groups.attending':member.attendance==='no'?'groups.declined':'groups.unanswered'):plan?recipientStatusKey(member,actor):'groups.manualGift');
     const Row=disabled?View:OutingPressable;
     return <Row key={member.userId} testID={'outing-recipient-'+member.userId} accessible accessibilityRole="checkbox" accessibilityLabel={[name,status].join(', ')} aria-checked={checked} aria-disabled={disabled} accessibilityState={{checked,disabled}} style={[o.row,{minHeight:54,gap:12,paddingVertical:6}]} {...(!disabled&&{onPress:()=>choose(cart.toggle(member.userId))})}>
      <MemberAvatar name={member.username} uri={member.avatarUrl} userId={member.userId} size={38}/>
      <View style={s.identity}><Text style={o.label}>{name}</Text><Text style={o.caption}>{status}</Text></View>
      {selectable(member)?<View style={[s.mark,checked&&s.selectedMark]}>{checked&&<Check size={14} color={colors.onAction}/>}</View>:member.ticketState==='valid'?<Ticket size={18} color={colors.muted}/>:<Clock size={18} color={colors.muted}/>}
     </Row>
    })}
    {requiresApproval&&<View style={s.notice} testID="outing-declined-gift">
     {reviewTerms.declined.map(m=><Text key={m.userId} style={o.body} accessibilityRole="alert">{m.userId===actor?copy('groups.declinedSelf'):copy('groups.declinedGift',{name:m.username})}</Text>)}
     <OutingAction title={copy('groups.confirmDeclinedGift')} size="compact" tone="secondary" disabled={busy} onPress={()=>setDeclinedApproval(reviewTerms.signature)}/>
    </View>}
    {!cart.available.length&&<Text style={o.caption}>{copy('groups.ticketNoRecipients')}</Text>}
    {needsRefresh&&<OutingAction tone="ghost" size="compact" title={copy('groups.refreshRecipients')} disabled={busy} onPress={()=>void refresh()}/>}
    {!inlineTypes&&pendingCount>0&&<Text testID="outing-pending-invitations" style={o.caption}>{copy('groups.invitedCount',{count:pendingCount})}</Text>}
    {hasFriend&&<Text style={o.caption}>{copy('groups.friendTicketDelivery')}</Text>}
    {eligible.length>8&&<Text style={o.caption}>{copy('groups.ticketRecipientLimit',{count:8})}</Text>}
    {!transferable&&eligible.some(member=>member.userId!==actor)&&<Text style={o.caption}>{copy('outings.v2.giftWindowClosed')}</Text>}
   </View>
   {!plan&&people.isError&&<OutingAction title={copy('common.retry')} onPress={()=>void people.refetch()}/>}
   </>}
   {!blocked&&inlineTypes&&(selfOnly||cart.available.length>0)&&<View style={s.tiers} accessibilityRole="radiogroup" accessibilityLabel={copy('groups.selectTicketType')}>
    {types.map(type=><OutingPressable key={type.id} testID={'outing-tier-'+type.id}
     accessibilityRole="radio" aria-checked={tier===type.id} accessibilityState={{checked:tier===type.id,disabled:busy}}
     disabled={busy} onPress={()=>changeType(type.id)} style={[s.tier,tier===type.id&&s.activeTier]}>
     <Text style={s.tierName}>{type.name}</Text>
     <Text style={[s.tierName,{fontSize:14}]}>{formatRon(checkoutTotals(event!,{[type.id]:1},tier===type.id?promo?.discountPercent:undefined).total)}</Text>
    </OutingPressable>)}
   </View>}
   {!blocked&&inlineTypes&&!!selected?.description&&<Text style={o.caption}>{selected.description}</Text>}
   {!blocked&&!!error&&(!changed||selfOnly||error!=='groups.selectionChanged')&&<Text accessibilityRole="alert" style={o.error}>{copy(error)}</Text>}
   {!blocked&&!!tier&&!selected&&<Text style={o.caption}>{copy('groups.ticketSelectionUnavailable')}</Text>}
  </View>}
 </GroupActionSheet>;
}
const s=StyleSheet.create({
 pass:{backgroundColor:colors.surface,borderRadius:18,paddingHorizontal:14},
 eventRow:{flexDirection:'row',alignItems:'center',paddingVertical:4,gap:12},
 photo:{width:52,height:52,borderRadius:12},
 identity:{flex:1,minWidth:0,gap:3},
 eventName:{fontSize:17,lineHeight:22,color:colors.text,fontWeight:'700',letterSpacing:-.25},
 extra:{minHeight:44,justifyContent:'center'},
 notice:{gap:4,padding:13,borderRadius:17,backgroundColor:'rgba(224,144,66,.14)'},
 unitPrice:{fontSize:13,lineHeight:18,color:colors.text,maxWidth:'44%',textAlign:'right',fontVariant:['tabular-nums']},
 typeOption:{flexDirection:'row',alignItems:'center',gap:10,minHeight:56,paddingVertical:10},
 mark:{width:22,height:22,borderWidth:1,borderRadius:11,borderColor:colors.inputBorder,alignItems:'center',justifyContent:'center',flexShrink:0},
 selectedMark:{backgroundColor:colors.action,borderColor:colors.action},
 totalRow:{flexDirection:'row',alignItems:'baseline',justifyContent:'space-between',flexWrap:'wrap',columnGap:12},
 amount:{fontSize:17,lineHeight:24,fontWeight:'700',letterSpacing:-.3,color:colors.text,fontVariant:['tabular-nums']},
 tiers:{flexDirection:'row',flexWrap:'wrap',gap:8},
 tier:{flexGrow:1,flexBasis:120,minHeight:65,borderRadius:17,borderCurve:'continuous',backgroundColor:colors.surface,borderWidth:1.5,borderColor:'transparent',padding:9,gap:5,justifyContent:'center'},
 activeTier:{borderColor:colors.accent,backgroundColor:'#ff004914'},
 tierName:{fontSize:13,fontWeight:'600',textAlign:'center',color:colors.text},
});

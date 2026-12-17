import React,{useEffect,useRef,useState} from 'react';
import {Platform,ScrollView,View} from 'react-native';
import {CalendarDays,Check,ChevronDown,ChevronUp,Plus,RotateCcw,Ticket,Trash2} from 'lucide-react-native';
import {useNavigation,useIsFocused} from '@react-navigation/native';
import { usePageInsets } from '../ui/usePageInsets';
import {groupTicketAvailability,groupTicketLabel,groupTicketReadiness} from '@packages/app-core/social/groups';
import {useGroups} from './useGroups';
import {GroupBack,groupStyles as s} from './GroupsScreen';
import {usePreferences} from '../usePreferences';
import {MemberAvatar,OutingPressable} from '../outings/OutingPrimitives';
import {ActionButton} from '../ui/ActionButton';
import {GroupMenu} from './GroupMenu';
import {AttendanceResponse,EventPreference,ProposalPreview} from './GroupOutingCard';
import {EventPreview} from './GroupContent';
import {groupNightDate} from '@packages/app-core/social/groupPresentation';
import {GroupNightSheet} from './GroupNightSheet';
import {GroupActionSheet} from './GroupActionSheet';
import {Text} from '../ui/Text';
import {Feedback,Loading} from '../ui/common';
import {colors} from '../ui/theme';
import {useTickets} from '../data/useTickets';
import {outingTicketActions} from '@packages/app-core/outings/experience';
import {openAccountPage} from '../navigation/accountNavigation';
import {TicketSheet} from '../profile/TicketSheet';
import {PlanTicketRecipients,type RecipientTaskDraft} from '../outings/PlanTicketRecipients';
import {useOutings} from '../outings/useOutings';
import {useCheckoutReservation} from '../checkout/useCheckoutReservation';
import {CheckoutReservationActions} from '../checkout/CheckoutReservationActions';

export function GroupOutingScreen({groupId,planId,historyMessageId,initialAction}:{groupId:string;planId:string;historyMessageId?:string;initialAction?:'move'|'reopen'}){
 const model=useGroups(groupId,planId),{copy,language}=usePreferences(),page = usePageInsets(),navigation=useNavigation<any>(),focused=useIsFocused(),tickets=useTickets(focused,true),transfers=useOutings('transfers');
 const group=model.groups.find(g=>g.id===groupId),plan=group?.outings.find(p=>p.id===planId),[panel,setPanel]=useState<'confirm'|'reconsider'|null>(null),[choice,setChoice]=useState(''),[choiceRevision,setChoiceRevision]=useState(0),[buying,setBuying]=useState(false),[qr,setQr]=useState('');
 const [editing,setEditing]=useState(false),[proposalLimit,setProposalLimit]=useState(3),[showAlternatives,setShowAlternatives]=useState(false);
 const [panelClosing,setPanelClosing]=useState(false);
 const recipientDraft=useRef<RecipientTaskDraft|null>(null);
 const edit=()=>setEditing(true);
 const back=()=>navigation.canGoBack()?navigation.goBack():navigation.navigate('FriendGroup',{id:groupId});
 const event=plan?.options.find(o=>o.eventId===plan.chosenEventId&&o.sessionId===plan.sessionId),ended=plan?.lifecycle==='completed',cancelled=plan?.lifecycle==='cancelled',owner=plan?.ownerId===model.user?.id;
 const alternatives=plan?.options.filter(option=>option.eventId!==plan.chosenEventId)??[];
 const canProposeAlternative=!ended&&!cancelled;
 const reservation=useCheckoutReservation(plan?.chosenEventId??'');
 const history=historyMessageId?model.messages[groupId]?.find(message=>message.id===historyMessageId)?.outingContext:undefined;
 const access=outingTicketActions(plan,model.user?.id,tickets.data??[],transfers.transfers,Date.now());
 const {owned,blocked,incoming}=access;
 const receivable=!!incoming;
 const sale=groupTicketAvailability(event),canBuy=sale==='on_sale'||sale==='external';
 const members=plan?.members.filter(member=>member.status==='accepted')??[];
 const readiness=plan?groupTicketReadiness(plan,model.user?.id,'ready',model.groups):undefined;
 const singleChoice=plan?.options.length===1?plan.options[0]:undefined;
 const reconsider=()=>{setChoiceRevision(plan?.revision??0);setPanelClosing(false);setPanel('reconsider')};
 const handledAction=useRef(false);
 useEffect(()=>{
  if(!initialAction||!plan||handledAction.current||!focused)return;
  handledAction.current=true;
  if(!owner||ended||!plan.chosenEventId)return;
  if(initialAction==='move'&&plan.destinationInvalid&&!cancelled)setEditing(true);
  if(initialAction==='reopen'&&(cancelled||plan.destinationInvalid)){
   setChoiceRevision(plan.revision??0);
   setPanel('reconsider');
  }
 },[initialAction,plan,focused,owner,ended,cancelled]);
 const mutation=(action:string,body:Record<string,unknown>,inline=false)=>model.store.planAction(groupId,planId,action,{...body,...(['availability','date','vote','proposals','choose','remove-proposal'].includes(action)?{revision:body.revision??plan?.revision}:{})},inline?{feedback:'inline'}:undefined);
 useEffect(()=>{if(!model.loading&&!plan&&!model.error)void model.store.loadPlan(groupId,planId)},[model.loading,plan?.id,groupId,planId,model.store]);
 return <View testID="group-outing" style={[s.root,{paddingTop:page.top}]}>
  <View style={[s.header,{paddingHorizontal:page.gutter}]}><GroupBack testID="group-outing-back" onPress={back}/><Text accessibilityRole="header" style={[s.title,{flex:1}]}>{copy('groups.outingTitleLabel')}</Text>{plan&&owner&&!ended&&!cancelled&&plan.chosenEventId&&<GroupMenu testID="group-outing-menu" label={copy('groups.outingMenu')} items={[{id:'reopen',label:copy('groups.reopen'),icon:RotateCcw,nativeImage:Platform.OS==='ios'?'arrow.counterclockwise':undefined,disabled:model.busy,onPress:reconsider,testID:'group-menu-reopen'}]}/>}</View>
  <ScrollView style={{flex:1}} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.page,{paddingHorizontal:page.gutter,paddingTop:0,paddingBottom:page.bottom+24,gap:16}]}>
   {!plan&&!model.error?<Loading/>:!plan?<Feedback title={copy(model.error??'groups.accessLost')} retry={()=>void model.store.load(groupId)}/>:<>
    <View style={[s.row,{marginBottom:-6}]}><CalendarDays size={17} color={colors.muted}/><View style={{flex:1,minWidth:0}}><Text style={s.muted}>{[groupNightDate(plan.outingDate,language),plan.city].filter(Boolean).join(' · ')}</Text></View>{owner&&!ended&&!cancelled&&<ActionButton testID="group-edit-context" title={copy('groups.change')} tone="ghost" size="compact" onPress={edit}/>}</View>
    {!!history?.outingDate&&<Text testID="group-history-context" style={s.caption}>{copy('groups.historyCurrent',{date:groupNightDate(history.outingDate,language)})}</Text>}
    {model.error&&<Feedback compact title={copy(model.error)} retry={()=>void model.store.load(groupId)}/>}
    {!plan.outingDate?<>
     <Text style={s.heading}>{copy('groups.chooseNight')}</Text><Text style={s.muted}>{copy(owner?'groups.chooseNightContext':'groups.creatorChoosingNight')}</Text>
    </>:!plan.chosenEventId?<>
     <View style={{gap:8}}><View style={s.row}><Text style={[s.heading,{flex:1}]}>{copy('groups.proposalsTitle')}</Text>{!ended&&!cancelled&&<ActionButton testID="group-empty-propose" title={copy('groups.addShort')} tone="ghost" icon={<Plus size={16}/>} size="compact" onPress={()=>navigation.navigate('GroupEventPicker',{groupId,planId})}/>}</View><Text style={s.muted}>{copy(plan.options.length?'groups.multiSupport':'outings.v2.noProposalsHint')}</Text></View>
     {plan.options.slice(0,proposalLimit).map(option=><View testID={'group-proposal-'+option.eventId} key={option.eventId} style={s.proposalCard}><View style={[s.row,{alignItems:'flex-start'}]}><View style={{flex:1,minWidth:0}}><ProposalPreview plan={plan} eventId={option.eventId} onOpen={()=>navigation.navigate('Event',{id:option.eventId})}/></View>{!ended&&!cancelled&&(owner||option.proposedBy===model.user?.id)&&<GroupMenu testID={'group-proposal-menu-'+option.eventId} label={copy('groups.outingMenu')} items={[{id:'remove',label:copy('groups.remove'),icon:Trash2,destructive:true,testID:'group-remove-proposal-'+option.eventId,onPress:()=>void mutation('remove-proposal',{eventId:option.eventId})}]}/>}</View>
      <View style={{gap:12}}><EventPreference plan={plan} group={group} actor={model.user?.id} eventId={option.eventId} busy={model.busy} getError={()=>model.store.getSnapshot().error} onToggle={selected=>mutation('vote',{eventId:option.eventId,...(selected?{answer:'yes'}:{remove:true})},true)} testID={'group-preference-'+option.eventId}/>
      </View>
     </View>)}
     {plan.options.length>proposalLimit&&<ActionButton testID="group-more-proposals" title={copy('outings.more')} tone="ghost" onPress={()=>setProposalLimit(plan.options.length)}/>}
    </>:<>
     <EventPreview testID="group-outing-event" variant="detail" title={event?.title??copy('groups.eventUnavailable')} imageUrl={event?.imageUrl} startTime={event?.startTime} location={event?.location} city={plan.city} onPress={()=>navigation.navigate('Event',{id:plan.chosenEventId})}>
     {event&&!cancelled&&!ended&&!plan.destinationInvalid&&<AttendanceResponse store={model.store} key={plan.id+':'+plan.decisionRound} plan={plan} group={group} actor={model.user?.id} busy={model.busy} getError={()=>model.store.getSnapshot().error} onRespond={answer=>mutation('attendance',{answer,decisionRound:plan.decisionRound},true)} testID="group-attendance"/>}
     </EventPreview>
     {readiness?.scheduleConflict&&<Text testID="group-schedule-conflict" style={s.muted}>{copy('groups.scheduleConflict')}</Text>}
     {(ended||cancelled)&&<Text style={[s.body,{color:cancelled?colors.danger:colors.muted}]}>{copy(cancelled?'groups.cancelled':'groups.completed')}</Text>}
     {(cancelled||plan.destinationInvalid)&&Date.parse(plan.expiresAt)>Date.now()&&<View style={{gap:8}}>
      <Text style={s.muted}>{copy('friendsHub.replaceHint')}</Text>
      {owner&&<ActionButton title={copy('friendsHub.replaceDestination')} tone="secondary" disabled={model.busy} onPress={reconsider}/>}
     </View>}
     <View style={{gap:6}}><View style={s.row}><Text style={[s.heading,{flex:1}]}>{copy('groups.participants')}</Text>{!!readiness?.unknown&&sale!=='unavailable'&&<ActionButton testID="group-retry-tickets" title={copy('common.retry')} tone="ghost" size="compact" onPress={()=>void model.store.loadPlan(groupId,planId)}/>}</View>
      {members.length>1&&readiness&&<Text testID="group-readiness" style={[s.caption,readiness.allConfirmedReady&&{color:colors.success}]}>{copy(readiness.summaryKey,readiness.values)}</Text>}
      <View style={s.memberList}>{members.map(member=>{
       const ticketState=member.ticketState??(member.hasTicket===true?'valid':member.hasTicket===false?'none':'unknown');
       const self=member.userId===model.user?.id;
       const attendance=copy(member.attendance==='yes'?(self?'groups.comingYes':'groups.attending'):member.attendance==='no'?(self?'groups.comingNo':'groups.declined'):'groups.unanswered');
       return <View key={member.userId} style={s.memberLine}><MemberAvatar name={member.username} uri={member.avatarUrl} userId={member.userId} size={38}/>
        <View style={{flex:1,minWidth:0,gap:2}}><Text style={s.memberName}>{self?copy('groups.youShort'):member.username}</Text><Text style={s.caption}>{attendance} · {copy(self&&member.myAccessStatus?'groups.access_'+member.myAccessStatus:groupTicketLabel(ticketState))}</Text></View>
        {(ticketState==='valid'||ticketState==='used')&&<Ticket size={17} color={colors.muted}/>}
       </View>;
      })}</View>
     </View>
     {blocked?.blockedReason&&<Text style={s.muted}>{copy(blocked.blockedReason==='offline_snapshot'?'outings.v2.offlineTransferClosed':'outings.v2.eventTransferClosed')}</Text>}
     {access.entryClosed&&<Text style={s.muted}>{copy('groups.admissionClosed')}</Text>}
     {access.otherSession&&<Text style={s.muted}>{copy('groups.otherSessionTicket',{date:groupNightDate(new Date(access.otherSession.startTime).toLocaleDateString('sv-SE',{timeZone:'Europe/Bucharest'}),language)})}</Text>}
     {access.hasOrder&&<ActionButton testID="group-my-order" title={copy('groups.viewOrder')} tone="secondary" onPress={()=>openAccountPage(navigation,'Orders')}/>}
     {access.checkStatus&&<View testID="group-verify-access" style={s.section}>
      <Text accessibilityLiveRegion="polite" style={s.muted}>{copy(access.checkStatus)}</Text>
      <ActionButton title={copy('groups.refreshRecipients')} size="compact" tone="secondary" onPress={()=>{void model.store.loadPlan(groupId,planId);void tickets.refetch();void transfers.store.load()}}/>
     </View>}
     {!access.active&&access.person?.ticketState==='valid'&&<Text testID="group-ticket-status" style={s.muted}>{copy('groups.ticketStatus')} · {copy(cancelled?'groups.cancelled':access.entryClosed?'groups.admissionClosed':ended?'groups.completed':'groups.verifyingAccess')}</Text>}
     {tickets.isError&&<Feedback compact title={copy('feedback.loadFailed')} retry={()=>void tickets.refetch()}/>}
     {transfers.error&&<Feedback compact title={copy(transfers.error)} retry={()=>void transfers.store.load()}/>}
     {incoming?.status==='pending'&&!incoming.blockedReason&&<ActionButton title={copy('groups.decline')} tone="ghost" onPress={()=>void transfers.store.respondTransfer(incoming.id,'declined')}/>}
     {canProposeAlternative&&<ActionButton testID="group-propose-alternative" title={copy('groups.alternative')} icon={<Plus size={16}/>} tone="ghost" size="compact" style={{alignSelf:'flex-start',maxWidth:'100%'}} onPress={()=>navigation.navigate('GroupEventPicker',{groupId,planId})}/>}
     {alternatives.length>0&&<View testID="group-other-suggestions" style={s.section}>
      <OutingPressable static testID="group-toggle-alternatives" accessibilityState={{expanded:showAlternatives}} style={s.alternativesToggle} onPress={()=>setShowAlternatives(value=>!value)}>
       <Text style={[s.heading,{flexShrink:1}]}>{copy('groups.earlierPreferences')}</Text>
       {showAlternatives?<ChevronUp size={18} color={colors.muted}/>:<ChevronDown size={18} color={colors.muted}/>}
      </OutingPressable>
      {showAlternatives&&<View testID="group-alternatives-list" style={s.section}>
       {alternatives.map(option=><View key={option.eventId} testID={'group-alternative-'+option.eventId} style={s.section}>
        <EventPreview title={option.title} imageUrl={option.imageUrl} startTime={option.startTime} location={option.location} onPress={()=>navigation.navigate('Event',{id:option.eventId})}/>
        {canProposeAlternative&&(owner||option.proposedBy===model.user?.id)&&<ActionButton title={copy('groups.remove')} tone="ghost" size="compact" style={{alignSelf:'flex-start',maxWidth:'100%'}} onPress={()=>void mutation('remove-proposal',{eventId:option.eventId})}/>}
       </View>)}
      </View>}
     </View>}

    </>}
   </>}
  </ScrollView>
  {plan&&(!ended&&!cancelled||plan.myPendingPayment||plan.myCheckoutReservation)&&(plan.chosenEventId||owner&&plan.options.length>0)&&<View testID="group-outing-footer" style={{paddingHorizontal:20,paddingTop:12,paddingBottom:Math.max(20,page.bottom+8),gap:8,backgroundColor:colors.bg}}>
   {!plan.chosenEventId?owner&&!!plan.options.length?<ActionButton testID="group-choose-destination" title={singleChoice?copy('groups.pickEvent',{event:singleChoice.title}):copy('groups.chooseDestination')} disabled={model.busy||!plan.options.some(option=>option.available)} onPress={()=>{setChoice(singleChoice?.eventId??'');setChoiceRevision(plan.revision??0);setPanelClosing(false);setPanel('confirm')}}/>:null:<>
   {owned.length>0&&<ActionButton testID="group-my-ticket" title={copy('groups.myTicket')} onPress={()=>setQr(owned[0]!.id)}/>}
   {receivable?<ActionButton testID="group-accept-ticket" tone={owned.length?'secondary':'primary'} title={copy('outings.v2.acceptTicket')} disabled={transfers.working} accessibilityState={{busy:transfers.working}} onPress={()=>void transfers.store.respondTransfer(incoming!.id,'accepted').then(ok=>{if(ok){void tickets.refetch();void model.store.load(groupId)}})}/>:null}
   {plan.myPendingPayment?<ActionButton testID="group-check-payment" tone={owned.length?'secondary':'primary'} title={copy('outings.v2.checkingPayment')} onPress={()=>navigation.navigate('CheckoutReturn',{eventId:plan.chosenEventId,...(plan.myPendingPayment!.sessionId?{sessionId:plan.myPendingPayment!.sessionId}:{nativeOrderId:plan.myPendingPayment!.orderId})})}/>:plan.myCheckoutReservation?<ActionButton testID="group-resume-checkout" tone={owned.length?'secondary':'primary'} title={copy('groups.resumeCheckout')} disabled={reservation.busy} accessibilityState={{busy:reservation.busy}} onPress={()=>void reservation.resume(plan.myCheckoutReservation!.orderId).finally(()=>model.store.loadPlan(groupId,planId))}/>:null}
   {reservation.error&&<Text accessibilityRole="alert" style={[s.caption,{color:colors.danger}]}>{copy(reservation.error)}</Text>}
   <CheckoutReservationActions model={reservation} onClosed={()=>void model.store.loadPlan(groupId,planId)}/>

   {access.purchaseAllowed&&(canBuy
    ? <ActionButton testID="group-buy" title={copy(sale==='external'?'outings.viewEvent':owned.length?'groups.friendTickets':'groups.buy')} tone={owned.length||sale==='external'?'secondary':'primary'} onPress={()=>sale==='external'?navigation.navigate('Event',{id:plan.chosenEventId}):setBuying(true)}/>
    : <View testID="group-sales-status" style={s.salesStatus}><Ticket size={17} color={colors.muted}/><Text style={[s.muted,{flexShrink:1}]}>{copy('outings.availability.'+sale)}</Text>{sale==='unavailable'&&<OutingPressable testID="group-sales-retry" accessibilityRole="button" accessibilityLabel={copy('common.retry')} onPress={()=>void model.store.loadPlan(groupId,planId)} style={s.salesRetry}><RotateCcw size={17} color={colors.text}/></OutingPressable>}</View>)}
   </>}
  </View>}
  {panel==='reconsider'&&plan&&owner&&!ended&&<GroupActionSheet testID="group-reopen-sheet" title={copy('groups.reopen')} contentEstimate={160} closing={panelClosing} onRequestClose={()=>setPanelClosing(true)} onDismiss={()=>{setPanel(null);setPanelClosing(false)}} footer={
   <ActionButton testID="group-confirm-reopen" title={copy('groups.reopen')} disabled={model.busy} onPress={()=>void mutation('reopen',{revision:choiceRevision,reason:cancelled?'cancelled':'other'}).then(ok=>{if(ok)setPanelClosing(true)})}/>}>
   <Text style={s.body}>{copy('groups.reopenImpact')}</Text>
   {model.error&&<Text accessibilityRole="alert" style={s.muted}>{copy(model.error)}</Text>}
  </GroupActionSheet>}
  {panel==='confirm'&&plan&&<GroupActionSheet testID="group-destination-sheet" title={copy('groups.chooseDestination')} contentEstimate={Math.min(440,plan.options.length*114+48)} closing={panelClosing} onRequestClose={()=>setPanelClosing(true)} onDismiss={()=>{setPanel(null);setPanelClosing(false)}} footer={<ActionButton testID="group-confirm-choice" title={copy('outings.ui.confirmDestination')} disabled={!plan.options.find(o=>o.eventId===choice)?.available||model.busy||ended||cancelled||!owner} accessibilityState={{busy:model.busy}} onPress={()=>void mutation('choose',{eventId:choice,revision:choiceRevision}).then(ok=>{if(ok)setPanelClosing(true)})}/>}>
   <Text style={s.muted}>{copy('groups.destinationHint')}</Text>
   {plan.options.map(option=><OutingPressable key={option.eventId} testID={'group-choose-'+option.eventId} accessibilityRole="radio" aria-checked={choice===option.eventId} accessibilityState={{checked:choice===option.eventId,disabled:!option.available}} disabled={!option.available||model.busy} onPress={()=>setChoice(option.eventId)} style={[s.row,{padding:8,borderRadius:12,borderWidth:1,borderColor:choice===option.eventId?colors.accent:'transparent'}]}><View style={{flex:1,minWidth:0}}><EventPreview variant="message" title={option.title} imageUrl={option.imageUrl} startTime={option.startTime} location={option.location}/></View>{choice===option.eventId&&<Check size={18} color={colors.accent}/>}</OutingPressable>)}
   {model.error&&<Text accessibilityRole="alert" style={[s.muted,{color:colors.danger}]}>{copy(model.error)}</Text>}
  </GroupActionSheet>}

  {editing&&plan&&owner&&!ended&&!cancelled&&<GroupNightSheet model={model} groupId={groupId} plan={plan} onClose={()=>setEditing(false)} onSaved={id=>{if(id!==planId)navigation.replace('GroupOuting',{groupId,planId:id})}}/>}
  {buying&&plan&&model.user&&access.purchaseAllowed&&sale==='on_sale'&&<PlanTicketRecipients plan={plan} actor={model.user.id} draftRef={recipientDraft} pendingInvitations={group?.members.filter(member=>member.status==='pending').length} onClose={()=>setBuying(false)} onReviewSelection={()=>void model.store.loadPlan(groupId,planId)} onRecoverCheckout={orderId=>reservation.resume(orderId)}/>}
  {!!qr&&owned.some(t=>t.id===qr)&&<TicketSheet tickets={owned} initialId={qr} onClose={()=>setQr('')}/>}
 </View>
}

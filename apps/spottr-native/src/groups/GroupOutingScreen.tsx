import React,{useEffect,useRef,useState} from 'react';
import {Platform,ScrollView,View} from 'react-native';
import {CalendarDays,ChevronDown,ChevronUp,Plus,RotateCcw,Ticket,Trash2} from 'lucide-react-native';
import {useNavigation,useIsFocused} from '@react-navigation/native';
import { usePageInsets } from '../ui/usePageInsets';
import {OutingCoordination} from './OutingCoordination';
import {coordination,isPast} from '@packages/app-core/social/groupCoordination';
import {groupEventDate} from '@packages/app-core/social/groupPresentation';
import {groupTicketAvailability,groupTicketLabel,groupTicketReadiness} from '@packages/app-core/social/groups';
import {useGroups} from './useGroups';
import {GroupBack,groupStyles as s} from './GroupsScreen';
import {usePreferences} from '../usePreferences';
import {MemberAvatar,OutingPressable} from '../outings/OutingPrimitives';
import {ActionButton} from '../ui/ActionButton';
import {GroupMenu} from './GroupMenu';
import {confirmedSelection,outingComparison,saveComparison,type Selection} from '@packages/app-core/social/groupComparison';
import {GroupBallot} from './GroupBallot';
import {AttendanceResponse,ProposalPreview} from './GroupOutingCard';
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
 const group=model.groups.find(g=>g.id===groupId),plan=group?.outings.find(p=>p.id===planId),[panel,setPanel]=useState<'reconsider'|null>(null),[selection,setSelection]=useState<Selection>({}),submitting=useRef(false),[choiceRevision,setChoiceRevision]=useState(0),[buying,setBuying]=useState(false),[qr,setQr]=useState('');
 const [editing,setEditing]=useState(false),[showAlternatives,setShowAlternatives]=useState(false);
 const [panelClosing,setPanelClosing]=useState(false);
 const [purchaseTarget,setPurchaseTarget]=useState<string>();
 const openTickets=(friendId?:string)=>{setPurchaseTarget(friendId);setBuying(true)};
 const recipientDraft=useRef<RecipientTaskDraft|null>(null);
 const edit=()=>setEditing(true);
 const back=()=>navigation.canGoBack()?navigation.goBack():navigation.navigate('FriendGroup',{id:groupId});
 const now=model.store.now();
 const rights=plan?coordination(plan,model.user?.id,now):undefined;
 const event=plan?.options.find(o=>o.eventId===plan.chosenEventId&&o.sessionId===plan.sessionId),ended=!!plan&&isPast(plan,now),cancelled=plan?.lifecycle==='cancelled',owner=plan?.ownerId===model.user?.id;
 const alternatives=plan?.options.filter(option=>option.eventId!==plan.chosenEventId)??[];
 const canProposeAlternative=!ended&&!cancelled&&!plan?.locked&&!plan?.serverNow;
 const reservation=useCheckoutReservation(plan?.chosenEventId??'');
 const history=historyMessageId?model.messages[groupId]?.find(message=>message.id===historyMessageId)?.outingContext:undefined;
 const access=outingTicketActions(plan,model.user?.id,tickets.data??[],transfers.transfers,now);
 const {owned,blocked,incoming}=access;
 const receivable=!!incoming;
 const sale=groupTicketAvailability(event),canBuy=sale==='on_sale'||sale==='external';
 const members=plan?.members.filter(member=>member.status==='accepted')??[];
 const readiness=plan?groupTicketReadiness(plan,model.user?.id,'ready',model.groups):undefined;
 const actor=model.user?.id;
 const ballot=plan&&group?outingComparison(group,plan,actor,language,copy,now,!!model.readErrors[groupId]||!!model.readErrors[groupId+'/'+planId]):undefined;
 const decision=ballot&&confirmedSelection(ballot,selection.choice);
 const confirm=async()=>{
  if(!ballot||!decision||submitting.current||model.busy||selection.pending)return;
  submitting.current=true;
  setSelection({...selection,pending:true});
  const error=await saveComparison(model.store,groupId,planId,actor,ballot,decision.key,'choose');
  submitting.current=false;
  setSelection({error});
 };
 const reconsider=()=>{setChoiceRevision(plan?.revision??0);setPanelClosing(false);setPanel('reconsider')};
 const handledAction=useRef(false);
 useEffect(()=>{
  if(!initialAction||!plan||handledAction.current||!focused)return;
  handledAction.current=true;
  if(!owner||ended||!plan.chosenEventId||plan.locked)return;
  if(initialAction==='move'&&plan.destinationInvalid&&!cancelled)setEditing(true);
  if(initialAction==='reopen'&&(cancelled||plan.destinationInvalid)){
   setChoiceRevision(plan.revision??0);
   setPanel('reconsider');
  }
 },[initialAction,plan,focused,owner,ended,cancelled]);
 const mutation=(action:string,body:Record<string,unknown>,inline=false)=>model.store.planAction(groupId,planId,action,{...body,...(['availability','date','vote','proposals','choose','remove-proposal'].includes(action)?{revision:body.revision??plan?.revision}:{})},inline?{feedback:'inline'}:undefined);
 useEffect(()=>{if(!model.loading&&!plan&&!model.error)void model.store.loadPlan(groupId,planId)},[model.loading,plan?.id,groupId,planId,model.store]);
 return <View testID="group-outing" style={[s.root,{paddingTop:page.top}]}>
  <View style={[s.header,{paddingHorizontal:page.gutter}]}><GroupBack testID="group-outing-back" onPress={back}/><Text accessibilityRole="header" style={[s.title,{flex:1}]}>{copy(plan?.outingDate&&!plan.chosenEventId?'groups.ballotTitle':'groups.outingTitleLabel')}</Text>{!!plan?.outingDate&&!plan.chosenEventId&&!ended&&!cancelled&&<ActionButton testID="group-empty-propose" tone="ghost" size="compact" style={{paddingHorizontal:0}} onPress={()=>navigation.navigate('GroupEventPicker',{groupId,planId})}><Plus size={16} color={colors.accent}/><Text style={{color:colors.accent,fontWeight:'600'}}>{copy('groups.addShort')}</Text></ActionButton>}{plan&&rights?.reopen&&!cancelled&&plan.chosenEventId&&<GroupMenu testID="group-outing-menu" label={copy('groups.outingMenu')} items={[{id:'reopen',label:copy('groups.reopen'),icon:RotateCcw,nativeImage:Platform.OS==='ios'?'arrow.counterclockwise':undefined,disabled:model.busy,onPress:reconsider,testID:'group-menu-reopen'}]}/>}</View>
  <ScrollView style={{flex:1}} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.page,{paddingHorizontal:page.gutter,paddingTop:0,paddingBottom:page.bottom+24,gap:16}]}>
   {!plan&&!model.error?<Loading/>:!plan?<Feedback title={copy(model.error??'groups.accessLost')} retry={()=>void model.store.load(groupId)}/>:<>
    <View style={[s.row,{marginBottom:-6}]}>{!ended&&!plan.chosenEventId&&ballot?.date?<View style={{flex:1,minWidth:0,gap:4}}>
     <Text style={[s.title,{fontSize:24,lineHeight:30}]}>{ballot.date}</Text>
     <Text style={s.muted}>{[plan.city,copy('groups.suggestionsCount',{count:ballot.options.length})].filter(Boolean).join(' · ')}</Text>
    </View>:<><CalendarDays size={17} color={colors.muted}/><View style={{flex:1,minWidth:0}}><Text style={s.muted}>{[groupNightDate(plan.outingDate,language),plan.city].filter(Boolean).join(' · ')}</Text></View></>}{rights?.edit&&!cancelled&&<ActionButton testID="group-edit-context" title={copy('groups.change')} tone="ghost" size="compact" onPress={edit}/>}</View>
    {!!history?.outingDate&&<Text testID="group-history-context" style={s.caption}>{copy('groups.historyCurrent',{date:groupNightDate(history.outingDate,language)})}</Text>}
    {model.error&&<Feedback compact title={copy(model.error)} retry={()=>void model.store.load(groupId)}/>}
    {plan.title!==plan.outingDate&&!!plan.title&&<Text style={s.heading}>{plan.title}</Text>}
    <OutingCoordination key={[actor,plan.membershipId,plan.id,plan.decisionRound,plan.revision].join(':')}
      {...{groupId,plan,actor,store:model.store,busy:model.busy||!!model.readError}} open={id=>navigation.push('GroupOuting',{groupId,planId:id})}/>
    {ended&&!plan.chosenEventId?null:!plan.outingDate?<>
     <Text style={s.heading}>{copy('groups.chooseNight')}</Text><Text style={s.muted}>{copy(owner?'groups.chooseNightContext':'groups.creatorChoosingNight')}</Text>
    </>:!plan.chosenEventId?<>

     {ballot&&ballot.options.length>0?<GroupBallot key={ballot.round} {...{ballot,groupId,actor,plan}} busy={model.busy} store={model.store} onEvent={id=>navigation.navigate('Event',{id})} page={{selection,setSelection,menu:option=>!ended&&!cancelled&&(owner||option.proposedBy===model.user?.id)&&<GroupMenu testID={'group-proposal-menu-'+option.eventId} label={copy('groups.outingMenu')} items={[{id:'remove',label:copy('groups.remove'),icon:Trash2,destructive:true,testID:'group-remove-proposal-'+option.eventId,onPress:()=>void mutation('remove-proposal',{eventId:option.eventId})}]}/>}}/>:!ended&&!cancelled&&<Text style={s.muted}>{copy('outings.v2.noProposalsHint')}</Text>}
     {plan.options.filter(o=>!ballot?.options.some(item=>item.option===o)).map(option=><View key={option.eventId} style={s.row}><View style={{flex:1}}><ProposalPreview plan={plan} eventId={option.eventId} onOpen={()=>navigation.navigate('Event',{id:option.eventId})}/><Text style={s.muted}>{copy('groups.eventUnavailable')}</Text></View>{!ended&&!cancelled&&(owner||option.proposedBy===model.user?.id)&&<GroupMenu testID={'group-proposal-menu-'+option.eventId} label={copy('groups.outingMenu')} items={[{id:'remove',label:copy('groups.remove'),icon:Trash2,destructive:true,testID:'group-remove-proposal-'+option.eventId,onPress:()=>void mutation('remove-proposal',{eventId:option.eventId})}]}/>}</View>)}
    </>:<>
     <EventPreview testID="group-outing-event" variant="detail" title={event?.title.trim()||copy('groups.eventUnavailable')} imageUrl={event?.imageUrl} startTime={event?.startTime} location={event?.location} city={plan.city} onPress={()=>navigation.navigate('Event',{id:plan.chosenEventId})}>
     {event&&plan.canRespond!==false&&!cancelled&&!ended&&!plan.destinationInvalid&&<AttendanceResponse store={model.store} key={plan.id+':'+plan.decisionRound} plan={plan} group={group} actor={model.user?.id} busy={model.busy} getError={()=>model.store.getSnapshot().error} onRespond={answer=>mutation('attendance',{answer,decisionRound:plan.decisionRound},true)} testID="group-attendance"/>}
     </EventPreview>
     {readiness?.scheduleConflict&&<Text testID="group-schedule-conflict" style={s.muted}>{copy('groups.scheduleConflict')}</Text>}
     {cancelled&&!ended&&<Text style={[s.body,{color:colors.danger}]}>{copy('groups.cancelled')}</Text>}
     {rights?.reopen&&(cancelled||plan.destinationInvalid)&&<View style={{gap:8}}>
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
        <View style={{flex:1,minWidth:0,gap:2}}><Text style={s.memberName}>{self?copy('groups.youShort'):member.username}</Text><Text style={s.caption}>{attendance} · {copy(member.reserved&&ticketState==='none'?'groups.ticketReserved':self&&member.myAccessStatus?'groups.access_'+member.myAccessStatus:groupTicketLabel(ticketState))}</Text></View>
        {(access.friendIds.has(member.userId)||self&&access.canBuyExtra)&&
          <OutingPressable testID={self?'outing-self-extra':'group-get-ticket-'+member.userId} accessibilityRole="button"
           accessibilityLabel={self?copy('groups.selfExtra'):copy('groups.getNamedTicket',{name:member.username})}
           onPress={()=>openTickets(member.userId)} style={{minHeight:44,justifyContent:'center',maxWidth:'44%'}}>
           <Text style={{paddingVertical:10,paddingHorizontal:13,borderRadius:24,overflow:'hidden',textAlign:'center',backgroundColor:self?colors.raised:'#ff004921',color:self?colors.text:'#ff4978',fontSize:13,fontWeight:'600'}}>
            {copy(self?'groups.extraTicket':'groups.getFriendTicket')}
           </Text>
          </OutingPressable>}
        {(ticketState==='valid'||ticketState==='used')&&<Ticket size={17} color={colors.muted}/>}
       </View>;
      })}
      {group?.members.filter(m=>m.status==='pending'&&!members.some(p=>p.userId===m.userId)).map(invite=>
       <View key={invite.userId} style={s.memberLine}>
        <MemberAvatar name={invite.username} uri={invite.avatarUrl} userId={invite.userId} size={38}/>
        <View style={{flex:1,minWidth:0,gap:2}}><Text style={s.memberName}>{invite.username}</Text><Text style={s.caption}>{copy('groups.invitationPending')}</Text></View>
       </View>)}
      </View>
     </View>
     {blocked?.blockedReason&&<Text style={s.muted}>{copy(blocked.blockedReason==='offline_snapshot'?'outings.v2.offlineTransferClosed':'outings.v2.eventTransferClosed')}</Text>}
     {access.entryClosed&&<Text style={s.muted}>{copy('groups.admissionClosed')}</Text>}
     {access.otherSessionStart&&<Text style={s.muted}>{copy('groups.otherSessionTicket',{date:groupEventDate(access.otherSessionStart,language,now)})}</Text>}
     {(cancelled||ended||plan.destinationInvalid)&&access.hasOrder&&<ActionButton testID="group-my-order" title={copy('groups.viewOrder')} tone="secondary" onPress={()=>openAccountPage(navigation,'Orders',false,plan.myOrderId)}/>}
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
  {plan&&(!ended&&!cancelled||plan.myPendingPayment||plan.myCheckoutReservation)&&(plan.chosenEventId||ballot?.canDecide)&&<View testID="group-outing-footer" style={{paddingHorizontal:20,paddingTop:12,paddingBottom:Math.max(20,page.bottom+8),gap:8,backgroundColor:colors.bg}}>
   {!plan.chosenEventId?<ActionButton testID="group-confirm-choice" title={decision?copy('groups.pickEvent',{event:decision.option.title+' · '+decision.slot}):copy('groups.ballotSelect')} disabled={!decision||model.busy||selection.pending} onPress={()=>void confirm()}/>:<>
   {owned.length>0&&<ActionButton testID="group-my-ticket" title={copy('groups.myTicket')} onPress={()=>setQr(owned[0]!.id)}/>}
   {receivable?<ActionButton testID="group-accept-ticket" tone={owned.length?'secondary':'primary'} title={copy('outings.v2.acceptTicket')} disabled={transfers.working} accessibilityState={{busy:transfers.working}} onPress={()=>void transfers.store.respondTransfer(incoming!.id,'accepted').then(ok=>{if(ok){void tickets.refetch();void model.store.load(groupId)}})}/>:null}
   {plan.myPendingPayment?<ActionButton testID="group-check-payment" tone={owned.length?'secondary':'primary'} title={copy('outings.v2.checkingPayment')} onPress={()=>navigation.navigate('CheckoutReturn',{eventId:plan.chosenEventId,...(plan.myPendingPayment!.sessionId?{sessionId:plan.myPendingPayment!.sessionId}:{nativeOrderId:plan.myPendingPayment!.orderId})})}/>:plan.myCheckoutReservation?<ActionButton testID="group-resume-checkout" tone={owned.length?'secondary':'primary'} title={copy('groups.resumeCheckout')} disabled={reservation.busy} accessibilityState={{busy:reservation.busy}} onPress={()=>void reservation.resume(plan.myCheckoutReservation!.orderId).finally(()=>model.store.loadPlan(groupId,planId))}/>:null}
   {reservation.error&&<Text accessibilityRole="alert" style={[s.caption,{color:colors.danger}]}>{copy(reservation.error)}</Text>}
   <CheckoutReservationActions model={reservation} onClosed={()=>void model.store.loadPlan(groupId,planId)}/>

   {access.purchaseAllowed&&(canBuy
    ? (sale==='external'||access.canBuySelf)&&<ActionButton testID="group-buy" title={copy(sale==='external'?'outings.viewEvent':'groups.buy')} tone={owned.length||sale==='external'?'secondary':'primary'} onPress={()=>sale==='external'?navigation.navigate('Event',{id:plan.chosenEventId}):openTickets()}/>
    : <View testID="group-sales-status" style={s.salesStatus}><Ticket size={17} color={colors.muted}/><Text style={[s.muted,{flexShrink:1}]}>{copy('outings.availability.'+sale)}</Text>{sale==='unavailable'&&<OutingPressable testID="group-sales-retry" accessibilityRole="button" accessibilityLabel={copy('common.retry')} onPress={()=>void model.store.loadPlan(groupId,planId)} style={s.salesRetry}><RotateCcw size={17} color={colors.text}/></OutingPressable>}</View>)}
   </>}
  </View>}
  {panel==='reconsider'&&plan&&rights?.reopen&&<GroupActionSheet testID="group-reopen-sheet" title={copy('groups.reopen')} contentEstimate={160} closing={panelClosing} onRequestClose={()=>setPanelClosing(true)} onDismiss={()=>{setPanel(null);setPanelClosing(false)}} footer={
   <ActionButton testID="group-confirm-reopen" title={copy('groups.reopen')} disabled={model.busy} onPress={()=>void mutation('reopen',{revision:choiceRevision,reason:cancelled?'cancelled':'other'}).then(ok=>{if(ok)setPanelClosing(true)})}/>}>
   <Text style={s.body}>{copy('groups.reopenImpact')}</Text>
   {model.error&&<Text accessibilityRole="alert" style={s.muted}>{copy(model.error)}</Text>}
  </GroupActionSheet>}
  {editing&&plan&&rights?.edit&&!cancelled&&<GroupNightSheet model={model} groupId={groupId} plan={plan} onClose={()=>setEditing(false)} onSaved={id=>{if(id!==planId)navigation.replace('GroupOuting',{groupId,planId:id})}}/>}
  {buying&&plan&&model.user&&access.purchaseAllowed&&sale==='on_sale'&&<PlanTicketRecipients plan={plan} actor={model.user.id} purchaseTarget={purchaseTarget} draftRef={purchaseTarget?undefined:recipientDraft} pendingInvitations={group?.members.filter(member=>member.status==='pending').length} onClose={()=>setBuying(false)} onReviewSelection={()=>void model.store.loadPlan(groupId,planId)} onRecoverCheckout={orderId=>reservation.resume(orderId)}/>}
  {!!qr&&owned.some(t=>t.id===qr)&&<TicketSheet tickets={owned} initialId={qr} onClose={()=>setQr('')}/>}
 </View>
}

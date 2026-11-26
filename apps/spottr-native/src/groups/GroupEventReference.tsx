import React,{useEffect,useRef,useState} from 'react';
import {Platform,View} from 'react-native';
import {Plus} from 'lucide-react-native';
import {GroupActionError,type FriendGroup,type GroupMessage} from '@packages/app-core/social/groups';
import {groupEventReferencePresentation} from '@packages/app-core/social/groupPresentation';
import type {OutingPlan} from '@packages/app-core/outings/model';
import type {GroupsStore} from '@packages/app-core/social/groups';
import {usePreferences} from '../usePreferences';
import {Text} from '../ui/Text';
import {colors,tokens} from '../ui/theme';
import {OutingPressable} from '../outings/OutingPrimitives';
import {PosterText} from './PosterInk';
import {EventPreview} from './GroupContent';
import {AttendanceResponse,EventPreference} from './GroupOutingCard';
import {groupStyles as g} from './groupStyles';

type Props={message:GroupMessage;group:FriendGroup;actor?:string;busy:boolean;store:GroupsStore;onEvent:(id:string)=>void;onOuting:(id:string)=>void;onTickets?:(plan:OutingPlan)=>void;onPastTickets?:()=>void;compact?:boolean;wasChosen?:boolean};

/** The message key, author and time remain those of the explicit source share.
 * All active state comes from that message's outing, never a matching poster. */
export function GroupEventReference({message,group,actor,busy,store,onEvent,onOuting,onTickets,onPastTickets,compact=false,wasChosen=false}:Props){
 const {copy}=usePreferences('copy'),event=message.event,association=message.outingId;
 const hasLoadedPlan=group.outings.some(item=>item.id===association);
 const [working,setWorking]=useState(false),pending=useRef(false),alive=useRef(true);
 const [proposalError,setProposalError]=useState<string|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{if(association&&!hasLoadedPlan)void store.loadPlan(group.id,association)},[association,hasLoadedPlan,group.id,store]);
 if(!event)return <Text style={g.muted}>{copy('groups.eventUnavailable')}</Text>;
 const {plan,option,state,reduced,stageKey,captionKey}=groupEventReferencePresentation(event,message,group.outings,compact,wasChosen);
 const available=event.status==='published'&&Date.parse(event.endTime)>Date.now();
 const stage=stageKey?copy(stageKey):undefined;
 const historical=state==='previous'||state==='event-cancelled';
 const open=()=>association&&!historical?onOuting(association):onEvent(event.id);
 const propose=async()=>{
  if(pending.current||busy||association||!available)return;
  pending.current=true;setWorking(true);setProposalError(null);
  try{
   const selected=await store.createOuting(group.id,{eventId:event.id,sourceMessageId:message.id},{feedback:'inline'});
   if(!selected)throw new GroupActionError('groups.failed');
   if(!selected.options.some(item=>item.eventId===event.id)){
    const saved=await store.planAction(group.id,selected.id,'proposals',{eventId:event.id,sourceMessageId:message.id,revision:selected.revision},{feedback:'inline'});
    if(!saved)throw new GroupActionError('groups.failed');
   }
   // The store hydrates this reference; proposing is not a route change.
  }catch(error){if(alive.current)setProposalError(error instanceof GroupActionError?error.key:'groups.failed')}
  finally{pending.current=false;if(alive.current)setWorking(false)}
 };
 return <View testID={'group-event-reference-'+message.id} {...(Platform.OS==='web'?{dataSet:{referenceState:state,referenceMessage:message.referenceMessageId??message.id,planId:association}}:{})} style={reduced?{padding:12,borderRadius:tokens.radius.surface,backgroundColor:colors.surface}:undefined}>
  <EventPreview testID={'group-shared-preview-'+message.id} variant={reduced?'message':'chat'} separateActions stage={stage} title={option?.title??event.title} imageUrl={option?.imageUrl??event.imageUrl} startTime={option?.startTime??event.startTime} location={option?.location??event.location} city={event.city} onPress={open}>
   {!association?<View testID={'group-event-action-'+event.id}>
    {available?<OutingPressable static testID="group-create-outing" accessibilityLabel={copy('groups.proposeOuting')} accessibilityState={{disabled:busy||working,busy:working}} disabled={busy||working} onPress={()=>void propose()} style={{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7,paddingHorizontal:6,paddingVertical:6}}><Plus size={17} color={colors.accent}/><PosterText style={[g.muted,{fontWeight:'600'}]}>{copy('groups.proposeOuting')}</PosterText></OutingPressable>:<PosterText secondary style={g.caption}>{copy(event.status==='cancelled'?'groups.cancelled':'groups.completed')}</PosterText>}
    {proposalError&&<Text accessibilityRole="alert" style={[g.caption,{color:colors.danger}]}>{copy(proposalError)}</Text>}
   </View>:plan&&!reduced&&(state==='chosen'||state==='comparing')?state==='chosen'?
    <AttendanceResponse compact key={plan.id+':'+plan.decisionRound} plan={plan} group={group} actor={actor} busy={busy} onRespond={answer=>store.planAction(group.id,plan.id,'attendance',{answer,decisionRound:plan.decisionRound},{feedback:'inline'})} getError={()=>store.getSnapshot().error} onOpen={()=>onTickets?onTickets(plan):open()} testID="group-chat-response"/>:
    <EventPreference compact plan={plan} group={group} actor={actor} eventId={event.id} busy={busy} onToggle={selected=>store.planAction(group.id,plan.id,'vote',{eventId:event.id,...(selected?{answer:'yes'}:{remove:true}),revision:plan.revision},{feedback:'inline'})} getError={()=>store.getSnapshot().error} onOpen={open} testID={'group-chat-preference-'+event.id}/>:
    <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',justifyContent:'space-between',gap:8}}>
     <PosterText secondary style={g.caption}>{copy(captionKey)}</PosterText>
     {historical&&onPastTickets&&<OutingPressable testID="group-reference-past-tickets" onPress={onPastTickets} style={{minHeight:44,minWidth:44,justifyContent:'center'}}><Text style={g.body}>{copy('groups.ticketEntry')}</Text></OutingPressable>}
    </View>}
  </EventPreview>
 </View>;
}

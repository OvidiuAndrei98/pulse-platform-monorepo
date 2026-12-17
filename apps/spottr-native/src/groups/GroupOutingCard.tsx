import React from 'react';
import {StyleSheet,View} from 'react-native';
import {CapsuleSwitchTrack} from '../ui/CapsuleSwitchTrack';
import {GroupControlSurface} from './GroupGlassControls';
import {Check,ChevronRight,RotateCcw,Ticket} from 'lucide-react-native';
import type {OutingPlan} from '@packages/app-core/outings/model';
import type {GroupsStore,GroupMessage,FriendGroup} from '@packages/app-core/social/groups';
import {decisionState,isCurrentOutingMessage,groupNightDate,outingTitle} from '@packages/app-core/social/groupPresentation';
import {formatRon} from '@packages/app-core/events/serviceFee';
import {Text} from '../ui/Text';
import {colors} from '../ui/theme';
import {MemberAvatar,OutingPressable} from '../outings/OutingPrimitives';
import {usePreferences} from '../usePreferences';
import {PosterInk,PosterText} from './PosterInk';
import {EventPreview} from './GroupContent';
import {useDirectAttendance,type AttendanceAnswer} from './useDirectAttendance';
export type {AttendanceAnswer} from './useDirectAttendance';
import {groupStyles as g} from './groupStyles';

type SaveFeedback={getError?:()=>string|null|undefined;disabled?:boolean;testID:string};

function ResponseFailure({message,retry,disabled,testID}:{message?:string;retry:()=>void;disabled:boolean;testID:string}){
 const {copy}=usePreferences('copy');
 const ink=React.useContext(PosterInk);
 return message?<View testID={testID+'-error'} style={s.error}><Text accessibilityRole="alert" style={[g.caption,{color:ink.danger,flex:1}]}>{copy(message)}</Text><OutingPressable testID={testID+'-retry'} disabled={disabled} accessibilityLabel={copy('groups.responseRetry')} onPress={retry} style={s.retry}><RotateCcw size={17} color={ink.text}/></OutingPressable></View>:null;
}
function Supporters({members,count=true}:{members:OutingPlan['members'];count?:boolean}){
 return members.length?<View style={s.supporters}><View style={s.avatars} pointerEvents="none">{members.slice(0,3).map((member,index)=><View key={member.userId} style={{marginLeft:index?-8:0}}><MemberAvatar name={member.username} userId={member.userId} uri={member.avatarUrl} size={24}/></View>)}</View>{count&&<PosterText secondary style={g.caption}>{members.length}</PosterText>}</View>:null;
}

/** One personal, reversible preference per event; it never chooses a destination. */
export function EventPreference({plan,group,actor,eventId,busy=false,onToggle,getError,testID,onOpen}:{plan:OutingPlan;group?:FriendGroup;actor?:string;eventId:string;busy?:boolean;onToggle:(selected:boolean)=>Promise<unknown>;compact?:boolean;onOpen?:()=>void} & Omit<SaveFeedback,'disabled'>){
 const {copy}=usePreferences('copy'),state=decisionState(plan,actor,{eventId,group});
 const action=useDirectAttendance({
  scope:[plan.id,plan.decisionRound,eventId,actor].join(':'),current:state.current==='yes'?'yes':'unanswered',
  allowed:state.canVote,busy,save:answer=>onToggle(answer==='yes'),getError,
 });
 const ink=React.useContext(PosterInk);
 const checked=(action.pending??state.current)==='yes';
 const supporters=state.choices.find(choice=>choice.value==='yes')?.members??[];
 return <View style={{gap:4}}>
  <View style={s.preferenceRow}>
   <OutingPressable static testID={testID} accessibilityRole="checkbox" aria-checked={checked} accessibilityState={{checked,disabled:action.disabled}} accessibilityLabel={copy('groups.wouldGo')} disabled={action.disabled} onPress={()=>void action.choose('yes')} style={[s.preference,{backgroundColor:ink.control},checked&&s.selected]}>
    <Text style={[s.answerLabel,{color:checked?colors.text:ink.text}]}>{copy('groups.wouldGo')}</Text>
   </OutingPressable><Supporters members={supporters}/>{onOpen&&<OutingPressable testID={testID+'-compare'} accessibilityLabel={copy('groups.compareShort')} onPress={onOpen} style={{minHeight:44,paddingHorizontal:4,justifyContent:'center',marginLeft:'auto'}}><PosterText style={g.caption}>{copy('groups.compareShort')}</PosterText></OutingPressable>}
  </View>
  <ResponseFailure testID={testID} message={action.failure?.key} disabled={action.disabled} retry={()=>void action.retry()}/>
 </View>;
}

/** Two permanent choices, including withdrawal by tapping the selected one. */
export function AttendanceResponse({plan,store,group,actor,busy=false,onRespond,getError,testID='group-response',compact=false,onOpen}:{plan:OutingPlan;store?:GroupsStore;group?:FriendGroup;actor?:string;busy?:boolean;onRespond:(answer:AttendanceAnswer)=>Promise<unknown>;compact?:boolean;onOpen?:()=>void} & Partial<Omit<SaveFeedback,'disabled'>>){
 const {copy}=usePreferences('copy'),state=decisionState(plan,actor,{group});
 const current=state.current==='yes'||state.current==='no'?state.current:'unanswered';
 const action=useDirectAttendance({current,allowed:state.canVote,busy,scope:[group?.id,group?.membershipId,group?.joinedAt,plan.id,plan.decisionRound,actor].join(':'),save:onRespond,getError});
 const shown=action.pending??current,own=plan.members.find(member=>member.userId===actor),ticketLabel=own?.hasTicket||own?.ticketState==='valid'||own?.ticketState==='used'?'groups.myTicket':plan.myPendingPayment?'outings.v2.checkingPayment':'groups.ticketEntry';
 const owner=React.useRef({});
 React.useLayoutEffect(()=>{
  if(!actor||!store||!group)return;
  store.previewAttendance(group,plan,actor,action.pending??undefined,owner.current);
  return ()=>store.previewAttendance(group,plan,actor,undefined,owner.current);
 },[store,actor,group?.id,group?.membershipId,plan.id,plan.decisionRound,action.pending]);
 return <View testID={testID+'-poll'} style={{gap:6}}>
  <View testID={testID} style={s.responseRow}>
   <View accessibilityLabel={copy('groups.yourResponse')} style={{flex:1,padding:4,minWidth:130}}>
    <GroupControlSurface pointerEvents="none" style={[StyleSheet.absoluteFill,{borderRadius:26,backgroundColor:compact?'#ffffff19':colors.surface,borderWidth:1,borderColor:'#ffffff35'}]}/>
    <CapsuleSwitchTrack<'yes'|'no'> value={shown==='no'?'no':'yes'} neutral={shown==='unanswered'} muted={shown==='no'} height={44}
     disabled={action.disabled} onChange={value=>void action.choose(value)} options={(['yes','no'] as const).map(value=>{
      const selected=shown===value,label=copy(value==='yes'?'groups.comingYes':'groups.comingNo');
      return {value,label:selected?label+' · '+copy('groups.withdrawResponse'):label,testID:testID+'-'+value,content:<>
       {selected&&<Check size={15} color="#fff"/>}<Text style={{fontWeight:'600',color:'#fff',fontSize:15}}>{label}</Text>
      </>};
     })}/>
   </View>
   {!!onOpen&&<OutingPressable testID={testID+'-tickets'} accessibilityLabel={copy(ticketLabel)} onPress={onOpen} style={s.ticketEntry}><Ticket size={15} color={colors.accent}/><PosterText style={[g.caption,{fontWeight:'600'}]}>{copy(ticketLabel)}</PosterText></OutingPressable>}
  </View>
  <ResponseFailure testID={testID} message={action.failure?.key} disabled={action.disabled||action.pending!==null} retry={()=>void action.retry()}/>
 </View>;
}

export function ProposalPreview({plan,eventId,onOpen,compact=false}:{plan:OutingPlan;eventId:string;onOpen:()=>void;compact?:boolean}){
 const {copy}=usePreferences('copy'),event=plan.options.find(option=>option.eventId===eventId);
 if(!event)return null;
 return <EventPreview variant={compact?'message':'compact'} title={event.title} imageUrl={event.imageUrl} startTime={event.startTime} location={event.location} city={plan.city} onPress={onOpen}>{!compact&&event.totalPriceRon!==undefined&&<Text style={[g.caption,{color:colors.text}]}>{formatRon(event.totalPriceRon)}</Text>}</EventPreview>;
}

export function GroupOutingCard({plan,group,message,actor,busy,onRespond,onToggle,getError,onOpen,onEvent}:{plan?:OutingPlan;group?:FriendGroup;message:GroupMessage;actor?:string;busy:boolean;onRespond:(plan:OutingPlan,answer:AttendanceAnswer)=>Promise<unknown>;onToggle:(plan:OutingPlan,eventId:string,selected:boolean)=>Promise<unknown>;getError?:()=>string|null|undefined;onOpen:()=>void;onEvent:(id:string)=>void}){
 const {copy,language}=usePreferences('copy'),current=isCurrentOutingMessage(message,plan),context=message.outingContext,chosen=plan?.options.find(option=>option.eventId===plan.chosenEventId);
 if(!current)return <OutingPressable testID="group-outing-message-card" accessibilityLabel={copy('groups.viewOuting')} onPress={onOpen} style={s.history}><Text style={[g.caption,{flex:1}]}>{copy('groups.historyChanged',{date:groupNightDate(context?.outingDate,language)||context?.title||copy('groups.viewOuting')})}</Text><ChevronRight size={16} color={colors.muted}/></OutingPressable>;
 return <View testID="group-outing-message-card" style={{width:'100%',gap:12}}>
  {current&&plan?(plan.chosenEventId?<>
   <EventPreview testID={'group-invitation-preview-'+message.id} variant="media" stage={copy('groups.chosen')} title={chosen?.title??copy('groups.eventUnavailable')} imageUrl={chosen?.imageUrl} startTime={chosen?.startTime} location={chosen?.location} city={plan.city} onPress={onOpen}>
    <AttendanceResponse compact key={plan.id+':'+plan.decisionRound} plan={plan} group={group} actor={actor} busy={busy} onRespond={answer=>onRespond(plan,answer)} getError={getError} onOpen={onOpen} testID="group-chat-response"/>
   </EventPreview>
  </>:<>
   {plan.options.slice(0,2).map(option=><EventPreview key={option.eventId} testID={'group-comparison-preview-'+message.id+'-'+option.eventId} variant="media" stage={copy('groups.proposalInVote')} title={option.title} imageUrl={option.imageUrl} startTime={option.startTime} location={option.location} city={plan.city} onPress={onOpen}><EventPreference compact plan={plan} group={group} actor={actor} eventId={option.eventId} busy={busy} onToggle={selected=>onToggle(plan,option.eventId,selected)} getError={getError} testID={'group-chat-preference-'+option.eventId}/></EventPreview>)}
   {!plan.options.length&&<Text style={g.muted}>{copy(plan.outingDate?'groups.noEventChosen':'groups.creatorChoosingNight')}</Text>}
  </>):<Text style={g.muted}>{copy('groups.earlierOutingHint')}</Text>}
  {!plan?.chosenEventId&&(!plan?.options.length||plan.options.length>2)&&<OutingPressable testID="group-chat-view-outing" onPress={onOpen} style={s.open}><Text style={[g.caption,{flex:1}]}>{copy('groups.viewOuting')}</Text><ChevronRight size={17} color={colors.muted}/></OutingPressable>}
 </View>;
}
const s=StyleSheet.create({
 card:{gap:8,width:'100%',padding:12,borderRadius:16,backgroundColor:colors.surface},history:{minHeight:44,flexDirection:'row',alignItems:'center',gap:8,paddingVertical:8},
 attendance:{flexDirection:'row',alignItems:'stretch',gap:8},preferenceRow:{flexDirection:'row',alignItems:'center',gap:12,flexWrap:'wrap'},
 answerLabel:{fontSize:14,lineHeight:20,fontWeight:'600',textAlign:'center',flexShrink:1,color:colors.text},
 responseRow:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:6},directChoices:{flexDirection:'row',alignItems:'stretch',gap:6,flexGrow:1,flexBasis:208},directAnswer:{flex:1,minWidth:0,minHeight:44,paddingHorizontal:8,paddingVertical:9,borderRadius:22,borderWidth:1,borderColor:'transparent',backgroundColor:colors.raised,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:3},ticketEntry:{minHeight:44,marginLeft:'auto',paddingHorizontal:4,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:2},
 preference:{minHeight:44,paddingVertical:9,paddingHorizontal:16,alignItems:'center',justifyContent:'center',borderRadius:22,backgroundColor:colors.raised,borderWidth:1,borderColor:'transparent'},selected:{borderColor:colors.action,backgroundColor:colors.action},
 compactChoices:{flexBasis:170,gap:0,borderRadius:24,backgroundColor:colors.raised},
 compactLabel:{fontSize:13,lineHeight:18},
 supporters:{flexDirection:'row',alignItems:'center',gap:8},avatars:{flexDirection:'row',alignItems:'center'},error:{flexDirection:'row',gap:8,alignItems:'center'},retry:{minHeight:44,minWidth:44,alignItems:'center',justifyContent:'center'},
 open:{minHeight:44,flexDirection:'row',alignItems:'center',gap:12},
});


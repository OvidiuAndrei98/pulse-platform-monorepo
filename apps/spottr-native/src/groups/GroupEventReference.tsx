import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Platform,StyleSheet,View} from 'react-native';
import Animated,{LinearTransition,ReduceMotion} from 'react-native-reanimated';
import {LinearGradient} from 'expo-linear-gradient';
import {CalendarPlus,Clock3,History,Ticket,UsersRound} from 'lucide-react-native';
import {chatEventCard} from '@packages/app-core/social/chatEventCard';
import {groupEventDate,groupNightDate} from '@packages/app-core/social/groupPresentation';
import {GroupActionError,type FriendGroup,type GroupMessage,type GroupsStore} from '@packages/app-core/social/groups';
import type {OutingPlan,PlanningSession} from '@packages/app-core/outings/model';
import {usePreferences} from '../usePreferences';
import {Text} from '../ui/Text';
import {EventImage} from '../ui/common';
import {ActionButton} from '../ui/ActionButton';
import {colors} from '../ui/theme';
import {MemberAvatar,OutingPressable} from '../outings/OutingPrimitives';
import {GroupGlassButton} from './GroupGlassControls';
import {GroupActionSheet} from './GroupActionSheet';
import {AttendanceResponse,EventPreference} from './GroupOutingCard';
import {groupStyles as g} from './groupStyles';

type Props={collectionView?:(actions:React.ReactNode,restriction?:string)=>React.ReactNode;message:GroupMessage;cardWidth?:number;group:FriendGroup;actor?:string;busy:boolean;store:GroupsStore;onEvent:(id:string)=>void;onOuting:(id:string,action?:'move'|'reopen')=>void;onTickets?:(plan:OutingPlan)=>void;onPastTickets?:(orderId?:string)=>void;compact?:boolean;wasChosen?:boolean};
const expand=LinearTransition.duration(245).reduceMotion(ReduceMotion.System);

export function GroupEventReference({collectionView,message,cardWidth,group,actor,busy,store,onEvent,onOuting,onTickets,onPastTickets,compact=false,wasChosen=false}:Props){
 const {copy,language}=usePreferences('copy'),event=message.event;
 const pending=useRef(false),guard=useRef(0);
 const [working,setWorking]=useState(false),[slow,setSlow]=useState(false),[failure,setFailure]=useState(''),[choose,setChoose]=useState(false);
 const [closing,setClosing]=useState(false);
 const association=message?.outingId,hasPlan=group.outings.some(p=>p.id===association);
 const card=chatEventCard({event,message,group,actor,compact,wasChosen,language,copy,now:store.now(),timeZone:'Europe/Bucharest',offline:!!store.getSnapshot().readErrors[group.id]});
 useEffect(()=>{if(association&&!hasPlan)void store.loadPlan(group.id,association)},[association,hasPlan,group.id,store]);
 useEffect(()=>{if(!working)return;const timer=setTimeout(()=>setSlow(true),380);return()=>clearTimeout(timer)},[working]);
 const propose=async(night?:PlanningSession)=>{
  if(!card?.propose||!event||pending.current)return;
  if(card.matching?.chosenEventId){onOuting(card.matching.id);return}
  if(!night&&card.nights.length>1){setClosing(false);setChoose(true);return}
  const when=night??card.nights[0];if(!when)return;
  setClosing(true);pending.current=true;setWorking(true);setFailure('');
  try{
   const saved=await store.proposeFriendsEvent(group.id,event.id,when.date,when.id,message?.id);
   if(!saved)throw new GroupActionError('groups.failed');
   if(compact||saved.chosenEventId&&saved.chosenEventId!==event.id)onOuting(saved.id);
  }catch(error){setFailure(error instanceof GroupActionError?error.key:'groups.failed')}
  finally{guard.current=Date.now()+400;pending.current=false;setWorking(false);setSlow(false)}
 };
 if(!card||!event)return <Text style={g.muted}>{copy('groups.eventUnavailable')}</Text>;
 const {plan,stamp,access,state,chosen,coming,compare,restriction}=card;
 const narrow=!!cardWidth&&cardWidth<280;
 const venueSize=narrow?14:15;
 const titleSize=narrow?25:30;
 const heading={fontSize:titleSize,lineHeight:Math.round(titleSize*1.1),letterSpacing:-.04*titleSize};
 const subtitle={fontSize:venueSize,lineHeight:venueSize+5};
 const daySize=narrow?30:32;
 const open=()=>association&&!card.cancelled?onOuting(association):onEvent(event.id);
 const personal=()=>{
  if(pending.current||Date.now()<guard.current||!access)return;
  if(access.route==='wallet'||access.route==='order')return onPastTickets?.(access.route==='order'?plan?.myOrderId:undefined);
  if(access.route==='event')return onEvent(event.id);
  if(access.route==='tickets'&&plan&&onTickets)return onTickets(plan);
  if(association)onOuting(association);
 };
 const primary=card.primary||card.idea&&!compact;
 const badge=(text:string,icon:React.ReactNode,action:()=>void,testID:string,disabled=false)=>
  <GroupGlassButton glassShape="capsule" testID={testID} accessibilityLabel={text} disabled={disabled} onPress={action} style={s.glass}>{icon}<Text style={s.badge}>{text}</Text></GroupGlassButton>;
 const proposal=card.propose&&badge(failure?copy('common.retry'):card.propose,slow?<ActivityIndicator size="small" color="white"/>:<CalendarPlus color="white" size={16}/>,()=>void propose(),'group-create-outing',working);
 return <View testID={'group-event-reference-'+message.id} {...(Platform.OS==='web'?{dataSet:{referenceState:state,referenceMessage:message.referenceMessageId??message.id,planId:association}}:{})}>
 {collectionView?collectionView(proposal||(access&&badge(access.label,<Ticket size={16} color="white"/>,personal,'group-reference-past-tickets')),restriction):state==='previous'&&!card.cancelled?<View style={s.previous}>
   <OutingPressable static testID="group-previous-event" accessibilityLabel={[copy('groups.previousPlan'),card.title,card.previousMeta].filter(Boolean).join(', ')} onPress={()=>onEvent(event.id)} style={s.previousLink}>
    <EventImage uri={card.imageUrl} fallback="neutral" style={s.previousImage}/>
    <View style={{flex:1,minWidth:0,gap:3}}>
     <View style={s.previousLabel}><History size={13} color={colors.muted}/><Text style={g.caption}>{copy('groups.previousPlan')}</Text></View>
     <Text style={s.previousTitle}>{card.title}</Text>
     {!!card.previousMeta&&<Text style={g.caption}>{card.previousMeta}</Text>}
    </View>
   </OutingPressable>
   {access&&onPastTickets&&<OutingPressable static testID="group-reference-past-tickets" accessibilityLabel={access.label} onPress={personal} style={s.previousTicket}><Ticket size={20} color={colors.text}/></OutingPressable>}
  </View>:primary?<Animated.View layout={expand} style={[s.poster,(chosen||compare)&&{minHeight:260}]}>
  <EventImage uri={card.imageUrl} fallback="neutral" fadeIn={false} style={[StyleSheet.absoluteFill,card.cancelled&&{opacity:.42}]}/>
  <LinearGradient pointerEvents="none" style={StyleSheet.absoluteFill} colors={['#07060924','#0b070f18','#100910bc','#100b16fa']} locations={[0,.22,.71,1]}/>
  <OutingPressable static testID={'group-shared-preview-'+message.id} accessibilityLabel={card.accessibleLabel} onPress={()=>onEvent(event.id)} style={StyleSheet.absoluteFill}/>
  <View pointerEvents="box-none" style={[s.toolbar,card.idea&&!restriction&&{justifyContent:'flex-end'}]}>
   {!!restriction&&<Text style={[s.badge,s.status]}>{restriction}</Text>}
   {chosen&&badge(coming.length?copy('groups.comingCount',{count:coming.length}):copy('groups.whoComing'),coming.length?
    <View style={{flexDirection:'row'}}>{coming.slice(0,2).map((m,i)=><View key={m.userId} style={{width:24,height:24,borderRadius:12,overflow:'hidden',marginLeft:i?-6:0}}><MemberAvatar name={m.username} userId={m.userId} uri={m.avatarUrl} size={24}/></View>)}</View>
    :<UsersRound color="white" size={16}/>,open,'group-reference-members')}
   {proposal}
   {access&&!card.cancelled&&badge(access.label,<Ticket color="white" size={16}/>,personal,'group-chat-response-tickets')}
  </View>
  <View pointerEvents="none" style={s.meta}>
   <View style={s.details} testID="group-poster-details">
    <Text style={[s.title,heading]}>{card.title}</Text>
    <Text style={[s.line,subtitle]}>{card.location}{stamp&&card.location?' · ':''}{!!card.oldTime&&<Text style={s.strike}>{card.oldTime}</Text>}{card.oldTime?<Text style={s.newTime}> {stamp?.time}</Text>:stamp?.time}</Text>
   </View>
   {stamp&&<View style={[s.date,{minWidth:venueSize*2.8}]} testID="group-poster-date">
    <Text style={[s.title,{fontSize:daySize,lineHeight:heading.lineHeight,letterSpacing:-.04*daySize}]}>{stamp.day}</Text>
    <Text style={[s.month,{fontSize:daySize/1.6,lineHeight:subtitle.lineHeight,transform:[{scaleX:1.6*stamp.monthScale},{scaleY:narrow?1.07:1.03}]}]}>{stamp.monthLabel}</Text>
   </View>}
  </View>
  {!!card.notice&&<View pointerEvents="none" accessibilityLiveRegion="polite" style={s.note}><Clock3 color="#ff739e" size={16}/><Text style={s.line}>{card.notice}</Text></View>}
  {plan&&card.canRespond&&<AttendanceResponse compact store={store} plan={plan} group={group} actor={actor} busy={busy} onRespond={answer=>store.planAction(group.id,plan.id,'attendance',{answer,decisionRound:plan.decisionRound},{feedback:'inline'})} getError={()=>store.getSnapshot().error} testID="group-chat-response"/>}
  {plan&&compare&&<EventPreference compact plan={plan} group={group} actor={actor} eventId={event.id} busy={!card.canSupport||busy} onToggle={selected=>store.planAction(group.id,plan.id,'vote',{eventId:event.id,...(selected?{answer:'yes'}:{remove:true}),revision:plan.revision},{feedback:'inline'})} getError={()=>store.getSnapshot().error} onOpen={open} testID={'group-chat-preference-'+event.id}/>}
  {(card.cancelled||card.alternative)&&<View style={s.toolbar}>
   {card.canMove&&<ActionButton testID="group-move-plan" title={copy('groups.movePlan')} onPress={()=>plan&&onOuting(plan.id,'move')}/>}
   {card.cancelled&&<ActionButton testID="group-cancelled-action" title={access?.label??copy('groups.detailsLink')} onPress={access?personal:open}/>}
   {card.alternative&&<ActionButton tone="secondary" title={copy('groups.otherEvent')} onPress={()=>plan&&onOuting(plan.id,'reopen')}/>}
  </View>}
 </Animated.View>:<View style={s.small}>
  <OutingPressable onPress={open} style={s.smallLink}><EventImage uri={card.imageUrl} style={{width:48,height:56,borderRadius:11}}/><View style={{flex:1}}><Text style={g.body}>{card.title}</Text><Text style={g.caption}>{restriction??(compact?groupEventDate(event.startTime,language):copy(card.captionKey))}</Text></View></OutingPressable>
  {proposal}{access&&badge(access.label,<Ticket size={16} color="white"/>,personal,'group-reference-past-tickets')}
 </View>}
 {!!failure&&card.idea&&<Text accessibilityRole="alert" style={[g.caption,{color:colors.danger}]}>{copy(failure)}</Text>}
 {choose&&card.idea&&<GroupActionSheet title={copy('groups.chooseNight')} closing={closing} onRequestClose={()=>setClosing(true)} onDismiss={()=>setChoose(false)}>
  {card.nights.map(night=><ActionButton key={night.id??night.date} title={copy('groups.proposeFor',{date:groupNightDate(night.date,language)})} onPress={()=>void propose(night)}/>)}
 </GroupActionSheet>}
 </View>;
}
const s=StyleSheet.create({
 previous:{backgroundColor:colors.raised,minHeight:86,padding:9,borderRadius:22,borderCurve:'continuous',flexDirection:'row',alignItems:'center'},
 previousLink:{flex:1,flexDirection:'row',alignItems:'center',gap:11,minWidth:0},
 previousImage:{width:62,height:66,borderRadius:15},
 previousLabel:{flexDirection:'row',alignItems:'center',gap:5,flexWrap:'wrap'},
 previousTitle:{fontSize:17,fontWeight:'600',color:colors.text},
 previousTicket:{width:48,minHeight:48,alignItems:'center',justifyContent:'center'},
 poster:{minHeight:186,borderRadius:25,borderCurve:'continuous',overflow:'hidden',backgroundColor:'#221b25',padding:12,gap:8},
 toolbar:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',justifyContent:'space-between',gap:5},
 glass:{minHeight:Platform.OS==='android'?48:44,maxWidth:'100%',flexDirection:'row',alignItems:'center',paddingHorizontal:11,borderRadius:24,borderWidth:1,borderColor:'#ffffff30',backgroundColor:'#110d14a8',gap:5},
 badge:{color:'#fff',fontSize:13,fontWeight:'600',flexShrink:1},
 status:{backgroundColor:'#1a101cd9',paddingHorizontal:11,paddingVertical:9,borderRadius:18,overflow:'hidden',color:'#ffcbd9'},
 meta:{marginTop:'auto',padding:6,paddingTop:24,flexDirection:'row',alignItems:'flex-end',gap:12},
 details:{flex:1,minWidth:0,gap:3},
 title:{fontWeight:'800',color:'#fff',includeFontPadding:false},
 line:{fontSize:14,fontWeight:'500',color:'#fff',flexShrink:1,includeFontPadding:false},
 date:{alignItems:'center',flexShrink:0,paddingBottom:2.5},
 month:{color:'#ff416b',fontWeight:'700',includeFontPadding:false,marginHorizontal:-8,transformOrigin:'center 12%'},
 strike:{textDecorationLine:'line-through',color:'#eee'},
 newTime:{color:'#ff9db7',fontWeight:'700'},
 note:{flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:6,paddingBottom:6},
 small:{backgroundColor:colors.surface,padding:12,borderRadius:18,gap:6},
 smallLink:{flexDirection:'row',gap:10,alignItems:'center',minHeight:48},
});

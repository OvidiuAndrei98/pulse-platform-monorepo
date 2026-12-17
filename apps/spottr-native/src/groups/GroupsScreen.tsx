import React,{memo,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,Animated,FlatList,type ViewInstance,Platform,Pressable,ScrollView,View,useWindowDimensions,type FlatListInstance,type ScrollViewProps} from 'react-native';
import {chatAnchors,chatDecision,chatFade,chatFadeHeight,type AnchorMemory,type ChatAnchor} from '@packages/app-core/social/groupComparison';
import {GroupBallot} from './GroupBallot';
import {ChatBackdrop,ChatEdge} from './ChatEdge';
import {useNavigation,useIsFocused} from '@react-navigation/native';
import { usePageInsets } from '../ui/usePageInsets';
import {ArrowUp,BellOff,CalendarDays,Check,Images,Plus,UsersRound} from 'lucide-react-native';
import {GROUP_MEMBER_LIMIT,matchingFriendGroups,groupMembershipCounts,groupChatMenu,groupMembershipCounts as counts,type FriendGroup,type GroupMessage,type GroupsStore} from '@packages/app-core/social/groups';
import {useGroups} from './useGroups';
import {Text} from '../ui/Text';
import {ActionButton} from '../ui/ActionButton';
import {FormInput} from '../ui/FormInput';
import {GroupComposerInput} from './GroupComposerInput';
import {Feedback,Loading} from '../ui/common';
import {FormScrollView} from '../ui/KeyboardForms';
import {MemberAvatar,OutingPressable} from '../outings/OutingPrimitives';
import {usePreferences} from '../usePreferences';
import {colors} from '../ui/theme';
import {GroupMenu} from './GroupMenu';
import {GroupBack} from './GroupBack';
export {GroupBack} from './GroupBack';
import {GroupEventReference} from './GroupEventReference';
import {ConversationRow,GroupAvatar,OutingSummary,MessageMeta} from './GroupContent';
import {conversationTitle,isCanonicalGroupReference,visibleGroupRows,groupConversationDay,groupChosenHistory,groupOutingPredecessors,groupNightDate,pinnedOutingPresentation} from '@packages/app-core/social/groupPresentation';
import {GroupHistoryUpdates} from './GroupHistoryUpdates';
import {groupStyles as s} from './groupStyles';
export {groupStyles} from './groupStyles';
import {GlassInputSurface} from '../ui/GlassInputSurface';
import {GroupChatKeyboardProvider,GroupChatScrollView,GroupComposerDock} from './GroupChatKeyboard';
import {AccentPressable} from '../ui/AccentPressable';
import {distanceFromLatest} from './groupChatGeometry';
import type {OutingPlan} from '@packages/app-core/outings/model';
import {PlanTicketRecipients,type RecipientTaskDraft} from '../outings/PlanTicketRecipients';
import {useCheckoutReservation} from '../checkout/useCheckoutReservation';
import {openAccountPage} from '../navigation/accountNavigation';

export const GroupRow=ConversationRow;
export function GroupsScreen({eventId,newGroup=false}:{eventId?:string;newGroup?:boolean}){
 const model=useGroups(),{copy}=usePreferences(),page = usePageInsets(),navigation=useNavigation<any>();
 const [creating,setCreating]=useState(newGroup),[name,setName]=useState(''),[ids,setIds]=useState<string[]>([]),[sentGroups,setSentGroups]=useState<string[]>([]);
 const sentKeys=useRef(new Set<string>()),pendingShare=useRef(false),createdGroup=useRef<{draft:string;id:string}|undefined>(undefined);
 const lastShare=useRef<string|undefined>(undefined);
 const beginCreate=()=>{createdGroup.current=undefined;setCreating(true)};
 const shareKey=(id:string)=>eventId+':'+id;
 const failedShare=eventId&&model.sendErrorGroupId&&lastShare.current===shareKey(model.sendErrorGroupId)?model.sendFailure:null;
 const pickerError=failedShare??(creating?model.error:null);
 const markSent=(id:string)=>{const key=shareKey(id);sentKeys.current.add(key);setSentGroups(old=>old.includes(key)?old:[...old,key])};
 const sent=!!eventId&&sentGroups.some(key=>key.startsWith(eventId+':'));
 useEffect(()=>{if(creating)void model.store.loadFriends()},[creating,model.store]);
 const [query,setQuery]=useState('');
 const friends=model.friends.filter(friend=>friend.username.toLowerCase().includes(query.trim().toLowerCase()));
 const actor=model.user?.id;
 const [remote,setRemote]=useState<{actor:string;ids:string[];rows:FriendGroup[]}>();
 const partial=creating&&model.groupsHasMore;
 useEffect(()=>{
  if(!partial||!actor||!ids.length)return;
  let active=true;
  const timer=setTimeout(()=>{void model.store.matches(actor,ids).then(rows=>{
   if(active)setRemote({actor,ids,rows});
  }).catch(()=>{if(active)setRemote(undefined)})},200);
  return ()=>{active=false;clearTimeout(timer)};
 },[actor,ids,model.store,partial]);
 const matches=matchingFriendGroups(partial&&remote?.actor===actor&&remote?.ids===ids?remote.rows:model.groups,actor,ids);
 const existing=matches.length>0;
 const open=(id:string)=>{
  if(newGroup)navigation.replace('FriendGroup',{id});
  else {setCreating(false);navigation.navigate('FriendGroup',{id})}
 };
 const back=()=>{
  if(creating&&!newGroup){setCreating(false);return}
  if(navigation.canGoBack())navigation.goBack();
  else navigation.replace('Tabs',{screen:'Friends'});
 };
 const send=async(id:string,openAfter=false)=>{
  if(!eventId){open(id);return}
  if(sentKeys.current.has(shareKey(id))){if(openAfter){open(id)}return}
  if(pendingShare.current||model.busy)return;
  pendingShare.current=true;
  lastShare.current=shareKey(id);
  try{if(await model.store.send(id,eventId)){markSent(id);if(openAfter){open(id)}}}finally{pendingShare.current=false}
 };
 const create=async()=>{
  if(pendingShare.current||model.busy)return;
  const draft=JSON.stringify([name.trim(),ids,eventId]);
  if(createdGroup.current?.draft===draft)return;
  pendingShare.current=true;
  lastShare.current=undefined;
  try{const group=await model.store.create(name.trim(),ids,eventId);if(!group)return;createdGroup.current={draft,id:group.id};open(group.id)}finally{pendingShare.current=false}
 };
 const title=eventId?'groups.sendTo':'groups.title';
 const waitingForList=!model.hasLoadedList&&model.groups.length===0;
 return <View testID="groups-screen" style={[s.root,{paddingTop:page.top}]}>
  <View style={[s.header,{paddingHorizontal:page.gutter}]}><GroupBack testID="groups-back" onPress={back}/><Text accessibilityRole="header" style={[s.title,{flex:1}]}>{copy(creating?'groups.create':title)}</Text>{!creating&&model.user&&<ActionButton accessibilityLabel={copy('groups.create')} testID="groups-new" icon={<Plus size={20}/>} style={{width:44,paddingHorizontal:0}} tone="secondary" onPress={beginCreate}/>}</View>
  <FormScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.page,{paddingHorizontal:page.gutter,paddingBottom:page.bottom+32}]}>
   {!model.ready?<Loading/>:!model.user?<><Text style={s.muted}>{copy('groups.sessionEnded')}</Text><ActionButton title={copy('social.signIn')} onPress={()=>navigation.navigate('Auth',{returnTab:'Friends'})}/></>:waitingForList?model.listError?<Feedback title={copy(model.listError)} retry={()=>void model.store.load()}/>:<Loading/>:creating?<>
    <FormInput testID="group-name" accessibilityLabel={copy('groups.name')} placeholder={copy('groups.groupNameOptional')} value={name} onChangeText={setName} maxLength={80}/><Text style={s.heading}>{copy('groups.friends')}</Text>
    <FormInput testID="group-friend-search" accessibilityLabel={copy('groups.searchFriends')} placeholder={copy('groups.searchFriends')} value={query} onChangeText={setQuery}/>
    {model.friendsLoading?<Loading/>:<View>{friends.map(friend=><OutingPressable key={friend.id} testID={'group-friend-'+friend.id} accessibilityRole="checkbox" aria-checked={ids.includes(friend.id)} accessibilityState={{checked:ids.includes(friend.id)}} disabled={model.busy||!ids.includes(friend.id)&&ids.length>=GROUP_MEMBER_LIMIT-1} onPress={()=>setIds(old=>old.includes(friend.id)?old.filter(id=>id!==friend.id):old.length<GROUP_MEMBER_LIMIT-1?[...old,friend.id]:old)} style={[s.row,{minHeight:60}]}><MemberAvatar name={friend.username} uri={friend.avatarUrl} userId={friend.id}/><Text style={[s.body,{flex:1}]}>{friend.username}</Text><View style={[s.selectionMark,ids.includes(friend.id)&&s.selectionMarkOn]}>{ids.includes(friend.id)&&<Check size={14} color={colors.onAction}/>}</View></OutingPressable>)}</View>}
    {model.friendsError&&<Feedback compact title={copy(model.friendsError)} retry={()=>void model.store.loadFriends()}/>}
    {!model.friendsLoading&&!model.friendsError&&!model.friends.length&&<Text style={s.muted}>{copy('groups.noFriends')}</Text>}
    <Text style={s.muted}>{copy('groups.privacy')}</Text>
    {eventId&&<Text style={s.muted}>{copy('groups.pendingNote')} {copy('groups.draftNote')}</Text>}
    {existing&&<View testID="group-existing-match" style={{gap:8}}>
     <Text style={s.muted}>{copy('groups.existingGroupHint')}</Text>
     {matches.map(group=><View key={group.id}>
      <ConversationRow group={group} testID={'group-open-existing-'+group.id} disabled={model.busy} onPress={()=>open(group.id)}/>
      {groupMembershipCounts(group).pending>0&&<Text style={s.muted}>{copy('groups.pendingNote')}</Text>}
      {eventId&&<ActionButton title={copy('groups.openAndSend')} disabled={model.busy} onPress={()=>void send(group.id,true)}/>}
     </View>)}
    </View>}
    <ActionButton testID="group-create" title={copy(existing?'groups.createSeparate':eventId?'groups.saveDraft':'groups.create')} tone={existing?'secondary':'primary'} accessibilityState={{busy:model.busy}} disabled={model.busy||!ids.length} onPress={()=>void create()}/>
   </>:<>
    {sent&&<View style={{gap:12}}><Text accessibilityRole="alert" style={s.body}>{copy('groups.sent')}</Text><ActionButton title={copy('common.back')} tone="secondary" onPress={()=>navigation.goBack()}/></View>}
    <View>{model.groups.filter(g=>!eventId||g.status==='accepted').map(group=><GroupRow key={group.id} group={group} disabled={!!eventId&&(model.busy||sentKeys.current.has(shareKey(group.id)))} preview={eventId?copy(sentKeys.current.has(shareKey(group.id))?'groups.sent':'groups.share'):undefined} onPress={()=>void send(group.id)}/>)}</View>
    {!model.groups.length&&<View style={s.empty}><UsersRound size={32} color={colors.accent}/><Text style={s.title}>{copy('groups.newGroup')}</Text><Text style={s.muted}>{copy('groups.empty')}</Text><ActionButton title={copy('groups.create')} onPress={beginCreate}/></View>}
   </>}
   {pickerError&&<Feedback compact title={copy(pickerError)}/>}
  </FormScrollView>
 </View>
}

const webGlass=Platform.OS==='web'?{backgroundColor:'#232329ab',backdropFilter:'blur(20px)',WebkitBackdropFilter:'blur(20px)'}:{};
const Message=memo(function Message({message,mine,anchor,onBallot,onPropose,cardWidth,showAuthor,onEvent,onOuting,onTickets,onPastTickets,wasChosen,group,actor,store,busy}:{message:GroupMessage;anchor?:ChatAnchor;onBallot:(node:ViewInstance|null)=>void;onPropose:()=>void;mine:boolean;cardWidth:number;showAuthor:boolean;onEvent:(id:string)=>void;onOuting:(id:string,action?:'move'|'reopen')=>void;onTickets:(plan:OutingPlan)=>void;onPastTickets:(orderId?:string)=>void;wasChosen:boolean;group:FriendGroup;actor?:string;store:GroupsStore;busy:boolean}){
 const {language,copy}=usePreferences('copy'),time=new Date(message.createdAt).toLocaleTimeString(language,{hour:'2-digit',minute:'2-digit'});
 const meta=<MessageMeta testID={!mine?'group-received-time-'+message.id:undefined} time={time} mine={mine}/>;
 const decision=chatDecision(anchor,message,group,actor,language,copy,!!store.getSnapshot().readErrors[group.id]||!!store.getSnapshot().readErrors[group.id+'/'+message.outingId],store.now());
 const card=!!decision||message.kind==='event'||isCanonicalGroupReference(message);
 const source=decision?.kind==='chosen'?decision.poster:message;
 const author=!mine&&(card||showAuthor)&&<View testID={'group-sender-'+message.id} style={s.sender}>
  <MemberAvatar name={message.username} uri={message.avatarUrl} userId={message.senderId} size={26}/>
  {decision?.credit?<Pressable accessibilityRole="button" onPress={()=>onOuting(message.outingId!)} style={{flex:1,minHeight:32,justifyContent:'center'}}><Text style={s.caption}>{decision.credit}</Text></Pressable>:
   <Text accessibilityLabel={message.username} numberOfLines={1} ellipsizeMode="tail" style={s.senderName}>{message.username}</Text>}
 </View>;
 const text=!!message.content&&<View testID={'group-bubble-'+message.id} style={[s.bubble,mine&&s.mine]}><Text style={s.body}>{message.content}</Text></View>;
 return <View testID={'group-message-'+message.id} style={s.message}>
  {card?<View style={{width:decision?.kind==='ballot'?'100%':cardWidth,maxWidth:'100%',alignSelf:mine?'flex-end':'flex-start'}}>
   {author}{text}
   {mine&&decision?.credit&&<Pressable accessibilityRole="button" onPress={()=>onOuting(message.outingId!)} style={{paddingBottom:6}}><Text style={s.caption}>{decision.credit}</Text></Pressable>}
   {decision?.kind==='ballot'&&anchor?<View ref={onBallot} collapsable={false} style={{marginHorizontal:1}}><GroupBallot key={decision.ballot.round} groupId={group.id} actor={actor} plan={anchor.plan} ballot={decision.ballot} store={store} busy={busy} onOpen={()=>onOuting(anchor.plan.id)} onEvent={onEvent}/></View>:
    decision?.kind==='date'?<View style={{gap:12,padding:16,backgroundColor:'#1b1b20',borderRadius:22}}><Text style={s.heading}>{decision.label}</Text><ActionButton testID="group-date-proposal" disabled={busy||!!store.getSnapshot().readErrors[group.id]} title={copy('groups.proposeEvent')} onPress={onPropose}/></View>:
    decision?.kind!=='credit'&&<GroupEventReference message={source} cardWidth={cardWidth} group={group} actor={actor} busy={busy} store={store} onEvent={onEvent} onOuting={onOuting} onTickets={onTickets} onPastTickets={onPastTickets} wasChosen={wasChosen}/>}
   {meta}
  </View>:<>{author}{text}{meta}</>}
 </View>;
});
export function FriendGroupScreen({id}:{id:string}){
 const model=useGroups(id),{copy,language}=usePreferences(),navigation=useNavigation<any>(),page = usePageInsets(),focused=useIsFocused();
 const group=model.groups.find(g=>g.id===id),messages=model.messages[id]??[],list=useRef<FlatListInstance>(null),nearBottom=useRef(true),read=useRef(0),[newMessages,setNewMessages]=useState(false);
 const messageError=model.messageErrors[id];
 const [ticketPlanId,setTicketPlanId]=useState<string>(),recipientDraft=useRef<RecipientTaskDraft|null>(null),ticketPlan=group?.outings.find(plan=>plan.id===ticketPlanId);
 const reservation=useCheckoutReservation(ticketPlan?.chosenEventId??'');
 const focusedRef=useRef(focused);focusedRef.current=focused;
 const previousBySeq=useMemo(()=>groupOutingPredecessors(messages),[messages]);
 const rows=useMemo(()=>visibleGroupRows(messages,group?.outings??[],previousBySeq,language,copy),[messages,group?.outings,previousBySeq,language,copy]);
 const anchorMemory=useRef<AnchorMemory|undefined>(undefined);
 const projection=useMemo(()=>group?chatAnchors(group,model.user?.id,rows,anchorMemory.current,model.store.now()):undefined,[model.groups,group,model.user?.id,rows]);
 useLayoutEffect(()=>{anchorMemory.current=projection?.memory},[projection]);
 const messagePositions=useMemo(()=>new Map(messages.map((message,index)=>[message.id,index])),[messages]);
 const chosenHistory=useMemo(()=>groupChosenHistory(messages),[messages]);
 const scrollOffset=useRef(0);
 const topFade=useRef(new Animated.Value(0)).current,bottomFade=useRef(new Animated.Value(0)).current;
 const [inputTop,setInputTop]=useState(10),[pinTop,setPinTop]=useState<number>();
 const frame=useRef<number|undefined>(undefined);
 const updateFade=useCallback(()=>{
  if(frame.current!==undefined)return;
  frame.current=requestAnimationFrame(()=>{
   frame.current=undefined;
   const {content,viewport,inset}=metrics.current;
   const max=Math.max(0,content+inset-viewport);
   const fromLatest=Math.min(max,Math.max(0,scrollOffset.current+inset));
   const fade=chatFade(max-fromLatest,fromLatest);
   topFade.setValue(fade.top);bottomFade.setValue(fade.bottom);
  });
 },[topFade,bottomFade]);
 useEffect(()=>()=>{if(frame.current!==undefined)cancelAnimationFrame(frame.current);frame.current=undefined},[]);
 const pane=useRef<ViewInstance>(null);
 const ballots=useRef(new Map<string,ViewInstance>());
 const [jump,setJump]=useState<string>();

 const [composerHeight,setComposerHeight]=useState(44);
 const [overflow,setOverflow]=useState(false),metrics=useRef({viewport:0,content:0,inset:0}),initializedInset=useRef(false);
 const {width,height}=useWindowDimensions();
 const [paneWidth,setPaneWidth]=useState(Math.min(760,width));
 const [barHeight,setBarHeight]=useState(page.top+60);
 const [headerHeight,setHeaderHeight]=useState(page.top+60);
 const [webDockHeight,setWebDockHeight]=useState(54+Math.max(12,page.bottom));
 const cardWidth=Math.max(0,Math.min(paneWidth-32,348,Math.round(paneWidth*(paneWidth<356?.80:.79))));
 const maxComposerHeight=Math.max(132,Math.min(220,Math.round(height*.27)));
 useEffect(()=>{setComposerHeight(value=>Math.min(value,maxComposerHeight))},[maxComposerHeight]);
 const composerInset=Math.max(12,page.bottom);
 const viewportInset=useRef(Platform.OS==='web'?0:54+composerInset),followLatest=useRef(false),previousLatest=useRef(0);
 const scope=id+':'+group?.membershipId+':'+model.user?.id+':'+group?.joinedAt+':'+group?.visibleAfterSeq,currentScope=useRef(scope);currentScope.current=scope;
 const [sendingScope,setSendingScope]=useState<string|null>(null),sendingRef=useRef<string|null>(null);
 const sending=sendingScope===scope;
 // KeyboardChatScrollView reserves composer + keyboard space in contentInset.top.
 // The latest inverted position is -inset, not zero. Native MVCP's optional
 // autoscroll always targets zero and therefore fights this reservation.
 const scrollLatest=useCallback((animated=false)=>{if(focusedRef.current)list.current?.scrollToOffset({offset:Platform.OS==='web'?0:-Math.max(0,viewportInset.current),animated})},[]);
 const updateOverflow=useCallback(()=>{updateFade();const m=metrics.current;if(m.viewport>0)setOverflow(old=>m.content+m.inset>m.viewport+(old?-1:1))},[updateFade]);
 const updateViewportInset=useCallback((top:number)=>{if(!focusedRef.current)return;viewportInset.current=top;metrics.current.inset=top;updateOverflow();if(!initializedInset.current&&top>0){initializedInset.current=true;if(nearBottom.current)scrollLatest()}else if(followLatest.current)scrollLatest()},[scrollLatest,updateOverflow]);
 const finishLatestLayout=useCallback(()=>{if(focusedRef.current&&followLatest.current){followLatest.current=false;scrollLatest()}},[scrollLatest]);
 const chatScroll=useCallback((props:ScrollViewProps)=><GroupChatScrollView {...props} active={focused} bottomInset={composerInset} onViewportInset={updateViewportInset}/>,[focused,composerInset,updateViewportInset]);
 useLayoutEffect(()=>{read.current=0;nearBottom.current=true;previousLatest.current=0;followLatest.current=false;initializedInset.current=false;setNewMessages(false);setComposerHeight(44);setJump(undefined)},[scope]);
 useLayoutEffect(()=>{
  const latest=messages[0];if(!latest||latest.seq<=previousLatest.current)return;
  previousLatest.current=latest.seq;
  // Preserve the visible history anchor for incoming messages. New inserts at
  // the end, and our own sends, follow once now and again after native layout.
  if(nearBottom.current||latest.kind!=='outing'&&latest.senderId===model.user?.id&&(!latest.referenceMessageId||latest.referenceMessageId===latest.id)){followLatest.current=true;scrollLatest()}
 },[scope,messages[0]?.seq,model.user?.id,scrollLatest]);
 // A share can finish while its picker still covers this route. Keep that
 // correction pending until the actual list is visible; returning to history
 // without a new own message does not request any scroll.
 useLayoutEffect(()=>{if(focused&&followLatest.current)scrollLatest()},[focused,scrollLatest]);
 const sendMessage=async()=>{
  const sentScope=currentScope.current;
  if(sendingRef.current===sentScope||!model.drafts[id]?.trim())return;
  sendingRef.current=sentScope;setSendingScope(sentScope);
  try{
   const result=await model.store.send(id);
   if(result&&currentScope.current===sentScope){followLatest.current=true;scrollLatest();setNewMessages(false)}
  }finally{if(sendingRef.current===sentScope){sendingRef.current=null;setSendingScope(null)}}
 };
 const pinned=pinnedOutingPresentation(group?.outings??[],language,copy,model.store.now(),group,model.user?.id),relevant=pinned?.plan;
 useEffect(()=>{if(!group||!focused||group.status!=='accepted')return;const received=messages[0]?.seq??0;if(messages[0]?.senderId===model.user?.id){setNewMessages(false);return}if(nearBottom.current&&received>read.current){read.current=received;void model.store.read(id,received)}else if(received>read.current)setNewMessages(true)},[group?.lastSeq,messages[0]?.seq,focused,id,model.store]);
 const activeNavigation=useRef(focused);activeNavigation.current=focused;
 useEffect(()=>{activeNavigation.current=focused;return()=>{activeNavigation.current=false}},[focused]);
 const openOuting=(planId:string,action?:'move'|'reopen')=>{if(!activeNavigation.current)return;navigation.navigate('GroupOuting',{groupId:id,planId,...(action?{action}:{})})};
 const openPin=()=>{
  if(!group||!relevant)return;
  const anchor=projection?.anchors.get(relevant.id);
  if(!anchor||anchor.kind!=='ballot'){openOuting(relevant.id);return}
  followLatest.current=false;nearBottom.current=false;
  setJump(relevant.id);
 };
 useLayoutEffect(()=>{
  if(!jump||!focused)return;
  const fallback=()=>{setJump(undefined);if(group?.status==='accepted'&&currentScope.current===scope)openOuting(jump)};
  const anchor=projection?.anchors.get(jump);
  const index=rows.findIndex(row=>row.id===anchor?.id);
  if(index<0||anchor?.kind!=='ballot'){fallback();return}
  let cancelled=false,attempt=0,frameId=0;
  const align=()=>{
   if(cancelled)return;
   if(++attempt>12){fallback();return}
   const node=ballots.current.get(jump);
   if(!node||!pane.current){
    list.current?.scrollToIndex({index,animated:false,viewPosition:.5});
    frameId=requestAnimationFrame(align);return;
   }
   pane.current.measureInWindow((_x,y,_w,h)=>node.measureInWindow((_left,top,_width,height)=>{
    if(cancelled||!focusedRef.current)return;
    const target=y+headerHeight+12;
    const bottom=y+h-(Platform.OS==='web'?webDockHeight:viewportInset.current);
    const delta=target-top;
    if((top<target||top+height>bottom)&&Math.abs(delta)>1&&attempt<6){
     list.current?.scrollToOffset({offset:scrollOffset.current+delta,animated:false});
     frameId=requestAnimationFrame(align);
    }else setJump(undefined);
   }));
  };
  frameId=requestAnimationFrame(align);
  return ()=>{cancelled=true;cancelAnimationFrame(frameId)};
 },[jump,focused,headerHeight,webDockHeight,rows,projection]);
 const openTickets=(plan:OutingPlan)=>{const own=plan.members.find(member=>member.userId===model.user?.id);if(plan.myPendingPayment||plan.myCheckoutReservation||['valid','used','offered','processing'].includes(own?.ticketState??''))openOuting(plan.id);else setTicketPlanId(plan.id)};
 const back=()=>navigation.canGoBack()?navigation.goBack():navigation.navigate('Tabs',{screen:'Friends'});
 if(!model.ready||!group&&model.loading)return <View style={[s.root,{paddingTop:page.top}]}><Loading/></View>;
 if(!group||model.revoked.includes(id))return <View style={[s.root,{paddingTop:page.top}]}><View style={[s.header,{paddingHorizontal:page.gutter}]}><GroupBack onPress={back}/><Text style={s.title}>{copy('groups.title')}</Text></View><Feedback title={copy(model.error??'groups.accessLost')} retry={()=>void model.store.load(id)}/></View>;
 const actions=(menu:'more'|'add')=>groupChatMenu(group,menu,model.busy).map(item=>{
   const [icon,nativeImage,onPress]=({
    members:[UsersRound,'person.2',()=>navigation.navigate('GroupInfo',{groupId:id})],
    outings:[CalendarDays,'calendar',()=>navigation.navigate('GroupOutings',{groupId:id})],
    mute:[BellOff,'bell.slash',()=>void model.store.action(id,{action:'mute',muted:!group.muted})],
    event:[Images,'photo',()=>navigation.navigate('GroupEventPicker',{groupId:id})],
    night:[CalendarDays,'calendar.badge.plus',()=>navigation.navigate('GroupNewOuting',{groupId:id})]
   } as const)[item.id];
   return {...item,label:copy(item.key),icon,onPress,nativeImage:Platform.OS==='ios'?nativeImage:undefined};
  });
 const lonely=counts(group).accepted===1&&counts(group).pending>0;
 const canShareDraft=counts(group).accepted>1;
 const header=<View pointerEvents="box-none" style={[s.header,{paddingHorizontal:page.gutter}]}><GroupBack onPress={back}/><OutingPressable accessibilityLabel={copy('groups.info')} style={[s.row,{flex:1,minWidth:0,gap:8}]} onPress={()=>navigation.navigate('GroupInfo',{groupId:id})}><GroupAvatar group={group} size={40}/><View style={{flex:1,minWidth:0,gap:2}}><Text accessibilityRole="header" numberOfLines={1} style={s.heading}>{conversationTitle(group,model.user?.id)}</Text><Text numberOfLines={1} style={s.caption}>{copy('groups.members',{count:groupMembershipCounts(group).accepted})}{groupMembershipCounts(group).pending>0?' · '+copy('groups.invitedCount',{count:groupMembershipCounts(group).pending}):''}</Text></View></OutingPressable><GroupMenu testID="group-menu" label={copy('groups.settings')} disabled={group.status!=='accepted'} items={actions('more')}/></View>;
 if(group.status==='pending')return <View style={[s.root,{paddingTop:page.top}]}>{header}
  <ScrollView contentContainerStyle={[s.page,{paddingHorizontal:page.gutter}]}><View style={[s.invitePanel,{alignItems:'flex-start'}]}><GroupAvatar group={group} size={64}/><Text style={s.title}>{copy('groups.invited')}</Text><Text style={s.body}>{group.members.map(member=>member.username).join(' · ')}</Text><Text style={s.muted}>{copy('groups.privacy')}</Text>
    <View style={s.inviteActions}><ActionButton style={s.inviteButton} title={copy('groups.accept')} testID="group-accept" disabled={model.busy} onPress={()=>void model.store.action(id,{action:'accept'})}/><ActionButton style={s.inviteButton} title={copy('groups.decline')} tone="secondary" disabled={model.busy} onPress={()=>void model.store.action(id,{action:'decline'}).then(ok=>{if(ok)back()})}/></View></View></ScrollView>
 </View>;
 // The native keyboard controller reserves the bottom dock in contentInset.top.
 // On web we measure the same dock and pad the inverted list at its leading end.
 const fadeEnd=chatFadeHeight(barHeight,relevant?pinTop:undefined);
 const latestInset=Platform.OS==='web'?webDockHeight:0;
 const webScrollPadding=Platform.OS==='web'?{scrollPaddingTop:latestInset+8,scrollPaddingBottom:headerHeight+12}:{};
 return <GroupChatKeyboardProvider bottomInset={composerInset}><View testID="friend-group" style={[s.root,{overflow:'hidden'}]}>
   <ChatBackdrop ref={pane} collapsable={false} style={s.chatPane} onLayout={e=>{const w=e.nativeEvent.layout.width;if(w>0)setPaneWidth(w)}}>
   <FlatList ref={list} testID="group-messages" style={{flex:1,minHeight:0,...webScrollPadding}} data={rows} onScrollToIndexFailed={info=>list.current?.scrollToOffset({offset:info.averageItemLength*info.index,animated:false})} inverted renderScrollComponent={chatScroll} keyExtractor={m=>m.id} initialNumToRender={16} maxToRenderPerBatch={10} windowSize={7} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" maintainVisibleContentPosition={{minIndexForVisible:0}} contentOffset={Platform.OS==='web'?undefined:{x:0,y:-(54+composerInset)}} contentContainerStyle={{paddingTop:latestInset+8,paddingBottom:headerHeight+12}}
    alwaysBounceVertical={false} bounces={overflow} overScrollMode={overflow?'auto':'never'}
    onLayout={e=>{if(!focusedRef.current||e.nativeEvent.layout.height<=0)return;metrics.current.viewport=e.nativeEvent.layout.height;updateOverflow();if(followLatest.current)scrollLatest()}}
    onContentSizeChange={(_width,content)=>{if(!focusedRef.current||_width<=0||content<=0)return;metrics.current.content=content;updateOverflow();finishLatestLayout()}} onScrollBeginDrag={()=>{if(focusedRef.current)followLatest.current=false}}
    onScroll={e=>{if(!focusedRef.current)return;scrollOffset.current=e.nativeEvent.contentOffset.y;updateFade();nearBottom.current=distanceFromLatest(scrollOffset.current,Platform.OS==='web'?0:viewportInset.current)<70;if(nearBottom.current){setNewMessages(false);const received=messages[0]?.seq??0;if(received>read.current){read.current=received;void model.store.read(id,received)}}}} scrollEventThrottle={16}
    ListEmptyComponent={model.messages[id]&&!messageError?<View testID="group-chat-empty" style={{paddingHorizontal:20,paddingVertical:12,transform:[{scaleY:-1}]}}><View style={{alignItems:'center',gap:12,paddingVertical:20}}>
   <GroupAvatar group={group} size={60}/>
   <Text style={s.title}>{copy('groups.whereNext')}</Text>
   {lonely&&<Text style={[s.muted,{textAlign:'center'}]}>{copy('groups.pendingNote')}</Text>}
   <ActionButton title={copy('groups.share')} onPress={()=>navigation.navigate('GroupEventPicker',{groupId:id})}/>
   <ActionButton title={copy('groups.chooseDayOnly')} tone="ghost" onPress={()=>navigation.navigate('GroupNewOuting',{groupId:id})}/>
  </View></View>:undefined}
    ListFooterComponent={model.more[id]?<ActionButton title={copy('groups.older')} tone="ghost" onPress={()=>void model.store.loadMessages(id,true)}/>:undefined}
    renderItem={({item:row,index:rowIndex})=>{
     const older=rows[rowIndex+1],day=groupConversationDay(row);
     const content=(()=>{
      if(row.kind==='updates')return <GroupHistoryUpdates messages={row.messages} previousBySeq={previousBySeq} onOpen={()=>openOuting(row.outingId)}/>;
      const item=row.message,index=messagePositions.get(item.id)??0;
      const anchor=projection?.anchors.get(item.outingId??'');
      return <Message message={item} anchor={anchor}
       onBallot={node=>{if(node)ballots.current.set(item.outingId!,node);else ballots.current.delete(item.outingId!)}}
       onPropose={()=>navigation.navigate('GroupEventPicker',{groupId:id,planId:item.outingId})} cardWidth={cardWidth} mine={item.senderId===model.user?.id} showAuthor={messages[index+1]?.senderId!==item.senderId}
       onEvent={event=>navigation.navigate('Event',{id:event})} onOuting={openOuting} onTickets={openTickets}
       onPastTickets={orderId=>openAccountPage(navigation,orderId?'Orders':'Tickets',false,orderId)} wasChosen={chosenHistory.has(item.outingId+':'+item.event?.id)}
       group={group} actor={model.user?.id} busy={model.busy} store={model.store}/>;
     })();
     return older&&day&&groupConversationDay(older)!==day
      ? <><Text style={[s.caption,{textAlign:'center',paddingVertical:8}]}>{groupNightDate(day,language)}</Text>{content}</>
      : content;
    }}/>
   </ChatBackdrop>
   <View pointerEvents="box-none" testID="group-chat-header" style={s.chatHeader} onLayout={e=>setHeaderHeight(e.nativeEvent.layout.height)}>
    <ChatEdge target={pane} height={fadeEnd} opacity={topFade}/>
    <View pointerEvents="box-none" testID="group-chat-bar" style={{width:'100%',paddingTop:page.top}} onLayout={e=>setBarHeight(e.nativeEvent.layout.height)}>{header}</View>
    {relevant&&<View style={{width:'100%',maxWidth:760,paddingHorizontal:16,flexDirection:'row',alignItems:'center',gap:8}} pointerEvents="box-none" onLayout={e=>setPinTop(e.nativeEvent.layout.y)}>
     <View style={{flex:1}}><OutingSummary key={scope+relevant.id+':'+relevant.decisionRound} plan={relevant} compact presentation={pinned} testID="group-summary" onPress={openPin}/></View>
     {pinned&&pinned.eligibleCount>1&&<Pressable accessibilityRole="button" accessibilityLabel={copy('groups.pinMore',{count:pinned.eligibleCount-1})}
      testID="group-pin-more" onPress={()=>navigation.navigate('GroupOutings',{groupId:id})}
      style={{minWidth:44,minHeight:44,backgroundColor:'#232329ed',alignItems:'center',justifyContent:'center',borderRadius:22}}>
      <Text style={{color:'#ff6a92',fontWeight:'600'}}>+{pinned.eligibleCount-1}</Text>
     </Pressable>}
    </View>}
   {model.readError&&!messageError&&(!model.messages[id]||model.readError!=='groups.groupLoadFailed')&&<View style={{paddingHorizontal:20}}><Feedback compact title={copy(model.readError)} retry={()=>void model.store.load(id)}/></View>}
   {messageError&&<View testID="group-messages-error" style={{paddingHorizontal:20}}><Feedback compact title={copy(messageError.key)} retry={()=>void model.store.loadMessages(id,messageError.older)}/></View>}
   </View>
   <GroupComposerDock active={focused} bottomInset={composerInset} onDockHeight={setWebDockHeight}>
   {newMessages&&<View pointerEvents="box-none" style={{position:'absolute',bottom:'100%',left:0,right:0,alignItems:'center',paddingBottom:8}}><ActionButton testID="group-new-messages" title={copy('groups.newMessages')} size="compact" tone="secondary" onPress={()=>{scrollLatest(true);setNewMessages(false)}}/></View>}
   {(model.actionError||model.sendError)&&<View style={s.chatNotice}><Text accessibilityRole="alert" style={[s.muted,{color:colors.danger}]}>{copy(model.sendError??model.actionError!)}</Text></View>}
   {model.eventDrafts[id]?<ActionButton tone="secondary" disabled={!canShareDraft||sending} title={copy(!canShareDraft?'groups.draftNote':'groups.draftReady')} onPress={()=>void model.store.send(id,model.eventDrafts[id])}/>:null}
   <View pointerEvents="box-none" testID="group-composer-row" style={[s.composer,{paddingBottom:composerInset}]}><ChatEdge target={pane} top={inputTop} opacity={bottomFade}/><GroupMenu testID="group-add" label={copy('groups.plus')} icon={Plus} items={actions('add')}/><GlassInputSurface onLayout={e=>setInputTop(Math.max(0,e.nativeEvent.layout.y))} testID="group-composer-surface" style={{flex:1,minWidth:0,minHeight:44,maxHeight:maxComposerHeight,borderRadius:22,backgroundColor:colors.raised,...webGlass}}>
    <GroupComposerInput variant="bare" focusOwner="container" multiline scrollEnabled={composerHeight>=maxComposerHeight} testID="group-composer" accessibilityLabel={copy('groups.message')} placeholder={copy('groups.message')} value={model.drafts[id]??''} onChangeText={text=>model.store.draft(id,text)} onContentSizeChange={e=>setComposerHeight(Math.max(44,Math.min(maxComposerHeight,e.nativeEvent.contentSize.height)))} style={{minHeight:44,height:composerHeight,maxHeight:maxComposerHeight,paddingLeft:14,paddingRight:48,paddingVertical:11,fontSize:16,lineHeight:22,color:colors.text,backgroundColor:'transparent'}} maxLength={2000}/>
    {!!model.drafts[id]?.trim()&&<AccentPressable testID="group-send" nativePressEffect={false} fallback={Pressable} accessibilityRole="button" accessibilityLabel={copy('groups.send')} accessibilityState={{disabled:sending||model.busy,busy:sending}} disabled={sending||model.busy} hitSlop={6} onPress={()=>void sendMessage()} style={({pressed})=>({position:'absolute',right:6,bottom:6,width:32,height:32,borderRadius:16,backgroundColor:colors.accent,alignItems:'center',justifyContent:'center',opacity:pressed?.76:1})}>{sending?<ActivityIndicator testID="group-send-loader" size="small" color={colors.onAction}/>:<ArrowUp testID="group-send-arrow" size={19} color={colors.onAction}/>}</AccentPressable>}
   </GlassInputSurface></View></GroupComposerDock>

  {ticketPlan&&model.user&&<PlanTicketRecipients plan={ticketPlan} actor={model.user.id} draftRef={recipientDraft} pendingInvitations={group.members.filter(member=>member.status==='pending').length} onClose={()=>setTicketPlanId(undefined)} onReviewSelection={()=>void model.store.loadPlan(id,ticketPlan.id)} onRecoverCheckout={orderId=>reservation.resume(orderId)}/>}
 </View></GroupChatKeyboardProvider>
}

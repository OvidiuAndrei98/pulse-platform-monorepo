import React,{useEffect,useRef,useState} from 'react';
import {LinearGradient} from 'expo-linear-gradient';
import {useWindowDimensions,StyleSheet,ScrollView,Switch,View,Platform,type TextInputInstance} from 'react-native';
import {useIsFocused,useNavigation} from '@react-navigation/native';
import {Bell,CalendarDays,Check,ArrowUpRight,Images,ShieldCheck,LogOut,Trash2,UserRoundCog} from 'lucide-react-native';
import {groupNameInput} from '@packages/app-core/social/groupCollections';
import {GROUP_MEMBER_LIMIT,groupMembershipCounts,type FriendGroup} from '@packages/app-core/social/groups';
import {conversationTitle,groupLeaveRestriction,infoTiles} from '@packages/app-core/social/groupPresentation';
import {GroupAccess,GroupPage,GroupSettingRow,g} from './GroupPage';
import {GroupActionSheet} from './GroupActionSheet';
import {GroupMenu} from './GroupMenu';
import {GroupSearchField} from './GroupGlassControls';
import {useGroups} from './useGroups';
import {usePreferences} from '../usePreferences';
import {MemberAvatar,OutingPressable} from '../outings/OutingPrimitives';
import {ActionButton} from '../ui/ActionButton';
import {FormInput} from '../ui/FormInput';
import {Text} from '../ui/Text';
import {EventImage,Feedback,Loading} from '../ui/common';
import {colors} from '../ui/theme';

type Panel={kind:'rename'|'invite'|'leave'|'remove'|'transfer';userId?:string;status?:FriendGroup['members'][number]['status']};
export function GroupInfoScreen({groupId}:{groupId:string}){
 const model=useGroups(groupId),{copy,language}=usePreferences(),navigation=useNavigation<any>(),focused=useIsFocused();
 const group=model.groups.find(group=>group.id===groupId),owner=group?.ownerId===model.user?.id;
 const [panel,setPanel]=useState<Panel|null>(null),[closing,setClosing]=useState(false),[muteError,setMuteError]=useState<string|null>(null);
 const [privacy,setPrivacy]=useState(false),[fullName,setFullName]=useState(false);
 const [muteDraft,setMuteDraft]=useState<{scope:string;muted:boolean}|null>(null);
 const muteScope=groupId+':'+(model.user?.id??'')+':'+(group?.membershipId??group?.joinedAt??'');
 const muted=muteDraft?.scope===muteScope?muteDraft.muted:!!group?.muted;
 const toggleNotifications=async(enabled:boolean)=>{
  if(model.busy||muteDraft?.scope===muteScope)return;
  setMuteError(null);setMuteDraft({scope:muteScope,muted:!enabled});
  try{
   const ok=await model.store.action(groupId,{action:'mute',muted:!enabled});
   if(!ok&&alive.current)setMuteError(model.store.getSnapshot().error??'groups.failed');
  }finally{if(alive.current)setMuteDraft(null)}
 };
 const alive=useRef(true),dialogGeneration=useRef(0),isClosing=useRef(false),isFocused=useRef(focused);isFocused.current=focused;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;dialogGeneration.current++}},[groupId,model.user?.id]);
 const open=(value:Panel)=>{dialogGeneration.current++;isClosing.current=false;setClosing(false);setPanel(value)};
 const close=()=>{isClosing.current=true;setClosing(true)};
 const dismissed=()=>{dialogGeneration.current++;isClosing.current=false;setPanel(null);setClosing(false)};
 // Successful leave revokes the private group and unmounts its action sheet.
 // The page, not that child, owns the acknowledgement and final navigation.
 const leaveRestriction=group?groupLeaveRestriction(group,model.user?.id):null;
 const leave=async()=>{
  if(leaveRestriction)return false;
  const generation=dialogGeneration.current;
  const ok=await model.store.action(groupId,{action:'leave'});
  if(ok&&alive.current&&isFocused.current&&!isClosing.current&&generation===dialogGeneration.current)navigation.navigate('Groups');
  return ok;
 };
 const counts=group?groupMembershipCounts(group):{accepted:0,pending:0};
 const {width,fontScale}=useWindowDimensions(),small=width<355;
 const stacked=fontScale>1.45;
 const tiles=group&&infoTiles(group,language,copy);
 const actor=model.user?.id,admin=owner&&model.ready&&group?.status==='accepted'&&!model.revoked.includes(groupId);
 const accepted=(group?.members??[]).filter(m=>m.status==='accepted'),invited=(group?.members??[]).filter(m=>m.status==='pending');
 const ordered=[...accepted].sort((a,b)=>Number(b.userId===actor)-Number(a.userId===actor));
 const faces=ordered.slice(0,2);
 const [menuVersion,setMenuVersion]=useState(0);
 useEffect(()=>{setPanel(null);setPrivacy(false);setFullName(false);setMuteError(null)},[muteScope]);
 const name=group?conversationTitle(group,actor,true):'';
 const edit=admin?<OutingPressable static testID="group-info-rename" accessibilityLabel={copy('groups.renameTitle')} onPress={()=>open({kind:'rename'})} style={styles.action}><Text style={styles.actionText}>{copy('groups.infoEdit')}</Text></OutingPressable>:undefined;
 const row=(member:FriendGroup['members'][number])=>{
  const pending=member.status==='pending',mine=member.userId===actor;
  return <View key={member.userId} testID={'group-info-member-'+member.userId} style={[g.row,styles.person]}>
   <MemberAvatar name={member.username} uri={member.avatarUrl} userId={member.userId} size={40}/>
   <View style={{flex:1,minWidth:0,gap:2}}>
    <Text style={styles.personName}>{mine?copy('groups.infoMe'):member.username}</Text>
    {pending&&<Text style={g.caption}>{copy('groups.pending')}</Text>}
   </View>
   {!pending&&member.userId===group?.ownerId&&<Text style={g.caption}>{copy('groups.infoAdmin')}</Text>}
   {admin&&!mine&&<GroupMenu key={menuVersion+member.status} testID={'group-member-menu-'+member.userId} label={copy('groups.infoMemberActions',{name:member.username})} items={[
    ...(!pending?[{id:'transfer',label:copy('groups.transfer'),icon:UserRoundCog,testID:'group-transfer-'+member.userId,onPress:()=>open({kind:'transfer',userId:member.userId,status:member.status})}]:[]),
    {id:'remove',label:copy(pending?'groups.cancelInvitation':'groups.removeMember',{name:member.username}),icon:Trash2,destructive:true,testID:'group-remove-'+member.userId,onPress:()=>open({kind:'remove',userId:member.userId,status:member.status})}
   ]}/>}
  </View>;
 };
 return <GroupPage groupId={groupId} title={copy('groups.groupDetails')} testID="group-info" action={edit} compactTitle>
  <GroupAccess model={model} groupId={groupId}><ScrollView showsVerticalScrollIndicator={false} onScrollBeginDrag={()=>setMenuVersion(version=>version+1)} keyboardShouldPersistTaps="handled" contentContainerStyle={[g.content,styles.content]}>
   {group&&<>
    <View style={styles.identity}>
     <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{flexDirection:'row'}}>
      {faces.map((m,i)=><View key={m.userId} style={[styles.face,{marginLeft:i?-11:0,zIndex:3-i}]}><MemberAvatar name={m.username} userId={m.userId} uri={m.avatarUrl} size={52}/></View>)}
     </View>
     <View style={{flex:1,minWidth:0,gap:3}}>
      <Text testID="group-info-name" numberOfLines={fullName?undefined:2} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{expanded:fullName}} onPress={()=>setFullName(value=>!value)} style={styles.name}>{name}</Text>
      <Text style={g.caption}>{copy('groups.members',{count:counts.accepted})}{counts.pending?' · '+copy('groups.invitedCount',{count:counts.pending}):''}</Text>
     </View>
    </View>
    {tiles&&<View style={[styles.tiles,{flexDirection:stacked?'column':'row'}]}>
     {(['outings','shared'] as const).map(kind=>{
      const left=kind==='outings',title=copy(left?'groups.outings':'groups.sentEvents'),description=left?tiles.plans:tiles.events;
      const calendar=left?tiles.calendar:undefined;
      return <OutingPressable static key={kind} testID={'group-info-'+kind} accessibilityLabel={[title,calendar&&calendar.weekday+' '+calendar.day,description].filter(Boolean).join(', ')} onPress={()=>navigation.navigate(left?'GroupOutings':'GroupSharedEvents',{groupId})}
       style={[styles.tile,{flex:stacked?undefined:1,padding:small?12:16}]}>
       <LinearGradient style={StyleSheet.absoluteFill} start={{x:0,y:0}} end={{x:1,y:1}} colors={left?['#ff426a','#d5003d','#b30032']:['#45454c','#25252d','#1b1b20']}/>
       <View style={styles.tileTop}>
        {left?calendar?<View style={styles.calendar}><Text style={styles.weekday}>{calendar.weekday}</Text><Text style={styles.day}>{calendar.day}</Text></View>:<CalendarDays size={36} color="white"/>:
         tiles.posters.length?<View style={{flexDirection:'row'}}>{tiles.posters.map((uri,i)=><EventImage key={i+':'+uri} uri={uri} style={[styles.poster,{marginLeft:i?-21:0,transform:[{rotate:i?'7deg':'-9deg'}]}]}/>)}</View>:<Images size={36} color="white"/>}
        <ArrowUpRight size={21} color="white"/>
       </View>
       <Text style={[styles.tileTitle,small&&{fontSize:17.5,lineHeight:19}]}>{title.replace(' ','\n')}</Text>
       {!!description&&<Text style={[styles.description,!left&&{color:'#c9c9d3'}]}>{description}</Text>}
      </OutingPressable>
     })}
    </View>}
    <View testID="group-accepted-members">
     <View style={[g.row,styles.sectionHead]}>
      <Text accessibilityRole="header" style={styles.heading}>{copy('groups.infoMembers')}</Text>
      {admin&&<OutingPressable static testID="group-info-invite" accessibilityLabel={copy('groups.inviteFriends')} disabled={group.members.length>=GROUP_MEMBER_LIMIT} onPress={()=>open({kind:'invite'})} style={styles.action}><Text style={styles.actionText}>{copy('groups.infoInvite')}</Text></OutingPressable>}
     </View>
     <View style={styles.panel}>
      {ordered.map(row)}
      {!!invited.length&&<View testID="group-pending-invitations">{invited.map(row)}</View>}
     </View>
     {admin&&group.members.length>=GROUP_MEMBER_LIMIT&&<Text style={g.muted}>{copy('groups.inviteLimit',{count:GROUP_MEMBER_LIMIT})}</Text>}
    </View>
    <View style={styles.panel}>
     <GroupSettingRow testID="group-info-notifications" title={copy('groups.notifications')} icon={Bell}><Switch testID="group-info-mute" accessibilityLabel={copy('groups.notifications')} value={!muted} disabled={model.busy||muteDraft?.scope===muteScope} thumbColor="#fff" {...(Platform.OS==='web'?{activeThumbColor:'#fff'}:{})} trackColor={{false:colors.line,true:colors.accent}} onValueChange={enabled=>void toggleNotifications(enabled)}/></GroupSettingRow>
     {muteError&&<Feedback compact title={copy(muteError)} retry={()=>void toggleNotifications(muted)}/>}
     <GroupSettingRow testID="group-info-privacy" title={copy('groups.privacyTitle')} icon={ShieldCheck} expanded={privacy} onPress={()=>setPrivacy(value=>!value)}/>
     {privacy&&<View style={{gap:8,paddingBottom:12}}><Text testID="group-history-visibility" style={g.muted}>{copy('groups.infoHistory')}</Text><Text style={g.muted}>{copy('groups.privacy')}</Text></View>}
    </View>
    <OutingPressable static testID="group-info-leave" accessibilityLabel={copy('groups.leave')} style={styles.leave} onPress={()=>open({kind:'leave'})}>
     <LogOut size={18} color={colors.danger}/><Text style={[g.body,{color:colors.danger}]}>{copy('groups.leave')}</Text>
    </OutingPressable>
   </>}
  </ScrollView></GroupAccess>
  {panel&&group?.status==='accepted'&&!model.revoked.includes(groupId)&&<GroupInfoAction key={muteScope+':'+panel.kind+':'+panel.userId} group={group} model={model} panel={panel} closing={closing} close={close} dismissed={dismissed} onLeave={leave} leaveRestriction={leaveRestriction}/>}
 </GroupPage>;
}
const styles=StyleSheet.create({
 nameField:{minHeight:52,fontSize:17,fontFamily:'Inter_400Regular',lineHeight:24,paddingHorizontal:16,paddingVertical:13,color:'#fff',backgroundColor:'rgba(255,255,255,.07)',borderRadius:16,borderCurve:'continuous'},
 nameFieldFocused:{backgroundColor:'rgba(255,255,255,.105)'},
 content:{paddingHorizontal:18,paddingTop:0,paddingBottom:46,gap:20,maxWidth:596},
 action:{minWidth:44,minHeight:44,justifyContent:'center',alignItems:'flex-end'},
 actionText:{fontSize:14.5,lineHeight:20,fontWeight:'600',color:'#ff3869'},
 identity:{flexDirection:'row',alignItems:'center',gap:12,marginTop:4},
 face:{borderWidth:2,borderRadius:28,borderColor:colors.bg,overflow:'hidden'},
 name:{fontSize:22,fontWeight:'600',letterSpacing:-.65,lineHeight:27,color:colors.text},
 panel:{backgroundColor:colors.raised,borderRadius:24,borderCurve:'continuous',paddingHorizontal:14,paddingVertical:2},
 leave:{alignSelf:'center',minHeight:44,flexDirection:'row',alignItems:'center',gap:8},
 tiles:{gap:11,marginBottom:6},
 tile:{minWidth:0,minHeight:178,borderCurve:'continuous',borderRadius:26,overflow:'hidden',gap:6},
 tileTop:{flexDirection:'row',justifyContent:'space-between',minHeight:59,alignItems:'flex-start'},
 tileTitle:{fontSize:20.5,lineHeight:22,fontWeight:'700',letterSpacing:-.75,color:'white',marginTop:'auto'},
 description:{fontSize:13,lineHeight:16,fontWeight:'500',color:'white'},
 calendar:{backgroundColor:'#fffafb',borderRadius:13,minWidth:50,minHeight:52,alignItems:'center',justifyContent:'center',transform:[{rotate:'-7deg'}],borderBottomWidth:3,borderBottomColor:'#ecbdce'},
 weekday:{fontWeight:'800',color:'#d3003d',fontSize:10,lineHeight:12},
 day:{fontWeight:'800',color:'#141319',fontSize:25,lineHeight:26,letterSpacing:-1},
 poster:{width:44,height:56,borderRadius:10},
 sectionHead:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',marginBottom:3,flexWrap:'wrap'},
 heading:{fontSize:17,lineHeight:23,fontWeight:'600',letterSpacing:-.5,color:colors.text,flexGrow:1,flexShrink:1},
 person:{minHeight:58,paddingVertical:6},
 personName:{fontSize:15.5,lineHeight:21,fontWeight:'600',color:colors.text}
});
type InfoActionProps={group:FriendGroup;model:ReturnType<typeof useGroups>;closing:boolean;close:()=>void;dismissed:()=>void};
export function GroupInviteSheet(props: InfoActionProps){
 return <GroupInfoAction {...props} panel={{kind:'invite'}}/>;
}
function GroupInfoAction({group,model,panel,closing,close,dismissed,onLeave,leaveRestriction}:InfoActionProps & {panel:Panel;onLeave?:()=>Promise<unknown>;leaveRestriction?:ReturnType<typeof groupLeaveRestriction>}){
 const {copy}=usePreferences(),[name,setName]=useState(group.name),[q,setQ]=useState(''),[selected,setSelected]=useState<string[]>([]),[error,setError]=useState<string|null>(null),[saving,setSaving]=useState(false);
 const alive=useRef(true),pending=useRef(false);useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 const input=useRef<TextInputInstance>(null),focusRequested=useRef(false);
 const [focused,setFocused]=useState(false);
 useEffect(()=>{if(panel.kind==='invite')void model.store.loadFriends()},[panel.kind,model.store]);
 const target=group.members.find(member=>member.userId===panel.userId),title=copy(panel.kind==='rename'?'groups.rename':panel.kind==='invite'?'groups.inviteFriends':panel.kind==='leave'?'groups.leave':panel.kind==='transfer'?'groups.transfer':target?.status==='pending'?'groups.cancelInvitation':'groups.remove');
 const available=model.friends.filter(friend=>!group.members.some(member=>member.userId===friend.id)&&friend.username.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()));
 const stale=!!panel.userId&&(!target||target.status!==panel.status||target.userId===group.ownerId);
 const authorized=panel.kind==='leave'||group.ownerId===model.user?.id&&!stale;
 const invalidInvite=panel.kind==='invite'&&(model.friendsLoading||!!model.friendsError||!selected.length||selected.length>GROUP_MEMBER_LIMIT-group.members.length||selected.some(id=>!model.friends.some(f=>f.id===id)||group.members.some(m=>m.userId===id)));
 useEffect(()=>{if(!authorized)close()},[authorized]);
 const current=useRef(!closing);current.current=!closing&&authorized;
 const save=async()=>{
  if(pending.current||disabled)return;pending.current=true;setSaving(true);setError(null);
  const run=(payload:Parameters<typeof model.store.action>[1])=>model.store.action(group.id,payload);
  let ok:unknown;
  try{
   if(panel.kind==='rename')ok=await run({action:'rename',name:name.trim()});
   else if(panel.kind==='invite'){
    ok=true;for(const userId of selected){const result=await run({action:'invite',userId});if(!result){ok=false;break}if(alive.current)setSelected(old=>old.filter(id=>id!==userId))}
   }else ok=panel.kind==='leave'?await onLeave?.():await run({action:panel.kind==='transfer'?'transfer-admin':'remove',userId:panel.userId!});
   if(alive.current&&current.current){if(ok){if(panel.kind!=='leave')close()}else setError(model.store.getSnapshot().error??'groups.failed')}
  }finally{pending.current=false;if(alive.current)setSaving(false)}
 };
 const disabled=closing||!authorized||(panel.kind==='rename'?!name.trim()||name.trim()===group.name:panel.kind==='invite'?!!invalidInvite:panel.kind==='leave'&&!!leaveRestriction);
 const rename=panel.kind==='rename';
 const focusName=()=>{
  if(focusRequested.current||!current.current||!alive.current||!input.current)return;
  focusRequested.current=true;
  input.current.focus();
 };
 return <GroupActionSheet keyboardForm={rename?'rename':panel.kind==='invite'?'invite':undefined}
   onPresented={rename?focusName:undefined} title={title} testID="group-info-action" contentEstimate={rename?52:panel.kind==='invite'?320:80} closing={closing} onRequestClose={close} onDismiss={dismissed} footer={!closing&&authorized?<ActionButton testID={panel.kind==='rename'?'group-rename-save':panel.kind==='invite'?'group-invite-save':'group-info-confirm'} title={panel.kind==='rename'?copy('groups.save'):title} tone={panel.kind==='leave'||panel.kind==='remove'?'danger':'primary'} disabled={disabled||saving} accessibilityState={{busy:saving}} onPress={()=>void save()}/>:undefined}>
  {rename?<FormInput ref={input} testID="group-rename-input" variant="bare" focusOwner="container" inSheet
   style={[styles.nameField,focused&&styles.nameFieldFocused]} value={name}
   onFocus={()=>{focusRequested.current=true;setFocused(true)}} onBlur={()=>setFocused(false)}
   onChangeText={value=>setName(groupNameInput(value))} placeholder={copy('groups.name')}
   accessibilityLabel={copy('groups.name')} returnKeyType="done" editable={!saving}
   submitBehavior="submit" onSubmitEditing={()=>void save()}/>:panel.kind==='invite'?<>
   <Text testID="group-invite-history" style={g.muted}>{copy('groups.infoHistory')}</Text>
   <GroupSearchField value={q} onChangeText={setQ} label={copy('groups.selectFriends')} inSheet/>
   {model.friendsLoading?<Loading/>:model.friendsError?<Feedback compact title={copy(model.friendsError)} retry={()=>void model.store.loadFriends()}/>:!available.length?<Text style={g.muted}>{copy(q.trim()?'groups.inviteNoMatches':model.friends.length?'groups.noFriendsAvailable':'groups.infoNoFriends')}</Text>:available.map(friend=><OutingPressable testID={'group-invite-friend-'+friend.id} key={friend.id} accessibilityRole="checkbox" aria-checked={selected.includes(friend.id)} accessibilityState={{checked:selected.includes(friend.id)}} disabled={saving||!selected.includes(friend.id)&&selected.length>=GROUP_MEMBER_LIMIT-group.members.length} onPress={()=>setSelected(old=>old.includes(friend.id)?old.filter(id=>id!==friend.id):[...old,friend.id])} style={[g.row,{minHeight:56}]}><MemberAvatar name={friend.username} uri={friend.avatarUrl} userId={friend.id}/><Text style={[g.body,{flex:1}]}>{friend.username}</Text><View style={[g.selectionMark,selected.includes(friend.id)&&g.selectionMarkOn]}>{selected.includes(friend.id)&&<Check size={14} color={colors.onAction}/>}</View></OutingPressable>)}
  </>:<Text style={g.body}>{copy(panel.kind==='leave'?leaveRestriction??'groups.leaveConfirm':panel.kind==='transfer'?'groups.transferConfirm':target?.status==='pending'?'groups.confirmCancelInvite':'groups.confirmRemove',{name:target?.username??''})}</Text>}
  {error&&<Text accessibilityRole="alert" style={g.error}>{copy(error)}</Text>}
 </GroupActionSheet>;
}

import React,{useEffect,useRef,useState} from 'react';
import {ScrollView,Switch,View} from 'react-native';
import {useIsFocused,useNavigation} from '@react-navigation/native';
import {Bell,CalendarDays,Check,ChevronRight,Images,Info,LogOut,Pencil,UserPlus,Trash2,UserRoundCog} from 'lucide-react-native';
import {GROUP_MEMBER_LIMIT,groupMembershipCounts,type FriendGroup} from '@packages/app-core/social/groups';
import {GroupAvatar} from './GroupContent';
import {conversationTitle,groupLeaveRestriction,groupSharedEventReferences} from '@packages/app-core/social/groupPresentation';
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
import {Feedback,Loading} from '../ui/common';
import {colors} from '../ui/theme';

type Panel={kind:'rename'|'invite'|'leave'|'remove'|'transfer';userId?:string};
export function GroupInfoScreen({groupId}:{groupId:string}){
 const model=useGroups(groupId),{copy}=usePreferences(),navigation=useNavigation<any>(),focused=useIsFocused();
 const group=model.groups.find(group=>group.id===groupId),owner=group?.ownerId===model.user?.id;
 const [panel,setPanel]=useState<Panel|null>(null),[closing,setClosing]=useState(false),[muteError,setMuteError]=useState<string|null>(null);
 const [privacy,setPrivacy]=useState(false);
 const [muteDraft,setMuteDraft]=useState<{scope:string;muted:boolean}|null>(null);
 const muteScope=groupId+':'+(model.user?.id??'');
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
 const savedEvents=model.collectionStatus[groupId]==='success'?groupSharedEventReferences(model.collection[groupId]??[]).length:undefined;
 const upcoming=group?.outings.filter(plan=>!['completed','cancelled'].includes(plan.lifecycle??'')).length??0;
 return <GroupPage groupId={groupId} title={copy('groups.info')} testID="group-info">
  <GroupAccess model={model} groupId={groupId}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[g.content,{paddingBottom:40}]}>
   {group&&<>
    <View style={[g.row,{alignItems:'flex-start'}]}><GroupAvatar group={group} size={48}/><View style={{gap:4,flex:1,minWidth:0}}><Text testID="group-info-name" numberOfLines={group.name.trim()?undefined:3} accessibilityLabel={conversationTitle(group,model.user?.id,true)} style={g.title}>{conversationTitle(group,model.user?.id,true)}</Text><Text style={g.muted}>{copy('groups.members',{count:counts.accepted})}{counts.pending?' · '+copy('groups.invitedCount',{count:counts.pending}):''}</Text></View>{owner&&<OutingPressable testID="group-info-rename" accessibilityLabel={copy('groups.rename')} onPress={()=>open({kind:'rename'})} style={[g.circle,{width:44,height:44}]}><Pencil size={17} color={colors.muted}/></OutingPressable>}</View>
    <View style={g.shortcutRow}>
     <OutingPressable testID="group-info-outings" onPress={()=>navigation.navigate('GroupOutings',{groupId})} style={g.infoShortcut}>
      <View style={g.shortcutIcons}><CalendarDays size={20} color={colors.accent}/><Text style={[g.caption,{flex:1,textAlign:'right'}]}>{upcoming||''}</Text><ChevronRight size={15} color={colors.muted}/></View>
      <Text style={g.memberName}>{copy('groups.outings')}</Text>
     </OutingPressable>
     <OutingPressable testID="group-info-shared" onPress={()=>navigation.navigate('GroupSharedEvents',{groupId})} style={g.infoShortcut}>
      <View style={g.shortcutIcons}><Images size={20} color={colors.accent}/><Text style={[g.caption,{flex:1,textAlign:'right'}]}>{savedEvents===undefined?'':String(savedEvents)+(model.collectionMore[groupId]?'+':'')}</Text><ChevronRight size={15} color={colors.muted}/></View>
      <Text style={g.memberName}>{copy('groups.sentEvents')}</Text>
     </OutingPressable>
    </View>
    <View style={{gap:6}}><View style={g.row}><Text style={[g.heading,{flex:1}]}>{copy('groups.members',{count:counts.accepted})}</Text>{owner&&<OutingPressable testID="group-info-invite" disabled={group.members.length>=GROUP_MEMBER_LIMIT} onPress={()=>open({kind:'invite'})} style={[g.row,{minHeight:44,gap:6}]}><UserPlus size={18} color={colors.accent}/><Text style={[g.body,{color:colors.accent}]}>{copy('groups.inviteFriends')}</Text></OutingPressable>}</View>
     {(['accepted','pending'] as const).map(status=><React.Fragment key={status}>{status==='pending'&&counts.pending>0&&<Text style={[g.heading,{paddingTop:8}]}>{copy('groups.invitedCount',{count:counts.pending})}</Text>}{group.members.filter(member=>member.status===status).map(member=><View key={member.userId} testID={'group-info-member-'+member.userId} style={[g.row,{minHeight:56}]}><MemberAvatar name={member.username} uri={member.avatarUrl} userId={member.userId} size={40}/><View style={{flex:1,minWidth:0,gap:3}}><Text style={g.body}>{member.username}</Text>{member.status==='accepted'&&<Text style={g.caption}>{copy(member.userId===group.ownerId?'groups.groupOwner':'groups.memberRole')}</Text>}</View>{owner&&member.userId!==model.user?.id&&<GroupMenu testID={'group-member-menu-'+member.userId} label={member.username} items={[...(member.status==='accepted'?[{id:'transfer',label:copy('groups.transfer'),icon:UserRoundCog,testID:'group-transfer-'+member.userId,onPress:()=>open({kind:'transfer',userId:member.userId})}]:[]),{id:'remove',label:copy(member.status==='pending'?'groups.cancelInvitation':'groups.remove'),icon:Trash2,destructive:true,testID:'group-remove-'+member.userId,onPress:()=>open({kind:'remove',userId:member.userId})}]}/>}</View>)}</React.Fragment>)}
    </View>
    <View style={g.section}>
     <GroupSettingRow testID="group-info-notifications" title={copy('groups.notifications')} subtitle={copy(muted?'groups.notificationsMuted':'groups.notificationsOn')} icon={Bell}><Switch accessibilityLabel={copy('groups.notifications')} value={!muted} disabled={model.busy||muteDraft?.scope===muteScope} trackColor={{false:colors.line,true:colors.accent}} onValueChange={enabled=>void toggleNotifications(enabled)}/></GroupSettingRow>
     {muteError&&<Text accessibilityRole="alert" style={g.error}>{copy(muteError)}</Text>}
    </View>
    <View><GroupSettingRow title={copy('groups.privacyTitle')} icon={Info} expanded={privacy} onPress={()=>setPrivacy(value=>!value)}/>{privacy&&<Text style={g.muted}>{copy('groups.privacy')}</Text>}</View>
    <GroupSettingRow testID="group-info-leave" title={copy('groups.leave')} icon={LogOut} danger onPress={()=>open({kind:'leave'})}/>
   </>}
  </ScrollView></GroupAccess>
  {panel&&group?.status==='accepted'&&!model.revoked.includes(groupId)&&<GroupInfoAction key={panel.kind+':'+panel.userId} group={group} model={model} panel={panel} closing={closing} close={close} dismissed={dismissed} onLeave={leave} leaveRestriction={leaveRestriction}/>}
 </GroupPage>;
}
function GroupInfoAction({group,model,panel,closing,close,dismissed,onLeave,leaveRestriction}:{group:FriendGroup;model:ReturnType<typeof useGroups>;panel:Panel;closing:boolean;close:()=>void;dismissed:()=>void;onLeave:()=>Promise<unknown>;leaveRestriction:ReturnType<typeof groupLeaveRestriction>}){
 const {copy}=usePreferences(),[name,setName]=useState(group.name),[q,setQ]=useState(''),[selected,setSelected]=useState<string[]>([]),[error,setError]=useState<string|null>(null),[saving,setSaving]=useState(false);
 const alive=useRef(true),pending=useRef(false);useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{if(panel.kind==='invite')void model.store.loadFriends()},[panel.kind,model.store]);
 const target=group.members.find(member=>member.userId===panel.userId),title=copy(panel.kind==='rename'?'groups.rename':panel.kind==='invite'?'groups.inviteFriends':panel.kind==='leave'?'groups.leave':panel.kind==='transfer'?'groups.transfer':target?.status==='pending'?'groups.cancelInvitation':'groups.remove');
 const available=model.friends.filter(friend=>!group.members.some(member=>member.userId===friend.id)&&friend.username.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()));
 const authorized=panel.kind==='leave'||group.ownerId===model.user?.id;
 useEffect(()=>{if(!authorized)close()},[authorized]);
 const current=useRef(!closing);current.current=!closing&&authorized;
 const save=async()=>{
  if(pending.current||closing||!authorized)return;pending.current=true;setSaving(true);setError(null);
  const run=(payload:Parameters<typeof model.store.action>[1])=>model.store.action(group.id,payload);
  let ok:unknown;
  try{
   if(panel.kind==='rename')ok=await run({action:'rename',name:name.trim()});
   else if(panel.kind==='invite'){
    ok=true;for(const userId of selected){const result=await run({action:'invite',userId});if(!result){ok=false;break}if(alive.current)setSelected(old=>old.filter(id=>id!==userId))}
   }else ok=panel.kind==='leave'?await onLeave():await run({action:panel.kind==='transfer'?'transfer-admin':'remove',userId:panel.userId!});
   if(alive.current&&current.current){if(ok){if(panel.kind!=='leave')close()}else setError(model.store.getSnapshot().error??'groups.failed')}
  }finally{pending.current=false;if(alive.current)setSaving(false)}
 };
 const disabled=closing||!authorized||(panel.kind==='rename'?!name.trim()||name.trim()===group.name:panel.kind==='invite'?!selected.length:panel.kind==='leave'&&!!leaveRestriction);
 return <GroupActionSheet title={title} testID="group-info-action" contentEstimate={panel.kind==='invite'?320:80} closing={closing} onRequestClose={close} onDismiss={dismissed} footer={!closing&&authorized?<ActionButton testID={panel.kind==='rename'?'group-rename-save':panel.kind==='invite'?'group-invite-save':'group-info-confirm'} title={title} tone={panel.kind==='leave'||panel.kind==='remove'?'danger':'primary'} disabled={disabled||saving} accessibilityState={{busy:saving}} onPress={()=>void save()}/>:undefined}>
  {panel.kind==='rename'?<FormInput testID="group-rename-input" inSheet value={name} onChangeText={setName} accessibilityLabel={copy('groups.name')} maxLength={80} returnKeyType="done" onSubmitEditing={()=>{if(!disabled)void save()}}/>:panel.kind==='invite'?<>
   <GroupSearchField value={q} onChangeText={setQ} label={copy('groups.selectFriends')} inSheet/>
   {model.friendsLoading?<Loading/>:model.friendsError?<Feedback compact title={copy(model.friendsError)} retry={()=>void model.store.loadFriends()}/>:!available.length?<Text style={g.muted}>{copy('groups.noFriendsAvailable')}</Text>:available.map(friend=><OutingPressable testID={'group-invite-friend-'+friend.id} key={friend.id} accessibilityRole="checkbox" aria-checked={selected.includes(friend.id)} accessibilityState={{checked:selected.includes(friend.id)}} disabled={saving||!selected.includes(friend.id)&&selected.length>=GROUP_MEMBER_LIMIT-group.members.length} onPress={()=>setSelected(old=>old.includes(friend.id)?old.filter(id=>id!==friend.id):[...old,friend.id])} style={[g.row,{minHeight:56}]}><MemberAvatar name={friend.username} uri={friend.avatarUrl} userId={friend.id}/><Text style={[g.body,{flex:1}]}>{friend.username}</Text><View style={[g.selectionMark,selected.includes(friend.id)&&g.selectionMarkOn]}>{selected.includes(friend.id)&&<Check size={14} color={colors.onAction}/>}</View></OutingPressable>)}
  </>:<Text style={g.body}>{copy(panel.kind==='leave'?leaveRestriction??'groups.leaveConfirm':panel.kind==='transfer'?'groups.transferConfirm':target?.status==='pending'?'groups.confirmCancelInvite':'groups.confirmRemove',{name:target?.username??''})}</Text>}
  {error&&<Text accessibilityRole="alert" style={g.error}>{copy(error)}</Text>}
 </GroupActionSheet>;
}

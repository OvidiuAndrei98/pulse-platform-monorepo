import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {groupLeaveRestriction,infoTiles} from '@packages/app-core/social/groupPresentation';
const {hooks,modules,find,deferred,settle}=require('../../pulse-app/scripts/helpers/qaHarness.cjs');

function info(){
 const h=hooks(),reply=deferred(),writes:any[]=[],navigation:any[]=[],group={id:'group',name:'Friends',ownerId:'owner',status:'accepted',members:[{userId:'owner',status:'accepted'},{userId:'me',status:'accepted'}],outings:[]};
 Object.assign(h.react,{Fragment:'Fragment',default:h.react});
 let focused=true;
 const model:any={ready:true,user:{id:'me'},groups:[group],friends:[],revoked:[],collectionStatus:{},collection:{},collectionMore:{},store:{action:async(id:string,body:any)=>{writes.push({id,body});const ok=await reply.promise;if(ok&&body.action==='leave'){model.groups=[];model.revoked=['group']}return ok},getSnapshot:()=>model,loadFriends:async()=>{}}};
 const symbols=(...names:string[])=>Object.fromEntries(names.map(name=>[name,name]));
 const {GroupInfoScreen}=modules({react:h.react,'expo-linear-gradient':symbols('LinearGradient'),'react-native':{Platform:{OS:'ios'},...symbols('ScrollView','Switch','View'),StyleSheet:{create:(value:unknown)=>value},useWindowDimensions:()=>({width:390,fontScale:1})},'@react-navigation/native':{useIsFocused:()=>focused,useNavigation:()=>({navigate:(...args:any[])=>navigation.push(args)})},'lucide-react-native':symbols('ArrowUpRight','Info','Trash2','UserRoundCog','Bell','CalendarDays','Check','Images','LogOut','Pencil','UserPlus'),'@packages/app-core/social/groups':{GROUP_MEMBER_LIMIT:20,groupMembershipCounts:()=>({accepted:2,pending:0})},'./GroupPage':{...symbols('GroupAccess','GroupPage','GroupSettingRow'),g:{}},'./GroupActionSheet':symbols('GroupActionSheet'),'./GroupMenu':symbols('GroupMenu'),'./GroupGlassControls':symbols('GroupSearchField'), './GroupContent':{GroupAvatar:'GroupAvatar',EventPreview:'EventPreview',OutingSummary:'OutingSummary',ConversationRow:'ConversationRow',MessageMeta:'MessageMeta'},'./groupStyles':{groupStyles:{}},'@packages/app-core/social/groupPresentation':{conversationTitle:(group:any)=>group.name,groupLeaveRestriction,infoTiles},'./useGroups':{useGroups:()=>model},'../usePreferences':{usePreferences:()=>({language:'en',copy:(key:string)=>key})},'../outings/OutingPrimitives':symbols('MemberAvatar','OutingPressable'),'../ui/ActionButton':symbols('ActionButton'),'../ui/FormInput':symbols('FormInput'),'../ui/Text':symbols('Text'),'../ui/common':symbols('EventImage','Feedback','Loading'),'../ui/theme':{colors:{}}}).load(path.resolve(__dirname,'../src/groups/GroupInfoScreen.tsx'));
 const draw=()=>h.render(()=>GroupInfoScreen({groupId:'group'}));
 const action=(tree:any)=>find(tree,(n:any)=>n.type?.name==='GroupInfoAction');
 const open=(kind='leave')=>{const tree=draw(),key=kind==='leave'?'group-info-leave':'group-info-rename';find(kind==='leave'?tree:tree.props.action,(n:any)=>n.props?.testID===key).props.onPress();return action(draw())};
 return {h,draw,action,open,model,reply,writes,navigation,setFocused:(value:boolean)=>{focused=value}};
}

test('leave acknowledgement survives private action unmount and navigates once from the owning page',async()=>{
 const t=info(),sheet=t.open(),pending=sheet.props.onLeave();assert.deepEqual(t.navigation,[]);t.reply.resolve(true);await pending;assert.deepEqual(JSON.parse(JSON.stringify(t.writes)),[{id:'group',body:{action:'leave'}}]);assert.equal(t.action(t.draw()),undefined,'Private action is removed immediately after revocation');assert.deepEqual(t.model.groups,[]);assert.deepEqual(t.navigation,[['Groups']]);t.h.unmount();
});

test('cancel or dismissed leave before acknowledgement cannot perform late navigation',async()=>{
 for(const dismiss of [false,true]){const t=info(),sheet=t.open(),pending=sheet.props.onLeave();sheet.props.close();if(dismiss)sheet.props.dismissed();t.draw();t.reply.resolve(true);await pending;assert.deepEqual(t.navigation,[]);assert.deepEqual(t.model.groups,[],'An actual acknowledged leave still purges private state');t.h.unmount()}
});

test('leaving the page or unmounting before leave acknowledgement cannot navigate back into groups',async()=>{
 for(const unmount of [false,true]){const t=info(),sheet=t.open(),pending=sheet.props.onLeave();if(unmount)t.h.unmount();else{t.setFocused(false);t.draw()}t.reply.resolve(true);await pending;assert.deepEqual(t.navigation,[]);t.h.unmount()}
});

test('failed leave acknowledgement preserves membership and does not navigate',async()=>{
 const t=info(),sheet=t.open(),pending=sheet.props.onLeave();t.reply.resolve(false);assert.equal(await pending,false);assert.equal(t.model.groups.length,1);assert.deepEqual(t.navigation,[]);t.h.unmount();
});

test('rename focuses on presentation once and never steals focus back during dismissal or keyboard changes',()=>{
 const t=info();t.model.user.id='owner';
 const sheet=t.open('rename'),child=hooks(),render=()=>child.render(()=>sheet.type(sheet.props));
 const tree=render(),field=find(tree,(n:any)=>n.props?.testID==='group-rename-input');
 assert.equal(field.props.variant,'bare');
 assert.equal(field.props.focusOwner,'container');
 assert.equal(field.props.inSheet,true);
 let calls=0;
 field.props.ref.current={focus:()=>calls++};
 assert.equal(calls,0);
 tree.props.onPresented();
 assert.equal(calls,1);
 field.props.onBlur();
 render().props.onPresented();
 assert.equal(calls,1);
 child.unmount();t.h.unmount();
});

test('owner action footer is removed immediately when closing or authority is lost',async()=>{
 const t=info();t.model.user.id='owner';let sheet=t.open('rename');const child=hooks(),render=()=>child.render(()=>sheet.type(sheet.props));let tree=render();assert.ok(find(tree.props.footer,(n:any)=>n.props?.testID==='group-rename-save'));
 sheet={...sheet,props:{...sheet.props,closing:true}};tree=render();assert.equal(find(tree.props.footer,(n:any)=>n.props?.testID==='group-rename-save'),undefined);
 sheet={...sheet,props:{...sheet.props,closing:false,group:{...sheet.props.group,ownerId:'new-owner'}}};tree=render();assert.equal(find(tree.props.footer,(n:any)=>n.props?.testID==='group-rename-save'),undefined);assert.equal(t.writes.length,0);child.unmount();t.h.unmount();await settle();
});

test('group information shows authorized summaries and keeps both collection routes available',()=>{
 const t=info();
 const group=t.model.groups[0];
 group.activeOutingCount=3;group.sharedEventCount=2;group.nextOutingDate='2099-12-19';
 group.sharedEventPosters=['poster-one','poster-two'];group.members.push({userId:'pending',username:'Invitee',status:'pending'});
 const tree=t.draw();
 const by=(id:string)=>find(tree,(node:any)=>node.props?.testID===id);
 assert.equal(tree.props.action,undefined);
 assert.ok(by('group-pending-invitations'));
 assert.equal(by('group-info-invite'),undefined);
 assert.equal(by('group-member-menu-owner'),undefined);
 assert.equal(by('group-history-visibility'),undefined);
 by('group-info-privacy').props.onPress();
 assert.ok(find(t.draw(),(node:any)=>node.props?.testID==='group-history-visibility'));
 for(const id of ['group-info-outings','group-info-shared']) {
  const tile=by(id);
  assert.equal(tile.props.static,true);
  assert.equal(tile.props.style[0].minHeight,178);
  tile.props.onPress();
 }
 assert.deepEqual(JSON.parse(JSON.stringify(t.navigation)),[['GroupOutings',{groupId:'group'}],['GroupSharedEvents',{groupId:'group'}]]);
 t.h.unmount();
});

test('pending invitation exposes cancellation alone and changing membership cancels stale confirmation',()=>{
 const t=info();t.model.user.id='owner';
 const group=t.model.groups[0];group.members.push({userId:'pending',username:'Invitee',status:'pending'});
 const tree=t.draw(),menu=find(tree,(n:any)=>n.props?.testID==='group-member-menu-pending');
 assert.equal(menu.props.items.length,1);assert.equal(menu.props.items[0].id,'remove');
 menu.props.items[0].onPress();const sheet=t.action(t.draw()),child=hooks();
 group.members.at(-1).status='accepted';
 const result=child.render(()=>sheet.type(sheet.props));assert.equal(result.props.footer,undefined);
 assert.deepEqual(t.writes,[]);
 child.unmount();t.h.unmount();
});

test('history visibility is stated before selecting people to invite',()=>{
 const t=info();t.model.user.id='owner';
 find(t.draw(),(n:any)=>n.props?.testID==='group-info-invite').props.onPress();
 const sheet=t.action(t.draw()),child=hooks(),tree=child.render(()=>sheet.type(sheet.props));
 assert.ok(find(tree,(n:any)=>n.props?.testID==='group-invite-history'));
 assert.equal(find(tree.props.footer,(n:any)=>n.props?.testID==='group-invite-save').props.disabled,true);
 child.unmount();t.h.unmount();
});

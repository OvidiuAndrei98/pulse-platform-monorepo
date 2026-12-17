import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {matchingFriendGroups,groupMembershipCounts} from '@packages/app-core/social/groups';
const {hooks,modules,find,deferred,settle}=require('../../pulse-app/scripts/helpers/qaHarness.cjs');

function nativeFixture(newGroup=false){
 const h=hooks(),reply=deferred(),writes:any[]=[],navigated:any[]=[],group={id:'one',status:'accepted',name:'Friends',members:[],outings:[]};
 const model:any={ready:true,hasLoadedList:true,user:{id:'viewer'},groups:newGroup?[]:[group,{...group,id:'two'}],friends:[{id:'friend',username:'Ana'}],store:{
  loadFriends:()=>Promise.resolve(),send:(...args:any[])=>{writes.push(['send',...args]);return reply.promise},create:(...args:any[])=>{writes.push(['create',...args]);return reply.promise},
 }};
 const symbols=(...names:string[])=>Object.fromEntries(names.map(name=>[name,name]));
 const mocks={'./GroupPin':{GroupPin:'GroupPin'},'./GroupBallot':{GroupBallot:'GroupBallot'},'./ChatEdge':{ChatEdge:'ChatEdge'},react:{...h.react,memo:(fn:any)=>fn,useLayoutEffect:h.react.useEffect},'react-native':{...symbols('View','ScrollView','Pressable','FlatList','ActivityIndicator'),Platform:{OS:'ios'},useWindowDimensions:()=>({width:390,height:844})},
  '@react-navigation/native':{useNavigation:()=>({navigate:(...args:any[])=>navigated.push(args),replace:(...args:any[])=>navigated.push(['replace',...args])}),useIsFocused:()=>true},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:60,bottom:34,left:0,right:0})},'lucide-react-native':symbols('Check','Plus','UsersRound'),
  '@packages/app-core/social/groups':{GROUP_MEMBER_LIMIT:8,matchingFriendGroups,groupMembershipCounts},'./useGroups':{useGroups:()=>model},'../usePreferences':{usePreferences:()=>({copy:(key:string)=>key})},
  '../ui/Text':symbols('Text'),'../ui/ActionButton':symbols('ActionButton'),'../ui/FormInput':symbols('FormInput'),'./GroupComposerInput':symbols('GroupComposerInput'),'../ui/common':symbols('Feedback','Loading'),'../ui/KeyboardForms':symbols('FormScrollView'),
  '../outings/OutingPrimitives':symbols('MemberAvatar','OutingPressable'),'../ui/theme':{colors:{}},'./GroupMenu':symbols('GroupMenu'),'./GroupBack':symbols('GroupBack'),'./GroupEventReference':symbols('GroupEventReference'),
  './GroupContent':symbols('ConversationRow','GroupAvatar','OutingSummary','MessageMeta'),'./GroupHistoryUpdates':symbols('GroupHistoryUpdates'),'./groupStyles':{groupStyles:{}},'../ui/GlassInputSurface':symbols('GlassInputSurface'),
  './GroupGlassControls':{GroupControlSurface:'GroupControlSurface'},'expo-linear-gradient':{LinearGradient:'LinearGradient'},'./GroupChatKeyboard':symbols('GroupChatKeyboardProvider','GroupChatScrollView','GroupComposerDock'),'../ui/AccentPressable':symbols('AccentPressable'),'../outings/PlanTicketRecipients':symbols('PlanTicketRecipients'),'../checkout/useCheckoutReservation':{},
 };
 const {GroupsScreen}=modules(mocks).load(path.resolve(__dirname,'../src/groups/GroupsScreen.tsx'));
 const render=()=>h.render(()=>GroupsScreen({eventId:'event',newGroup}));
 const byID=(root:any,id:string)=>find(root,(node:any)=>node.props?.testID===id);
 const row=(root:any,id:string)=>find(root,(node:any)=>node.type==='ConversationRow'&&node.props.group.id===id);
 return {h,model,reply,writes,navigated,group,render,byID,row};
}

test('native share picker ignores rapid and subsequent taps after one acknowledgement, per group',async()=>{
 const f=nativeFixture();let root=f.render();
 const press=f.row(root,'one').props.onPress;press();press();assert.equal(f.writes.length,1);
 f.reply.resolve(true);await settle();root=f.render();
 assert.equal(f.row(root,'one').props.disabled,true);assert.equal(f.row(root,'one').props.preview,'groups.sent');
 press();await settle();assert.equal(f.writes.length,1);
 f.row(root,'two').props.onPress();await settle();root=f.render();
 assert.equal(f.writes.length,2);assert.equal(f.row(root,'one').props.disabled,true);assert.equal(f.row(root,'two').props.disabled,true);
 f.h.unmount();
});

test('native create from event saves only one group draft and replaces the picker without sending to pending members',async()=>{
 const f=nativeFixture(true);let root=f.render();f.byID(root,'group-friend-friend').props.onPress();root=f.render();
 assert.equal(f.byID(root,'group-create').props.title,'groups.saveDraft');
 const press=f.byID(root,'group-create').props.onPress;press();press();assert.equal(f.writes.length,1);assert.deepEqual(JSON.parse(JSON.stringify(f.writes[0])),['create','',['friend'],'event']);
 f.model.groups=[f.group];f.reply.resolve(f.group);await settle();root=f.render();
 assert.deepEqual(JSON.parse(JSON.stringify(f.navigated)),[['replace','FriendGroup',{id:'one'}]]);
 press();await settle();assert.equal(f.writes.length,1);assert.equal(f.navigated.length,1);
 assert.equal(f.writes.some(write=>write[0]==='send'),false);
 f.h.unmount();
});

test('a failed native event share remains retryable',async()=>{
 const f=nativeFixture();let root=f.render();f.row(root,'one').props.onPress();f.reply.resolve(undefined);await settle();root=f.render();
 assert.equal(f.row(root,'one').props.disabled,false);f.row(root,'one').props.onPress();await settle();assert.equal(f.writes.length,2);
 f.h.unmount();
});

test('Next share picker remembers every acknowledged group and ignores rapid repeats',async()=>{
 const h=hooks(),reply=deferred(),writes:any[]=[];
 const groups=[{id:'one',status:'accepted',name:'One'},{id:'two',status:'accepted',name:'Two'}];
 const model={ready:true,groups,friends:[],user:{properties:{id:'viewer'}},store:{send:(...args:any[])=>{writes.push(args);return reply.promise}}};
 const {default:GroupsPage}=modules({react:h.react,'next/navigation':{useRouter:()=>({push(){}}),useSearchParams:()=>new URLSearchParams({event:'00000000-0000-4000-8000-000000000010'})},'react-i18next':{useTranslation:()=>({t:(key:string)=>key})},
  '@packages/app-core/social/groups':{GROUP_MEMBER_LIMIT:8,matchingFriendGroups,groupMembershipCounts},'@packages/app-core/outings/model':{isOutingId:()=>true},'@/components/ui/ActionButton':{ActionButton:'ActionButton',ActionLink:'ActionLink'},'@/components/ui/Field':{Field:'Field',Input:'Input'},'@/components/ui/StatusNotice':{StatusNotice:'StatusNotice'},'@/features/outings/OutingPrimitives':{MemberAvatar:'MemberAvatar'},'./useGroups':{useGroups:()=>model},'./GroupRows':{GroupRow:'GroupRow'},'./groups.module.css':{default:{}},
 }).load(path.resolve(__dirname,'../../pulse-app/src/features/groups/GroupsPage.tsx'));
 const draw=()=>h.render(()=>GroupsPage());const button=(root:any,id:string)=>find(root,(node:any)=>node.props?.['data-testid']==='group-share-'+id);
 let root=draw();const press=button(root,'one').props.onClick;press();press();assert.equal(writes.length,1);
 reply.resolve(true);await settle();root=draw();assert.equal(button(root,'one').props.disabled,true);
 press();await settle();assert.equal(writes.length,1);
 button(root,'two').props.onClick();await settle();root=draw();assert.equal(writes.length,2);assert.equal(button(root,'one').props.disabled,true);assert.equal(button(root,'two').props.disabled,true);
 h.unmount();
});

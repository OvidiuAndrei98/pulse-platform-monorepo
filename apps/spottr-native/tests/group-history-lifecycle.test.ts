import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {groupChatUpdate,groupEventDate,groupOutingPredecessors} from '../../../packages/app-core/src/social/groupPresentation';
import {translate} from '../../../packages/app-core/src/i18n/translate';
import type {GroupMessage} from '../../../packages/app-core/src/social/groups';
const {hooks,modules,find}=require('../../pulse-app/scripts/helpers/qaHarness.cjs');

const context={decisionRound:1,title:'Friday friends',city:'București',outingDate:'2026-11-20',candidateDates:[] as string[]};
const message=(seq:number,changes:Partial<typeof context>={},extra:Partial<GroupMessage>={}):GroupMessage=>({
 id:'version-'+seq,requestId:'operation-'+seq,seq,senderId:'member-'+seq,username:seq===1?'Ana':'Radu',
 kind:'outing',content:'',outingId:'outing',createdAt:'2026-11-16T12:00:00Z',outingContext:{...context,...changes},...extra,
});
function fixture(language:'en'|'ro'='en'){
 const h=hooks(),copy=(key:string,values?:Record<string,string|number>)=>translate(language,key,values);
 const {GroupHistoryUpdates}=modules({react:{...h.react,default:h.react},'react-native':{View:'View',StyleSheet:{create:(styles:any)=>styles}},
  '@packages/app-core/social/groupPresentation':{groupChatUpdate,groupEventDate},'../ui/Text':{Text:'Text'},
  '../outings/OutingPrimitives':{OutingPressable:'OutingPressable'},'../ui/theme':{colors:{},tokens:{spacing:{}}},'../usePreferences':{usePreferences:()=>({language,copy})},'./groupStyles':{groupStyles:{caption:{fontSize:12,lineHeight:18}}},
 }).load(path.resolve(__dirname,'../src/groups/GroupHistoryUpdates.tsx'));
 const render=(messages:GroupMessage[],allMessages=messages)=>h.render(()=>GroupHistoryUpdates({messages,previousBySeq:groupOutingPredecessors(allMessages)}));
 const texts=(tree:any)=>find(tree,(node:any)=>node.props?.testID?.startsWith('group-system-update-'))?.props.children;
 return{h,render,texts};
}

test('chat uses the original author and proven change, without a history button or secondary sheet',()=>{
 const f=fixture(),previous=message(1),changed=message(2,{outingDate:'2026-11-21',decisionRound:2});
 const tree=f.render([changed],[changed,previous]);
 assert.match(f.texts(tree), /^Radu moved “Friday friends” to /);
 assert.equal(find(tree,(node:any)=>node.type==='GroupActionSheet'||typeof node.props?.onPress==='function'),undefined);
 assert.equal(find(tree,(node:any)=>node.props?.testID==='group-system-update-version-2')?.type,'Text');
 f.h.unmount();
});

test('missing history, unknown sequence gaps and a different outing cannot invent a visible update',()=>{
 const f=fixture(),changed=message(5,{city:'Cluj-Napoca'});
 for(const history of [[],[message(3)],[message(4,{}, {outingId:'another-outing'})],[message(4,{}, {kind:'text'})]]){
  assert.equal(f.render([changed],[changed,...history]),null);
 }
 f.h.unmount();
});

test('an intervening chat message does not hide a date change in the same outing',()=>{
 const f=fixture(),previous=message(1),text=message(2,{}, {kind:'text',outingId:undefined,outingContext:undefined,content:'See you there'});
 const changed=message(3,{outingDate:'2026-11-21',decisionRound:2});
 assert.match(f.texts(f.render([changed],[changed,text,previous])),/^Radu moved “Friday friends” to .*21/);
 assert.equal(f.render([changed],[changed,previous]),null);
 f.h.unmount();
});

test('unchanged snapshots, normalized city spellings do not clutter chat',()=>{
 const f=fixture('ro'),previous=message(1),unchanged=message(2),normalized=message(2,{city:'Bucuresti'});
 assert.equal(f.render([unchanged],[unchanged,previous]),null);
 assert.equal(f.render([normalized],[normalized,previous]),null);
 const unnamed=message(2,{city:'Cluj-Napoca'},{username:''});
 assert.match(f.texts(f.render([unnamed],[unnamed,previous])),/^Un membru al grupului a mutat .*Cluj-Napoca/);
 f.h.unmount();
});

test('several stored changes keep each original actor and do not mutate the raw audit trail',()=>{
 const f=fixture('ro'),previous=message(1),date=message(2,{outingDate:'2026-11-21',decisionRound:2}),
  city=message(3,{outingDate:'2026-11-21',city:'Cluj-Napoca',decisionRound:2},{username:'Radu',senderId:date.senderId}),
  raw=[city,date,previous],saved=JSON.stringify(raw);
 const tree=f.render([city,date],raw);
 assert.match(f.texts(tree),/^Radu a mutat .*Cluj-Napoca/);
 const toggle=find(tree,(node:any)=>node.props?.testID==='group-show-changes');
 assert.equal(toggle?.props.accessibilityState.expanded,false);
 toggle?.props.onPress();
 const expanded=f.render([city,date],raw);
 const details=find(expanded,(node:any)=>node.props?.testID==='group-update-details');
 assert.match(details?.props.children[0].props.children[0].props.children,/^Radu a mutat .*21/);
 assert.match(details?.props.children[1].props.children[0].props.children,/^Radu a mutat .*Cluj-Napoca/);
 assert.equal(JSON.stringify(raw),saved,'Rendering leaves the backend snapshots and provenance untouched');
 f.h.unmount();
});

test('empty update clusters render nothing',()=>{const f=fixture();assert.equal(f.render([]),null);f.h.unmount()});

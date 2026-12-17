import assert from 'node:assert/strict';
import test from 'node:test';
import {groupOutingPredecessors,visibleGroupRows} from '../../../packages/app-core/src/social/groupPresentation';
import {translate} from '../../../packages/app-core/src/i18n/translate';
import type {GroupMessage} from '../../../packages/app-core/src/social/groups';

test('inverted chat keeps human history and hides reversed edits without a blank row',()=>{
 const snapshots:GroupMessage[]=[18,19,18].map((day,i)=>({
  id:'revision-'+i,requestId:'request-'+i,senderId:'actor',seq:i+1,kind:'outing',outingId:'plan',content:'',username:'QA',
  createdAt:'2026-11-15T21:00:0'+i+'Z',outingContext:{title:'Night',city:'Bucuresti',decisionRound:1,candidateDates:[],outingDate:'2026-11-'+day},
 }));
 const message:GroupMessage={...snapshots[0]!,id:'human',seq:4,kind:'text',content:'Hello',outingContext:undefined,outingId:undefined};
 const all=[message,...snapshots.slice().reverse()];
 const rows=visibleGroupRows(all.slice(0,3),[{id:'plan',outingDate:'2026-11-21',options:[]} as any],groupOutingPredecessors(all),'en',(k,v)=>translate('en',k,v));
 assert.deepEqual(rows.map(row=>row.id),['human']);
 assert.equal(all.length,4);
});

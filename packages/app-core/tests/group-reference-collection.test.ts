import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {groupSharedEventReferences} from '../src/social/groupPresentation';
import {groupNameInput,groupOutingRows,sharedCover} from '../src/social/groupCollections';
import type {FriendGroup,GroupMessage} from '../src/social/groups';

const event={id:'party',title:'After Dark'};
const message=(id:string,outingId?:string,referenceMessageId?:string)=>({id,outingId,referenceMessageId,event,eventId:event.id,senderId:'author-'+id,username:'Name '+id,createdAt:'2026-11-16T20:00:00Z',seq:1,kind:'event',content:'Original '+id}) as GroupMessage;

test('the collection prefers the original author and source over a newer explicit alias',()=>{
 const source=message('original','outing','original'),alias=message('alias','outing','original');
 for(const order of [[alias,source],[source,alias]])assert.deepEqual(groupSharedEventReferences(order),[source]);
 assert.equal(alias.senderId,'author-alias','Projection never rewrites the raw alias author');
});
test('separate outings and references retain separate collection entries for the same event',()=>{
 const one=message('one','outing-one','one'),two=message('two','outing-two','two'),otherReference=message('three','outing-one','three');
 assert.deepEqual(groupSharedEventReferences([one,two,otherReference]),[one,two,otherReference]);
});
test('unbound shares remain separate, including when the event has an active outing reference',()=>{
 const first=message('first'),second=message('second'),bound=message('bound','outing','bound');
 assert.deepEqual(groupSharedEventReferences([first,second,bound]),[first,second,bound]);
});
test('an unloaded original is never invented or attributed to another author',()=>{
 const alias=message('alias','outing','source-not-loaded');
 assert.deepEqual(groupSharedEventReferences([alias]),[alias]);assert.equal(alias.content,'Original alias');
});

const share=(id:string,seq:number,outingId?:string,sessionId?:string)=>({
 ...message(id,outingId,outingId && 'source'),seq,
 event:{...event,startTime:'2026-12-24T22:30Z',endTime:'2026-12-25T02:00Z',city:'București',location:'A',imageUrl:'',status:'published'},
 ...(outingId&&{outingContext:{decisionRound:1,title:'Night',city:'București',outingDate:'2026-12-24',candidateDates:[],sessionId}})
});
test('equivalent covers coalesce across pages and expose only accessible human messages',()=>{
 const first=share('a',1),second=share('b',2),other=share('c',3,'outing','s'),fourth=share('d',4,'outing','s');
 const all=groupSharedEventReferences([fourth,other,second,first,first]);
 assert.equal(all.length,2);
 assert.deepEqual(all.map(m=>m.id),['d','b']);
 assert.deepEqual(all.map(m=>m.sources?.map(s=>s.id)),[['d','c'],['b','a']]);
 assert.equal('sources' in first,false);
 const scoped=groupSharedEventReferences([fourth,other,second,first],{visibleAfterSeq:1,joinedAt:'2026-11-16T20:00:00Z',status:'accepted'});
 assert.equal(scoped.at(-1)?.id,'b');assert.equal(scoped.at(-1)?.sources,undefined);
 assert.deepEqual(groupSharedEventReferences([first],{visibleAfterSeq:0,status:'pending'}),[]);
 assert.deepEqual(groupSharedEventReferences([first],{visibleAfterSeq:0,status:'accepted',joinedAt:'2026-11-17T20:00:00Z'}),[]);
});
test('shared covers distinguish sessions, dates, status, ambiguous schedules and other outings',()=>{
 const a=share('a',1,'outing','s'),b=share('b',2,'outing','t'),c=share('c',3,'another','s');
 const d=share('d',4,'outing','s');d.outingContext!.outingDate='2026-12-25';
 const e=share('e',5,'outing','s');e.event.status='cancelled';
 const f=share('f',6),h=share('h',7);
 const sessions=[{id:'s',date:'2026-12-24',startTime:f.event.startTime,endTime:f.event.endTime},{id:'t',date:'2026-12-25',startTime:'2026-12-25T22:30Z',endTime:'2026-12-26T02:00Z'}];
 Object.assign(f.event,{program:{mode:'daily',sessions}});Object.assign(h.event,{program:{mode:'daily',sessions}});
 assert.deepEqual(groupSharedEventReferences([a,b,c,d,e,f,h]),[a,b,c,d,e,f,h]);
});

const {chatCase}=createRequire(import.meta.url)('./fixtures/groupChatCases.cjs');
const now=Date.parse('2026-12-29T18:00Z');
const copy=(key:string,values?:Record<string,string|number>)=>key+' '+(values?.count??values?.times??'');
test('one outing shows only the first two eligible posters and counts every current proposal',()=>{
 const group:FriendGroup=chatCase(10,now).group,plan=group.outings[0]!,option=plan.options[0]!;
 plan.options=[{...option,available:false},...['A','B','C'].map(eventId=>({...option,eventId}))];
 const rows=groupOutingRows(group,'en',copy,now);
 assert.equal(rows.length,1);const row=rows[0]!;
 assert.equal(row.compare,true);assert.equal(row.suggest,false);assert.equal(row.month?.key,'2027-01');
 assert.deepEqual(row.photos.map(p=>p.option.eventId),['A','B']);
 assert.match(row.caption,/groups.suggestionsCount 3/);
 plan.options=[];assert.equal(groupOutingRows(group,'en',copy,now)[0]?.suggest,true);
 plan.decisionAt=new Date(now-1).toISOString();
 assert.equal(groupOutingRows(group,'en',copy,now)[0]?.suggest,false);
});
test('live first, completed last, no cross-group or stale membership rows',()=>{
 const group:FriendGroup=chatCase(1,now).group,plan=group.outings[0]!,option=plan.options[0]!;
 const live={...plan,id:'live',options:[{...option,startTime:new Date(now-1000).toISOString()}]};
 group.outings=[plan,{...plan,id:'past',lifecycle:'completed'},live,{...plan,groupId:'another'},{...plan,membershipId:'stale'}];
 const rows=groupOutingRows(group,'ro',copy,now);
 assert.deepEqual(rows.map(row=>row.plan.id),['live',plan.id,'past']);
 assert.equal(rows.at(-1)?.past,true);
 assert.match(rows[1]!.caption,/groups.comingCount/);
 assert.deepEqual(groupOutingRows({...group,status:'pending'},'ro',copy,now),[]);
});
test('shared covers use Bucharest time and do not claim a final count while paging',()=>{
 const a=share('a',1),b=share('b',2);
 for(const m of [a,b]){m.event.startTime='2026-12-31T23:30Z';m.event.endTime='2027-01-01T04:30Z'}
 const entry=groupSharedEventReferences([b,a])[0]!;
 const cover=sharedCover(entry,'en',copy,true);
 assert.equal(cover.month?.key,'2027-01');assert.match(cover.date,/01:30/);
 assert.equal(cover.by,'groups.infoShares 2+');
 assert.equal(sharedCover(entry,'en',copy,false).by,'groups.infoShares 2');
});
test('renaming respects the API limit without splitting a surrogate pair',()=>{
 const value='a'.repeat(79)+'🎫';
 assert.equal(groupNameInput(value+'B'),value);assert.equal(groupNameInput(''), '');
});

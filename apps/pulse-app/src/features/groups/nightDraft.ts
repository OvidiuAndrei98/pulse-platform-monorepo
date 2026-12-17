import {membershipScope,type GroupsStore} from '@packages/app-core/social/groups';
import type {NightDraft} from './GroupDialogs';
// An optional event selection is navigation, not a write. Keep only this local
// draft across those two routes, scoped to the authenticated store instance.
const drafts=new WeakMap<GroupsStore,Map<string,{scope:string;draft:NightDraft}>>();
function activeScope(store:GroupsStore,groupId:string){
 const group=store.getSnapshot().groups.find(g=>g.id===groupId&&g.status==='accepted');
 return group&&membershipScope(group);
}
export function nightDraft(store:GroupsStore,groupId:string){
 const row=drafts.get(store)?.get(groupId);
 return row&&row.scope===activeScope(store,groupId)?row.draft:undefined;
}
export function saveNightDraft(store:GroupsStore,groupId:string,draft:NightDraft){
 const scope=activeScope(store,groupId);
 if(!scope)return;
 let rows=drafts.get(store);
 if(!rows){rows=new Map();drafts.set(store,rows)}
 rows.set(groupId,{scope,draft});
}
export function clearNightDraft(store:GroupsStore,groupId:string){drafts.get(store)?.delete(groupId)}

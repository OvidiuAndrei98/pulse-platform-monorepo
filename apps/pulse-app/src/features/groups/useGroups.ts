"use client";
import {useEffect,useMemo,useRef,useSyncExternalStore} from 'react';
import {groupViewFeedback,GroupsStore} from '@packages/app-core/social/groups';
import {ApiClient} from '@packages/api-client/client';
import type {paths} from '@packages/api-client/schema';
import {useDataProvider} from '@/core/DataProviderContext';
import {startVisiblePolling} from '@/lib/visiblePolling';
import {groupSession} from '@/lib/groupsSession';
export function useGroups(groupId?:string,planId?:string,friendsHub=false){
 const auth=useDataProvider(),actor=auth.user?.properties.id,token=auth.getToken(),current=useRef(auth);current.current=auth;
 const store=useMemo(()=>{
  const key=(actor??'')+':'+(token??'');return groupSession(key,()=>new GroupsStore(async(path,method,body,signal)=>{
   const url=new URL(path,'https://local.invalid'),params:{path?:Record<string,string>;query:Record<string,string>}={query:Object.fromEntries(url.searchParams)};let route=url.pathname;
   const group=route.match(/^\/outings\/groups\/([^/]+)(\/.*)?$/),plan=route.match(/^\/outings\/plans\/([^/]+)(\/.*)?$/);
   if(group){params.path={groupID:group[1]};route='/outings/groups/{groupID}'+(group[2]??'')}
   if(plan){params.path={planID:plan[1]};route='/outings/plans/{planID}'+(plan[2]??'')}
   const options={params,body,signal,cache:'no-store' as const};return method==='GET'?ApiClient.instance.get(route as keyof paths,options as never):ApiClient.instance.post(route as keyof paths,options as never);
  },()=>current.current.user?.properties.id===actor&&current.current.getToken()===token,()=>crypto.randomUUID(),()=>performance.now()));
 },[actor,token]);
 const state=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 useEffect(()=>{
  if(!actor||friendsHub&&auth.isOrganizer)return;
  const refresh=async()=>{await Promise.all([store.load(groupId),...(friendsHub?[store.loadFriendsOutings()]:[])])};
  void refresh();return startVisiblePolling(refresh,5000);
 },[store,actor,groupId,friendsHub,auth.isOrganizer]);
 // Only retry the projection after an acknowledged write. Repeating the
 // command could undo a vote or apply a response to a different round.
 useEffect(()=>{
  if(!groupId)return;
  const plans=Object.keys(state.readErrors).filter(key=>key.startsWith(groupId+'/')&&state.readErrors[key]==='groups.sentRefreshing');
  if(!plans.length)return;
  const retry=setTimeout(()=>{
   if(document.hidden)return;
   for(const key of plans)void store.loadPlan(groupId,key.slice(groupId.length+1),true);
  },3000);
  return ()=>clearTimeout(retry);
 },[groupId,store,state.readErrors]);
 const transition=store.nextTransition(groupId,friendsHub);
 useEffect(()=>{
  if(!actor||!Number.isFinite(transition)||friendsHub&&auth.isOrganizer)return;
  const timer=setTimeout(()=>{
   if(document.hidden)return;
   store.expireView(friendsHub);
   void store.load(groupId);
   if(friendsHub)void store.loadFriendsOutings();
  },Math.max(1,Math.min(2147483647,Math.ceil(transition-store.now()))));
  return ()=>clearTimeout(timer);
 },[transition,store,groupId,actor,friendsHub,auth.isOrganizer]);
 return {...state,...groupViewFeedback(state,groupId,planId),store,user:auth.user,ready:!auth.loading};
}

import {useEffect,useMemo,useSyncExternalStore} from 'react';
import {AppState,Platform} from 'react-native';
import {useIsFocused} from '@react-navigation/native';
import {randomUUID} from 'expo-crypto';
import {groupViewFeedback,GroupsStore} from '@packages/app-core/social/groups';
import {accountApi,useAuth} from '../auth/AuthProvider';
import {sessionGroupStore} from './session';
export function useGroups(groupId?:string,planId?:string,friendsHub=false){
 const auth=useAuth('account'),token=auth.controller.getToken(),actor=auth.user?.id,focused=useIsFocused();
 const store=useMemo(()=>{
  const key=(actor??'')+':'+(token??'');return sessionGroupStore(key,()=>new GroupsStore((path,method,body,signal)=>accountApi(path,{method,body,signal,token}),()=>auth.controller.getSnapshot().user?.id===actor&&auth.controller.getToken()===token,randomUUID,()=>performance.now()));
 },[actor,token,auth.controller]);
 const state=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 useEffect(()=>{
  if(!focused||!actor||friendsHub&&auth.user?.role==='organizer')return;const refresh=()=>{if(AppState.currentState!=='background'&&AppState.currentState!=='inactive'&&(Platform.OS!=='web'||document.visibilityState!=='hidden')){void store.load(groupId);if(friendsHub)void store.loadFriendsOutings()}};
  refresh();const timer=setInterval(refresh,5000),sub=AppState.addEventListener('change',refresh);return()=>{clearInterval(timer);sub.remove()};
 },[store,groupId,focused,actor,friendsHub,auth.user?.role]);
 // Only retry the projection after an acknowledged write. Repeating the
 // command could undo a vote or apply a response to a different round.
 useEffect(()=>{
  if(!groupId||!focused)return;
  const plans=Object.keys(state.readErrors).filter(key=>key.startsWith(groupId+'/')&&state.readErrors[key]==='groups.sentRefreshing');
  if(!plans.length)return;
  const retry=setTimeout(()=>{
   if(AppState.currentState!=='active')return;
   for(const key of plans)void store.loadPlan(groupId,key.slice(groupId.length+1),true);
  },3000);
  return ()=>clearTimeout(retry);
 },[groupId,store,state.readErrors,focused]);
 const transition=store.nextTransition(groupId,friendsHub);
 useEffect(()=>{
  if(!actor||!Number.isFinite(transition)||!focused||friendsHub&&auth.user?.role==='organizer')return;
  const timer=setTimeout(()=>{
   if(AppState.currentState==='background'||AppState.currentState==='inactive'||Platform.OS==='web'&&document.visibilityState==='hidden')return;
   store.expireView(friendsHub);
   void store.load(groupId);
   if(friendsHub)void store.loadFriendsOutings();
  },Math.max(1,Math.min(2147483647,Math.ceil(transition-store.now()))));
  return ()=>clearTimeout(timer);
 },[transition,store,groupId,actor,friendsHub,focused,auth.user?.role]);
 return {...state,...groupViewFeedback(state,groupId,planId),store,user:auth.user,ready:auth.ready};
}

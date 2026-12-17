import React,{useEffect,useMemo,useRef,useState} from 'react';
import {FlatList,View} from 'react-native';
import {useIsFocused,useNavigation} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Plus} from 'lucide-react-native';
import {groupSharedEventReferences} from '@packages/app-core/social/groupPresentation';
import {GROUP_MEMBER_LIMIT} from '@packages/app-core/social/groups';
import {GroupInviteSheet} from './GroupInfoScreen';
import {collectionPeriods,groupOutingRows,sharedCover,type CollectionPeriod} from '@packages/app-core/social/groupCollections';
import {openAccountPage} from '../navigation/accountNavigation';
import {GroupEventReference} from './GroupEventReference';
import {MonthHeading,OutingRow,SharedPoster,SharedSources} from './GroupCollectionRows';
import {GroupAccess,GroupPage,g} from './GroupPage';
import {useGroups} from './useGroups';
import {usePreferences} from '../usePreferences';
import {ActionButton} from '../ui/ActionButton';
import {GlassSegmentedControl} from '../ui/GlassSegmentedControl';
import {Feedback,Loading} from '../ui/common';
import {Text} from '../ui/Text';

export function GroupCollectionsScreen({groupId,kind}:{groupId:string;kind:'outings'|'shared'}){
 const model=useGroups(groupId),navigation=useNavigation<any>(),focused=useIsFocused(),{copy,language}=usePreferences();
 const safe=useSafeAreaInsets(),endPadding={paddingBottom:safe.bottom+24};
 const group=model.groups.find(g=>g.id===groupId),outings=kind==='outings';
 const accepted=model.ready&&!!model.user&&group?.status==='accepted'&&!model.revoked.includes(groupId);
 const scope=[model.user?.id,groupId,group?.membershipId,group?.joinedAt,group?.visibleAfterSeq].join(':');
 const [period,setPeriod]=useState<CollectionPeriod>('upcoming');
 const [source,setSource]=useState<string>(),[closing,setClosing]=useState(false),[inviting,setInviting]=useState(false);
 const offsets=useRef({upcoming:0,past:0});
 useEffect(()=>{setPeriod('upcoming');setSource(undefined);setClosing(false);setInviting(false);offsets.current={upcoming:0,past:0}},[scope]);
 const load=(older=false)=>outings?model.store.loadHistory(groupId,older):model.store.collection(groupId,older);
 useEffect(()=>{if(focused&&accepted)void load()},[focused,accepted,scope,model.store,kind]);
 const status=(outings?model.historyStatus:model.collectionStatus)[groupId]??'idle';
 const error=(outings?model.historyError:model.collectionError)[groupId],more=(outings?model.historyMore:model.collectionMore)[groupId];
 const plans=outings?groupOutingRows(group,language,copy,model.store.now()):[];
 const rows=plans.filter(item=>item.past===(period==='past'));
 useEffect(()=>{
  if(focused&&accepted&&outings&&status==='success'&&more&&!error&&!rows.length)void load(true);
 },[focused,scope,accepted,outings,status,more,error,rows.length,plans.length,period]);
 const shared=useMemo(()=>groupSharedEventReferences(model.collection[groupId]??[],group),
   [model.collection[groupId],group?.visibleAfterSeq,group?.joinedAt,group?.status]);
 const covers=useMemo(()=>shared.map(item=>sharedCover(item,language,copy,!!more)),[shared,language,copy,more]);
 const detail=shared.find(item=>item.id===source||item.sources?.some(m=>m.id===source));
 const prefix=outings?'group-outings':'group-shared';
 const create=()=>navigation.navigate(outings?'GroupNewOuting':'GroupEventPicker',{groupId});
 const canInvite=accepted&&group?.ownerId===model.user?.id&&group.members.length<GROUP_MEMBER_LIMIT;
 const createTitle=copy(outings?'groups.propose':'groups.findEvent');
 const empty=<View testID={prefix+'-empty'} style={{gap:12,paddingVertical:28}}>
   <Text style={g.heading}>{copy(outings?period==='past'?'groups.infoNoPast':'groups.emptyOutings':'groups.emptyShared')}</Text>
   {(!outings||period==='upcoming')&&<>
     <Text style={g.muted}>{copy(outings?'groups.emptyOutingsHint':'groups.emptySharedHint')}</Text>
     {accepted&&<ActionButton title={createTitle} tone="secondary" onPress={create}/>}
     {canInvite&&<ActionButton title={copy('groups.inviteFriends')} tone="ghost" onPress={()=>setInviting(true)}/>}
   </>}
 </View>;
 const hasRows=outings?rows.length>0:shared.length>0;
 const feedback=error?<View testID={prefix+'-error'}><Feedback compact title={copy(error)} retry={()=>void load(!!more)}/></View>:
   !hasRows&&(status==='loading'||status==='idle')?<View testID={prefix+'-loading'}><Loading/></View>:null;
 const footer=more&&!error?<ActionButton testID={prefix+'-more'} disabled={status==='loading'} title={copy('outings.more')} tone="ghost" onPress={()=>void load(true)}/>:undefined;
 const openOuting=(planId:string)=>navigation.navigate('GroupOuting',{groupId,planId});
 const openEvent=(id:string)=>navigation.navigate('Event',{id});
 const content=[g.content,{gap:14,maxWidth:596},endPadding];
 return <GroupPage groupId={groupId} testID={outings?'group-outings-page':'group-shared-page'} title={copy(outings?'groups.outings':'groups.sentEvents')}
   action={accepted?<ActionButton testID={outings?'group-outings-new':'group-shared-find'} accessibilityLabel={createTitle} icon={<Plus size={18}/>} tone="ghost" onPress={create} style={{width:44,paddingHorizontal:0}}/>:undefined}>
  <GroupAccess groupId={groupId} model={model}>
   {outings?<FlatList key={scope+period} testID="group-outings-list" data={rows} keyExtractor={row=>row.plan.id}
     initialNumToRender={12} maxToRenderPerBatch={10} windowSize={7} contentContainerStyle={content}
     contentOffset={{x:0,y:offsets.current[period]}} onScroll={event=>{offsets.current[period]=Math.max(0,event.nativeEvent.contentOffset.y)}}
     ListHeaderComponent={<>
       <GlassSegmentedControl value={period} onChange={setPeriod} testID="group-outings-period"
         options={collectionPeriods(copy).map(item=>({...item,testID:item.testId}))}/>
       {feedback}
     </>}
     ListEmptyComponent={status==='success'&&!more?empty:undefined} ListFooterComponent={footer}
     renderItem={({item,index})=><View>
       {item.month?.key!==rows[index-1]?.month?.key&&<MonthHeading month={item.month}/>}
       <OutingRow row={item} open={()=>openOuting(item.plan.id)}
         suggest={()=>navigation.navigate('GroupEventPicker',{groupId,planId:item.plan.id})}/>
     </View>}/>:
   <FlatList key={scope} testID="group-shared-list" data={shared} keyExtractor={item=>item.id}
     initialNumToRender={12} maxToRenderPerBatch={10} windowSize={7} contentContainerStyle={content}
     ListHeaderComponent={feedback??undefined} ListEmptyComponent={status==='success'&&!more?empty:undefined} ListFooterComponent={footer}
     renderItem={({item,index})=>group?<View>
       {covers[index]?.month?.key!==covers[index-1]?.month?.key&&<MonthHeading month={covers[index]?.month}/>}
       {item.event?<GroupEventReference compact message={item} group={group} actor={model.user?.id} busy={model.busy} store={model.store}
         onEvent={openEvent} onOuting={openOuting} onPastTickets={orderId=>openAccountPage(navigation,orderId?'Orders':'Tickets',false,orderId)}
         collectionView={(actions,restriction)=><SharedPoster entry={item} cover={covers[index]!} actions={actions} restriction={restriction}
           open={()=>openEvent(item.eventId!)} outing={()=>openOuting(item.outingId!)} showSources={()=>setSource(item.id)}/>}/>:
         <ActionButton tone="secondary" title={[copy('groups.eventUnavailable'),covers[index]?.by].filter(Boolean).join(' · ')}
           onPress={()=>setSource(item.id)}/>}
     </View>:null}/>}
   {detail&&<SharedSources entry={detail} closing={closing} close={()=>setClosing(true)} onDismiss={()=>{setSource(undefined);setClosing(false)}}/>}
   {inviting&&group&&<GroupInviteSheet group={group} model={model} closing={closing} close={()=>setClosing(true)} dismissed={()=>{setInviting(false);setClosing(false)}}/>}
  </GroupAccess>
 </GroupPage>;
}

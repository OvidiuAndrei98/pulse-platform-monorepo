import React,{useEffect,useMemo,useState} from 'react';
import {FlatList,View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {Check,ChevronDown,ChevronRight,ChevronUp,Plus} from 'lucide-react-native';
import {groupCatalogKey} from '@packages/app-core/social/groups';
import {catalogEntries,catalogRows,type CatalogRow} from '@packages/app-core/events/program';
import {validPickedEvent,type OutingPlan,type PickedEvent} from '@packages/app-core/outings/model';
import {outingDate} from '@packages/app-core/outings/presentation';
import {useGroups} from './useGroups';
import {EventPreview} from './GroupContent';
import {groupStyles as s} from './groupStyles';
import {GroupSearchField} from './GroupGlassControls';
import {usePreferences} from '../usePreferences';
import {Text} from '../ui/Text';
import {ActionButton} from '../ui/ActionButton';
import {Loading} from '../ui/common';
import {colors} from '../ui/theme';

import {proposalSlot,type Replacement} from '@packages/app-core/social/groupCoordination';

type Props={
 submittingId:string|null; model:ReturnType<typeof useGroups>; onSelect:(event:PickedEvent,change?:Replacement)=>void;
 plan?:OutingPlan; context?:{date?:string;city?:string}; onEdit?:()=>void;
 embedded?:boolean; fromFriends?:boolean; onNext?:()=>void;
};
export function EventChooser({model,onSelect,plan,context:override,onEdit,submittingId,embedded,fromFriends,onNext}:Props){
 const {copy,language}=usePreferences(),navigation=useNavigation<any>();
 const [q,setQ]=useState(''),[page,setPage]=useState(1),[debouncing,setDebouncing]=useState(true);
 const [replacement,setReplacement]=useState<{key:string;pick:PickedEvent;change:Replacement}>();
 const [expanded,setExpanded]=useState<string>(),[now,setNow]=useState(()=>new Date(model.store.now()));
 const [showAdvisories,setShowAdvisories]=useState(false);
 const context=override??(plan?{date:plan.outingDate,city:plan.city}:undefined);
 const key=groupCatalogKey(q,context),current=model.catalogKey===key,proposing=!!context||!!fromFriends;
 useEffect(()=>{
  setDebouncing(true);setExpanded(undefined);setShowAdvisories(false);
  const request=()=>{setPage(1);setDebouncing(false);void model.store.catalog(q,context)};
  if(!q.trim()&&!embedded){request();return}
  const timer=setTimeout(request,220);return()=>clearTimeout(timer);
 },[q,plan?.id,context?.date,context?.city,model.store,embedded]);
 useEffect(()=>{const timer=setInterval(()=>setNow(new Date(model.store.now())),30000);return()=>clearInterval(timer)},[]);
 const loading=debouncing||!current||model.catalogStatus==='idle'||model.catalogLoading&&page===1,failed=current&&model.catalogStatus==='error';
 const entries=useMemo(()=>!current||loading||failed?[]:catalogEntries(model.events,context,proposing,language,copy,now),
  [current,loading,failed,model.events,context?.date,context?.city,proposing,language,copy,now]);
 const rows=useMemo(()=>catalogRows(entries,showAdvisories),[entries,showAdvisories]);
 const retry=()=>{setPage(1);void model.store.catalog(q,context)};
 const select=(event:PickedEvent)=>{
  if(proposing&&!validPickedEvent(event,context?.date??event.outingDate,context?.city??event.city,new Date(model.store.now()))){retry();return}
  onSelect(event);
 };
 const empty=loading?<Loading/>:failed?<View testID="group-picker-error" style={{gap:12,paddingVertical:12}}>
  <Text accessibilityRole="alert" style={s.body}>{copy(model.catalogError??'groups.eventPickerError')}</Text>
  <ActionButton testID="group-picker-retry" title={copy('groups.retryLoading')} tone="secondary" onPress={retry}/>
 </View>:<View testID="group-picker-empty" style={{gap:14,paddingVertical:14}}>
  <Text style={s.body}>{copy(q.trim()?'groups.emptySearchResults':context?'groups.eventPickerEmpty':'groups.eventPickerEmptyGeneral',{night:outingDate(context?.date,language),city:context?.city??''})}</Text>
  {!!q.trim()?<ActionButton title={copy('groups.clearSearch')} tone="secondary" onPress={()=>setQ('')}/>:onNext&&<ActionButton testID="group-next-night" title={copy('eventProgram.next')} tone="secondary" onPress={onNext}/>}
 </View>;
 const more=current&&!loading&&model.catalogMore&&!failed?<ActionButton title={copy('outings.more')} tone="ghost" busy={model.catalogLoading} onPress={()=>{setPage(page+1);void model.store.catalog(q,context,page+1)}}/>:undefined;
 const result=(row:CatalogRow)=>{
  if('advisoryCount' in row)return <ActionButton key="advisories" testID="group-toggle-advisories"
   tone="ghost" title={copy('groups.scheduleToCheck',{count:row.advisoryCount})}
   icon={showAdvisories?<ChevronUp size={18}/>:<ChevronDown size={18}/>}
   accessibilityState={{expanded:showAdvisories}} onPress={()=>setShowAdvisories(value=>!value)}/>;
  const {event,choices,readOnly}=row;
  const slot=proposalSlot(plan,model.user?.id,event.id,model.store.now());
  const canChange=slot.canReplace&&choices.some(choice=>choice.pick.sessionId!==slot.prior?.sessionId&&!choice.closed);
  const added=!!slot.prior&&!canChange;const multiple=choices.length>1,open=expanded===event.id;
  const scope=JSON.stringify([plan?.membershipId,plan?.id,plan?.revision,event.id]);
  const review=replacement?.key===scope?replacement:undefined;
  const choose=(pick:PickedEvent)=>{
    if(canChange||slot.retired){
      setReplacement({key:scope,pick,change:slot.retired?{replaceEventId:slot.retired.eventId}:{replaceSession:true}});
    }else select(pick);
  };
  const disabled=submittingId!==null||model.busy||!readOnly&&(added||slot.full||!!plan?.chosenEventId);
  const hint=added?copy('groups.alreadyProposed'):event.checkProgram?copy('groups.checkSchedule'):
   multiple?copy('eventProgram.choose'):choices[0]?.note;
  const show=()=>navigation.navigate('Event',{id:event.id});
  const action=readOnly?show:multiple?()=>setExpanded(open?undefined:event.id):()=>choose(choices[0]?.pick??event);
  const Icon=readOnly?ChevronRight:added||submittingId===event.id?Check:multiple?ChevronDown:Plus;
  return <View key={event.id} style={{gap:6}}>
   <EventPreview testID={(readOnly?'group-check-program-':'group-send-event-')+event.id} title={event.title}
    startTime={event.checkProgram&&readOnly?undefined:choices[0]?.pick.sessionStartTime??event.startTime} imageUrl={event.bannerUrl} location={event.locationName} city={event.city}
    accessibilityLabel={[event.title,choices[0]?.label,hint,readOnly&&copy('groups.detailsLink')].filter(Boolean).join(', ')}
    disabled={disabled} onPress={action} trailing={<Icon size={20} color={colors.accent}/>}>
    {!!hint&&<Text style={s.caption}>{hint}</Text>}
   </EventPreview>
   {slot.prior&&!!slot.existingTime&&<Text style={s.caption}>{copy('groups.currentSession',{time:slot.existingTime})}</Text>}
   {review&&<>
    <Text style={s.body}>{slot.retired?copy('groups.replaceUnavailable',{title:slot.retired.title||copy('groups.eventUnavailable')}):copy('groups.replaceSession')}</Text>
    <ActionButton title={copy('groups.saveChanges')} disabled={disabled} onPress={()=>onSelect(review.pick,review.change)}/>
    <ActionButton title={copy('common.back')} tone="ghost" onPress={()=>setReplacement(undefined)}/>
   </>}
   {open&&multiple&&choices.map(choice=><ActionButton key={choice.id} tone="secondary" testID={'group-session-'+choice.id}
    title={[choice.label,choice.note].filter(Boolean).join(' · ')} disabled={disabled||choice.closed||!!slot.prior&&slot.prior.sessionId===choice.pick.sessionId} onPress={()=>choose(choice.pick)}/>)}
  </View>;
 };
 const search=<GroupSearchField label={copy('groups.search')} value={q} onChangeText={setQ}/>;
 if(embedded)return <View testID="group-event-picker" style={{gap:12}}>{search}
  <View testID="group-picker-results" style={{gap:12}}>{rows.length?rows.map(result):empty}{more}</View>
 </View>;
 return <View testID="group-event-picker" style={{flex:1}}>
  <View style={{padding:20,gap:12,width:'100%',maxWidth:760,alignSelf:'center'}}>
   {context&&<View testID="group-event-picker-context" style={{flexDirection:'row',gap:12,alignItems:'flex-start'}}>
    <View style={{flex:1,gap:4}}><Text style={s.heading}>{outingDate(context.date,language)}</Text><Text style={s.muted}>{context.city}</Text></View>
    {onEdit&&<ActionButton testID="group-picker-edit-context" title={copy('groups.change')} tone="ghost" size="compact" onPress={onEdit} style={{paddingHorizontal:4}}/>}
   </View>}{search}
  </View>
  <FlatList testID="group-picker-results" data={rows} keyExtractor={row=>'advisoryCount' in row?'advisories':row.event.id} initialNumToRender={10} maxToRenderPerBatch={8} windowSize={7}
   keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={{paddingHorizontal:20,paddingBottom:32,gap:12,width:'100%',maxWidth:760,alignSelf:'center'}}
   ListEmptyComponent={empty} ListFooterComponent={more} renderItem={({item})=>result(item)}/>
 </View>;
}


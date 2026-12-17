import React,{useEffect,useMemo,useRef,useState} from 'react';
import {View} from 'react-native';
import {useSharedValue} from 'react-native-reanimated';
import {eventCities} from '@packages/app-core/events/constants';
import type {EventFilters} from '@packages/app-core/events/types';
import {canonicalPlanningCity,matchesPlanningContext,planningToday,validPlanningDate,validPickedEvent,type OutingPlan,type PickedEvent} from '@packages/app-core/outings/model';
import {shiftCalendarDay} from '@packages/app-core/events/discoveryFilters';
import {useGroups} from './useGroups';
import {EventChooser} from './GroupEventChooser';
import {GroupActionError,groupCatalogKey} from '@packages/app-core/social/groups';
import {EventPreview} from './GroupContent';
import {usePreferences} from '../usePreferences';
import {GroupCityField} from './GroupCityField';
import {DiscoveryDateRibbon,type DateRibbonSelectionHandle} from '../screens/DiscoveryDateRibbon';
import {Text} from '../ui/Text';
import {ActionButton} from '../ui/ActionButton';
import {colors} from '../ui/theme';

const ribbonSource={x:0,y:0};
/** Create and edit share the same form. A revision is captured when editing starts. */
export function GroupNightForm({model,groupId,plan,onCreated,active:enabled=true,renderShell,onPickEvent,selectedEvent,onDirtyChange}:{model:ReturnType<typeof useGroups>;groupId:string;plan?:OutingPlan;onCreated:(id:string)=>void;active?:boolean;renderShell?:(body:React.ReactNode,footer:React.ReactNode)=>React.ReactNode;onPickEvent?:(context:{date:string;city:string})=>void;selectedEvent?:PickedEvent;onDirtyChange?:(dirty:boolean)=>void}){
 const {copy,language}=usePreferences(),today=planningToday();
 const moved=plan?.destinationInvalid&&plan.destinationChange?.change==='moved'?plan.destinationChange:undefined;
 const [city,setCity]=useState(()=>canonicalPlanningCity(moved?.eventCity??plan?.city??model.groups.find(g=>g.id===groupId)?.outings.find(p=>p.city)?.city)??'');
 const [day,setDay]=useState(()=>moved?.eventDate??plan?.outingDate??plan?.candidateDates?.[0]?.date??today);
 const draft=useRef({day,city}),ribbon=useRef<DateRibbonSelectionHandle>(null);draft.current={day,city};
 const [expanded,setExpanded]=useState(true),[stale,setStale]=useState(false);
 const [picked,setPicked]=useState(selectedEvent),[reset,setReset]=useState(false),
 [saving,setSaving]=useState(false),[saveError,setSaveError]=useState<string|null>(null);
 const alive=useRef(true),enabledRef=useRef(enabled),pending=useRef(false);enabledRef.current=enabled;
 const revision=useRef(plan?.revision??0),progress=useSharedValue(1),calendarMotion=useSharedValue({opacity:1,scale:1,x:0,y:0});
 useEffect(()=>{alive.current=true;model.store.resetContextFeedback();return()=>{alive.current=false;model.store.resetContextFeedback()}},[model.store]);
 const ribbonDay=day<today?today:day;
 const filters=useMemo<EventFilters>(()=>({categories:[],vibes:[],distance:0,city,date:'Custom',dateFrom:ribbonDay,dateTo:ribbonDay}),[city,ribbonDay]);
 const pick=useRef(picked);pick.current=picked;
 const select=(value?:PickedEvent)=>{pick.current=value;setPicked(value);setReset(false);setSaveError(null)};
 useEffect(()=>{select(selectedEvent)},[selectedEvent]);
 const resetPick=()=>{if(pick.current){select(undefined);setReset(true)}};
 const changed=()=>{setSaveError(null);model.store.resetContextFeedback()};
 const choose=(value:string)=>{if(!pending.current&&validPlanningDate(value)&&value!==draft.current.day){changed();resetPick();draft.current.day=value;setDay(value)}};
 const finishContext=()=>({date:ribbon.current?.finish()??draft.current.day,city:draft.current.city});
 const valid=eventCities.includes(city)&&validPlanningDate(day);
 const tomorrow=shiftCalendarDay(day,1);
 const known=!!city&&!plan&&model.catalogStatus==='success'&&model.catalogKey===groupCatalogKey('',{date:day,city})&&model.events.some(event=>!event.checkProgram&&matchesPlanningContext(event,{outingDate:day,city}));
 const hasChanges=!plan||canonicalPlanningCity(plan.city)!==city||plan.outingDate!==day;
 useEffect(()=>{onDirtyChange?.(!!plan&&hasChanges)},[hasChanges,onDirtyChange,!!plan]);
 const existing=!plan?model.groups.find(g=>g.id===groupId)?.outings.find(p=>p.outingDate===day&&!['completed','cancelled'].includes(p.lifecycle??'')):undefined;
 const canAddPicked=!!existing&&!existing.chosenEventId&&!!picked&&!['completed','cancelled'].includes(existing.lifecycle??'')&&matchesPlanningContext(picked,existing);
 const save=async(confirmImpact=false)=>{
  if(!enabledRef.current||pending.current||stale)return;
  const context=finishContext(),changedContext=!plan||canonicalPlanningCity(plan.city)!==context.city||plan.outingDate!==context.date;
  if(!eventCities.includes(context.city)||!validPlanningDate(context.date)||!changedContext)return;
  const currentExisting=!plan?model.groups.find(g=>g.id===groupId)?.outings.find(p=>p.outingDate===context.date&&!['completed','cancelled'].includes(p.lifecycle??'')):undefined;
  const currentPicked=pick.current;
  if(currentPicked&&!validPickedEvent(currentPicked,context.date,context.city)){
   select(undefined);setSaveError('groups.errors.EVENT_UNAVAILABLE');return;
  }
  pending.current=true;setSaving(true);setSaveError(null);
  try{
   if(currentExisting&&(!currentPicked||currentExisting.chosenEventId||!matchesPlanningContext(currentPicked,currentExisting))){
    if(alive.current&&enabledRef.current)onCreated(currentExisting.id);
    return;
   }
   const saved=plan?await model.store.editContext(groupId,plan.id,{...context,revision:revision.current,confirmImpact}):
    currentPicked?await model.store.proposeFriendsEvent(groupId,currentPicked.id,context.date,currentPicked.sessionId):
    await model.store.createOuting(groupId,context);
   if(!alive.current||!enabledRef.current)return;
   if(saved)onCreated(saved.id);else {const state=model.store.getSnapshot();if(state.contextError==='groups.contextStale')setStale(true);else if(!state.contextImpact&&!state.contextConflict)setSaveError(state.contextError??state.error??'groups.failed')}
  }catch(error){if(alive.current&&enabledRef.current){const key=error instanceof GroupActionError?error.key:'groups.failed';if(key==='groups.errors.EVENT_UNAVAILABLE')select(undefined);setSaveError(key)}}finally{pending.current=false;if(alive.current)setSaving(false)}
 };
 const impact=model.contextImpact;
 const body=<View testID="group-night-form" style={{gap:20}}>
  <View style={{gap:6}}><Text style={{fontSize:23,lineHeight:30,fontWeight:'600',color:colors.text}}>{new Intl.DateTimeFormat(language==='ro'?'ro-RO':'en-GB',{weekday:'short',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'))}</Text></View>
  {day<today?<View style={{gap:12}}><Text style={{color:colors.muted,fontSize:13,lineHeight:19}}>{copy('groups.pastNightHint')}</Text><ActionButton testID="group-choose-new-night" title={copy('groups.chooseNewNight')} tone="secondary" onPress={()=>{choose(today);setExpanded(true)}}/></View>:<View testID="group-night-ribbon" style={{height:58,position:'relative'}}><DiscoveryDateRibbon planningDayWithEvents={known?day:null} filters={filters} onChange={next=>choose(next.dateFrom||today)} onPreviewDay={choose} selectionController={ribbon} onOpenChange={setExpanded} progress={progress} calendarMotion={calendarMotion} source={ribbonSource} expanded={expanded} minimumDay={today} maximumDay={shiftCalendarDay(today,365)}/>{!expanded&&<ActionButton title={day} tone="ghost" style={{marginLeft:52,alignSelf:'flex-start'}} onPress={()=>setExpanded(true)}/>}</View>}
  <GroupCityField testID="group-night-city" label={copy('groups.city')} placeholder={copy('groups.city')} value={city} disabled={saving||model.busy||!enabled} onChange={value=>{if(value!==draft.current.city){changed();resetPick();draft.current.city=value;setCity(value)}}} options={eventCities.map(value=>({value,label:value}))}/>
  {!plan&&<View style={{gap:12}}>
   {reset&&<Text accessibilityLiveRegion="polite" style={{fontSize:14,lineHeight:20,color:colors.muted}}>{copy('eventProgram.reset')}</Text>}
   {picked&&<EventPreview testID="group-night-selected-event" title={picked.title} startTime={picked.sessionStartTime??picked.startTime} imageUrl={picked.bannerUrl} location={picked.locationName} city={picked.city}/>}
   {onPickEvent||picked?<ActionButton testID="group-night-pick-event" title={copy(picked?'groups.resetChosenEvent':'groups.selectEvent')} tone="secondary" disabled={!valid||saving} onPress={()=>{if(onPickEvent)onPickEvent(finishContext());else select(undefined)}}/>:
    valid&&<EventChooser model={model} context={{date:day,city}} submittingId={saving?'pending':null} embedded
     onSelect={event=>{const context=finishContext();if(validPickedEvent(event,context.date,context.city))select(event)}}
     onNext={validPlanningDate(tomorrow)?()=>choose(tomorrow):undefined}/>}
  </View>}
  {existing&&<Text testID="group-night-existing-outing" style={{fontSize:13,lineHeight:19,color:colors.muted}}>{copy(canAddPicked?'groups.existingOutingHint':'groups.contextConflict')}</Text>}
  {impact?<View testID="group-context-impact" style={{padding:16,gap:12,borderRadius:20,backgroundColor:colors.raised}}>
   <Text style={{color:colors.text,fontSize:15,lineHeight:22}}>{copy('groups.contextImpact')}</Text>
   <Text style={{color:colors.muted,fontSize:13,lineHeight:19}}>{copy('groups.contextImpactCounts',{availability:impact.availabilityResponses,eventPreferences:impact.eventPreferences,attendance:impact.attendanceResponses,kept:impact.proposalsKept,incompatible:impact.proposalsIncompatible})}</Text>
   {impact.destinationCleared&&<Text style={{color:colors.warning,fontSize:13,lineHeight:19}}>{copy('groups.destinationWillClear')}</Text>}
  </View>:null}
 </View>;
 const feedback=stale?'groups.contextStale':saveError??model.contextError;
 const footer=<View style={{gap:12}}>
  {!!feedback&&<Text accessibilityRole="alert" style={{color:colors.danger,fontSize:13,lineHeight:20}}>{copy(feedback)}</Text>}
  {stale&&<ActionButton title={copy('groups.contextRefresh')} tone="secondary" onPress={()=>void model.store.loadPlan(groupId,plan!.id).then(()=>{if(!alive.current||!enabledRef.current)return;const fresh=model.store.getSnapshot().groups.find(g=>g.id===groupId)?.outings.find(p=>p.id===plan!.id);if(fresh&&fresh.revision!==undefined&&fresh.revision!==revision.current){revision.current=fresh.revision;setStale(false);changed()}})}/>}
  {model.contextConflict&&<ActionButton testID="group-open-context-conflict" title={copy('groups.openExistingOuting')} tone="secondary" onPress={()=>onCreated(model.contextConflict!)}/>}
  {impact?<ActionButton testID="group-context-confirm" title={copy('groups.confirmContextChange')} accessibilityState={{busy:saving||model.busy}} disabled={saving||model.busy||!enabled} onPress={()=>void save(true)}/>:<ActionButton testID={plan?'group-save-context':'group-create-outing'} title={copy(plan?'groups.saveChanges':existing?canAddPicked?'groups.addToExistingOuting':'groups.openExistingOuting':picked?'groups.suggestDirect':'groups.chooseDayOnly')} disabled={saving||model.busy||!valid||stale||!hasChanges||!enabled} accessibilityState={{busy:saving||model.busy}} onPress={()=>void save()}/>}
 </View>;
 return renderShell?renderShell(body,footer):<View style={{gap:20}}>{body}{footer}</View>;
}

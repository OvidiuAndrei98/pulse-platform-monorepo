"use client";
import {useEffect,useMemo,useRef,useState,type RefObject} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslation} from 'react-i18next';
import {groupCatalogKey,GroupActionError,type FriendGroup} from '@packages/app-core/social/groups';
import {planningToday,validPlanningDate,matchesPlanningContext,validPickedEvent,type OutingPlan,type PickedEvent} from '@packages/app-core/outings/model';
import {shiftCalendarDay} from '@packages/app-core/events/discoveryFilters';
import type {EventFilters} from '@packages/app-core/events/types';
import {useMotionValue} from 'framer-motion';
import {eventCities} from '@packages/app-core/events/constants';
import {ActionButton,ActionLink} from '@/components/ui/ActionButton';
import {Field} from '@/components/ui/Field';
import {GroupSheet} from './GroupSheet';
import {EventPreview} from './EventPreview';
import {ActionMenu} from './ActionMenu';
import {MoreHorizontal} from 'lucide-react';
import {ThemedSelect} from '@/features/events/form/ThemedSelect';
import {GroupEventChooser} from './GroupEventChooser';
import {DiscoveryDateRibbon} from '@/features/events/filters/DiscoveryDateRibbon';
import {useGroups} from './useGroups';
import s from './groups.module.css';
type Model=ReturnType<typeof useGroups>;
export type NightDraft={dates:string[];city:string;poll:boolean;selectedEvent:PickedEvent|null};
function NightRibbon({value,onChange,label,index,city,commitSelectionRef,known}:{known:boolean;value:string;onChange:(day:string)=>void;label:string;index:number;city:string;commitSelectionRef:RefObject<(()=>string)|null>}){
 const {t,i18n}=useTranslation(),[expanded,setExpanded]=useState(true),progress=useMotionValue(1),source=useRef<HTMLSpanElement>(null),minimum=planningToday(),past=value<minimum;
 const filters=useMemo<EventFilters>(()=>({categories:[],vibes:[],date:'Custom',dateFrom:value,dateTo:value,distance:0,city}),[value,city]);
 const selectedLabel=new Intl.DateTimeFormat(i18n.language.startsWith('ro')?'ro-RO':'en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'));
 return <div className={s.stack} style={{gap:8}} data-testid={'group-night-selector-'+index}><div className={s.sectionHead}><span className="ui-field-label">{label}</span><span className={s.muted} data-testid="group-night-draft-date">{selectedLabel}</span></div>{past?<><p className={s.muted}>{t('groups.pastNightHint')}</p><ActionButton data-testid="group-night-replace-past" tone="secondary" onClick={()=>onChange(minimum)}>{t('groups.chooseNewNight')}</ActionButton></>:<div style={{position:'relative',height:54}}><span ref={source} style={{display:'block',width:44,height:44,visibility:'hidden'}} aria-hidden/><DiscoveryDateRibbon planningDayWithEvents={known?value:null} filters={filters} onChange={next=>onChange(next.dateFrom||minimum)} minimumDay={minimum} maximumDay={shiftCalendarDay(minimum,365)} progress={progress} sourceRef={source} expanded={expanded} onOpenChange={setExpanded} commitOnPreview commitSelectionRef={commitSelectionRef}/></div>}</div>;
}
export function ProposeNight({group,model,onClose,plan,onSaved,initialDraft,onDraft,onChooseEvent,onFinish}:{group:FriendGroup;model:Model;onClose:()=>void;plan?:OutingPlan;onSaved?:()=>void;initialDraft?:NightDraft;onDraft?:(draft:NightDraft)=>void;onChooseEvent?:()=>void;onFinish?:()=>void}){
 const {t}=useTranslation(),router=useRouter();
 const moved=plan?.destinationInvalid&&plan.destinationChange?.change==='moved'?plan.destinationChange:undefined;
 const [revision,setRevision]=useState(plan?.revision??0),[dates,setDates]=useState(()=>[initialDraft?.dates[0]??moved?.eventDate??plan?.outingDate??plan?.candidateDates?.[0]?.date??planningToday()]);
 const poll=false,[city,setCity]=useState(initialDraft?.city??moved?.eventCity??plan?.city??group.outings.find(p=>p.city)?.city??'');
 const [selectedEvent,setSelectedEvent]=useState<PickedEvent|null>(initialDraft?.selectedEvent??null),[saveError,setSaveError]=useState<string>(),[eventReset,setEventReset]=useState(false),[saving,setSaving]=useState(false),active=useRef(true),saveGuard=useRef(false);
 const commitSelection=useRef<(()=>string)|null>(null),liveDraft=useRef<NightDraft>({dates,city,poll,selectedEvent});liveDraft.current={dates,city,poll,selectedEvent};
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 useEffect(()=>{onDraft?.({dates,city,poll,selectedEvent})},[dates,city,poll,selectedEvent,onDraft]);
 const close=()=>{active.current=false;model.store.resetContextFeedback();onClose()};
 const initial=useRef(JSON.stringify({city:plan?.city??'',dates:plan?.outingDate?[plan.outingDate]:plan?.candidateDates?.map(d=>d.date)??[],poll:!plan?.outingDate&&!!plan?.candidateDates&&plan.candidateDates.length>1}));
 const unchanged=!!plan&&initial.current===JSON.stringify({city,dates,poll});
 const existing=!plan&&dates.length===1?group.outings.find(outing=>outing.outingDate===dates[0]&&!['completed','cancelled'].includes(outing.lifecycle??'')):undefined;
 const canAddSelected=!!existing&&!existing.chosenEventId&&!!selectedEvent&&matchesPlanningContext(selectedEvent,existing);
 const valid=!!city&&dates.every(day=>validPlanningDate(day))&&new Set(dates).size===dates.length&&(!selectedEvent||validPickedEvent(selectedEvent,dates[0],city));
 useEffect(()=>{model.store.resetContextFeedback();return()=>model.store.resetContextFeedback()},[model.store]);
 const tomorrow=shiftCalendarDay(dates[0]!,1);
 const known=!!city&&!plan&&model.catalogStatus==='success'&&model.catalogKey===groupCatalogKey('',{date:dates[0],city})&&model.events.some(event=>!event.checkProgram&&matchesPlanningContext(event,{outingDate:dates[0],city}));
 const revise=(nextDates:string[],nextCity:string)=>{
  if(saveGuard.current)return;
  model.store.resetContextFeedback();setSaveError(undefined);
  const previous=liveDraft.current;
  const clear=previous.city!==nextCity||previous.dates[0]!==nextDates[0];
  if(clear&&previous.selectedEvent){setSelectedEvent(null);setEventReset(true)}
  liveDraft.current={dates:nextDates,city:nextCity,poll,selectedEvent:clear?null:previous.selectedEvent};
  setDates(nextDates);setCity(nextCity);onDraft?.(liveDraft.current);
 };
 const pick=(event:PickedEvent|null)=>{
  commitSelection.current?.();
  const draft=liveDraft.current;
  if(event&&!validPickedEvent(event,draft.dates[0],draft.city))return;
  liveDraft.current={...draft,selectedEvent:event};
  setSelectedEvent(event);setEventReset(false);setSaveError(undefined);onDraft?.(liveDraft.current);
 };
 const chooseEvent=()=>{pick(null);onChooseEvent?.()};
 const save=async()=>{
  if(saveGuard.current)return;
  commitSelection.current?.();
  const {dates,city,selectedEvent}=liveDraft.current;
  if(!city||!dates.every(day=>validPlanningDate(day))||plan&&initial.current===JSON.stringify({city,dates,poll}))return;
  if(selectedEvent&&!validPickedEvent(selectedEvent,dates[0],city)){pick(null);setSaveError('groups.errors.EVENT_UNAVAILABLE');return}
  const existing=!plan?group.outings.find(outing=>outing.outingDate===dates[0]&&!['completed','cancelled'].includes(outing.lifecycle??'')):undefined;
  saveGuard.current=true;setSaving(true);setSaveError(undefined);
  try{
   if(existing&&(!selectedEvent||existing.chosenEventId||!matchesPlanningContext(selectedEvent,existing))){
    onFinish?.();router.replace('/groups/'+group.id+'/outings/'+existing.id);return;
   }
   const draft={city,date:dates[0]};
   const result=plan?await model.store.editContext(group.id,plan.id,{...draft,revision,confirmImpact:!!model.contextImpact}):
    selectedEvent?await model.store.proposeFriendsEvent(group.id,selectedEvent.id,dates[0],selectedEvent.sessionId):
    await model.store.createOuting(group.id,draft);
   if(!active.current)return;
   if(!result){if(selectedEvent)setSaveError('groups.failed');return}
   if(plan){if(onSaved)onSaved();else close()}
   else{onFinish?.();router.replace('/groups/'+group.id+'/outings/'+result.id)}
  }catch(error){
   if(!active.current)return;
   const key=error instanceof GroupActionError?error.key:'groups.failed';
   if(key==='groups.errors.EVENT_UNAVAILABLE')pick(null);
   setSaveError(key);
  }finally{saveGuard.current=false;if(active.current)setSaving(false)}
 };
 const impact=model.contextImpact;

 return <GroupSheet onClose={close} testId="group-night-editor" title={t(plan?'groups.editNight':'groups.propose')} busy={saving} footer={<ActionButton data-testid="group-night-submit" aria-busy={saving} disabled={saving||!valid||unchanged} onClick={()=>void save()}>{t(plan?impact?'groups.confirmContextChange':'groups.save':existing?canAddSelected?'groups.addToExistingOuting':'groups.openExistingOuting':selectedEvent?'groups.suggestDirect':'groups.chooseDayOnly')}</ActionButton>}>
 {dates.map((day,index)=><NightRibbon key={index} value={day} city={city} known={known} label={t('groups.day')} index={index} commitSelectionRef={commitSelection} onChange={day=>{const next=liveDraft.current.dates.map((value,n)=>n===index?day:value);revise(next,liveDraft.current.city)}}/>)}
 <Field label={t('groups.city')}><ThemedSelect testId="group-night-city" value={city} onChange={value=>revise(liveDraft.current.dates,value)} options={eventCities.map(value=>({value,label:value}))} placeholder={t('groups.city')}/></Field>
 {!plan&&dates.length===1&&<section className={s.stack} style={{gap:10}}>{selectedEvent?<EventPreview title={selectedEvent.title} startTime={selectedEvent.sessionStartTime??selectedEvent.startTime} imageUrl={selectedEvent.bannerUrl} location={selectedEvent.locationName} action={<ActionMenu testId="group-night-event-menu" label={t('groups.selectedEvent')} icon={<MoreHorizontal size={19}/>} items={[{key:'change',testId:'group-night-choose-event',label:t('groups.resetChosenEvent'),onSelect:chooseEvent},{key:'remove',label:t('groups.remove'),destructive:true,onSelect:()=>pick(null)}]}/>}/>:onChooseEvent?<ActionButton data-testid="group-night-choose-event" tone="secondary" disabled={!valid} onClick={chooseEvent}>{t('groups.chooseEventOptional')}</ActionButton>:
   valid&&<GroupEventChooser embedded model={model} context={{date:dates[0],city}} from="night" submittingId={saving?'pending':null} onSelect={pick}
    onNext={validPlanningDate(tomorrow)?()=>revise([tomorrow],city):undefined}/>}</section>}
 {eventReset&&dates.length===1&&<p className={s.muted} role="status">{t('eventProgram.reset')}</p>}
 {existing&&<p data-testid="group-night-existing-outing" className={s.muted} role="status">{t(canAddSelected?'groups.existingOutingHint':'groups.contextConflict')}</p>}
 {plan&&impact&&<section data-testid="group-context-impact" className={s.existingGroup} role="status"><strong>{t('groups.confirmContextChange')}</strong><p className={s.muted}>{t('groups.contextImpact')}</p><p className={s.muted}>{t('groups.contextImpactCounts',{availability:impact.availabilityResponses,eventPreferences:impact.eventPreferences,attendance:impact.attendanceResponses,kept:impact.proposalsKept,incompatible:impact.proposalsIncompatible})}</p>{impact.destinationCleared&&<p className={s.muted}>{t('groups.destinationWillClear')}</p>}</section>}
 {saveError&&<p role="alert" className={s.error}>{t(saveError)}</p>}
 {model.contextError&&<p role="alert" className={s.error}>{t(model.contextError)}</p>}
 {plan&&model.contextError==='groups.contextStale'&&<ActionButton tone="secondary" onClick={()=>void model.store.loadPlan(group.id,plan.id).then(()=>{const fresh=model.store.getSnapshot().groups.find(g=>g.id===group.id)?.outings.find(p=>p.id===plan.id);if(fresh){setRevision(fresh.revision??0);model.store.resetContextFeedback()}})}>{t('groups.contextRefresh')}</ActionButton>}
 {plan&&model.contextConflict&&<div className={s.stack}><p className={s.muted}>{t('groups.contextConflict')}</p><ActionLink data-testid="group-context-open-existing" tone="secondary" href={'/groups/'+group.id+'/outings/'+model.contextConflict}>{t('groups.openExistingOuting')}</ActionLink></div>}
 {!plan&&model.error&&<p role="alert" className={s.error}>{t(model.error)}</p>}
</GroupSheet>;
}

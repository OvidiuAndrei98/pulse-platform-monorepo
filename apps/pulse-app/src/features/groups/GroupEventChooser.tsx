"use client";
import {useEffect,useMemo,useState} from 'react';
import {Check,ChevronDown,ChevronUp,Plus,Search} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {groupCatalogKey} from '@packages/app-core/social/groups';
import {catalogEntries,catalogRows} from '@packages/app-core/events/program';
import {validPickedEvent,type OutingPlan,type PickedEvent} from '@packages/app-core/outings/model';
import {outingDate} from '@packages/app-core/outings/presentation';
import {ActionButton,IconButton} from '@/components/ui/ActionButton';
import {Input} from '@/components/ui/Field';
import {StatusNotice} from '@/components/ui/StatusNotice';
import {EventPreview} from './EventPreview';
import {useGroups} from './useGroups';
import s from './groups.module.css';

import {proposalSlot,type Replacement} from '@packages/app-core/social/groupCoordination';

type Props={
 model:ReturnType<typeof useGroups>; onSelect:(event:PickedEvent,change?:Replacement)=>void; submittingId:string|null;
 context?:{date?:string;city?:string}; plan?:OutingPlan; from:string; selectedId?:string;
 onEdit?:()=>void; onNext?:()=>void; embedded?:boolean;
};
export function GroupEventChooser({model,context,plan,onSelect,submittingId,from,selectedId,onEdit,onNext,embedded}:Props){
 const {t,i18n}=useTranslation();
 const [search,setSearch]=useState(''),[page,setPage]=useState(1),[debouncing,setDebouncing]=useState(true);
 const [replacement,setReplacement]=useState<{key:string;pick:PickedEvent;change:Replacement}>();
 const [expanded,setExpanded]=useState<string>(),[now,setNow]=useState(()=>new Date(model.store.now()));
 const [showAdvisories,setShowAdvisories]=useState(false);
 const key=groupCatalogKey(search,context),current=model.catalogKey===key;
 const proposing=!!context||from==='friends';
 const loading=debouncing||!current||model.catalogStatus==='loading'&&page===1||model.catalogStatus==='idle';
 const failed=current&&model.catalogStatus==='error';
 useEffect(()=>{
  setDebouncing(true);setExpanded(undefined);setShowAdvisories(false);
  const timer=setTimeout(()=>{setPage(1);setDebouncing(false);void model.store.catalog(search,context)},search||embedded?220:0);
  return()=>clearTimeout(timer);
 },[search,context?.date,context?.city,model.store,embedded]);
 useEffect(()=>{const timer=setInterval(()=>setNow(new Date(model.store.now())),30000);return()=>clearInterval(timer)},[]);
 const entries=useMemo(()=>!current||loading||failed?[]:catalogEntries(model.events,context,proposing,i18n.language,t,now),
  [current,loading,failed,model.events,context?.date,context?.city,proposing,i18n.language,t,now]);
 const rows=useMemo(()=>catalogRows(entries,showAdvisories),[entries,showAdvisories]);
 const reload=()=>{setPage(1);void model.store.catalog(search,context)};
 const select=(event:PickedEvent)=>{
  if(proposing&&!validPickedEvent(event,context?.date??event.outingDate,context?.city??event.city,new Date(model.store.now()))){reload();return}
  onSelect(event);
 };
 const label=!embedded&&context?[outingDate(context.date,i18n.language)||t('groups.poll'),context.city].filter(Boolean).join(' · '):undefined;
 return <>
  <section className={embedded?s.stack:s.pickerHeading}>
   {label&&<div className={s.sectionHead}><p className={s.muted}>{label}</p>
    {onEdit&&<ActionButton data-testid="group-picker-edit-context" tone="ghost" size="compact" onClick={onEdit}>{t('groups.change')}</ActionButton>}
   </div>}
   <div className={s.pickerSearch}><Search size={18} aria-hidden/>
    <Input data-testid="group-event-search" type="search" aria-label={t('groups.search')} placeholder={t('groups.search')} value={search} onChange={e=>setSearch(e.target.value)}/>
   </div>
  </section>
  {loading?<StatusNotice kind="loading" title={t('common.loading')}/>:
   failed?<StatusNotice kind="error" title={t(model.catalogError==='groups.actionForbidden'?'groups.actionForbidden':'groups.eventPickerError')}
    detail={model.catalogError&&model.catalogError!=='groups.failed'&&model.catalogError!=='groups.actionForbidden'?t(model.catalogError):undefined}
    action={reload} actionLabel={t('common.retry')} busy={model.catalogLoading}/>:
   rows.length?<div className={s.eventList}>{rows.map(row=>{
    if('advisoryCount' in row)return <ActionButton key="advisories" data-testid="group-toggle-advisories"
      type="button" tone="ghost" aria-expanded={showAdvisories} onClick={()=>setShowAdvisories(value=>!value)}>
      {showAdvisories?<ChevronUp size={18}/>:<ChevronDown size={18}/>}{t('groups.scheduleToCheck',{count:row.advisoryCount})}
    </ActionButton>;
    const {event,choices,readOnly}=row;
  const slot=proposalSlot(plan,model.user?.properties.id,event.id,model.store.now());
  const canChange=slot.canReplace&&choices.some(choice=>choice.pick.sessionId!==slot.prior?.sessionId&&!choice.closed);
  const added=!!slot.prior&&!canChange||selectedId===event.id;
  const scope=JSON.stringify([plan?.membershipId,plan?.id,plan?.revision,event.id]);
  const review=replacement?.key===scope?replacement:undefined;
  const choose=(pick:PickedEvent)=>{
    if(canChange||slot.retired){
      setReplacement({key:scope,pick,change:slot.retired?{replaceEventId:slot.retired.eventId}:{replaceSession:true}});
    }else select(pick);
  };
    const multiple=choices.length>1,open=expanded===event.id;
    const disabled=submittingId!==null||added||slot.full||!!plan?.chosenEventId;
    const buttonLabel=added?plan?'groups.alreadyProposed':'groups.selectedEvent':multiple?'eventProgram.choose':
     from==='night'?'groups.selectEvent':proposing?'groups.addProposal':'groups.share';
    const action=multiple?()=>setExpanded(open?undefined:event.id):()=>choose(choices[0]?.pick??event);
    const Icon=added||submittingId===event.id?Check:multiple?ChevronDown:Plus;
    const hint=event.checkProgram?t('groups.checkSchedule'):multiple?t('eventProgram.choose'):choices[0]?.note;
    return <div key={event.id} className={s.stack} style={{gap:6}}>
     <EventPreview title={event.title} startTime={event.checkProgram&&readOnly?undefined:choices[0]?.pick.sessionStartTime??event.startTime} imageUrl={event.bannerUrl}
      location={event.locationName} city={event.city} href={readOnly?'/events/'+event.id:undefined}
      action={readOnly?undefined:<IconButton data-testid={(from==='night'?'group-select-event-':plan?'group-propose-event-':'group-send-event-')+event.id}
       label={t(buttonLabel)+' · '+event.title} aria-busy={submittingId===event.id} aria-expanded={multiple?open:undefined}
       disabled={disabled} onClick={action}><Icon size={18}/></IconButton>}>
      {!!hint&&<span className={s.muted}>{hint}</span>}
      {readOnly&&<span className={s.state} data-testid={'group-check-program-'+event.id}>{t('groups.detailsLink')}</span>}
      {added&&<span className={s.state}>{t(plan?'groups.alreadyProposed':'groups.selectedEvent')}</span>}
     </EventPreview>
     {slot.prior&&!!slot.existingTime&&<span className={s.state}>{t('groups.currentSession',{time:slot.existingTime})}</span>}
   {review&&<>
    <p className={s.muted}>{slot.retired?t('groups.replaceUnavailable',{title:slot.retired.title||t('groups.eventUnavailable')}):t('groups.replaceSession')}</p>
    <ActionButton disabled={disabled} onClick={()=>onSelect(review.pick,review.change)}>{t('groups.saveChanges')}</ActionButton>
    <ActionButton tone="ghost" onClick={()=>setReplacement(undefined)}>{t('common.back')}</ActionButton>
   </>}
   {open&&multiple&&choices.map(choice=><ActionButton key={choice.id} tone="secondary" data-testid={'group-session-'+choice.id}
      disabled={disabled||choice.closed||!!slot.prior&&slot.prior.sessionId===choice.pick.sessionId} onClick={()=>choose(choice.pick)}>{[choice.label,choice.note].filter(Boolean).join(' · ')}</ActionButton>)}
    </div>;
   })}</div>:<div data-testid="group-event-empty" className={s.empty}>
    <p className={s.muted}>{t(search?'groups.emptySearchResults':context?.date?'groups.eventPickerEmpty':'groups.eventPickerEmptyGeneral',{night:outingDate(context?.date,i18n.language),city:context?.city??''})}</p>
    {search?<ActionButton tone="secondary" onClick={()=>setSearch('')}>{t('groups.clearSearch')}</ActionButton>:
      onNext&&<ActionButton data-testid="group-next-night" tone="secondary" onClick={onNext}>{t('eventProgram.next')}</ActionButton>}
    {onEdit&&<ActionButton data-testid="group-picker-empty-edit" tone="secondary" onClick={onEdit}>{t('groups.editNight')}</ActionButton>}
   </div>}
  {current&&!loading&&!failed&&model.catalogMore&&<ActionButton tone="ghost" disabled={model.catalogLoading} onClick={()=>{setPage(page+1);void model.store.catalog(search,context,page+1)}}>{t('outings.more')}</ActionButton>}
 </>;
}

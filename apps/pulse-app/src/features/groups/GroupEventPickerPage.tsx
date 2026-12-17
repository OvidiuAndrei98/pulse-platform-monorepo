"use client";
import {useEffect,useMemo,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {GroupEventChooser} from './GroupEventChooser';
import {useTranslation} from 'react-i18next';
import {GroupActionError} from '@packages/app-core/social/groups';
import {friendsPromptKey} from '@packages/app-core/social/friendsOutings';
import {conversationTitle} from '@packages/app-core/social/groupPresentation';
import {validPickedEvent,type PickedEvent} from '@packages/app-core/outings/model';
import {ActionButton,ActionLink} from '@/components/ui/ActionButton';
import {StatusNotice} from '@/components/ui/StatusNotice';
import {GroupPageFrame,groupPath} from './GroupManagement';
import {GroupSheet} from './GroupSheet';
import {ProposeNight} from './GroupDialogs';
import {nightDraft,saveNightDraft} from './nightDraft';
import {EventPreview} from './EventPreview';
import {isPast,type Replacement} from '@packages/app-core/social/groupCoordination';
import {useGroups} from './useGroups';
import s from './groups.module.css';

export default function GroupEventPickerPage({groupId,planId,from='chat',returnFrom='chat'}:{groupId:string;planId?:string;from?:string;returnFrom?:string}){
 const model=useGroups(groupId,planId),{t}=useTranslation(),router=useRouter(),group=model.groups.find(g=>g.id===groupId),plan=group?.outings.find(p=>p.id===planId),local=from==='night'?nightDraft(model.store,groupId):undefined;
 const [editing,setEditing]=useState(false),[attempted,setAttempted]=useState(''),[submittingId,setSubmittingId]=useState<string|null>(null),active=useRef(true),guard=useRef(false);
 const fromFriends=from==='friends',[selected,setSelected]=useState<PickedEvent>(),[proposalError,setProposalError]=useState<string>();
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 const root=groupPath(groupId),back=fromFriends?'/friends':from==='night'?root+'/outings/new?from='+encodeURIComponent(returnFrom):planId?root+'/outings/'+planId+(returnFrom==='outings'?'?from=outings':''):from==='events'?root+'/events':root;
 const context=useMemo(()=>plan?{date:plan.outingDate,city:plan.city}:local?{date:local.dates[0],city:local.city}:undefined,[plan?.outingDate,plan?.city,local?.dates[0],local?.city]);
 const closed=!!plan&&(plan.lifecycle==='cancelled'||isPast(plan,model.store.now())),canEdit=!!plan&&!closed&&!plan.locked&&plan.canChangeContext!==false&&plan.ownerId===model.user?.properties.id;
 useEffect(()=>{if(group?.status!=='accepted'||!planId||plan)return;let cancelled=false;void model.store.loadPlan(groupId,planId).finally(()=>{if(!cancelled)setAttempted(planId)});return()=>{cancelled=true}},[group?.status,!!plan,planId,groupId,model.store]);
 const add=async(event:PickedEvent,change?:Replacement)=>{if(guard.current||closed)return;
  if(fromFriends){setProposalError(undefined);setSelected(event);return}
  guard.current=true;setSubmittingId(event.id);try{
  if(from==='night'&&local){saveNightDraft(model.store,groupId,{...local,selectedEvent:event});router.replace(back);return}
  const ok=plan?await model.store.planAction(groupId,plan.id,'proposals',{eventId:event.id,sessionId:event.sessionId,revision:plan.revision,...change}):await model.store.send(groupId,event.id);
  if(ok&&active.current)router.replace(back);
 }finally{guard.current=false;if(active.current)setSubmittingId(null)}};
 const confirmProposal=async()=>{
  const actor=model.user?.properties.id;
  if(guard.current||!selected||!actor||group?.status!=='accepted')return;
  if(!validPickedEvent(selected,selected.outingDate,selected.city)){setProposalError('groups.errors.EVENT_UNAVAILABLE');return}
  guard.current=true;setSubmittingId(selected.id);setProposalError(undefined);
  try{
   const result=await model.store.proposeFriendsEvent(groupId,selected.id,selected.outingDate,selected.sessionId);
   if(!result){if(active.current)setProposalError('groups.failed');return}
   try{localStorage.setItem(friendsPromptKey(actor),'1')}catch{/* Storage is optional in private mode. */}
   if(active.current){setSelected(undefined);router.replace(root+'/outings/'+result.id+'?from=friends')}
  }catch(error){if(active.current)setProposalError(error instanceof GroupActionError?error.key:'groups.failed')}
  finally{guard.current=false;if(active.current)setSubmittingId(null)}
 };
 const title=t(fromFriends?'friendsHub.propose':from==='night'?'groups.selectEvent':planId?'groups.proposeEvent':'groups.share');
 return <GroupPageFrame model={model} groupId={groupId} title={title} back={back} testId="group-event-picker">{group=><>
 {planId&&!plan?(attempted===planId?<StatusNotice kind="error" title={t(model.error??'groups.outingUnavailable')} action={()=>void model.store.loadPlan(groupId,planId)} actionLabel={t('common.retry')}/>:<StatusNotice kind="loading" title={t('common.loading')}/>):from==='night'&&!local?<ActionLink href={back}>{t('groups.noDateCity')}</ActionLink>:closed?<p className={s.muted}>{t('groups.completed')}</p>:plan&&!plan.outingDate?<div className={s.empty}><p className={s.muted}>{t('groups.noDate')}</p><ActionLink href={back}>{t('groups.chooseNight')}</ActionLink></div>:<>
 <GroupEventChooser model={model} context={context} from={from} plan={plan} submittingId={submittingId} selectedId={local?.selectedEvent?.id}
   onSelect={add} onEdit={canEdit?()=>setEditing(true):undefined}/>
 {model.error&&<p role="alert" className={s.error}>{t(model.error)}</p>}
 {fromFriends&&selected&&<GroupSheet title={t('friendsHub.confirmProposal')} testId="friends-confirm-proposal"
  busy={submittingId!==null} onClose={()=>setSelected(undefined)} footer={<ActionButton data-testid="friends-submit-proposal"
    disabled={submittingId!==null} aria-busy={submittingId!==null} onClick={()=>void confirmProposal()}>{t('groups.directChoice')}</ActionButton>}>
  <EventPreview title={selected.title} startTime={selected.sessionStartTime??selected.startTime} imageUrl={selected.bannerUrl} location={selected.locationName}/>
  <strong>{conversationTitle(group,model.user?.properties.id,true)}</strong>
  <p className={s.muted}>{t('friendsHub.proposeHint')}</p>
  {proposalError&&<p role="alert" className={s.error}>{t(proposalError)}</p>}
 </GroupSheet>}
 {editing&&plan&&canEdit&&<ProposeNight group={group} model={model} plan={plan} onClose={()=>setEditing(false)} onSaved={()=>setEditing(false)}/>}
 </>}
 </>}</GroupPageFrame>;
}

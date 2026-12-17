"use client";
import {Check} from 'lucide-react';
import {useLayoutEffect,useEffect,useRef,useState,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import type {OutingPlan} from '@packages/app-core/outings/model';
import {GroupActionError,type GroupsStore,type FriendGroup} from '@packages/app-core/social/groups';
import {decisionState} from '@packages/app-core/social/groupPresentation';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import s from './groups.module.css';

type Attendance='yes'|'no'|'unanswered';
type Context={plan:OutingPlan;group?:FriendGroup;actor?:string;disabled?:boolean;testId:string};
export function DecisionPoll({plan,store,group,actor,onChange,disabled,testId,heading=false,action}:Context&{store?:GroupsStore;onChange:(value:Attendance)=>Promise<unknown>|void;heading?:boolean;action?:ReactNode}){
 const {t}=useTranslation(),state=decisionState(plan,actor,{group}),scope=[group?.id,group?.membershipId,group?.joinedAt,plan.id,plan.decisionRound,actor].join(':');
 const current:Attendance=state.current==='yes'||state.current==='no'?state.current:'unanswered';
 const {selected,pending,failed,toggle,retry}=useAttendanceResponse(scope,current,state.canVote&&!!plan.chosenEventId,!!disabled,onChange);
 const owner=useRef({});
 useLayoutEffect(()=>{
  if(!actor||!store||!group)return;
  store.previewAttendance(group,plan,actor,pending?selected:undefined,owner.current);
  return ()=>store.previewAttendance(group,plan,actor,undefined,owner.current);
 },[store,scope,pending,selected]);
 const choices=state.choices.filter(choice=>choice.value!=='maybe'),question=t('groups.comingQuestion');
 return <section className={s.decisionPoll} data-testid={testId} data-value={current==='unanswered'?'':current} aria-label={question}>
  {heading&&<div className={s.pollHeading}><h2>{t('groups.yourResponse')}</h2></div>}
  <div className={s.attendanceBar}><div className={s.attendanceActions+" "+s.answerTrack} data-answer={selected} role="group" aria-label={question}>{choices.map(choice=>{const active=selected===choice.value,label=t(choice.value==='yes'?'groups.comingYes':'groups.comingNo');return <button type="button" className={s.attendanceChoice} key={choice.value} data-testid={testId+'-'+choice.value} aria-pressed={active} aria-label={active?label+' · '+t('groups.withdrawResponse'):label} disabled={!state.canVote||!!disabled&&!pending} onClick={()=>toggle(choice.value as 'yes'|'no')}>
   {active&&<Check size={15} aria-hidden/>}{label}
  </button>})}</div>{action&&<span className={s.responseAction}>{action}</span>}</div>
  {failed&&<p className={s.error} role="alert">{t(failed)} {retry&&<button type="button" onClick={retry}>{t("common.retry")}</button>}</p>}
 </section>;
}

/** Only one server write runs at a time. Further taps replace the queued intent;
 * a failed write restores the last acknowledged selection instead of hiding it. */
function useAttendanceResponse(scope:string,current:Attendance,enabled:boolean,busy:boolean,onChange:(value:Attendance)=>Promise<unknown>|void){
 const [desired,setDesired]=useState<Attendance>(),[failed,setFailed]=useState(''),[cycle,setCycle]=useState(0);
 const lastFailure=useRef<Attendance|undefined>(undefined);
 const ref=useRef({scope,confirmed:current,desired:undefined as Attendance|undefined,running:false,alive:true});
 const latest=useRef({enabled,busy,onChange});latest.current={enabled,busy,onChange};
 if(ref.current.scope===scope&&!ref.current.running&&ref.current.desired===undefined)ref.current.confirmed=current;
 useEffect(()=>{ref.current={scope,confirmed:current,desired:undefined,running:false,alive:true};setDesired(undefined);setFailed('');return()=>{ref.current.alive=false}},[scope]);
 useEffect(()=>{
  const state=ref.current;if(state.scope!==scope||!state.alive||state.running||state.desired===undefined||latest.current.busy)return;
  if(!latest.current.enabled){state.desired=undefined;setDesired(undefined);return}
  if(state.desired===state.confirmed){state.desired=undefined;setDesired(undefined);return}
  const value=state.desired;state.running=true;
  void(async()=>{
   try{
    const result=await latest.current.onChange(value);
    if(!state.alive||state!==ref.current)return;
    if(result===false||result===undefined)throw new Error('RESPONSE_NOT_SAVED');
    state.confirmed=value;
   }catch(error){
    if(!state.alive||state!==ref.current)return;
    const key=error instanceof GroupActionError?error.key:'groups.responseSaveError';
    const invalidContext=['groups.responseContextChanged','groups.contextStale','groups.accessLost','groups.sessionEnded','groups.invitationPending'].includes(key);
    if(state.desired===value||invalidContext){state.desired=undefined;setDesired(undefined);lastFailure.current=invalidContext?undefined:value;setFailed(key)}
   }finally{
    state.running=false;
    if(!state.alive||state!==ref.current)return;
    if(state.desired===state.confirmed){state.desired=undefined;setDesired(undefined)}
    setCycle(generation=>generation+1);
   }
  })();
 },[scope,desired,busy,enabled,cycle]);
 const toggle=(value:'yes'|'no')=>{const state=ref.current;if(!latest.current.enabled||latest.current.busy&&!state.running&&state.desired===undefined)return;const selected=state.desired??state.confirmed;state.desired=selected===value?'unanswered':value;setFailed('');setDesired(state.desired)};
 return {selected:desired??current,pending:desired!==undefined,failed,toggle,retry:!lastFailure.current?undefined:()=>{if(!enabled||busy||ref.current.scope!==scope)return;ref.current.desired=lastFailure.current;setDesired(lastFailure.current);setFailed('')}};
}

/** Independent support for an event; choosing the destination is a separate owner action. */
export function EventPreference({plan,group,actor,eventId,onChange,disabled,testId}:Context&{eventId:string;onChange:(supported:boolean)=>Promise<unknown>|void}){
 const {t}=useTranslation(),state=decisionState(plan,actor,{group,eventId}),support=state.choices.find(choice=>choice.value==='yes')!;
 const current=state.current==='yes'?'yes':'unanswered';
 const {selected,pending,failed,toggle}=useAttendanceResponse([plan.id,plan.decisionRound,eventId,actor].join(':'),current,state.canVote,!!disabled,answer=>onChange(answer==='yes'));
 return <div className={s.eventPreference} data-testid={testId} data-value={current==='yes'?'yes':''}>
  <div className={s.supportRow}><button type="button" className={s.preferenceChoice} data-testid={testId+'-toggle'} aria-pressed={selected==='yes'} disabled={!state.canVote||!!disabled&&!pending} onClick={()=>toggle('yes')}>
   {t('groups.wouldGo')}
  </button>
   {!!support.members.length&&<><span className={s.choiceAvatars} aria-hidden>{support.members.slice(0,3).map(member=><MemberAvatar key={member.userId} name={member.username} uri={member.avatarUrl} userId={member.userId}/>)}</span><span className={s.choiceCount}>{support.count}</span></>}
  </div>
  {failed&&<p className={s.error} role="alert">{t(failed)}</p>}
 </div>;
}

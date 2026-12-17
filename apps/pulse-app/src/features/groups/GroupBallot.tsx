"use client";
import {Check} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import b from './groupBallot.module.css';
import {useRef,type ReactNode} from 'react';
import {chooseProposal,confirmedSelection,saveComparison,type Selection} from '@packages/app-core/social/groupComparison';
import type {OutingPlan} from '@packages/app-core/outings/model';
import {ChatBallot,type ChatBallotProps} from './ChatBallot';

type Page={
 selection:Selection;setSelection:(value:Selection)=>void;menu:(option:OutingPlan['options'][number])=>ReactNode;
};
export function GroupBallot({page,...props}:ChatBallotProps & {page?:Page}) {
 return page?<OutingBallot {...props} page={page}/>:<ChatBallot {...props}/>;
}

function OutingBallot({ballot,store,groupId,plan,actor,busy,onEvent,page}:ChatBallotProps & {page:Page}) {
 const {t:copy}=useTranslation();
 const pending=useRef(false);
 const {selection:state,setSelection:update}=page;
 const selected=confirmedSelection(ballot,state.choice);
 const blocked=busy||!!state.pending;
 const submit=async(key:string)=>{
  if(blocked||pending.current)return;
  pending.current=true;
  update({...state,pending:true,error:undefined});
  const error=await saveComparison(store,groupId,plan.id,actor,ballot,key,'vote');
  pending.current=false;
  update({error});
 };
 const error=state.error??(state.choice&&!selected?'groups.responseContextChanged':undefined);
 const pick=(key:string)=>{if(!blocked)update(chooseProposal(ballot,key))};

 return <section className={b.page} data-testid={'group-ballot-'+plan.id} aria-busy={state.pending}>
  {ballot.options.map(({option,key,voters,supported,canVote,price,venue,proposer,count})=>{
   const checked=key===selected?.key;
   const source=proposer?copy('groups.ballotProposed',{name:proposer.username,event:option.title}):'';
   const choose=ballot.canDecide&&<button type="button" role="radio" data-testid={'group-destination-'+option.eventId} aria-checked={checked} aria-label={copy('groups.pickEvent',{event:option.title})} disabled={blocked} onClick={()=>pick(key)} className={b.pick}><span>{checked&&<Check size={18}/>}</span></button>;
   const vote=<button type="button" data-testid={'group-preference-'+option.eventId+'-toggle'} aria-label={copy('groups.eventYes')+' · '+option.title} aria-pressed={supported} disabled={blocked||!canVote} onClick={()=>void submit(key)} className={b.hit}><span data-testid={'group-preference-'+option.eventId} data-value={supported?'yes':''}>{supported&&<Check size={14}/>}{copy('groups.eventYes')}</span></button>;
   const amount=price&&<span className={b.price}>{price}</span>;
   return <div key={key} data-testid={'group-proposal-'+option.eventId} data-selected={checked} className={b.tile}>
    <button type="button" aria-label={[option.title,venue,price,source].filter(Boolean).join(', ')} title={source} data-testid={'group-option-open-'+option.eventId} className={b.photo} onClick={()=>onEvent(option.eventId)}>
     {option.imageUrl&&<img alt="" src={option.imageUrl} onError={e=>{e.currentTarget.hidden=true}}/>}
    </button>
    <div className={b.line}>{amount}<div className={b.tools}>{page.menu(option)}{choose}</div></div>
    <div className={b.copy}><div><strong>{option.title}</strong><small>{venue}</small></div></div>
    <div className={b.line}>
     <div className={b.voters}>{voters.slice(0,3).map(v=><span key={v.userId}><MemberAvatar name={v.username} uri={v.avatarUrl} userId={v.userId}/></span>)}<span>{count}</span></div>
     {vote}
    </div>
   </div>;
  })}
  {state.pending&&<div role="status" className={b.note}>{copy('common.loading')}</div>}
  {!!error&&<p role="alert" className={b.error}>{copy(error)}</p>}
  {ballot.canDecide&&<p className={b.note}>{copy('groups.ballotAfter')}</p>}
 </section>;
}

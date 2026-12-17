import React,{useState} from 'react';
import {View} from 'react-native';
import {Text} from '../ui/Text';
import {FormInput} from '../ui/FormInput';
import {ActionButton} from '../ui/ActionButton';
import {usePreferences} from '../usePreferences';
import {groupStyles as s} from './GroupsScreen';
import {coordination,meetingClock,meetingDraft,saveCoordination,type CoordinationProps,type PlanEdit} from '@packages/app-core/social/groupCoordination';
import {groupNightDate} from '@packages/app-core/social/groupPresentation';
import {historySummary} from '@packages/app-core/social/groupCollections';

export function OutingCoordination(props:CoordinationProps){
 const {plan,store,actor,open,busy,groupId}=props;
 const {copy:t,language}=usePreferences();
 const [showArrival,setShowArrival]=useState(false);
 const [mode,setMode]=useState<PlanEdit>();
 const [text,setText]=useState(''),[clock,setClock]=useState('');
 const [saving,setSaving]=useState(false),[error,setError]=useState('');
 const now=store.now(),rights=coordination(plan,actor,now);
 const {member,arrival,current}=rights;
 const begin=(action:PlanEdit)=>{
   setText(action==='rename'?plan.title:plan.meetingPoint??'');
   setClock(meetingClock(plan));
   setMode(action);
   setError('');
   store.resetContextFeedback();
 };
 const save=async()=>{
   if(!mode||saving||busy)return;
   setSaving(true);
   try{
     const result=await saveCoordination(props,mode,text,clock);
     if(!result){
       setError(store.getSnapshot().contextError??store.getSnapshot().error??'groups.contextStale');
       return;
     }
     setMode(undefined);
     if((mode==='replace'||mode==='separate')&&typeof result==='object'&&'id' in result&&typeof result.id==='string')open(result.id);
   }finally{setSaving(false)}
 };
 const button=(label:string,press:()=>void,disabled=false,key=label)=><ActionButton key={key} title={label} disabled={busy||disabled} size="compact" tone="secondary" onPress={press}/>;
 const note=(text:string,key=text)=><Text key={key} style={s.muted}>{text}</Text>;
 const field=(name:string,value:string,update:(value:string)=>void,max:number)=><FormInput accessibilityLabel={name} placeholder={name} value={value} onChangeText={update} maxLength={max} autoCorrect={false}/>;
 const conflict=store.getSnapshot().contextConflict;
 const declaration=t(plan.declaredTicket?'groups.withdrawDeclaration':'groups.externalDeclaration');
 const meeting=[plan.meetingPoint,meetingClock(plan)].filter(Boolean).join(' · ');
 const otherNight=rights.separate?t('groups.differentNight',{date:groupNightDate(rights.separate,language,now)}):'';
 return <>
   {!current&&note(historySummary(plan,t))}
   {plan.predecessorId&&button(t('groups.originalPlan'),()=>open(plan.predecessorId!))}
   {plan.successorId&&button(t('groups.newPlan'),()=>open(plan.successorId!))}
   {current&&plan.locked&&note(t(plan.lockReason==='payment'?'groups.pendingLock':plan.lockReason==='checking'?'groups.verifyingAccess':'groups.planLocked'))}
   {rights.candidates.map(item=>rights.canPickDate
     ?button(groupNightDate(item.date,language,now),()=>void store.planAction(groupId,plan.id,'date',{date:item.date,revision:plan.revision}),false,item.date)
     :note(groupNightDate(item.date,language,now),item.date))}
   {current&&meeting&&note(meeting)}
   {current&&plan.members.filter(m=>m.status==='accepted'&&m.arrivalStatus&&m.arrivalStatus!=='not_set'&&m.attendance!=='no')
     .map(m=>note(m.username+' · '+t('plan.'+m.arrivalStatus),m.userId))}
   {mode?<View style={{gap:10}}>
     {mode==='meeting'&&<>
       {field(t('plan.place'),text,setText,160)}
       {field(t('plan.meetingTime')+' (HH:mm)',clock,setClock,5)}
       {!meetingDraft(plan,text,clock)&&note(t('plan.invalidMeeting'))}
     </>}
     {mode==='rename'&&field(t('groups.renameNight'),text,setText,80)}
     {mode==='declare'&&!plan.declaredTicket&&note(t('groups.declarationNotice'))}
     {mode==='replace'&&note(t('groups.successorConfirm'))}
     {mode==='separate'&&note(t('groups.noChangeToTickets'))}
     {!!error&&note(t(error))}
     {conflict&&button(t('groups.viewOuting'),()=>open(conflict))}
     {button(mode==='declare'?declaration:mode==='replace'?t('groups.successor'):mode==='separate'?otherNight:t('groups.save'),save,
       saving||!rights[mode]||mode==='meeting'&&!meetingDraft(plan,text,clock)||mode==='rename'&&(!text.trim()||text.trim()===plan.title))}
     {button(t('common.back'),()=>setMode(undefined),saving)}
   </View>:<>
     {rights.replace&&button(t('groups.successor'),()=>begin('replace'))}
     {rights.separate&&button(otherNight,()=>begin('separate'))}
     {rights.declare&&button(declaration,()=>begin('declare'))}
     {(rights.rename||rights.meeting||arrival.length>0)&&<View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
       {rights.rename&&button(t('groups.renameNight'),()=>begin('rename'))}
       {rights.meeting&&button(t('plan.meetup'),()=>begin('meeting'))}
       {arrival.length>0&&button(t('plan.myStatus'),()=>setShowArrival(!showArrival))}
     </View>}
     {showArrival&&arrival.length>0&&<>
       {note(t('plan.statusHint'))}
       {arrival.map(status=>button(t('plan.'+status),()=>void store.planAction(groupId,plan.id,'arrival',{status}),status===(member?.arrivalStatus??'not_set'),status))}
     </>}
   </>}
 </>;
}

"use client";
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {ArrowLeft,Bell,BellOff,CalendarDays,ChevronRight,Image as ImageIcon,LogOut,MoreHorizontal,Plus,ShieldCheck,UserRoundCog,Trash2} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {GROUP_MEMBER_LIMIT,type FriendGroup} from '@packages/app-core/social/groups';
import {ArrowUpRight} from 'lucide-react';
import {collectionPeriods,groupNameInput,groupOutingRows,sharedCover,type CollectionPeriod} from '@packages/app-core/social/groupCollections';
import {GlassSegmentedControl} from '@/components/ui/GlassSegmentedControl';
import {GroupMemberCaption} from './GroupRows';
import {ActionButton,ActionLink} from '@/components/ui/ActionButton';
import {Input} from '@/components/ui/Field';
import {GroupSheet} from './GroupSheet';
import {StatusNotice} from '@/components/ui/StatusNotice';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import info from './groupInfo.module.css';
import {MonthHeading,OutingRow,SharedPoster,SharedSources} from './GroupCollectionRows';
import {GroupEventReference} from './GroupEventReference';
import collection from './groupCollections.module.css';
import {conversationTitle,groupLeaveRestriction,infoTiles,groupSharedEventReferences} from '@packages/app-core/social/groupPresentation';
import {ActionMenu} from './ActionMenu';
import {useGroups} from './useGroups';
import s from './groups.module.css';

type Model=ReturnType<typeof useGroups>;
export const groupPath=(id:string)=>'/groups/'+id;
export const pickerPath=(id:string,from='chat',planId?:string)=>groupPath(id)+'/events/select?'+new URLSearchParams({from,...(planId?{planId}:{})});
const listScroll=new Map<string,number>();
export function ScrollMemory({scope,ready}:{scope:string;ready:boolean}){
 const restored=useRef('');useLayoutEffect(()=>{if(ready&&restored.current!==scope){restored.current=scope;window.scrollTo(0,listScroll.get(scope)??0)}},[scope,ready]);useLayoutEffect(()=>()=>{listScroll.set(scope,window.scrollY)},[scope]);return null;
}
export function GroupPageFrame({model,groupId,title,back,children,testId,action,hideHeader=false,details=false}:{model:Model;groupId:string;title:string;back:string;children:(group:FriendGroup)=>ReactNode;testId:string;action?:ReactNode;hideHeader?:boolean;details?:boolean}){
 const {t}=useTranslation(),group=model.groups.find(g=>g.id===groupId);
 return <main className={details?info.page:s.page} data-testid={testId}>{!hideHeader&&<header className={details?info.header:s.header}><ActionLink data-testid="group-page-back" scroll={false} className={s.circle} tone="secondary" href={back} aria-label={t('common.back')}><ArrowLeft size={20}/></ActionLink><h1>{title}</h1>{action}</header>}
 {!model.ready||model.loading&&!group?<StatusNotice kind="loading" title={t('common.loading')}/>:!model.user?<ActionLink href={'/login?returnTo='+encodeURIComponent(groupPath(groupId))}>{t('groups.sessionEnded')}</ActionLink>:!group||model.revoked.includes(groupId)?<StatusNotice kind="error" title={t(model.error??'groups.accessLost')} action={()=>void model.store.load(groupId)} actionLabel={t('common.retry')}/>:group.status!=='accepted'?<ActionLink href={groupPath(groupId)}>{t('groups.invited')}</ActionLink>:children(group)}
 </main>;
}
type Member=FriendGroup['members'][number];
type Dialog={kind:'rename'|'invite'|'leave'}|{kind:'remove'|'transfer';member:Member};
export default function GroupInfo({groupId}:{groupId:string}){
 const model=useGroups(groupId),{t,i18n}=useTranslation(),[dialog,setDialog]=useState<Dialog|null>(null),root=groupPath(groupId);
 const router=useRouter(),pageGeneration=useRef(0);
 const actor=model.user?.properties.id,group=model.groups.find(g=>g.id===groupId);
 const membership=group?.membershipId??group?.joinedAt,scope=groupId+':'+(actor??'')+':'+membership;
 const [muteDraft,setMuteDraft]=useState<{scope:string;muted:boolean}|null>(null);
 const [muteError,setMuteError]=useState<{scope:string;key:string;muted:boolean}|null>(null);
 const [fullName,setFullName]=useState(false);
 useEffect(()=>()=>{pageGeneration.current++},[groupId,actor]);
 // The store revokes the group and unmounts the dialog before leave resolves.
 const leave=async()=>{
  if(!group||groupLeaveRestriction(group,actor))return false;
  const generation=pageGeneration.current;
  const ok=await model.store.action(groupId,{action:'leave'});
  if(ok&&generation===pageGeneration.current)router.replace('/groups');
  return !!ok;
 };
 const toggleMute=async(muted:boolean)=>{
  if(model.busy||muteDraft?.scope===scope)return;
  setMuteError(null);
  setMuteDraft({scope,muted});
  try{
   const ok=await model.store.action(groupId,{action:'mute',muted});
   if(!ok)setMuteError({scope,muted,key:model.store.getSnapshot().error??'groups.failed'});
  }
  finally{setMuteDraft(current=>current?.scope===scope?null:current)}
 };
 const canEdit=!!actor&&model.ready&&group?.status==='accepted'&&group.ownerId===actor&&!model.revoked.includes(groupId);
 useEffect(()=>{setDialog(null)},[groupId,actor,membership,group?.status,canEdit]);
 const edit=canEdit?<button type="button" className={info.action} data-testid="group-rename" aria-label={t('groups.renameTitle')} onClick={()=>setDialog({kind:'rename'})}>{t('groups.infoEdit')}</button>:undefined;
 return <GroupPageFrame model={model} groupId={groupId} title={t('groups.groupDetails')} back={root} testId="group-info" action={edit} details>{group=>{
  const accepted=group.members.filter(member=>member.status==='accepted'),pending=group.members.filter(member=>member.status==='pending');
  const muted=muteDraft?.scope===scope?muteDraft.muted:group.muted;
  const tiles=infoTiles(group,i18n.language,t),name=conversationTitle(group,actor,true);
  const ordered=[...accepted].sort((a,b)=>Number(b.userId===actor)-Number(a.userId===actor));
  const faces=ordered.slice(0,2).reverse();
  const row=(member:Member)=>{
   const invited=member.status==='pending',mine=member.userId===actor;
   return <div className={info.person} data-testid={'group-member-'+member.userId} key={member.userId}>
    <MemberAvatar name={member.username} uri={member.avatarUrl} userId={member.userId}/>
    <div className={info.handle}><strong>{mine?t('groups.infoMe'):member.username}</strong>{invited&&<small>{t('groups.pending')}</small>}</div>
    {!invited&&member.userId===group.ownerId&&<small>{t('groups.infoAdmin')}</small>}
    {canEdit&&!mine&&<ActionMenu key={member.status} testId={'group-member-menu-'+member.userId} label={t('groups.infoMemberActions',{name:member.username})} icon={<MoreHorizontal size={19}/>} items={[
     ...(!invited?[{key:'transfer',testId:'group-transfer-'+member.userId,label:t('groups.transfer'),icon:<UserRoundCog size={18}/>,onSelect:()=>setDialog({kind:'transfer',member})}]:[]),
     {key:'remove',testId:'group-remove-'+member.userId,icon:<Trash2 size={18}/>,destructive:true,label:t(invited?'groups.cancelInvitation':'groups.removeMember',{name:member.username}),onSelect:()=>setDialog({kind:'remove',member})}
    ]}/>}
   </div>;
  };
  return <><ScrollMemory scope={scope+':info'} ready/>
  <section className={info.identity}>
   <div className={info.faces} aria-hidden>{faces.map(m=><MemberAvatar key={m.userId} name={m.username} userId={m.userId} uri={m.avatarUrl}/>)}</div>
   <div className={info.handle}>
    <h2><button type="button" data-testid="group-info-name" title={name} aria-expanded={fullName} onClick={()=>setFullName(value=>!value)}>{name}</button></h2>
    <small><GroupMemberCaption group={group}/></small>
   </div>
  </section>
  <div className={info.tiles}>
   <Link data-testid="group-info-outings" className={info.tile} scroll={false} href={root+'/outings?from=info'}>
    <ArrowUpRight aria-hidden size={21}/>{tiles.calendar?<span className={info.calendar}>{tiles.calendar.weekday} <b>{tiles.calendar.day}</b></span>:<CalendarDays aria-hidden size={36}/>}
    <strong>{t('groups.outings').replace(' ','\n')}</strong>{tiles.plans&&<small>{tiles.plans}</small>}
   </Link>
   <Link data-testid="group-info-events" className={info.tile} scroll={false} href={root+'/events?from=info'}>
    <ArrowUpRight aria-hidden size={21}/>{tiles.posters.length?<span aria-hidden className={info.posters}>{tiles.posters.map((uri,i)=><span className={info.poster} key={i+':'+uri}>
     <ImageIcon size={20}/>{uri&&<img src={uri} alt="" onError={e=>{e.currentTarget.hidden=true}}/>}
    </span>)}</span>:<ImageIcon aria-hidden size={36}/>}
    <strong>{t('groups.sentEvents').replace(' ','\n')}</strong>{tiles.events&&<small>{tiles.events}</small>}
   </Link>
  </div>
  <section className={info.section} data-testid="group-accepted-members">
   <div className={info.sectionHead}><h2>{t('groups.infoMembers')}</h2>
    {canEdit&&<button type="button" className={info.action} data-testid="group-invite" aria-label={t('groups.inviteFriends')} disabled={group.members.length>=GROUP_MEMBER_LIMIT} onClick={()=>setDialog({kind:'invite'})}>{t('groups.infoInvite')}</button>}
   </div>
   <div className={info.panel}>
    {ordered.map(row)}
    {!!pending.length&&<div data-testid="group-pending-invitations">{pending.map(row)}</div>}
   </div>
   {canEdit&&group.members.length>=GROUP_MEMBER_LIMIT&&<p className={info.hint}>{t('groups.inviteLimit',{count:GROUP_MEMBER_LIMIT})}</p>}
  </section>
  <section className={info.panel+' '+info.settings}>
   <button data-testid="group-info-mute" type="button" role="switch" aria-checked={!muted} aria-label={t('groups.notifications')} disabled={model.busy||muteDraft?.scope===scope} className={info.setting} onClick={()=>void toggleMute(!muted)}>
    {muted?<BellOff size={20}/>:<Bell size={20}/>}<span>{t('groups.notifications')}</span><i className={info.toggle} aria-hidden/>
   </button>
   {muteError?.scope===scope&&!dialog&&<p className={s.error} role="alert">{t(muteError.key)} <button type="button" className={info.action} onClick={()=>void toggleMute(muteError.muted)}>{t('common.retry')}</button></p>}
   <details><summary data-testid="group-info-privacy" className={info.setting}><ShieldCheck size={20}/><span>{t('groups.privacyTitle')}</span><ChevronRight size={17}/></summary><p className={info.hint} data-testid="group-history-visibility">{t('groups.infoHistory')}</p><p className={info.hint}>{t('groups.privacy')}</p></details>
  </section>
  <button type="button" data-testid="group-leave" className={info.setting+' '+info.danger} onClick={()=>setDialog({kind:'leave'})}><LogOut size={18}/>{t('groups.leave')}</button>
  {dialog&&(dialog.kind==='leave'||canEdit)&&<GroupActionDialog key={scope+':'+dialog.kind+('member'in dialog?dialog.member.userId:'')} group={group} model={model} dialog={dialog} onLeave={leave} onClose={()=>setDialog(null)}/>}</>;
 }}</GroupPageFrame>;
}
function GroupActionDialog({group,model,dialog,onClose,onLeave}:{group:FriendGroup;model:Model;dialog:Dialog;onLeave?:()=>Promise<boolean>;onClose:()=>void}){
 const {t}=useTranslation(),[name,setName]=useState(group.name),[search,setSearch]=useState(''),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),active=useRef(true),sending=useRef(false),input=useRef<HTMLInputElement>(null);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 useEffect(()=>{if(dialog.kind==='invite')void model.store.loadFriends()},[dialog.kind,model.store]);
 const original='member'in dialog?dialog.member:undefined,member=group.members.find(m=>m.userId===original?.userId);
 const changed=!!original&&(!member||member.status!==original.status||member.userId===group.ownerId);
 const pending=member?.status==='pending',owner=group.ownerId===model.user?.properties.id,eligible=model.friends.filter(f=>!group.members.some(m=>m.userId===f.id)),capacity=GROUP_MEMBER_LIMIT-group.members.length;
 const title=t(dialog.kind==='rename'?'groups.renameTitle':dialog.kind==='invite'?'groups.inviteFriends':dialog.kind==='leave'?'groups.leave':dialog.kind==='transfer'?'groups.transfer':pending?'groups.cancelInvitation':'groups.removeMember',{name:member?.username});
 const leaveRestriction=dialog.kind==='leave'?groupLeaveRestriction(group,model.user?.properties.id):null;
 const forbidden=dialog.kind!=='leave'&&(!owner||changed);
 const invalid=forbidden||!!leaveRestriction||dialog.kind==='rename'&&(!name.trim()||name.trim()===group.name)||dialog.kind==='invite'&&(model.friendsLoading||!!model.friendsError||!selected.length||selected.length>capacity||selected.some(id=>!eligible.some(f=>f.id===id)));
 const save=async()=>{if(sending.current||invalid)return;sending.current=true;setBusy(true);setError(null);try{let ok=false;
  if(dialog.kind==='invite'){ok=true;for(const userId of selected){if(!await model.store.action(group.id,{action:'invite',userId})){ok=false;break}if(active.current)setSelected(ids=>ids.filter(id=>id!==userId))}}
  else if(dialog.kind==='leave')ok=!!(await onLeave?.());
  else ok=!!await model.store.action(group.id,dialog.kind==='rename'?{action:'rename',name:name.trim()}:{action:dialog.kind==='transfer'?'transfer-admin':'remove',userId:member!.userId});
  if(!active.current)return;if(ok)onClose();else setError(model.store.getSnapshot().error??'groups.failed');
 }finally{sending.current=false;if(active.current)setBusy(false)}};
 return <GroupSheet panelClassName={dialog.kind==='rename'?info.rename:undefined} onClose={onClose} title={title} testId={'group-dialog-'+dialog.kind} busy={busy} dirty={dialog.kind==='rename'&&name!==group.name||dialog.kind==='invite'&&selected.length>0} initialFocusRef={dialog.kind==='rename'?input:undefined} footer={<ActionButton data-testid="group-dialog-save" tone={['leave','remove'].includes(dialog.kind)?'danger':'primary'} aria-busy={busy} disabled={busy||invalid} onClick={()=>void save()}>{t(dialog.kind==='rename'?'groups.save':dialog.kind==='invite'?'groups.inviteFriends':dialog.kind==='leave'?'groups.leave':dialog.kind==='transfer'?'groups.transfer':pending?'groups.cancelInvitation':'groups.remove')}</ActionButton>}>
 {dialog.kind==='rename'?<Input bare ref={input} data-testid="group-rename-name"
   className={info.nameField} placeholder={t('groups.name')} aria-label={t('groups.name')}
   value={name} readOnly={busy} enterKeyHint="done" onChange={e=>setName(groupNameInput(e.target.value))} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)void save()}}/>:dialog.kind==='invite'?<><p className={info.hint} data-testid="group-invite-history">{t('groups.infoHistory')}</p><Input data-testid="group-invite-search" type="search" aria-label={t('groups.inviteSearch')} placeholder={t('groups.inviteSearch')} value={search} onChange={e=>setSearch(e.target.value)}/>{model.friendsLoading&&!eligible.length?<StatusNotice kind="loading" title={t('common.loading')}/>:model.friendsError?<StatusNotice kind="error" title={t(model.friendsError)} action={()=>void model.store.loadFriends()} actionLabel={t('common.retry')}/>:eligible.filter(f=>f.username.toLowerCase().includes(search.toLowerCase())).map(friend=><label className={s.member} key={friend.id}><MemberAvatar name={friend.username} uri={friend.avatarUrl} userId={friend.id}/><span>{friend.username}</span><input data-testid={'group-invite-friend-'+friend.id} type="checkbox" checked={selected.includes(friend.id)} disabled={busy||!selected.includes(friend.id)&&selected.length>=capacity} onChange={()=>setSelected(ids=>ids.includes(friend.id)?ids.filter(id=>id!==friend.id):[...ids,friend.id])}/></label>)}{!model.friendsLoading&&!model.friendsError&&!eligible.filter(f=>f.username.toLowerCase().includes(search.toLowerCase())).length&&<p className={s.muted}>{t(search?'groups.inviteNoMatches':model.friends.length?'groups.inviteEmpty':'groups.infoNoFriends')}</p>}</>:<p className={s.muted}>{t(dialog.kind==='leave'?leaveRestriction??'groups.leaveConfirm':dialog.kind==='transfer'?'groups.transferConfirm':pending?'groups.confirmCancelInvite':'groups.confirmRemove',{name:member?.username})}</p>}
 {forbidden&&<p className={s.error}>{t(changed?'groups.infoJoinChanged':'groups.actionForbidden')}</p>}{error&&<p className={s.error} role="alert">{t(error)}</p>}</GroupSheet>;
}
const collectionPeriodsByScope=new Map<string,CollectionPeriod>();
export function GroupContentList({groupId,kind,from='info'}:{groupId:string;kind:'outings'|'events';from?:string}){
 const model=useGroups(groupId),{t,i18n}=useTranslation(),root=groupPath(groupId),outings=kind==='outings';
 const group=model.groups.find(g=>g.id===groupId),actor=model.user?.properties.id;
 const scope=[actor,root,kind,group?.membershipId,group?.joinedAt,group?.visibleAfterSeq].join(':');
 const [period,setPeriod]=useState<CollectionPeriod>('upcoming');
 const [source,setSource]=useState<string>(),[invite,setInvite]=useState(false);
 const status=(outings?model.historyStatus:model.collectionStatus)[groupId]??'idle';
 const error=(outings?model.historyError:model.collectionError)[groupId],more=(outings?model.historyMore:model.collectionMore)[groupId];
 const load=(older=false)=>outings?model.store.loadHistory(groupId,older):model.store.collection(groupId,older);
 const accepted=!!actor&&model.ready&&group?.status==='accepted'&&!model.revoked.includes(groupId);
 useEffect(()=>{if(accepted)void load()},[scope,accepted,model.store]);
 useLayoutEffect(()=>{setPeriod(collectionPeriodsByScope.get(scope)??'upcoming');setSource(undefined);setInvite(false)},[scope]);
 const plans=outings?groupOutingRows(group,i18n.language,t,model.store.now()):[];
 const rows=plans.filter(row=>row.past===(period==='past'));
 useEffect(()=>{
  if(accepted&&outings&&status==='success'&&more&&!error&&!rows.length)void load(true);
 },[scope,accepted,outings,status,more,error,rows.length,plans.length,period]);
 const shared=useMemo(()=>groupSharedEventReferences(model.collection[groupId]??[],group),
   [model.collection[groupId],group?.visibleAfterSeq,group?.joinedAt,group?.status]);
 const covers=useMemo(()=>shared.map(item=>sharedCover(item,i18n.language,t,!!more)),[shared,i18n.language,t,more]);
 const detail=shared.find(item=>item.id===source||item.sources?.some(m=>m.id===source));
 const count=outings?rows.length:shared.length;
 const title=t(outings?'groups.outings':'groups.sentEvents');
 const create=outings?root+'/outings/new?from=outings':pickerPath(groupId,'events');
 const createLabel=t(outings?'groups.propose':'groups.findEvent');
 const change=(next:CollectionPeriod)=>{collectionPeriodsByScope.set(scope,next);setPeriod(next)};
 return <GroupPageFrame model={model} groupId={groupId} title={title} details
   back={root+(from==='chat'?'':'/info')} testId={'group-'+kind+'-page'}
   action={accepted?<ActionLink data-testid={outings?'group-new-night':'group-shared-find'} className={s.circle}
     tone="secondary" href={create} aria-label={createLabel}><Plus size={20}/></ActionLink>:undefined}>
  {group=><div className={collection.list}>
   <ScrollMemory key={scope+period} scope={scope+period} ready={status==='success'||count>0}/>
   {outings&&<div className={collection.period}>
     <GlassSegmentedControl value={period} label={title} options={collectionPeriods(t)} onChange={change}/>
   </div>}
   {status==='error'?<StatusNotice kind="error" title={t(error??(outings?'groups.historyLoadFailed':'groups.collectionLoadFailed'))}
     action={()=>void load(!!more)} actionLabel={t('common.retry')}/>:!count&&(status==='idle'||status==='loading')?<StatusNotice kind="loading" title={t('common.loading')}/>:null}
   {!count&&status==='success'&&!more&&<div className={s.empty} data-testid="group-content-empty">
     <h2>{t(outings?period==='past'?'groups.infoNoPast':'groups.outingsEmpty':'groups.eventsEmpty')}</h2>
     {(!outings||period==='upcoming')&&<>
       <p className={s.muted}>{t(outings?'groups.outingsEmptyHint':'groups.eventsEmptyHint')}</p>
       <ActionLink data-testid="group-empty-action" href={create}>{createLabel}</ActionLink>
       {actor===group.ownerId&&group.members.length<GROUP_MEMBER_LIMIT&&<ActionButton tone="ghost" onClick={()=>setInvite(true)}>{t('groups.inviteFriends')}</ActionButton>}
     </>}
   </div>}
   {outings?rows.map((row,index)=><div key={row.plan.id}>
     {row.month?.key!==rows[index-1]?.month?.key&&<MonthHeading month={row.month}/>}
     <OutingRow row={row} href={root+'/outings/'+row.plan.id+'?from=outings&origin='+(from==='chat'?'chat':'info')}
       picker={pickerPath(groupId,'outing',row.plan.id)+'&returnFrom=outings'}/>
   </div>):shared.map((entry,index)=><div key={entry.id} className={collection.shared}>
     {covers[index]?.month?.key!==covers[index-1]?.month?.key&&<MonthHeading month={covers[index]?.month}/>}
     {entry.event?<GroupEventReference compact message={entry} group={group} model={model} event={entry.event}
       collectionView={(actions,restriction)=><SharedPoster entry={entry} root={root} cover={covers[index]!}
         actions={actions} restriction={restriction} showSources={()=>setSource(entry.id)}/>}/>:
       <button className={info.setting} onClick={()=>setSource(entry.id)}>{t('groups.eventUnavailable')} · {covers[index]?.by}</button>}
   </div>)}
   {more&&status!=='error'&&<ActionButton data-testid="group-content-more" tone="ghost" disabled={status==='loading'} onClick={()=>void load(true)}>{t('outings.more')}</ActionButton>}
   {detail&&<SharedSources entry={detail} close={()=>setSource(undefined)}/>}
   {invite&&group.ownerId===actor&&<GroupActionDialog key={scope} group={group} model={model} dialog={{kind:'invite'}} onClose={()=>setInvite(false)}/>}
  </div>}
 </GroupPageFrame>;
}

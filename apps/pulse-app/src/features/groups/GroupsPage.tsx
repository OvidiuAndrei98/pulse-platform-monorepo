"use client";
import {useEffect,useRef,useState} from 'react';
import {useRouter,useSearchParams} from 'next/navigation';
import {ArrowLeft,Check,Plus,Send} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {GROUP_MEMBER_LIMIT,findMatchingFriendGroup} from '@packages/app-core/social/groups';
import {isOutingId} from '@packages/app-core/outings/model';
import {ActionButton,ActionLink} from '@/components/ui/ActionButton';
import {Field,Input} from '@/components/ui/Field';
import {StatusNotice} from '@/components/ui/StatusNotice';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import {useGroups} from './useGroups';
import {GroupRow} from './GroupRows';
import s from './groups.module.css';

export default function GroupsPage(){
 const model=useGroups(),{t}=useTranslation(),params=useSearchParams(),router=useRouter();
 const [creating,setCreating]=useState(params.get('new')==='1'),[name,setName]=useState(''),[ids,setIds]=useState<string[]>([]),[shared,setShared]=useState<string[]>([]);
 const sentKeys=useRef(new Set<string>()),pendingShare=useRef(false),createdGroup=useRef<{draft:string;id:string}|undefined>(undefined);
 const lastShare=useRef<string|undefined>(undefined);
 const beginCreate=()=>{createdGroup.current=undefined;setCreating(true)};
 const source=params.get('event'),eventId=isOutingId(source)?source:undefined;
 useEffect(()=>{if(creating)void model.store.loadFriends()},[creating,model.store]);
 const defaultName=ids.map(id=>model.friends.find(f=>f.id===id)?.username).filter(Boolean).slice(0,3).join(', ');
 const existing=ids.length&&model.user?findMatchingFriendGroup(model.groups,model.user.properties.id,ids):undefined;
 const shareKey=(id:string)=>eventId+':'+id;
 const failedShare=eventId&&model.sendErrorGroupId&&lastShare.current===shareKey(model.sendErrorGroupId)?model.sendFailure:null;
 const pickerError=failedShare??(creating?model.error:null);
 const waitingForList=!model.hasLoadedList&&model.groups.length===0;
 const markSent=(id:string)=>{const key=shareKey(id);sentKeys.current.add(key);setShared(old=>old.includes(key)?old:[...old,key])};
 const send=async(id:string)=>{if(!eventId||pendingShare.current||model.busy||sentKeys.current.has(shareKey(id)))return;pendingShare.current=true;lastShare.current=shareKey(id);try{if(await model.store.send(id,eventId))markSent(id)}finally{pendingShare.current=false}};
 const create=async()=>{
  if(pendingShare.current||model.busy)return;
  const draft=JSON.stringify([name.trim(),ids,eventId]);
  if(createdGroup.current?.draft===draft)return;
  pendingShare.current=true;
  try{
   if(existing){if(eventId&&!sentKeys.current.has(shareKey(existing.id))){lastShare.current=shareKey(existing.id);if(!await model.store.send(existing.id,eventId))return;markSent(existing.id)}router.push('/groups/'+existing.id);return}
   lastShare.current=undefined;
   const g=await model.store.create(name.trim(),ids,eventId);if(g){createdGroup.current={draft,id:g.id};if(eventId)markSent(g.id);router.push('/groups/'+g.id)}
  }finally{pendingShare.current=false}
 };
 return <main className={s.page} data-testid="groups-screen"><header className={s.header}><ActionLink tone="secondary" className={s.circle} href="/friends" aria-label={t('common.back')}><ArrowLeft size={20}/></ActionLink><h1>{t(creating?'groups.create':eventId?'groups.sendTo':'groups.title')}</h1>{!creating&&<ActionButton data-testid="groups-new" className={s.circle} aria-label={t('groups.create')} onClick={beginCreate}><Plus size={20}/></ActionButton>}</header>
 {!model.ready?<StatusNotice kind="loading" title={t('common.loading')}/>:!model.user?<StatusNotice title={t('groups.sessionEnded')}><ActionLink href={'/login?returnTo='+encodeURIComponent('/groups'+(eventId?'?event='+eventId:''))}>{t('social.signIn')}</ActionLink></StatusNotice>:waitingForList?(model.listError?<StatusNotice kind="error" title={t(model.listError)} action={()=>void model.store.load()} actionLabel={t('common.retry')}/>:<StatusNotice kind="loading" title={t('common.loading')}/>):<>
 {pickerError&&<StatusNotice kind="error" title={t(pickerError)}/>}
 {creating?<div className={s.stack}><Field label={t('groups.groupNameOptional')}><Input data-testid="group-name" maxLength={80} value={name} placeholder={defaultName||t('groups.name')} onChange={e=>setName(e.target.value)}/></Field><div className={s.sectionHead}><h2>{t('groups.friends')}</h2><span className={s.muted}>{ids.length+1}/{GROUP_MEMBER_LIMIT}</span></div>
 <div>{model.friends.map(friend=><label className={s.member} key={friend.id}><MemberAvatar name={friend.username} userId={friend.id} uri={friend.avatarUrl}/><span>{friend.username}</span><input type="checkbox" data-testid={'group-friend-'+friend.id} checked={ids.includes(friend.id)} disabled={model.busy||!ids.includes(friend.id)&&ids.length>=GROUP_MEMBER_LIMIT-1} onChange={()=>setIds(rows=>rows.includes(friend.id)?rows.filter(id=>id!==friend.id):[...rows,friend.id])}/></label>)}</div>
 {model.friendsError&&<StatusNotice kind="error" title={t(model.friendsError)} action={()=>void model.store.loadFriends()} actionLabel={t('common.retry')}/>}
 {model.friendsLoading&&!model.friends.length?<StatusNotice kind="loading" title={t('common.loading')}/>:!model.friends.length&&<p className={s.muted}>{t('groups.noFriends')}</p>}{existing&&<div data-testid="group-existing-match" className={s.existingGroup} role="status"><GroupRow group={existing}/><p className={s.muted}>{t('groups.existingGroupHint')}</p>{name.trim()&&name.trim()!==existing.name&&<p className={s.muted}>{t('groups.existingNamePreserved')}</p>}</div>}<p className={s.muted}>{t('groups.privacy')}</p><ActionButton data-testid="group-create" aria-busy={model.busy} disabled={model.busy||!ids.length} onClick={()=>void create()}>{t(existing?eventId?'groups.openAndSend':'groups.openExistingGroup':eventId?'groups.quick':'groups.create')}</ActionButton><ActionButton tone="ghost" onClick={()=>setCreating(false)}>{t('common.back')}</ActionButton></div>:
 <div className={s.inboxList}>{model.groups.filter(group=>!eventId||group.status==='accepted').map(group=>eventId&&group.status==='accepted'?<div className={s.row} key={group.id}><div className={s.grow}><GroupRow group={group}/></div><ActionButton tone={sentKeys.current.has(shareKey(group.id))?'secondary':'primary'} disabled={model.busy||sentKeys.current.has(shareKey(group.id))} data-testid={'group-share-'+group.id} aria-label={t('groups.share')+': '+group.name} onClick={()=>void send(group.id)}>{sentKeys.current.has(shareKey(group.id))?<Check size={18}/>:<Send size={18}/>}</ActionButton></div>:<GroupRow key={group.id} group={group}/>)}{!!eventId&&shared.some(key=>key.startsWith(eventId+':'))&&<p role="status" className={s.state}>{t('groups.sent')}</p>}{!model.groups.length&&<div className={s.empty}><h2>{t('groups.newGroup')}</h2><p className={s.muted}>{t('groups.empty')}</p><ActionButton onClick={beginCreate}>{t('groups.create')}</ActionButton></div>}</div>}
 </>}
 </main>;
}

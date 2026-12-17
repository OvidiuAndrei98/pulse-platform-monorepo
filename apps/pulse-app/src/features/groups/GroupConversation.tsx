"use client";
import {memo,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode,type UIEvent} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {ArrowLeft,ArrowUp,BellOff,CalendarDays,ChevronRight,Image as ImageIcon,Loader2,MoreHorizontal,Plus,UsersRound} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {groupChatMenu,groupMembershipCounts as counts,type FriendGroup,type GroupMessage,type SharedEvent} from '@packages/app-core/social/groups';
import {type OutingPlan} from '@packages/app-core/outings/model';
import {outingDate} from '@packages/app-core/outings/presentation';
import {conversationTitle,outingTitle,outingContextLabel,isCanonicalGroupReference,visibleGroupRows,groupConversationDay,groupChosenHistory,groupChatUpdate,groupOutingPredecessors,groupEventDate,groupNightDate,pinnedOutingPresentation,type GroupConversationRow} from '@packages/app-core/social/groupPresentation';
import {ActionButton,ActionLink} from '@/components/ui/ActionButton';
import {TextArea} from '@/components/ui/Field';
import {StatusNotice} from '@/components/ui/StatusNotice';
import {useDrawerViewport} from '@/components/ui/useDrawerViewport';
import {MemberAvatar} from '@/features/outings/OutingPrimitives';
import {formatGroupEventDateTime as formatEventDateTime} from './dateFormat';
import {useGroups} from './useGroups';
import {chatAnchors,chatDecision,chatFade,chatFadeHeight,type AnchorMemory,type ChatAnchor} from '@packages/app-core/social/groupComparison';
import {GroupBallot} from './GroupBallot';
import {GroupPin} from './GroupPin';
import {GroupEventReference} from './GroupEventReference';
import {ActionMenu} from './ActionMenu';
import {GroupAvatars,GroupMemberCaption} from './GroupRows';
import s from './groups.module.css';
type ScrollPosition={top:number;bottom:boolean;anchor?:{id:string;offset:number};sizes:Map<string,number>};
const scrollMemory=new Map<string,ScrollPosition>();
type Model=ReturnType<typeof useGroups>;
export function OutingSummary({plan,groupId,onChoose,actor,collection=false,collectionFrom='info',presentation}:{plan:OutingPlan;groupId:string;onChoose?:()=>void;actor?:string;collection?:boolean;collectionFrom?:'chat'|'info';presentation?:NonNullable<ReturnType<typeof pinnedOutingPresentation>>}){
 const {t,i18n}=useTranslation(),event=plan.options.find(e=>e.eventId===plan.chosenEventId),heading=presentation?.title??event?.title??(plan.outingDate?outingTitle(plan,i18n.language):t('groups.poll')),context=presentation?.subtitle??outingContextLabel({...plan,title:event?.title??plan.title},i18n.language);
 if(presentation&&onChoose){
  const covers=presentation.covers;
  return <GroupPin onChoose={onChoose}>
   {covers.length?<span className={s.pinCovers}>{covers.map(option=><span key={option.eventId}>{option.imageUrl&&<img src={option.imageUrl} alt="" draggable={false} onError={e=>{e.currentTarget.hidden=true}}/>}</span>)}</span>:<CalendarDays className={s.summaryIcon} size={22} aria-hidden/>}
   <span className={s.compact+' '+s.grow}><strong>{heading}</strong><span className={s.muted}>{context}</span></span>
   {presentation.action&&<span className={s.pinVote}>{presentation.action}</span>}
   <ChevronRight size={17} color={presentation.action?'#ff6a92':undefined}/>
  </GroupPin>;
 }
 const content=<>{collection&&event?.imageUrl?<img onError={e=>{e.currentTarget.style.visibility='hidden'}} src={event.imageUrl} alt=""/>:presentation?<CalendarDays className={s.summaryIcon} size={22} aria-hidden/>:<span className={s.summaryDate}><strong>{outingDate(plan.outingDate,i18n.language,'day')||'—'}</strong><span>{outingDate(plan.outingDate,i18n.language,'month')}</span></span>}<span className={`${s.compact} ${s.grow}`}><strong>{heading}</strong><span className={s.muted}>{context||t('groups.suggestionsCount',{count:plan.options.length})}{collection&&['completed','cancelled'].includes(plan.lifecycle??'')?' · '+t('groups.'+plan.lifecycle):''}</span></span>{presentation&&(presentation.eligibleCount??0)>1&&<span className={s.summaryCount} aria-label={t('groups.moreOutings',{count:presentation.eligibleCount!-1})}>+{presentation.eligibleCount!-1}</span>}<ChevronRight size={17}/></>;
 return onChoose?<button data-testid="group-summary" className={s.summary} onClick={onChoose}>{content}</button>:<Link data-testid={collection?'group-outing-row-'+plan.id:'group-summary'} className={collection?s.summaryRow:s.summary} style={{textDecoration:'none'}} href={'/groups/'+groupId+'/outings/'+plan.id+(collection?'?from=outings&origin='+collectionFrom:'')}>{content}</Link>;
}
export function SharedEventCard(props:{event:SharedEvent;message?:GroupMessage;group:FriendGroup;model:Model;compact?:boolean}){return <GroupEventReference {...props}/>}
const Message=memo(function Message({message,group,model,previous,wasChosen,anchor,navigate}:{anchor?:ChatAnchor;navigate:(href:string)=>void;message:GroupMessage;group:FriendGroup;model:Model;previous?:GroupMessage;wasChosen:boolean}){
 const {t,i18n}=useTranslation(),own=message.senderId===model.user?.properties.id;
 const actor=model.user?.properties.id;
 const decision=chatDecision(anchor,message,group,actor,i18n.language,t,!!model.readErrors[group.id]||!!model.readErrors[group.id+'/'+message.outingId],model.store.now());
 const card=!!decision||message.kind==='event'||isCanonicalGroupReference(message);
 const source=decision?.kind==='chosen'?decision.poster:message;
 const open=()=>navigate('/groups/'+group.id+'/outings/'+message.outingId);
 const same=!card&&message.kind==='text'&&previous?.kind==='text'&&previous.senderId===message.senderId&&Date.parse(message.createdAt)-Date.parse(previous.createdAt)<5*60_000;
 const avatar=<MemberAvatar name={message.username} uri={message.avatarUrl} userId={message.senderId}/>;
 return <div className={s.message} data-own={own} data-card={card} data-ballot={decision?.kind==='ballot'} data-kind={message.kind} data-message-id={message.id}>
  {!card&&!own&&<span className={s.messageAvatar}>{!same&&avatar}</span>}
  <div className={s.messageBody}>
   {!own&&card?<div className={s.cardSender}>{avatar}{decision?.credit?<button className={s.proposalCredit} type="button" onClick={open}>{decision.credit}</button>:<span title={message.username}>{message.username}</span>}</div>:
    !own&&!same&&<p className={s.sender}>{message.username}</p>}
   {message.content&&<p data-message-text className={s.bubble}>{message.content}</p>}
   {own&&decision?.credit&&<button type="button" className={s.proposalCredit} onClick={open}>{decision.credit}</button>}
   {decision?.kind==='ballot'&&anchor?<GroupBallot key={decision.ballot.round} groupId={group.id} actor={actor} plan={anchor.plan} ballot={decision.ballot} store={model.store} busy={model.busy} onOpen={open} onEvent={id=>navigate('/events/'+id)}/>:
    decision?.kind==='date'?<div className={s.dateProposal}><strong>{decision.label}</strong><ActionButton data-testid="group-date-proposal" disabled={model.busy||!!model.readErrors[group.id]} onClick={()=>navigate('/groups/'+group.id+'/events/select?from=outing&planId='+message.outingId)}>{t('groups.proposeEvent')}</ActionButton></div>:
    decision?.kind!=='credit'&&card&&(source.event?<GroupEventReference event={source.event} message={source} group={group} model={model} wasChosen={wasChosen}/>:<p className={s.bubble}>{t('groups.eventUnavailable')}</p>)}
   <time data-testid="group-message-time" dateTime={message.createdAt} className={s.time}>{new Intl.DateTimeFormat(i18n.language,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(message.createdAt))}</time>
  </div>
 </div>;
});

function HistoricalUpdates({row,previousBySeq,onOpen}:{row:Extract<GroupConversationRow,{kind:'updates'}>;previousBySeq:ReadonlyMap<number,GroupMessage>;onOpen:()=>void}){
 const {t,i18n}=useTranslation();
 const update=groupChatUpdate(row.messages,previousBySeq,i18n.language,t);
 if(!update)return null;
 const {summary,emphasis}=update,at=emphasis?summary.indexOf(emphasis):-1;
 return <button type="button" className={s.noticeText} onClick={onOpen} data-testid="group-system-update">{at<0?summary:<>{summary.slice(0,at)}<strong>{emphasis}</strong>{summary.slice(at+emphasis!.length)}</>}</button>;
}

function MeasuredMessage({id,onHeight,children}:{id:string;onHeight:(id:string,height:number)=>void;children:ReactNode}){
 const ref=useRef<HTMLDivElement>(null);useLayoutEffect(()=>{const node=ref.current;if(!node)return;const measure=()=>{const height=node.getBoundingClientRect().height;if(height>0&&node.getClientRects().length)onHeight(id,height)};measure();const observer=new ResizeObserver(measure);observer.observe(node);return()=>observer.disconnect()},[id,onHeight]);return <div ref={ref} data-chat-row={id}>{children}</div>;
}
export default function GroupConversation({groupId}:{groupId:string}){
 const model=useGroups(groupId),{t,i18n}=useTranslation(),router=useRouter(),group=model.groups.find(g=>g.id===groupId),actor=model.user?.properties.id;
 const chatViewport=useDrawerViewport(!!model.user&&group?.status==='accepted'&&!model.revoked.includes(groupId),'panel',true,true);
 const [newMessages,setNewMessages]=useState(false);
 const topFade=useRef<HTMLDivElement>(null),bottomFade=useRef<HTMLDivElement>(null);
 const topLayer=useRef<HTMLDivElement>(null),bottomLayer=useRef<HTMLElement>(null);
 const insets=useRef({top:0,bottom:0}),scrollTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const pinKey=actor+':'+groupId+':'+(group?.membershipId??group?.joinedAt??'');
 const viewport=useRef<HTMLDivElement>(null),nearBottom=useRef(true),lastRead=useRef(0),lastSeq=useRef(0),initial=useRef(false),sizeCache=useRef(new Map<string,number>()),[measureRevision,setMeasureRevision]=useState(0),[range,setRange]=useState({top:0,height:800});
 const prependAnchor=useRef<{id:string;offset:number}|null>(null),[loadingOlder,setLoadingOlder]=useState(false);
 const composer=useRef<HTMLTextAreaElement>(null),sendingRef=useRef(false),sendScope=useRef(0),[sending,setSending]=useState(false),draft=model.drafts[groupId]??'';
 useLayoutEffect(()=>{const saved=scrollMemory.get(pinKey);initial.current=false;lastRead.current=0;lastSeq.current=0;nearBottom.current=saved?.bottom??true;sizeCache.current=new Map(saved?.sizes);prependAnchor.current=saved&&!saved.bottom?saved.anchor??null:null;setRange(value=>({...value,top:saved?.top??0}));setMeasureRevision(value=>value+1)},[pinKey]);
 const messages=useMemo(()=>[...(model.messages[groupId]??[])].reverse(),[model.messages,groupId]);
 const previousBySeq=useMemo(()=>groupOutingPredecessors(messages),[messages]);
 const chosenHistory=useMemo(()=>groupChosenHistory(messages),[messages]);
 const messageError=model.messageErrors[groupId];
 const rows=useMemo(()=>visibleGroupRows(messages,group?.outings??[],previousBySeq,i18n.language,t),[messages,group?.outings,previousBySeq,i18n.language,t]);
 const anchorMemory=useRef<AnchorMemory|undefined>(undefined);
 const projection=useMemo(()=>group?chatAnchors(group,actor,rows,anchorMemory.current,model.store.now()):undefined,[model.groups,group,actor,rows]);
 useLayoutEffect(()=>{anchorMemory.current=projection?.memory},[projection]);
 useLayoutEffect(()=>{sendScope.current++;sendingRef.current=false;setSending(false)},[pinKey]);
 useLayoutEffect(()=>{const node=composer.current;if(!node)return;node.style.height='44px';node.style.height=Math.min(Math.max(132,Math.min(220,Math.round(window.innerHeight*.27))),node.scrollHeight)+'px'},[draft]);
 const submitMessage=async()=>{if(sendingRef.current||model.busy||!draft.trim())return;const scope=++sendScope.current;nearBottom.current=true;setNewMessages(false);sendingRef.current=true;setSending(true);try{await model.store.send(groupId)}finally{if(scope===sendScope.current){sendingRef.current=false;setSending(false)}}};
 const lastVisible=rows.at(-1),loadedSeq=lastVisible?.kind==='message'?lastVisible.message.seq:lastVisible?.messages.at(-1)?.seq??0;
 const summary=pinnedOutingPresentation(group?.outings??[],i18n.language,t,model.store.now(),group,actor);
 const heights=useMemo(()=>{const offsets=[0];for(const row of rows)offsets.push(offsets.at(-1)!+(sizeCache.current.get(row.id)??(row.kind==='updates'?52:row.message.kind==='text'?90:row.message.senderId===actor?282:315)));return offsets},[rows,measureRevision,actor]);
 const measure=useMemo(()=>(id:string,height:number)=>{if(height<=0||Math.abs((sizeCache.current.get(id)??0)-height)<1)return;sizeCache.current.set(id,height);setMeasureRevision(n=>n+1)},[]);
 let first=0;while(first<rows.length&&heights[first+1]<range.top-700)first++;let end=first;while(end<rows.length&&heights[end]<range.top+range.height+700)end++;
 useLayoutEffect(()=>{
  const node=viewport.current;
  if(!node||!topFade.current||!bottomFade.current)return;
  let frame=0;
  const draw=()=>{
   frame=0;
   const max=Math.max(0,node.scrollHeight-node.clientHeight);
   const distance=Math.min(max,Math.max(0,node.scrollTop));
   const fade=chatFade(distance,max-distance);
   if(topFade.current)topFade.current.style.opacity=String(fade.top);
   if(bottomFade.current)bottomFade.current.style.opacity=String(fade.bottom);
  };
  const sync=()=>{if(!frame)frame=requestAnimationFrame(draw)};
  const observer=new ResizeObserver(sync);
  observer.observe(node);
  const content=node.querySelector('.'+s.messagesContent);
  if(content)observer.observe(content);
  node.addEventListener('scroll',sync,{passive:true});
  sync();
  return ()=>{observer.disconnect();node.removeEventListener('scroll',sync);cancelAnimationFrame(frame)};
 },[group?.status,pinKey,model.ready]);
 const remember=()=>{
  const node=viewport.current;
  if(!node||node.clientHeight<=0)return;
  const top=node.getBoundingClientRect().top+insets.current.top;
  const row=[...node.querySelectorAll<HTMLElement>('[data-chat-row]')].find(row=>row.getBoundingClientRect().bottom>top);
  const anchor=row?{id:row.dataset.chatRow!,offset:row.getBoundingClientRect().top-top}:undefined;
  // The read threshold also covers the last 80px. Restore that exact offset
  // after viewing a poster unless the chat was really at the very bottom.
  const bottom=node.scrollHeight-node.clientHeight-node.scrollTop<=1;
  scrollMemory.set(pinKey,{top:node.scrollTop,bottom,anchor,sizes:new Map(sizeCache.current)});
  if(scrollMemory.size>30)scrollMemory.delete(scrollMemory.keys().next().value!);
 };
 const releaseAnchor=()=>{prependAnchor.current=null};
 const scrollMessages=(event:UIEvent<HTMLDivElement>)=>{
  const node=event.currentTarget;
  if(node.clientHeight<=0)return;
  const top=node.scrollTop,height=node.clientHeight;
  nearBottom.current=node.scrollHeight-height-top<80;
  // The virtual window has 700px overscan. Move it in chunks and only read
  // row geometry once scrolling settles, or immediately before navigation.
  setRange(current=>Math.abs(current.top-top)>240||current.height!==height?{top,height}:current);
  clearTimeout(scrollTimer.current);
  scrollTimer.current=setTimeout(()=>{
   remember();
   prependAnchor.current=nearBottom.current?null:scrollMemory.get(pinKey)?.anchor??null;
  },130);
  if(nearBottom.current){
   setNewMessages(false);
   if(loadedSeq>lastRead.current){lastRead.current=loadedSeq;void model.store.read(groupId,loadedSeq)}
  }
 };
 const navigate=(href:string)=>{remember();router.push(href,{scroll:false})};
 const [jump,setJump]=useState<string>();
 const openPin=()=>{
  if(!summary||!group)return;
  const plan=summary.plan,anchor=projection?.anchors.get(plan.id);
  if(!anchor||anchor.kind!=='ballot'){navigate('/groups/'+groupId+'/outings/'+plan.id);return}
  clearTimeout(scrollTimer.current);releaseAnchor();nearBottom.current=false;
  setJump(plan.id);
 };
 useLayoutEffect(()=>{
  if(!jump)return;
  const fallback=()=>{setJump(undefined);if(group?.status==='accepted'&&group.outings.some(p=>p.id===jump))navigate('/groups/'+groupId+'/outings/'+jump)};
  const node=viewport.current,anchor=projection?.anchors.get(jump);
  if(!node||!anchor||anchor.kind!=='ballot'){fallback();return}
  const index=rows.findIndex(row=>row.id===anchor.id);
  if(index<0){fallback();return}
  const card=node.querySelector<HTMLElement>('[data-testid="group-ballot-'+jump+'"]');
  if(!card){
   if(range.top===heights[index]){fallback();return}
   node.scrollTop=heights[index];
   setRange({top:heights[index],height:node.clientHeight});
   return;
  }
  const bounds=node.getBoundingClientRect(),box=card.getBoundingClientRect();
  const top=bounds.top+insets.current.top,bottom=bounds.bottom-insets.current.bottom;
  if(box.top<top||box.bottom>bottom){
   node.scrollTop+=box.top-top;
   nearBottom.current=node.scrollHeight-node.clientHeight-node.scrollTop<4;
   setRange({top:node.scrollTop,height:node.clientHeight});
  }
  setJump(undefined);
 },[jump,rows,heights,projection,range.top]);
 useLayoutEffect(()=>{
  const node=viewport.current,top=topLayer.current,bottom=bottomLayer.current;
  if(!node||!top||!bottom)return;
  const update=()=>{
   if(node.clientHeight<=0||!node.getClientRects().length)return;
   const next={top:top.offsetHeight,bottom:bottom.offsetHeight};
   const pin=top.querySelector<HTMLElement>('[data-testid="group-summary"]');
   const field=bottom.querySelector<HTMLElement>('[data-testid="group-composer-field"]');
   if(topFade.current){
    const origin=top.getBoundingClientRect().top;
    const headerEnd=top.querySelector('header')!.getBoundingClientRect().bottom-origin;
    topFade.current.style.height=chatFadeHeight(headerEnd,pin?pin.getBoundingClientRect().top-origin:undefined)+'px';
   }
   if(bottomFade.current&&field)bottomFade.current.style.top=Math.max(0,field.getBoundingClientRect().top-bottom.getBoundingClientRect().top)+'px';
   if(!node.style.paddingTop||next.top!==insets.current.top||next.bottom!==insets.current.bottom){
    node.style.paddingTop=node.style.scrollPaddingTop=next.top+'px';
    node.style.paddingBottom=node.style.scrollPaddingBottom=next.bottom+'px';
    insets.current=next;
   }
   if(nearBottom.current&&initial.current&&!prependAnchor.current)node.scrollTop=node.scrollHeight;
   setRange({top:node.scrollTop,height:node.clientHeight});
  };
  const observer=new ResizeObserver(update);
  observer.observe(node);observer.observe(top);observer.observe(bottom);update();
  return()=>{observer.disconnect();clearTimeout(scrollTimer.current)};
 },[group?.status,pinKey,model.ready]);
 useLayoutEffect(()=>{const node=viewport.current;if(!node||node.clientHeight<=0||!rows.length)return;if(!initial.current){const saved=scrollMemory.get(pinKey);initial.current=true;node.scrollTop=saved?.bottom===false?saved.top:node.scrollHeight;nearBottom.current=saved?.bottom??true;prependAnchor.current=saved&&!saved.bottom?saved.anchor??null:null;setRange({top:node.scrollTop,height:node.clientHeight})}else if(nearBottom.current&&!prependAnchor.current){node.scrollTop=node.scrollHeight;setRange({top:node.scrollTop,height:node.clientHeight})}else if(loadedSeq>lastSeq.current)setNewMessages(true);lastSeq.current=loadedSeq},[rows,actor,groupId,heights]);
 // A virtual window can replace DOM children during a prepend. Keep an explicit
 // visible message anchor through that first estimate and subsequent measurements.
 useLayoutEffect(()=>{const node=viewport.current,anchor=prependAnchor.current;if(!node||node.clientHeight<=0||!anchor)return;const index=rows.findIndex(row=>row.id===anchor.id);if(index<0)return;const row=node.querySelector<HTMLElement>('[data-chat-row="'+anchor.id+'"]'),top=node.getBoundingClientRect().top+insets.current.top,spacer=node.querySelector<HTMLElement>('[data-message-spacer]');if(!spacer)return;const delta=row?row.getBoundingClientRect().top-top-anchor.offset:spacer.getBoundingClientRect().top-top+heights[index]-anchor.offset;if(Math.abs(delta)>.5){node.scrollTop+=delta;setRange({top:node.scrollTop,height:node.clientHeight})}},[rows,heights]);
 const loadOlder=async()=>{const node=viewport.current;if(!node||loadingOlder)return;remember();prependAnchor.current=scrollMemory.get(pinKey)?.anchor??null;setLoadingOlder(true);try{await model.store.loadMessages(groupId,true)}finally{setLoadingOlder(false)}};
 useEffect(()=>{if(group?.status==='accepted'&&nearBottom.current&&loadedSeq>lastRead.current){lastRead.current=loadedSeq;void model.store.read(groupId,loadedSeq)}},[loadedSeq,group?.status,model.store,groupId]);



 if(!model.ready||model.loading&&!group)return <main className={s.page}><StatusNotice kind="loading" title={t('common.loading')}/></main>;
 if(!model.user)return <main className={s.page}><ActionLink href={'/login?returnTo='+encodeURIComponent('/groups/'+groupId)}>{t('groups.sessionEnded')}</ActionLink></main>;
 if(!group||model.revoked.includes(groupId))return <main className={s.page}><StatusNotice kind="error" title={t(model.error??'groups.accessLost')}/><ActionLink href="/friends">{t('common.back')}</ActionLink></main>;
 if(group.status==='pending')return <main className={s.page}><ActionLink className={s.circle} href="/friends" tone="secondary" aria-label={t('common.back')}><ArrowLeft size={20}/></ActionLink><div className={s.invitePanel}>{model.error&&<p role="alert" className={s.error}>{t(model.error)}</p>}<GroupAvatars group={group}/><h1>{conversationTitle(group,actor,true)}</h1><p className={s.state}>{t('groups.invited')}</p><p className={s.inviteNames}>{group.members.map(member=>member.username).join(' · ')}</p><p className={s.muted}>{t('groups.privacy')}</p><div className={s.inviteActions}><ActionButton data-testid="group-accept" disabled={model.busy} onClick={()=>void model.store.action(groupId,{action:'accept'})}>{t('groups.accept')}</ActionButton><ActionButton tone="secondary" disabled={model.busy} onClick={()=>void model.store.action(groupId,{action:'decline'}).then(ok=>{if(ok)router.replace('/friends')})}>{t('groups.decline')}</ActionButton></div></div></main>;
 const actions=(menu:'more'|'add')=>groupChatMenu(group,menu,model.busy).map(item=>{
  const [Icon,onSelect]=({
   members:[UsersRound,()=>navigate('/groups/'+groupId+'/info')],
   outings:[CalendarDays,()=>navigate('/groups/'+groupId+'/outings?from=chat')],
   mute:[BellOff,()=>void model.store.action(groupId,{action:'mute',muted:!group.muted})],
   event:[ImageIcon,()=>navigate('/groups/'+groupId+'/events/select?from=chat')],
   night:[CalendarDays,()=>navigate('/groups/'+groupId+'/outings/new?from=chat')]
  } as const)[item.id];
  return {key:item.id,label:t(item.key),testId:item.testID,disabled:item.disabled,icon:<Icon size={18}/>,onSelect};
 });
 const lonely=counts(group).accepted===1&&counts(group).pending>0;
 return <main ref={chatViewport} className={s.chat} data-group-conversation data-testid="friend-group">
 <div ref={topLayer} className={s.chatTop} data-testid="group-chat-top">
 <div ref={topFade} data-testid="group-header-fade" aria-hidden className={s.upperFade}/>
 <header className={s.chatHeader}><ActionLink tone="secondary" className={s.circle} aria-label={t('common.back')} href="/friends"><ArrowLeft size={20}/></ActionLink><button data-testid="group-info-open" className={`${s.chatTitle} ${s.grow}`} onClick={()=>navigate('/groups/'+groupId+'/info')}><GroupAvatars group={group}/><span className={s.chatTitleCopy}><span>{conversationTitle(group,actor)}</span><span className={s.muted} style={{display:'block',fontWeight:400}}><GroupMemberCaption group={group}/></span></span></button><ActionMenu testId="group-menu" className={s.circle} label={t('groups.info')} icon={<MoreHorizontal size={21}/>} items={actions('more')}/></header>
 <div className={s.chatPin}>
  {summary&&<OutingSummary plan={summary.plan} presentation={summary} groupId={groupId} actor={actor} key={pinKey+summary.plan.id+':'+summary.plan.decisionRound} onChoose={openPin}/>}
  {summary&&summary.eligibleCount>1&&<button type="button" data-testid="group-pin-more" className={s.pinMore} aria-label={t('groups.pinMore',{count:summary.eligibleCount-1})}
   onClick={()=>navigate('/groups/'+groupId+'/outings?from=chat')}>+{summary.eligibleCount-1}</button>}
 </div>
 {model.actionError&&!model.sendError&&<div className={s.messageNotice}><p className={s.error} role="alert">{t(model.actionError)}</p></div>}
 {model.readError&&!messageError&&(!model.messages[groupId]||model.readError!=='groups.groupLoadFailed')&&<div className={s.messageNotice}><StatusNotice compact kind="error" title={t(model.readError)} actionLabel={t('common.retry')} action={()=>void model.store.load(groupId)}/></div>}
 {messageError&&<div className={s.messageNotice} data-testid="group-messages-error"><StatusNotice compact kind="error" title={t(messageError.key)} actionLabel={t('common.retry')} action={()=>void model.store.loadMessages(groupId,messageError.older)}/></div>}
 </div>
 <div data-testid="group-messages" ref={viewport} className={s.messages} role="log" aria-label={conversationTitle(group,actor,true)} aria-live="off"
  onPointerDown={releaseAnchor} onTouchStart={releaseAnchor} onWheel={releaseAnchor} onKeyDown={releaseAnchor} onScroll={scrollMessages}
  onFocusCapture={event=>{
   const target=event.target;
   if(target===event.currentTarget||!target.matches(':focus-visible'))return;
   const box=target.getBoundingClientRect(),bounds=event.currentTarget.getBoundingClientRect();
   if(box.top<bounds.top+insets.current.top||box.bottom>bounds.bottom-insets.current.bottom){
    releaseAnchor();target.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
   }
  }}
  onClickCapture={event=>{
   if(event.detail===0)return;
   const bounds=event.currentTarget.getBoundingClientRect();
   if(event.clientY<bounds.top+insets.current.top||event.clientY>bounds.bottom-insets.current.bottom){
    event.stopPropagation();event.preventDefault();
   }else remember();
  }}>
 {model.more[groupId]&&<ActionButton data-testid="group-older" tone="ghost" disabled={loadingOlder} onClick={()=>void loadOlder()}>{t('groups.older')}</ActionButton>}
 <div className={s.messagesContent}>
 {!messages.length&&model.messages[groupId]&&!messageError&&<div className={s.emptyPlan} data-testid="group-chat-empty">
   <GroupAvatars group={group}/><h2>{t('groups.whereNext')}</h2>
   {lonely&&<p className={s.muted}>{t('groups.pendingNote')}</p>}
   <ActionButton onClick={actions('add')[0]?.onSelect}>{t('groups.share')}</ActionButton>
   <ActionButton tone="ghost" onClick={actions('add')[1]?.onSelect}>{t('groups.chooseDayOnly')}</ActionButton>
  </div>}
 <div data-message-spacer style={{height:heights[first],flexShrink:0}} aria-hidden/>{rows.slice(first,end).map((row,index)=>{
  const previous=rows[first+index-1],day=groupConversationDay(row);
  const anchor=projection?.anchors.get((row.kind==='message'?row.message.outingId:row.outingId)??'');
  return <MeasuredMessage key={row.id} id={row.id} onHeight={measure}>
   {previous&&day&&groupConversationDay(previous)!==day&&<time className={s.chatDay} dateTime={day}>{groupNightDate(day,i18n.language)}</time>}
   {row.kind==='updates'?<HistoricalUpdates row={row} previousBySeq={previousBySeq} onOpen={()=>navigate('/groups/'+groupId+'/outings/'+row.outingId)}/>:<Message message={row.message} anchor={anchor} navigate={navigate} previous={previous?.kind==='message'?previous.message:undefined} group={group} model={model} wasChosen={chosenHistory.has(row.message.outingId+':'+row.message.event?.id)}/>}
  </MeasuredMessage>
 })}<div style={{height:heights.at(-1)!-heights[end],flexShrink:0}} aria-hidden/>
 </div>
 </div>
 <footer ref={bottomLayer} className={s.chatBottom} data-testid="group-chat-bottom">
 <div ref={bottomFade} aria-hidden data-testid="group-dock-fade" className={s.lowerFade}/>
 {newMessages&&<div className={s.messageNotice}><ActionButton tone="secondary" size="compact" onClick={()=>{const node=viewport.current;if(node){releaseAnchor();node.scrollTop=node.scrollHeight;setRange({top:node.scrollTop,height:node.clientHeight})}nearBottom.current=true;setNewMessages(false)}}>{t('groups.newMessages')}</ActionButton></div>}
 {model.sendError&&<p role="alert" className={`${s.error} ${s.messageNotice}`}>{t(model.sendError)}</p>}
 {model.eventDrafts[groupId]?<ActionButton tone="secondary" disabled={counts(group).accepted<2||sending} onClick={()=>void model.store.send(groupId,model.eventDrafts[groupId])}>{t(counts(group).accepted<2?'groups.draftNote':'groups.draftReady')}</ActionButton>:null}
 <form className={s.composer} onSubmit={event=>{event.preventDefault();void submitMessage()}}><ActionMenu testId="group-add" className={s.circle} label={t('groups.plus')} icon={<Plus size={20}/>} items={actions('add')}/><div data-testid="group-composer-field" className={s.composerField}><TextArea ref={composer} data-testid="group-composer" aria-label={t('groups.message')} placeholder={t('groups.message')} maxLength={2000} value={draft} onChange={event=>model.store.draft(groupId,event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();void submitMessage()}}}/>{!!draft.trim()&&<ActionButton type="submit" data-testid="group-send" className={s.composerSend} disabled={sending||model.busy} aria-busy={sending||undefined} aria-label={t('groups.send')}>{sending?<Loader2 data-testid="group-send-spinner" aria-hidden className="ui-spinner"/>:<ArrowUp data-testid="group-send-arrow" aria-hidden size={18}/>}</ActionButton>}</div></form>
 </footer>
 </main>;
}

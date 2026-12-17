"use client";
import {useRef,useState,type ReactNode} from 'react';
import {readBrowserPosterTone} from '@packages/browser-core/posterTone';
import {cachedPosterTone} from '@packages/app-core/presentation/posterTone';
import Link, {type LinkProps} from 'next/link';
import {Image as ImageIcon} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {groupEventDate} from '@packages/app-core/social/groupPresentation';
import {formatGroupEventDateTime} from './dateFormat';
import s from './groups.module.css';

/** Shared event identity in Friends, conversations, collections and selectors. */
export function EventPreview({title,startTime,imageUrl,location,city,href,stage,variant='compact',children,action,photoTestId,onNavigate}:{title:string;startTime?:string;imageUrl?:string;location?:string;city?:string;href?:string;stage?:string;variant?:'compact'|'media'|'cover'|'chat'|'social'|'conversation';children?:ReactNode;action?:ReactNode;photoTestId?:string;onNavigate?:LinkProps['onNavigate']}){
 const {i18n}=useTranslation();
 const [failed,setFailed]=useState<string>(),place=[location,city&&city!==location?city:undefined].filter(Boolean).join(' · ');
 const poster=variant==='chat'||variant==='cover';
 const [paperUri,setPaperUri]=useState<string>();
 const currentUri=useRef(imageUrl);
 currentUri.current=imageUrl;
 const posterDate=poster?groupEventDate(startTime,i18n.language):'';
 const dateLabel=startTime?formatGroupEventDateTime(startTime):'';
 const picture=imageUrl&&failed!==imageUrl?<img src={imageUrl} alt="" loading="lazy" onError={()=>setFailed(imageUrl)} onLoad={poster?e=>{void readBrowserPosterTone(e.currentTarget,imageUrl).then(pale=>{if(currentUri.current===imageUrl)setPaperUri(pale?imageUrl:undefined)})}:undefined}/>:<ImageIcon size={24} aria-hidden/>;
 const content=poster?<span className={s.chatPhoto} data-image={!!imageUrl&&failed!==imageUrl} data-paper={!!imageUrl&&failed!==imageUrl&&(paperUri===imageUrl||cachedPosterTone(imageUrl)===true)}>
  {picture}
  <span className={s.chatPhotoCopy}>
   <span className={s.posterMeta}>
    {posterDate&&<span className={s.chatPhotoDate}>{posterDate}</span>}
    {stage&&<span className={s.chatPhotoStage}>{stage}</span>}
   </span>
   <strong>{title}</strong>
   {place&&<span className={s.chatPhotoPlace}>{place}</span>}{children}
  </span>
 </span>:<><span className={s.previewPhoto} data-testid={photoTestId} data-image={!!imageUrl&&failed!==imageUrl}>{picture}{variant==='media'&&<span className={s.photoDate}>{dateLabel}</span>}</span><span className={s.previewText}><strong>{title}</strong>{variant==='social'||variant==='conversation'?<><span className={s.socialEventMeta}>{[dateLabel,location||city].filter(Boolean).join(' · ')}</span>{stage&&<span className={s.socialEventMeta}>{stage}</span>}</>:<>{variant==='compact'&&dateLabel&&<span className={s.previewDate}>{dateLabel}</span>}{place&&<span className={s.previewLocation} title={place}>{place}</span>}</>}{children}</span></>;
 return <div className={s.eventPreview} data-variant={variant}>{href?<Link className={s.previewMain} href={href} onNavigate={onNavigate} aria-label={poster?[title,dateLabel,place,stage].filter(Boolean).join(', '):undefined}>{content}</Link>:<div className={s.previewMain}>{content}</div>}{action&&<div className={s.previewAction}>{action}</div>}</div>;
}

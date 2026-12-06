"use client";

import { Bookmark, CalendarDays } from "lucide-react";
import {useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useDataProvider} from '@/core/DataProviderContext';
import type { Event } from "@/core/DataProvider";
import { useEventDetails } from "@/components/EventDetailsSheet";
import { formatEventDateShort } from "@/features/events/dateFormat";
import s from './ProfileSettings.module.css';

export function SavedEventCard({ event }: { event: Event }) {
  const { open } = useEventDetails();
  const {user}=useDataProvider(),{t}=useTranslation();
  const [failedImage,setFailedImage]=useState<string>(),[error,setError]=useState(false),[busy,setBusy]=useState(false),pending=useRef(false);
  const remove=async()=>{
    if(!user||pending.current)return;
    pending.current=true;setBusy(true);setError(false);
    try {await user.setEventFavorite(event.id,false);}catch{setError(true);}
    finally{pending.current=false;setBusy(false);}
  };
  return <div data-testid={'saved-row-'+event.id} className={s.savedRow}>
    <button type="button" data-testid={'saved-open-'+event.id} onClick={()=>open(event)} className={s.savedOpen}>
      <span className={s.savedPhoto} aria-hidden>{event.bannerUrl&&failedImage!==event.bannerUrl?<img src={event.bannerUrl} alt="" loading="lazy" onError={()=>setFailedImage(event.bannerUrl)}/>:<CalendarDays size={20}/>}</span>
      <span className={s.savedCopy}><strong>{event.title}</strong><span>{[formatEventDateShort(event.startTime),event.locationName].filter(Boolean).join(' · ')}</span></span>
    </button>
    <button type="button" className={s.shortAction} data-testid={'saved-bookmark-'+event.id} aria-label={`${t('profileWallet.removeSaved')}: ${event.title}`} disabled={busy||!user} onClick={()=>void remove()}>
      <Bookmark size={18} className="fill-primary text-primary" aria-hidden/>
    </button>
    {error&&<p role="alert" className={s.savedError}>{t('feedback.actionFailed')}</p>}
  </div>;
}

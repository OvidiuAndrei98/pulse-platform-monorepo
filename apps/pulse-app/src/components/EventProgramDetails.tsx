"use client";
import {useEffect,useState} from "react";
import {useTranslation} from "react-i18next";
import {publicProgram} from "@packages/app-core/events/program";

export function EventProgramDetails({event}:{event:Parameters<typeof publicProgram>[0]}) {
  const {t,i18n}=useTranslation();
  const [now,setNow]=useState(()=>new Date());
  useEffect(()=>{
    if(!event.program?.sessions.length)return;
    const timer=setInterval(()=>setNow(new Date()),30000);
    return()=>clearInterval(timer);
  },[event.program]);
  const sessions=publicProgram(event,i18n.language,t,now);
  if(!sessions.length)return null;
  return <section data-testid="event-program" className="space-y-3">
    <h3 className="text-sm font-semibold text-foreground/90">{t("eventProgram.title")}</h3>
    <ul className="space-y-3 text-sm">
      {sessions.map(session=><li key={session.id}>
        <strong className="font-semibold">{session.label}</strong>
        {session.note&&<p className="text-white/75">{session.note}</p>}
        {session.tickets&&<p className="text-white/65">{session.tickets}</p>}
      </li>)}
    </ul>
    {event.ticketTypes?.some(tier=>tier.sessionIds?.length)&&<p className="text-sm text-white/75">{t("eventProgram.passes")}</p>}
  </section>;
}

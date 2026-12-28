"use client";
import {useEffect,useState} from "react";
import {useTranslation} from "react-i18next";
import {publicProgram} from "@packages/app-core/events/program";
import {accessHours} from "@packages/app-core/events/accessSchedule";

export function EventProgramDetails({event}:{event:Parameters<typeof publicProgram>[0] & Parameters<typeof accessHours>[0]}) {
  const {t,i18n}=useTranslation();
  const [now,setNow]=useState(()=>new Date());
  useEffect(()=>{
    if(!event.program?.sessions.length)return;
    const timer=setInterval(()=>setNow(new Date()),30000);
    return()=>clearInterval(timer);
  },[event.program]);
  const sessions=publicProgram(event,i18n.language,t,now);
  const hours=accessHours(event,i18n.language);
  if(!sessions.length && !hours)return null;
  return <section data-testid="event-program" className="space-y-3">
    {hours && <>
      <h3 className="text-sm font-semibold text-foreground/90">{t("studioFlow.editor.program")}</h3>
      <p className="text-sm">{hours} · {t("studioFlow.editor.zone")}</p>
      {!!sessions.length && <p className="text-sm text-white/75">{t("studioFlow.editor.sessionLimits")}</p>}
    </>}
    {!!sessions.length && <>
    <h3 className="text-sm font-semibold text-foreground/90">{t("eventProgram.title")}</h3>
    <ul className="space-y-3 text-sm">
      {sessions.map(session=><li key={session.id}>
        <strong className="font-semibold">{session.label}</strong>
        {session.note&&<p className="text-white/75">{session.note}</p>}
        {session.tickets&&<p className="text-white/65">{session.tickets}</p>}
      </li>)}
    </ul>
    {event.ticketTypes?.some(tier=>tier.sessionIds?.length)&&<p className="text-sm text-white/75">{t("eventProgram.passes")}</p>}
    </>}
  </section>;
}

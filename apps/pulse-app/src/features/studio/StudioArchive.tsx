"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { LineChart, ChevronLeft, ChevronRight, Copy, History, ReceiptText, Shirt, Ticket } from "lucide-react";
import type { Event } from "@/core/DataProvider";
import { RequestError } from "@/components/ui/RequestFeedback";
import { formatEventDateShort } from "@/features/events/dateFormat";
import { StudioDock } from "./StudioWorkspace";
import { StudioTickets } from "./StudioReport";
import { Poster } from "./StudioShift";
import { deskLink, manageLink, numberText, reportLink } from "./edition";
import s from "./archive.module.css";

type Props = {
  event:Event; back:string; manage:string; sold?:number; scans?:number; stored?:number; revenue?:number;
  failed:boolean; retry():void; allowTemplate:boolean;
};

export function StudioArchive({event,back,manage,sold,scans,stored,revenue,failed,retry,allowTemplate}:Props) {
  const { t,i18n } = useTranslation("studio");
  const { t: copy } = useTranslation(undefined,{keyPrefix:"studioFlow.edition"});
  const [dialog,show] = useState(false);
  const id = event.id;
  const n = (value?:number)=>numberText(value,i18n.language);
  const tickets = !event.externalTicketUrl;
  const history = reportLink(id,"scans",true);
  const desk = deskLink(id,true);
  const template = "/studio/editor?template=" + encodeURIComponent(id) + "&from=event";
  const exit = <Link className={s.back} href={back} aria-label={t("back")} data-testid="studio-edition-back"><ChevronLeft/></Link>;
  return <main className={s.page} data-testid="studio-edition">
    <aside><Poster item={event}/>{exit}
      <nav>
        <Link aria-current="page" href={manageLink(id,"studio-events")}><LineChart/>{copy("results")}<ChevronRight/></Link>
        {tickets && <Link href={history}><History/>{copy("history")}<ChevronRight/></Link>}
        <Link href={desk}><Shirt/>{copy("unclaimed")}<ChevronRight/></Link>
        {allowTemplate && <Link href={template}><Copy/>{copy("template")}<ChevronRight/></Link>}
      </nav>
    </aside>
    <section>
      <header>{exit}<div><h1>{copy("results")}</h1><p>{event.status === "cancelled" ? t("cancelledEdition") : copy("complete")}</p></div></header>
      <div className={s.photo}>
        {event.bannerUrl && <img alt="" src={event.bannerUrl}/>}
        <h2>{event.title}</h2><p>{formatEventDateShort(event.startTime)}　·　{event.locationName}</p>
      </div>
      {tickets && <div className={s.totals}><p>{t("sold")}<strong>{n(sold)}</strong></p><p>{t("checked")}<strong>{n(scans)}</strong></p></div>}
      <nav>
        {tickets && <Link href={history}><History/>{copy("history")}<span>{n(scans)}</span><ChevronRight/></Link>}
        <Link href={desk}><Shirt/>{copy("unclaimed")}<span>{n(stored)}</span><ChevronRight/></Link>
        {tickets && <div><ReceiptText/>{t("revenue")}<span>{n(revenue)}{revenue != null && " RON"}</span></div>}
      </nav>
      {failed && <RequestError onRetry={retry}/>}
      <p>{tickets ? copy("closed") : copy("external")}</p>
      <details>
        <summary>{t("manageEvent")}</summary>
        <nav>
          {tickets && <button type="button" onClick={()=>show(true)}><Ticket/>{t("ticketsTitle")}<ChevronRight/></button>}
          <Link href={reportLink(id,"social",true)}>{t("social")}<ChevronRight/></Link>
          <Link href={manage}>{t("manageEvent")}<ChevronRight/></Link>
        </nav>
      </details>
      {allowTemplate && <Link className={s.primary} href={template}><Copy size={20}/>{copy("template")}</Link>}
    </section>
    <div className={s.dock}><StudioDock selection="events"/></div>
    {dialog && <StudioTickets event={event} close={()=>show(false)}/>}
  </main>;
}

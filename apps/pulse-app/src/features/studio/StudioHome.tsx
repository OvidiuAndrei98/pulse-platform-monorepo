"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import {
  CalendarDays, ChevronRight, CloudDownload, ImagePlus, MapPin,
  Pencil, Plus, Settings2, Shirt, Ticket, UsersRound,
} from "lucide-react";
import { useStudioScroll } from "@/app/dashboard/components/useStudioScroll";
import { RequestError } from "@/components/ui/RequestFeedback";
import type { Event } from "@/core/DataProvider";
import { StudioTickets } from "./StudioReport";
import { deskLink, editLink, entryLink, manageLink } from "./edition";
import { StudioBrand, useStudio } from "./StudioWorkspace";
import { useOperations, type Operations } from "./useOperations";
import { StudioEventHeader, StudioOverview, Upcoming } from "./StudioOverview";
import s from "./home.module.css";
import overview from "./overview.module.css";

export function StudioHome() {
  const { featured, user } = useStudio();
  useStudioScroll(user.properties.id, "studio-home", true);
  return <Edition key={featured?.id} />;
}

function Edition() {
  const { mode, featured: event } = useStudio();
  const { t } = useTranslation("studio");
  const [tickets, openTickets] = useState(false);
  const operations = useOperations();
  if (mode === "live" && event) return <>
    <StudioOverview event={event} operations={operations} tickets={() => openTickets(true)} />
    {tickets && <StudioTickets event={event} close={() => openTickets(false)} />}
  </>;
  return <main className={overview.overview} data-mode={mode} data-testid={"studio-" + mode}>
    <header className={overview.header} data-testid="studio-overview-header">
      <span className={overview.brand}><StudioBrand className={overview.logo} /></span>
      <h2 className={overview.wide}>{t("overviewTitle")}</h2>
      {event && <span className={overview.badge}>
        {mode === "draft" ? <Pencil size={15} /> : <CalendarDays size={15} />}
        {t(mode === "draft" ? "draft" : "next")}
      </span>}
    </header>
    {event && <StudioEventHeader event={event} data={operations.data} />}
    {operations.failed && <RequestError message={t("partial")} busy={operations.refreshing} onRetry={operations.retry} />}
    <div className={s.columns}>
      {mode === "upcoming" && event ? <>
        <Preparation event={event} operations={operations} />
        <Upcoming event={event} />
      </> : <GettingStarted draft={event} />}
    </div>
  </main>;
}

function Preparation({ event, operations }: { event: Event; operations: Operations }) {
  const { t } = useTranslation("studio");
  const { data, internal, prepared, pending } = operations;
  const status = (done: boolean | undefined, label: string) => <span data-ready={done}>
    {done === undefined ? "—" : done ? label : t("notReady")}
  </span>;
  return <section className={s.prep}>
    <h3>{t("prep")}</h3>
    <div className={s.tasks}>
      {internal && <Link href={entryLink(event.id, "team")}><UsersRound size={21} aria-hidden />{t("entry")}
        {status(data && data.scans.staff > 0, t("assigned"))}</Link>}
      <Link href={deskLink(event.id)}><Shirt aria-hidden size={21} />{t("cloakroom")}
        {status(data && data.cloakroom.zones > 0, t("configured"))}</Link>
      {internal && <Link href={entryLink(event.id, "offline")}><CloudDownload size={21} aria-hidden />{t("offline")}
        {pending ? <span data-ready={false}>{t("pending", { count: pending })}</span> : status(prepared, t("ready"))}</Link>}
    </div>
    {internal && <p className={s.note}>{t("scanningOpens")}</p>}
    <Link className={s.primary} href={manageLink(event.id)}><Settings2 size={20} aria-hidden />{t("manageEvent")}</Link>
  </section>;
}

function GettingStarted({ draft }: { draft?: Event }) {
  const { t } = useTranslation("studio");
  const { past, events } = useStudio();
  const href = draft ? editLink(draft.id, "studio") : "/studio/editor";
  const archived = !draft && events.length > 0;
  return <section className={s.start}>
    <div>
      <h2 className={s.mobile}>{t(draft ? "finish" : archived ? "create" : "basics")}</h2>
      <h2 className={s.wide}>{t(draft ? "continueDraft" : archived ? "create" : "firstTitle")}</h2>
      <p className={s.mobile}>{t(draft ? "private" : "basicsHint")}</p>
      <p className={s.wide}>{t(draft ? "private" : "firstDescription")}</p>
    </div>
    <div className={s.steps}>
      {!draft && <p><ImagePlus size={21} aria-hidden />{t("details")}</p>}
      {draft ? <>
        <Link href={href}><CalendarDays size={21} aria-hidden />{t("dateVenue")}
          <span>{t(draft.locationName && Date.parse(draft.endTime) > Date.parse(draft.startTime) ? "saved" : "review")}</span>
          <ChevronRight size={16} aria-hidden /></Link>
        <Link href={href}><Ticket size={21} aria-hidden />{t("ticketsAccess")}
          <span>{t("review")}</span><ChevronRight size={16} aria-hidden /></Link>
      </> : <>
        <p><MapPin size={21} aria-hidden />{t("dateVenue")}</p>
        <p><Ticket size={21} aria-hidden />{t("ticketsAccess")}</p>
      </>}
    </div>
    {!!past.length && <Link className={s.archive} href="/studio/events?filter=completed">{t("past")} <ChevronRight size={16} aria-hidden /></Link>}
    <Link href={href} className={s.primary}>{draft ? <Pencil size={20} aria-hidden /> : <Plus size={20} aria-hidden />}
      {t(draft ? "edit" : "create")}</Link>
  </section>;
}

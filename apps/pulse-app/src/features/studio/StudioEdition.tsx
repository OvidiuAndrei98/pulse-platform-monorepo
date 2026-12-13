"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  ChevronLeft, Clock3, CloudDownload, Copy, History, Megaphone, Pencil,
  ScanLine, Settings2, Share2, Shirt, Ticket, UsersRound,
} from "lucide-react";
import { dashboardEventStatus } from "@packages/app-core/events/dashboardEvents";
import { studioEdition, studioOverview } from "@packages/app-core/studio/flow";
import { BackLink } from "@/components/BackLink";
import { RequestError } from "@/components/ui/RequestFeedback";
import type { Event } from "@/core/DataProvider";
import { useStudio } from "./StudioWorkspace";
import { StudioTickets } from "./StudioReport";
import { adminLink, deskLink, editLink, editionOrigin, type EditionOrigin, entryLink, numberText, reportLink } from "./edition";
import { useOperations } from "./useOperations";
import { StudioEventHeader } from "./StudioOverview";
import s from "./overview.module.css";
import { StudioOptions, StudioOption } from "./StudioOptions";
import { StudioManage } from "./StudioManage";
import { useStudioDesktop } from "./useStudioDesktop";

export function StudioEdition() {
  const { events } = useStudio();
  const params = useSearchParams();
  const event = events.find(item => item.id === params.get("eventId"));
  const source = editionOrigin(params.get("from"));
  const back = source === "studio" ? "/studio" : source === "studio-account" ? "/studio/account" : "/studio/events";
  const { t } = useTranslation("studio");
  const desktop = useStudioDesktop();
  if (desktop) return <StudioManage/>;
  if (!event) return <main className="space-y-4 p-6"><Link href={back}>{t("back")}</Link><p role="alert">{t("unavailable")}</p></main>;
  return <Edition key={event.id} event={event} back={back} source={source} />;
}

function Edition({ event, back, source }: {
  event: Event; back: string; source: EditionOrigin;
}) {
  const { now } = useStudio();
  const { t, i18n } = useTranslation("studio");
  const { t: labels } = useTranslation();
  const [dialog, show] = useState(false);
  const { data, failed, retry, prepared, pending } = useOperations(event);
  const { id } = event;
  const state = studioEdition(event, now);
  const { sold, scanned } = studioOverview(event, data);
  const n = (value?: number) => numberText(value, i18n.language);
  const status = state.live ? t("live") : state.prepare && event.status === "published"
    ? t("upcoming") : labels(dashboardEventStatus(event, now));
  const origin = "&origin=" + source;
  const promotion = "/studio/promotions?from=event&eventId=" + encodeURIComponent(id) + origin;
  const offline = entryLink(id, "offline", "event") + origin;
  const desk = deskLink(id, true) + origin;
  const ready = pending ? t("pending", { count: pending }) : prepared ? t("ready") : t("prepare");
  const edit = editLink(id) + origin;
  const tickets = () => show(true);
  return <main className={s.overview} data-testid="studio-edition" data-report="edition">
    <div className={s.summary}>
      <header className={s.header}>
        <BackLink className={s.back} canReturnTo={path => path === back} href={back} aria-label={t("back")} data-testid="studio-edition-back"><ChevronLeft size={22} /></BackLink>
        {state.editable && <div className={s.shortcuts}>
          <Link href={edit} aria-label={t("summaryEdit")}><Pencil size={16} /><span>{t("summaryEdit")}</span></Link>
          {state.promote && <Link href={promotion} aria-label={t("promote")}><Megaphone size={16} /><span>{t("promote")}</span></Link>}
        </div>}
        <span className={s.badge} data-live={state.live}>{status}</span>
      </header>
      <StudioEventHeader event={event} data={data} tickets={state.canInspectTickets ? tickets : undefined} origin={source} />
    </div>
    <section className={s.controls}>
      <StudioOptions className={s.rows}>
        {state.canInspectTickets && <>
          <StudioOption icon={Ticket} target={tickets} label={labels("studioFlow.edition.ticketList")} value={n(sold) + " " + t("soldShort")} />
          <StudioOption icon={state.live ? ScanLine : History} target={reportLink(id,"scans",true) + origin}
            label={state.live ? t("scans") : t("history")} value={n(scanned) + " " + t("checkLabel")} />
        </>}
        {state.showSocial && <StudioOption icon={Share2} target={reportLink(id,"social",true) + origin} label={t("social")}
          value={data && t(data.social.shares === 1 ? "summaryShare" : "summaryShares",{count:data.social.shares})} />}
        {(state.live || state.prepare) && <StudioOption icon={UsersRound} target={entryLink(id,"team","event") + origin} label={t("summaryTeam")}
          value={data && t(data.scans.staff || data.cloakroom.staff ? "assigned" : "summaryUnassigned")} />}
        {(state.prepare || state.archive) && <StudioOption icon={Shirt} target={desk} label={t(state.archive ? "unclaimed" : "cloakroom")}
          value={state.archive ? n(data?.cloakroom.storedItems) : data && t(data.cloakroom.zones ? "configured" : "configure")} />}
        {state.canPrepare && <>
          <StudioOption icon={CloudDownload} target={offline} label={t("offline")} value={ready} />
          <StudioOption icon={Clock3} label={t("scan")} value={t("opensLater")} />
        </>}
        <StudioOption icon={Settings2} target={adminLink(id, source)} label={t("manageEvent")} data-testid="studio-edition-manage" />
      </StudioOptions>
      {state.canPrepare && <p>{t("prepareHelp")}</p>}
      {state.archive && state.internal && <p>{labels("studioFlow.edition.closed")}</p>}
      {failed && <RequestError onRetry={retry} />}
      <div className={s.actions}>
        {state.canScan && <Link className={s.scan} href={entryLink(id,"scan","event") + origin}><ScanLine size={19} />{t("scan")}</Link>}
        {(state.live || state.prepare && !state.internal) && <Link className={state.canScan ? s.desk : s.scan} href={desk}><Shirt size={19} />{t("cloakroom")}</Link>}
        {state.canPrepare && <Link className={s.scan} href={offline}><CloudDownload size={19} />{t("prepareDevice")}</Link>}
        {state.draft && state.editable && <Link className={s.scan} href={edit}><Pencil size={19} />{t("edit")}</Link>}
        {state.canUseTemplate && <Link className={s.scan} href={"/studio/editor?template=" + encodeURIComponent(id) + "&from=event" + origin}><Copy size={19} />{t("template")}</Link>}
      </div>
    </section>
    {dialog && state.canInspectTickets && <StudioTickets event={event} close={() => show(false)} />}
  </main>;
}

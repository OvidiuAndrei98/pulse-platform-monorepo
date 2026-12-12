"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  BadgePercent, ChevronRight, CircleAlert, CloudDownload, Home, ImagePlus, Megaphone,
  MicVocal, Pencil, ScanLine, Settings2, Share2, Shirt, Ticket, TicketPlus, UsersRound, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { ApiError } from "@packages/api-client/client";
import { dashboardEventCapabilities, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import type { Event, EventCancellationRequest } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { StudioCancellation, StudioUpdates } from "./StudioPublishing";
import { StudioGuests } from "./StudioGuests";
import { useStudio } from "./StudioWorkspace";
import { dashboardLink, deskLink, editLink, entryLink, manageLink, numberText, reportLink } from "./edition";
import { EventTool, OwnedEvent } from "./EventTool";
import s from "./tool.module.css";

type Child = "mTickets" | "mPromo" | "mUpdates" | "mOps" | "mCancel";
export type ManagementPart = {
  event: Event; readOnly: boolean; busy: boolean; extra: React.ReactNode; exit(): void; setBusy(value: boolean): void;
};
export function StudioManage() {
  return <OwnedEvent>{event => <Manage key={event.id} event={event} />}</OwnedEvent>;
}

function Manage({event}: {event: Event}) {
  const { t, i18n } = useTranslation(undefined, {keyPrefix:"studioFlow"});
  const { t: local } = useTranslation("studio");
  const params = useSearchParams();
  const [child, show] = useState<Child | undefined>(() => params.get("view") === "cancellation" ? "mCancel" : undefined);
  const [busy, setBusy] = useState(false);
  const {user, now} = useStudio();
  const router = useRouter();
  const id = event.id;
  const from = params.get("from");
  const origin = from === "studio" || from === "studio-account" ? from : "studio-events";
  const details = manageLink(id, origin);
  const promotion = "/studio/promotions?from=manage&eventId=" + encodeURIComponent(id) + "&origin=" + origin;
  const status = useCachedClientQuery<EventCancellationRequest | null>(
    event.status !== "draft" ? "studio:cancel:" + user.properties.id + ":" + id : null,
    async () => {
      try { return (await user.getEventCancellationRequest(id)) ?? null; }
      catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error; }
    }, null, {staleTimeMs:0},
  );
  const caps = dashboardEventCapabilities(event, now);
  const ongoing = status.data && ["pending","refunding","failed"].includes(status.data.status);
  const readOnly = !caps.editable || !!ongoing || !!status.error || !!status.refreshError || !!status.pending;
  const showRequest = !!status.data || !readOnly && ["published","scheduled"].includes(event.status);
  const stats = studioEventMetrics(event);
  const external = !!event.externalTicketUrl;
  const canPromote = !readOnly && !caps.live && event.status === "published";
  function open(next?: Child) { if (!busy) { show(next); window.scrollTo({top:0}); } }
  function exit() { if (child) open(); else if (!busy) router.push(details); }
  const link = (name: string, Icon: LucideIcon, target: string | (() => void), value?: string) => {
    const body = <><Icon /><div>{t(name)}</div>{value && <small>{value}</small>}<ChevronRight /></>;
    return typeof target === "string" ? <Link className={s.row} href={target} data-testid={"studio-" + name}>{body}</Link> :
      <button type="button" className={s.row} data-testid={"studio-" + name} onClick={target}>{body}</button>;
  };
  const n = (value: number | undefined) => numberText(value, i18n.language);
  const extra = <div className={s.summary}>
    {!external && <>
      <div>
        <p>{local("sold")}<strong>{n(stats.sold)}{stats.capacity != null && " / " + n(stats.capacity)}</strong></p>
        <p>{local("revenue")}<strong>{n(stats.revenue)}{stats.revenue != null && " RON"}</strong></p>
        <p>{local("checked")}<strong>{n(stats.scanned)}</strong></p>
      </div>
      {!!stats.capacity && stats.sold != null && <progress aria-label={local("sold")} value={stats.sold} max={stats.capacity} />}
    </>}
    {link("edition.overview", Home, details)}
    {link("manageEvent", Settings2, () => child ? open() : router.push(dashboardLink(id, origin)))}
    {!readOnly && link("mEdit", Pencil, editLink(id, "manage"))}
    {canPromote && link("mNewPromo", Megaphone, promotion)}
  </div>;
  const menu = <>
    <section>
      <h2>{t("mEvent")}<button type="button" onClick={() => router.push(dashboardLink(id, origin))}>{t("mDetails")}</button></h2>
      <div className={s.box}>
        {readOnly ? link("edition.overview", Home, details) : <>
          {link("mEdit", Pencil, editLink(id, "manage"))}
          {link("mLineup", MicVocal, editLink(id, "manage") + "&section=lineup", String(event.lineup?.length ?? 0))}
          {link("mTypes", Ticket, editLink(id, "manage") + "&section=tickets", external ? undefined : String(event.ticketTypes?.length ?? 0))}
        </>}
      </div>
    </section>
    <section>
      <h2>{t("mGuests")}</h2><div className={s.box}>
        {!external && <>{link("mTickets", TicketPlus, () => open("mTickets"))}{link("mPromo", BadgePercent, () => open("mPromo"))}</>}
        {canPromote && link("mNewPromo", Megaphone, promotion)}
        {!readOnly && link("mUpdates", ImagePlus, () => open("mUpdates"))}
      </div>
    </section>
    <div className={s.box}>{link("mOps", Settings2, () => open("mOps"))}</div>
    {status.error || status.refreshError ? <RequestError onRetry={status.retry} /> : showRequest &&
      <button type="button" className={s.cancel} onClick={() => open("mCancel")} data-testid="studio-mCancel">
        <CircleAlert size={20} />{t(status.data ? "mRequest" : "mCancel")}
      </button>}
  </>;
  const part = { event, readOnly, busy, setBusy, extra, exit };
  if (child === "mUpdates") return <StudioUpdates {...part}/>;
  if (child === "mCancel" && status.pending) return <RequestProgress/>;
  if (child === "mCancel" && showRequest) return <StudioCancellation {...part} current={status.data} refresh={status.retry}/>;
  if (child === "mTickets" || child === "mPromo") return <StudioGuests {...part} key={child} invitations={child === "mTickets"}/>;
  return <EventTool id="manage" title={t(child ?? "manageEvent")} event={event} exit={exit} busy={busy} extra={extra}>
    {status.pending && !child ? <RequestProgress /> :
      child === "mOps" ? <div className={s.box}>
        {!external && caps.live && link("scan", ScanLine, entryLink(id, "scan", "event"))}
        {link("edition.team", UsersRound, entryLink(id,"team","event"))}
        {link("wardrobe", Shirt, deskLink(id, true))}
        {!external && !readOnly && event.status === "published" && link("offline", CloudDownload, entryLink(id, "offline","event"))}
        {!external && link("scans", ScanLine, reportLink(id,"scans",true))}
        {link("social", Share2, reportLink(id,"social",true))}
      </div> : menu}
  </EventTool>;
}

"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  BadgePercent, ChevronLeft, CircleAlert, CloudDownload, Ellipsis, History, Home, ImagePlus, LineChart, Link2, Megaphone,
  MicVocal, Pencil, ScanLine, Settings2, Share2, Shirt, Ticket, TicketPlus, UsersRound, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { ApiError } from "@packages/api-client/client";
import { dashboardEventCapabilities, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { editionSummary, isEditionSection, type EditionSection } from "@packages/app-core/studio/editionSummary";
import { studioEdition } from "@packages/app-core/studio/flow";
import type { Event, EventCancellationRequest } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { ValidationHistoryDrawer } from "@/features/scanner/presentation/ValidationHistoryDrawer";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { StudioCancellation, StudioUpdates } from "./StudioPublishing";
import { StudioGuests } from "./StudioGuests";
import { useStudio } from "./StudioWorkspace";
import { adminLink, deskLink, editLink, editionOrigin, entryLink, manageLink, numberText, reportLink, returnToEdition } from "./edition";
import { StudioOption, StudioOptions } from "./StudioOptions";
import { EditionDetails } from "./EditionDetails";
import { StudioEditionSummary } from "./StudioEditionSummary";
import { EventTool, OwnedEvent } from "./EventTool";
import s from "./tool.module.css";
import { DesktopEvent } from "./DesktopEvent";
import { useStudioDesktop } from "./useStudioDesktop";

type Child = "mTickets" | "mPromo" | "mUpdates" | "mCancel";
export type ManagementPart = {
  embedded?: boolean;
  event: Event; readOnly: boolean; busy: boolean; extra: React.ReactNode; exit(): void; setBusy(value: boolean): void;
};
export function StudioManage() {
  return <OwnedEvent>{event => <Manage key={event.id} event={event} />}</OwnedEvent>;
}

function Manage({event}: {event: Event}) {
  const { t, i18n } = useTranslation(undefined, {keyPrefix:"studioFlow"});
  const { t: local } = useTranslation("studio");
  const params = useSearchParams();
  const [cancelOpen, showCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const desktop = useStudioDesktop();
  const viewName = params.get("view");
  const child: Child | undefined = viewName === "cancellation" || (desktop && cancelOpen) ? "mCancel" :
    viewName === "invitations" ? "mTickets" : viewName === "codes" ? "mPromo" : viewName === "updates" ? "mUpdates" : undefined;
  const [viewDetails, view] = useState(false);
  const [history, showHistory] = useState(false);
  const section = params.get("section");
  const {user, now} = useStudio();
  const router = useRouter();
  const id = event.id;
  const origin = editionOrigin(params.get("from"));
  const details = manageLink(id, origin);
  const management = adminLink(id, origin);
  const quick = params.get("quick") === "1";
  const operations = management + "&view=operations";
  const opsOrigin = "&from=operations&origin=" + origin;
  const entryOrigin = "&from=entry-settings&origin=" + origin;
  const summaryLink = (target: EditionSection) => management + "&section=" + target;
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
  const canPromote = !readOnly && studioEdition(event, now).promote && (!desktop || !caps.live);
  function exit() {
    if (busy) return;
    if (desktop && cancelOpen) return showCancel(false);
    returnToEdition(router, child && !quick ? management : details);
  }
  const link = (name: string, icon: LucideIcon, target: string | (() => void), value?: string) =>
    <StudioOption icon={icon} label={t(name)} value={value} target={target} data-testid={"studio-" + name} />;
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
    {(child || isEditionSection(section)) && link("edition.overview", Home, details)}
    {child && link("manageEvent", Settings2, exit)}
    {!readOnly && link("mEdit", Pencil, editLink(id, "manage") + "&origin=" + origin)}
    {canPromote && link("mNewPromo", Megaphone, promotion)}
  </div>;
  const menu = <>
    <section>
      <h2>{t("mEvent")}<button type="button" data-testid="studio-edition-details" onClick={() => router.push(summaryLink("overview"))}>{t("mDetails")}</button></h2>
      <StudioOptions>
        {!readOnly && link("mEdit", Pencil, editLink(id, "manage") + "&origin=" + origin)}
        {link("mLineup", MicVocal, summaryLink("lineup"), String(event.lineup?.length ?? 0))}
        {link("mTypes", Ticket, summaryLink("tickets"), external ? undefined : String(event.ticketTypes?.length ?? 0))}
      </StudioOptions>
    </section>
    {(!external || !readOnly) && <section>
      <h2>{t("mGuests")}</h2><StudioOptions>
        {!external && <>{link("mTickets", TicketPlus, management + "&view=invitations")}{link("mPromo", BadgePercent, management + "&view=codes")}</>}
        {canPromote && link("mNewPromo", Megaphone, promotion)}
        {!readOnly && link("mUpdates", ImagePlus, management + "&view=updates")}
      </StudioOptions>
    </section>}
    <StudioOptions>{link("mOps", Settings2, operations)}</StudioOptions>
    {status.error || status.refreshError ? <RequestError onRetry={status.retry} /> : showRequest &&
      <button type="button" className={s.cancel} onClick={() => router.push(management + "&view=cancellation")} data-testid="studio-mCancel">
        <CircleAlert size={20} />{t(status.data ? "mRequest" : "mCancel")}
      </button>}
  </>;
  const part = { event, readOnly, busy, setBusy, extra, exit };
  if (desktop) return <DesktopEvent {...part} details={()=>view(true)}
    cancel={showRequest ? ()=>showCancel(true) : undefined}
    cancelLabel={t(status.data ? "mRequest" : "mCancel")}
    promotion={canPromote ? promotion : undefined}>
    {!!(status.error || status.refreshError) && <RequestError onRetry={status.retry}/>}
    {child==="mCancel" && showRequest && <StudioCancellation {...part} embedded current={status.data} refresh={status.retry}/>}
    {viewDetails && <EditionDetails event={event} readOnly={readOnly} close={()=>view(false)}/>}
  </DesktopEvent>;
  if (child === "mUpdates") return <StudioUpdates {...part}/>;
  if (child === "mCancel" && status.pending) return <RequestProgress/>;
  if (child === "mCancel" && showRequest) return <StudioCancellation {...part} current={status.data} refresh={status.retry}/>;
  if (!external && (child === "mTickets" || child === "mPromo")) return <StudioGuests {...part} key={child} invitations={child === "mTickets"}/>;
  if (isEditionSection(section)) {
    const summary = editionSummary(event, section, i18n.language, t, now);
    const edit = editLink(id, "manage") + "&origin=" + origin + "&section=" + (section === "overview" ? "details" : section) + "&summary=" + section;
    return <EventTool id="manage" workspace={section === "tickets" ? "tickets" : undefined} title={summary.title} event={event} busy={busy} extra={extra}
      exit={() => returnToEdition(router, quick ? details : management)}
      control={section === "overview" && <button className={s.circle} type="button" aria-label={t("summary.more")}
        data-testid="studio-summary-more" onClick={() => view(true)}><Ellipsis /></button>}>
      <StudioEditionSummary event={event} section={section} summary={summary} edit={readOnly ? undefined : edit} />
      {viewDetails && <EditionDetails event={event} readOnly={readOnly} close={() => view(false)} />}
    </EventTool>;
  }
  const canPrepare = !external && !readOnly && event.status === "published";
  if (params.get("view") === "entry-settings" && !external && (caps.live || canPrepare)) {
    const scan = entryLink(id, "scan") + entryOrigin;
    return <EventTool id="manage" title={t("mEntry")} event={event} exit={() => returnToEdition(router, operations)} busy={false}>
      <section>
        <h2>{t("mScanner")}</h2>
        <StudioOptions>
          {link("regLog", History, () => showHistory(true))}
          {canPrepare && link("offline", CloudDownload, entryLink(id, "offline") + entryOrigin)}
          {caps.live && link("scan", ScanLine, scan)}
        </StudioOptions>
      </section>
      <section>
        <h2>{t("railTeam")}</h2>
        <StudioOptions>
          {link("mGateStaff", UsersRound, entryLink(id, "team") + entryOrigin + "&section=entry")}
          {link("gateTemporary", Link2, entryLink(id, "team") + entryOrigin + "&section=temporary")}
        </StudioOptions>
      </section>
      <p>{t("mGateHint")}</p>
      {history && <ValidationHistoryDrawer eventId={id} title={event.title} startTime={event.startTime}
        onClose={() => showHistory(false)} onScan={caps.live ? () => router.push(scan) : undefined} />}
    </EventTool>;
  }
  if (params.get("view") === "operations") return <EventTool id="manage" title={t("mOps")} event={event}
    exit={() => returnToEdition(router, management)} busy={false}
    footer={<Link className={s.action} data-testid="studio-mBackEvent" href={details}><ChevronLeft size={18}/>{t("mBackEvent")}</Link>}>
    <section className={s.operations}>
      <h2>{t("mAccess")}</h2>
      <StudioOptions>
        {link("edition.team", UsersRound, entryLink(id, "team") + opsOrigin)}
        {!external && (caps.live || canPrepare) && link("mEntry", ScanLine, management + "&view=entry-settings")}
        {readOnly ? link("wardrobe", Shirt, deskLink(id) + opsOrigin) : link("mDesk", Shirt, deskLink(id) + opsOrigin + "&action=setup")}
      </StudioOptions>
    </section>
    {event.status !== "draft" && <section className={s.operations}>
      <h2>{t("mReporting")}</h2>
      <StudioOptions>
        {!external && link("scans", LineChart, reportLink(id,"scans") + opsOrigin)}
        {link("social", Share2, reportLink(id,"social") + opsOrigin)}
      </StudioOptions>
    </section>}
  </EventTool>;
  return <EventTool id="manage" workspace="more" title={t("manageEvent")} event={event} exit={exit} busy={busy} extra={extra}>
    {status.pending && !child ? <RequestProgress /> : menu}
  </EventTool>;
}

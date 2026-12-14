"use client";

import Link from "next/link";
import { ChevronRight, MoreHorizontal, ScanLine, Share2, Shirt, UsersRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { studioDateParts, studioEdition, studioMonthScale, studioOverview, studioUpNext } from "@packages/app-core/studio/flow";
import { studioWardrobeAvailability } from "@packages/app-core/wardrobe/flow";
import type { Event } from "@/core/DataProvider";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { RequestError } from "@/components/ui/RequestFeedback";
import { LivePicker, StudioBrand, useStudio } from "./StudioWorkspace";
import { deskLink, editLink, type EditionOrigin, entryLink, manageLink, numberText, reportLink } from "./edition";
import { StudioOption, StudioOptions } from "./StudioOptions";
import { ScanChart, Occupancy } from "./LiveCards";
import type { Operations } from "./useOperations";
import { useStudioDesktop } from "./useStudioDesktop";
import { useRouter } from "next/navigation";
import s from "./overview.module.css";

function EditionDate({ start, day, month }: { start: string; day: string; month: string }) {
  return <time className={s.calendarDate} dateTime={start}>{day}
    <small style={{ fontSize: studioMonthScale(month) + "em" }}>{month}</small>
  </time>;
}

function EditionInfo({ event, main = false, live }: { event: Event; main?: boolean; live?: string }) {
  const { i18n } = useTranslation("studio");
  const { month, day, time } = studioDateParts(event.startTime, i18n.language);
  const Title = main ? "h1" : "strong";
  return <>
    <div className={s.caption}>
      <Title>{event.title}{live && <span className={s.liveLabel}>{live}</span>}</Title>
      <p><span>{event.locationName || event.city}</span><span className={s.wide}>· {day} {month}</span>
        {time && <><span aria-hidden>·</span><span>{time}</span></>}</p>
    </div>
    <EditionDate start={event.startTime} day={day} month={month} />
  </>;
}

function RecentAdmissions({ id, count }: { id: string; count?: number }) {
  const { t } = useTranslation("studio");
  const { user } = useStudio();
  const wide = useStudioDesktop();
  const recent = useCachedClientQuery<ReadableSchema<"ValidationScanHistoryResponse"> | null>(
    wide && count ? "studio:recent:" + user.properties.id + ":" + user.properties.role + ":" + id + ":" + count : null,
    () => ApiClient.instance.get("/dashboard/ticket-validation/events/{id}/scans", {
      params: { path: { id }, query: { scope: "all", limit: 3 } }, cache: "no-store",
    }), null, { staleTimeMs: 15000 });
  if (!wide) return null;
  return <section className={s.recent}>
    <header><h2>{t("recentAdmissions")}</h2><Link href={reportLink(id,"scans")}>{t("seeAll")}</Link></header>
    {recent.error || recent.refreshError ? <RequestError onRetry={recent.retry} /> :
      !count || !recent.data?.scans?.length ? <p>{recent.pending && count ? "…" : t("noScans")}</p> :
      <table><thead><tr><th>{t("ticketColumn")}</th><th>{t("validatedBy")}</th><th>{t("latestTime")}</th></tr></thead>
        <tbody>{recent.data.scans.slice(0,3).map(scan => <tr key={scan.ticketId}>
          <td>{scan.ticketType}</td><td>{scan.scannedBy.name || "—"}</td><td>{studioDateParts(scan.validatedAt, "en").time}</td>
        </tr>)}</tbody>
      </table>}
  </section>;
}

export function Upcoming({ event }: { event: Event }) {
  const { upcoming } = useStudio();
  const { t, i18n } = useTranslation("studio");
  const desktop = useStudioDesktop();
  const rows = studioUpNext(upcoming, event.id);
  if (!rows.length) return null;
  if (desktop) return <section className={s.nextEditions}>
    <header><h2>{t("upNextTitle")}</h2><Link href="/studio/events">{t("allEvents")}</Link></header>
    {rows.slice(0,3).map(item => {
      const {day, month, time} = studioDateParts(item.startTime, i18n.language);
      return <Link key={item.id} href={manageLink(item.id)}>
        {item.bannerUrl ? <img src={item.bannerUrl} alt=""/> : <span/>}
        <strong>{item.title}</strong><span>{item.locationName || item.city}</span>
        <time dateTime={item.startTime}>{day} {month}{time && <> · {time}</>}</time><ChevronRight size={16} aria-hidden />
      </Link>;
    })}
  </section>;
  const only = rows.length === 1 ? rows[0] : undefined;
  if (only) return <section className={s.upcoming} data-single><div>
    <Link href={manageLink(only.id)}>
      {only.bannerUrl ? <img src={only.bannerUrl} width={52} height={42} alt="" /> : <span className={s.blank} />}
      <div className={s.caption}><strong>{only.title}</strong>
        <p>{[t("upNextTitle"), only.locationName || only.city].filter(Boolean).join(" · ")}</p></div>
      <EditionDate start={only.startTime} {...studioDateParts(only.startTime, i18n.language)} />
    </Link>
  </div></section>;
  return <section className={s.upcoming}>
    <header><h2>{t("upNextTitle")}</h2><Link data-studio-drilldown="" href="/studio/events">{t("allEvents")}</Link></header>
    <StudioOptions>{rows.map(item => <Link key={item.id} href={manageLink(item.id)}>
      {item.bannerUrl ? <img src={item.bannerUrl} width={60} height={60} alt="" /> : <span className={s.blank} />}
      <EditionInfo event={item} />
    </Link>)}</StudioOptions>
  </section>;
}

export function StudioEventHeader({ event, data, tickets, origin }: {
  event: Event; data: Operations["data"]; tickets?(): void; origin?: EditionOrigin;
}) {
  const { t, i18n } = useTranslation("studio");
  const { now } = useStudio();
  const wide = useStudioDesktop();
  const state = studioEdition(event, now);
  const { sold, scanned, capacity, eligible, revenue } = studioOverview(event, data);
  const { id } = event;
  const internal = !event.externalTicketUrl?.trim();
  const number = (n?: number) => numberText(n, i18n.language);
  const detail = !!origin;
  const report = (view: "scans" | "social") => reportLink(id, view, detail) + (origin ? "&origin=" + origin : "");
  const feature = <>
        {event.bannerUrl ? <img src={event.bannerUrl} className={s.photo} alt="" fetchPriority="high" /> : <span className={s.photo} />}
        <EditionInfo main event={event} live={wide && state.live ? t("live") : undefined} />
  </>;
  return (
    <section className={s.hero}>
      {detail ? <div className={s.feature}>{feature}</div> :
        <Link className={s.feature} href={state.draft ? editLink(id,"studio") : manageLink(id)}>{feature}</Link>}
      {!detail && state.live && <div className={s.actions}>
        {internal && <Link href={entryLink(id, "scan")} className={s.scan} data-testid="studio-scan">
          <ScanLine aria-hidden size={19} />{t("scan")}</Link>}
        <Link href={deskLink(id)} className={s.desk} data-testid="studio-desk">
          <Shirt aria-hidden size={19} />{t("cloakroom")}</Link>
        <Link className={s.more} href={manageLink(id)} aria-label={t("manageEvent")}><MoreHorizontal size={22} /></Link>
      </div>}
      {state.showSales ? <div className={s.sales} data-history={state.canInspectTickets}>
        {state.canInspectTickets && <Link className={s.checked} href={report("scans")}>
          <span>{t("checked")}</span>
          <strong>{number(scanned)} {eligible != null && <small>/ {number(eligible)}</small>}</strong>
          {!!eligible && scanned != null && <progress aria-label={t("checked")} value={scanned} max={eligible} />}
        </Link>}
        <button type="button" disabled={!tickets} className={s.sold} onClick={tickets}>
          <span className={s.wide}>{t("sold")}</span>
          <strong>{number(sold)} <small>{!!capacity && "/ " + number(capacity)} <span className={s.phone}>{t("soldShort")}</span></small></strong>
          {!!capacity && sold != null && <progress aria-label={t("sold")} value={sold} max={capacity} />}
        </button>
        {state.showSocial ? <Link href={wide ? manageLink(id) + "&section=social" : report("social")} className={s.revenue} aria-label={t("social") + " · " + number(revenue)}>
          <span className={s.wide}>{t("ticketRevenue")}</span>
          <strong>{number(revenue)} {revenue != null && <small>RON</small>}</strong>
          {data?.social.attributedRevenueBani != null && <span className={s.wide}><Share2 size={15} />{number(data.social.attributedRevenueBani / 100)} RON {t("viaFriends")}</span>}
        </Link> : <div className={s.revenue}>
          <span className={s.wide}>{t("ticketRevenue")}</span>
          <strong>{number(revenue)} {revenue != null && <small>RON</small>}</strong>
        </div>}
      </div> : !internal && (state.showSocial ?
        <Link className={s.external} href={report("social")}>{t("external")} · {t("social")} ›</Link> :
        <p className={s.external}>{t("external")}</p>)}
    </section>
  );
}

export function StudioOverview({ event, operations, tickets }: {
  event: Event; operations: Operations; tickets: () => void;
}) {
  const { t, i18n } = useTranslation("studio");
  const { data, internal, failed, refreshing, retry } = operations;
  const wide = useStudioDesktop();
  const router = useRouter();
  const { live } = useStudio();
  const ro = i18n.language.startsWith("ro");
  const { scanned } = studioOverview(event, data);
  const { id } = event;
  const desk = data?.cloakroom;
  const wardrobe = studioWardrobeAvailability(desk, ro);
  const number = (n?: number) => numberText(n, i18n.language);
  const report = reportLink(id, "scans");
  const opening = wide && internal && !!data && scanned === 0;
  return <main className={s.overview} data-desk={wide || undefined} data-opening={opening || undefined} data-testid="studio-live">
    <header className={s.header} data-testid="studio-overview-header">
      <span className={s.brand}><StudioBrand className={s.logo} /></span>
      <h2 className={s.wide}>{t("overviewTitle")}</h2>
      {(!wide || live.length > 1) && <LivePicker />}
    </header>
    <StudioEventHeader event={event} data={data} tickets={wide ? () => router.push(manageLink(id) + "&section=tickets") : tickets} />
    {failed && <RequestError message={t("partial")} busy={refreshing} onRetry={retry} />}
    {!wide ? <StudioOptions className={s.liveOptions}>
      {internal && <div>
        <div className={s.scanActions}>
          <StudioOption target={report} icon={ScanLine} label={number(scanned) + " " + t("checkLabel")}
            hint={scanned === 0 ? t("firstGuest") : data ? number(data.chart.total) + " " + t("lastQuarter") : "—"}
            trailing={data?.scans.staff ? false : undefined} />
          {!!data?.scans.staff && <Link className={s.people} href={entryLink(id, "team")} aria-label={t("assignedStaff", { count: data.scans.staff })}>
            <UsersRound size={16} />{data.scans.staff}
            <ChevronRight size={16} aria-hidden />
          </Link>}
        </div>
        {data && scanned !== 0 && <div className={s.liveChart}><ScanChart chart={data.chart} overview /></div>}
      </div>}
      <StudioOption data-testid="flow-wardrobe" icon={Shirt} target={deskLink(id)} label={t("cloakroom")}
        value={wardrobe.label} valueColor={wardrobe.color} />
    </StudioOptions> : <section className={s.access} data-internal={internal}>
      {internal && <article className={s.admissions}>
        <div className={s.scanLine}>
          <Link href={report}>
            <div>
              <strong className={s.wide}>{t("scans")}</strong>
              <p>{scanned === 0 ? t("firstGuest") : <><b>{number(data?.chart.total)}</b> {t("lastQuarter")}</>}</p>
            </div>
          </Link>
          {opening ? <Link className={s.offline} href={entryLink(id,"offline")}>{ro ? "Acces offline" : "Offline access"}</Link> : !!data?.scans.staff && <Link className={s.people} href={entryLink(id,"team")} aria-label={t("assignedStaff",{count:data.scans.staff})}>
            <UsersRound size={17} />
            <span className={s.wide}>{t("assignedStaff",{count:data.scans.staff})}</span>
          </Link>}
        </div>
        {opening && <p className={s.hint}>{ro ? "Intrările apar aici pe măsură ce scanezi biletele." : "Check-ins will appear here as tickets are scanned."}</p>}
        {data && scanned !== 0 && <ScanChart chart={data.chart} overview />}
      </article>}
      <article className={s.cloakroom}>
        <Link href={deskLink(id)}>
          <strong>{t("cloakroom")}</strong>
          <ChevronRight size={17} />
        </Link>
        {desk && <div className={s.inventory}>
          <Occupancy desk={desk} overview />
          {desk.staff > 0 && <Link href={deskLink(id)}><UsersRound size={17} />{t("assignedStaff",{count:desk.staff})}</Link>}
        </div>}
      </article>
    </section>}
    {internal && !opening && <RecentAdmissions id={id} count={scanned} />}
    {(!wide || opening || !internal) && <Upcoming event={event} />}
  </main>;
}

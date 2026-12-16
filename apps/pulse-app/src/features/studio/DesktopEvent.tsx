"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  ChevronRight,
  CircleAlert,
  CloudDownload,
  Copy,
  Ellipsis,
  FileText,
  Megaphone,
  MicVocal,
  Pencil,
} from "lucide-react";
import { desktopCopy, availableSections, type EventSection } from "@packages/app-core/studio/desktopEvent";
import { studioEdition } from "@packages/app-core/studio/flow";
import { summaryModel, type SummaryTarget } from "@packages/app-core/studio/summary";
import { EventOrders } from "./EventOrders";
import { EventBrief, Trail } from "./EventBrief";
import b from "./brief.module.css";
import { dashboardEventStatus } from "@packages/app-core/events/dashboardEvents";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { MobileEventNav, useStudio } from "./StudioWorkspace";
import { externalHistoryState } from "@/lib/navigation/state";
import { useStudioDesktop } from "./useStudioDesktop";
import { mobileSummaryPhase } from "@packages/app-core/studio/liveSummary";
import { useOperations, type Operations } from "./useOperations";
import { deskLink, editLink, editionOrigin, entryLink, numberText, reportLink } from "./edition";
import { DesktopTickets } from "./DesktopTickets";
import { StudioUpdates } from "./StudioPublishing";
import { StudioGuests } from "./StudioGuests";
import type { ManagementPart } from "./StudioManage";
import s from "./desktopEvent.module.css";

type Props = ManagementPart & {
  details(): void;
  cancel?: () => void;
  cancelLabel: string;
  promotion?: string;
  children?: ReactNode;
};

function MoreMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, show] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const outside = (e: PointerEvent) => {
      if (!anchor.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node)) show(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  function close() {
    show(false);
    anchor.current?.focus();
  }
  return (
    <div
      className={s.menu}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false);
      }}
    >
      <button
        ref={anchor}
        type="button"
        className={s.circle}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => show(!open)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") show(true);
        }}
      >
        <Ellipsis size={18} />
      </button>
      {open && (
        <div
          role="menu"
          ref={list}
          onClick={close}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
              return;
            }
            if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
            e.preventDefault();
            const links = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
            const i = links.indexOf(document.activeElement as HTMLElement);
            links[
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? links.length - 1
                  : (i + (e.key === "ArrowUp" ? -1 : 1) + links.length) % links.length
            ]?.focus();
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function DesktopEvent({ details, cancel, cancelLabel, promotion, children, ...part }: Props) {
  const { event, readOnly, busy } = part;
  const { id } = event;
  const { t, i18n } = useTranslation("studio");
  const { t: copy } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: labels } = useTranslation();
  const ui = desktopCopy(i18n.language.startsWith("ro"));
  const { now } = useStudio();
  const state = studioEdition(event, now);
  const phone = !useStudioDesktop();
  const { data, failed, retry, prepared, pending } = useOperations(event, state.live && state.internal ? "summary" : undefined, phone ? mobileSummaryPhase(state) : undefined);
  const model = summaryModel(event,now,i18n.language,data,prepared && !pending);
  const {copy:words}=model;
  const params = useSearchParams();
  const router = useRouter();
  const tabs = availableSections(state);
  const active = tabs.find((key) => key === params.get("section")) ?? "summary";
  const [guestView, setGuestView] = useState<"invites" | "codes">("invites");
  const [startInvite, setStartInvite] = useState(false);
  const source = usePathname() === "/studio/manage" ? "manage" : "event";
  const edit = editLink(id, source) + "&origin=" + editionOrigin(params.get("from")) +
    (params.has("section") ? "&returnTab=" + active : "");
  const status = state.live
    ? ui.live
    : state.prepare && event.status === "published"
      ? t("upcoming")
      : labels(dashboardEventStatus(event, now));
  const select = (key: EventSection, createInvite = false) => {
    if (key === active || busy) return;
    setStartInvite(key === "guests" && createInvite && !readOnly);
    const updated = new URLSearchParams(params.toString());
    updated.set("section", key);
    updated.delete("view");
    // Same edition, same screen. Keep a shareable tab without stacking browser entries.
    if (window.matchMedia("(max-width: 759px)").matches && (key === "summary" || key === "tickets" || key === "guests")) {
      window.history.replaceState(externalHistoryState(), "", "?" + updated);
      return;
    }
    router.push("/studio/event?" + updated);
  };
  const ops = entryLink(id, "team", "event");
  const scans = reportLink(id, "scans", true);
  const desk = deskLink(id, true);
  const offline = entryLink(id, "offline", "event");
  function go(to:SummaryTarget) {
    if (busy) return;
    if (to === "editDetails" || to === "editTickets") {
      if (!readOnly) router.push(edit + "&via=preparation&section=" + (to === "editDetails" ? "details" : "tickets"));
      return;
    }
    if (to === "addMember") {
      if (!readOnly) router.push(ops + "&section=add-member");
      return;
    }
    if (to==="details") return details();
    if (to==="guests"||to==="tickets") return select(to);
    router.push(({team:ops,links:ops+"&tab=links",scans,wardrobe:desk,offline,edit,
      scanner:entryLink(id,"scan","event"),finance:"/studio/finance?eventId="+encodeURIComponent(id),
      promotions:promotion??"/studio/promotions?from=event&eventId="+encodeURIComponent(id),
      duplicate:"/studio/editor?template="+encodeURIComponent(id)+"&from=event"})[to]);
  }
  const actionMenu = <MoreMenu label={ui.more}>
            {promotion && <Link role="menuitem" href={promotion}><Megaphone size={17}/>{t("promote")}</Link>}
            {tabs.filter(key=>["lineup","updates","social"].includes(key)).map(key=>
              <button key={key} type="button" role="menuitem" data-testid={"event-tab-"+key} onClick={()=>select(key)}>{ui[key]}</button>)}
            <button type="button" role="menuitem" onClick={details} data-testid="studio-edition-details">
              <FileText size={17} />
              {copy("mDetails")}
            </button>
            {state.canUseTemplate && (
              <Link role="menuitem" href={"/studio/editor?template=" + encodeURIComponent(id) + "&from=event"}>
                <Copy size={17} />
                {t("template")}
              </Link>
            )}
            {state.live && state.internal && (
              <Link role="menuitem" href={offline}>
                <CloudDownload size={17} />
                {t("offline")}
              </Link>
            )}
            {cancel && (
              <button
                type="button"
                className={s.danger}
                role="menuitem"
                onClick={cancel}
                data-testid="studio-mCancel"
              >
                <CircleAlert size={17} />
                {cancelLabel}
              </button>
            )}
          </MoreMenu>;
  const pageTitle = active==="guests"?words.guests:active==="tickets"?words.tickets:ui[active];
  return (
    <main className={s.page+" "+b.page} data-testid="studio-edition" data-report="edition" data-studio-busy={busy}>
      <MobileEventNav page={active === "summary" || active === "tickets" || active === "guests" ? active : "more"}
        onSection={select} totals={data?.eventId === event.id ? data.scans : undefined} disabled={busy} readOnly={readOnly}/>
      <div className={b.dashboard}>
      {active==="summary" ? <>
        <EventBrief event={event} data={data} prepared={prepared && !pending} status={status} go={go} readOnly={readOnly}
          pending={pending}
          failed={failed} invites={create => { setGuestView("invites"); select("guests", create); }}
          bannerActions={<>
            {state.live && !readOnly && (
              <Link className={b.edit} href={edit} data-testid="studio-mEdit" aria-label={copy("mEdit")}>
                <Pencil size={16} aria-hidden />
                <span className={b.desk}>{copy("mEdit")}</span>
                <span className={b.shortEdit}>{words.edit}</span>
              </Link>
            )}
            {actionMenu}
          </>}/>
        {failed && <RequestError onRetry={retry}/>}
      </> : <>
        <Trail event={event} title={pageTitle}/>
        {active!=="guests" && active!=="tickets" && <div className={b.heading}><div><h1>{pageTitle}</h1><span className={b.sub}>{event.title} · {model.stamp}</span></div>
          <button className={b.text} onClick={()=>select("summary")}>{words.summary}</button></div>}
      </>}
      {active==="tickets" && <EventOrders key={id} event={event} stamp={model.stamp} data={data}
        edit={readOnly ? undefined : () => router.push(edit + "&section=tickets")}
        invites={() => select("guests")} refresh={retry}>
        <DesktopTickets event={event} editTypes={readOnly ? undefined : () => router.push(edit + "&section=tickets")}/>
      </EventOrders>}
      {active==="guests" && <StudioGuests key={guestView} {...part} invitations={guestView==="invites"} startInvite={startInvite} embedded
        workspaceTabs={counts => <nav className={b.tabs}>{(["invites","codes"] as const).map(value=>
          <button key={value} type="button" disabled={busy} data-testid={"studio-tab-"+value} aria-pressed={guestView===value}
            onClick={()=>{setStartInvite(false);setGuestView(value);}}>{copy(value==="invites"?"quickInvites":"discountCodes")}
            {counts[value] != null && <span className={b.guestCount}>{counts[value]}</span>}</button>)}</nav>}/>}
      {active === "lineup" && (
        <>
          <header className={s.head}>
            <h2>{ui.runningOrder}</h2>
            {!readOnly && (
              <Link href={edit + "&section=lineup"} className={s.accent}>
                <MicVocal size={17} />
                {ui.editLineup}
              </Link>
            )}
          </header>
          <div className={s.panel} style={{ marginTop: 22, paddingBlock: 6 }}>
            {event.lineup?.length ? (
              event.lineup.map((artist, index) => (
                <div className={s.line} key={artist.id ?? index}>
                  <MicVocal />
                  <strong>
                    {artist.name}
                    <small>{artist.stage}</small>
                  </strong>
                  {artist.performanceTime}
                </div>
              ))
            ) : (
              <div className={s.line}>{ui.noLineup}</div>
            )}
          </div>
        </>
      )}
      {active === "updates" && <StudioUpdates {...part} embedded />}
      {active === "social" &&
        (failed ? <RequestError onRetry={retry} /> : data ? <Social data={data} /> : <RequestProgress />)}
      </div>
      {children}
    </main>
  );
}

function Social({ data }: { data: NonNullable<Operations["data"]> }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const ui = desktopCopy(i18n.language.startsWith("ro"));
  const { social, totalTicketsSold } = data;
  const count = social.attributedTickets;
  const money = social.attributedRevenueBani;
  const n = (value?: number | null) => numberText(value, i18n.language);
  return (
    <>
      <div className={s.statGrid}>
        {(
          [
            ["shares", "shareHelp"],
            ["groups", "groupHelp"],
            ["confirmations", "goingHelp"],
          ] as const
        ).map(([field, hint]) => (
          <div className={s.panel} key={field}>
            {t(field)}
            <div className={s.amount}>{n(social[field])}</div>
            <p>{t(hint)}</p>
          </div>
        ))}
      </div>
      <div className={s.salesGrid}>
        <div className={s.panel}>
          <h2>{t("sales")}</h2>
          <div className={s.amount}>
            {money == null ? "—" : n(money / 100)} <small>{money != null && "RON"}</small>
          </div>
          {count != null && (
            <div className={s.white}>
              {n(count)} {t("socialAmount", { n: totalTicketsSold })}
            </div>
          )}
          {count != null && totalTicketsSold > 0 && (
            <progress max={totalTicketsSold} value={count} aria-label={t("impactSales")} />
          )}
          {money != null && <p>{ui.included}</p>}
        </div>
        <div className={s.panel}>
          <h2>{ui.attribution}</h2>
          <div className={s.line}>{t("attributionHelp")}</div>
          <p>{t("aggregatedHelp")}</p>
          <Link href={reportLink(data.eventId, "method", true)} className={s.link} data-testid="studio-how">
            <strong>{t("method")}</strong>
            <ChevronRight size={17} />
          </Link>
        </div>
      </div>
    </>
  );
}

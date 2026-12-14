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
  ScanLine,
  Shirt,
  Ticket,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { desktopCopy, availableSections, type EventSection } from "@packages/app-core/studio/desktopEvent";
import { studioEdition, studioOverview } from "@packages/app-core/studio/flow";
import { studioWardrobeAvailability } from "@packages/app-core/wardrobe/flow";
import { dashboardEventStatus } from "@packages/app-core/events/dashboardEvents";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { eventLabel, useStudio } from "./StudioWorkspace";
import { StudioEventImage } from "./StudioEventImage";
import { useOperations, type Operations } from "./useOperations";
import { deskLink, editLink, editionOrigin, entryLink, numberText, reportLink } from "./edition";
import { DesktopTickets } from "./DesktopTickets";
import { StudioUpdates } from "./StudioPublishing";
import { StudioGuests } from "./StudioGuests";
import { ScanChart } from "./LiveCards";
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
  const { data, failed, retry, prepared, pending } = useOperations(event);
  const { sold, scanned, capacity, eligible, revenue, free } = studioOverview(event, data);
  const availability = studioWardrobeAvailability(data?.cloakroom, i18n.language.startsWith("ro"));
  const n = (value?: number | null) => numberText(value, i18n.language);
  const params = useSearchParams();
  const router = useRouter();
  const tabs = availableSections(state);
  const active = tabs.find((key) => key === params.get("section")) ?? "summary";
  const [guestView, setGuestView] = useState<"invites" | "codes">("invites");
  const source = usePathname() === "/studio/manage" ? "manage" : "event";
  const edit = editLink(id, source) + "&origin=" + editionOrigin(params.get("from")) +
    (params.has("section") ? "&returnTab=" + active : "");
  const status = state.live
    ? ui.live
    : state.prepare && event.status === "published"
      ? t("upcoming")
      : labels(dashboardEventStatus(event, now));
  const select = (key: EventSection) => {
    if (key === active || busy) return;
    const updated = new URLSearchParams(params.toString());
    updated.set("section", key);
    updated.delete("view");
    window.history.replaceState(null, "", "?" + updated);
  };
  const ops = entryLink(id, "team", "event");
  const scans = reportLink(id, "scans", true);
  const desk = deskLink(id, true);
  const offline = entryLink(id, "offline", "event");
  const showScans = state.live && state.internal && data && data.scans.totalScanned > 0;
  function row(Icon: LucideIcon, title: string, dest: string, info?: ReactNode) {
    const body = (
      <>
        <Icon />
        <strong>{title}</strong>
        {info}
        <ChevronRight size={15} />
      </>
    );
    return <Link className={s.link} href={dest}>{body}</Link>;
  }
  return (
    <main className={s.page} data-testid="studio-edition" data-report="edition" data-studio-busy={busy}>
      <header className={s.head} inert={busy}>
        <div className={active === "summary" ? s.hero : undefined}>
          {active === "summary" && <StudioEventImage src={event.bannerUrl} />}
          <h1>
            <Link href="/studio/events" data-testid="studio-edition-back">
              {ui.events}
            </Link>
            <ChevronRight size={17} color="#9999a4" />
            {event.title}
            <small className={state.live ? s.pink : undefined}>{status}</small>
          </h1>
          <p>{eventLabel(event)}</p>
        </div>
        <div className={s.actions}>
          {state.canScan && (
            <Link className={s.accent} href={entryLink(id, "scan", "event")}>
              <ScanLine size={17} />
              {t("scan")}
            </Link>
          )}
          {state.live && (
            <Link className={s.light} href={desk}>
              <Shirt size={17} />
              {t("cloakroom")}
            </Link>
          )}
          {promotion && (
            <Link className={s.accent} href={promotion}>
              <Megaphone size={17} />
              {t("promote")}
            </Link>
          )}
          {!readOnly && (
            <Link className={s.button} href={edit} data-testid="studio-mEdit">
              <Pencil size={16} />
              {copy("mEdit")}
            </Link>
          )}
          <MoreMenu label={ui.more}>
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
          </MoreMenu>
        </div>
      </header>
      <nav className={s.tabs} aria-label={event.title} inert={busy}>
        {tabs.map((key) => (
          <button
            type="button"
            key={key}
            data-testid={"event-tab-" + key}
            aria-current={active === key ? "page" : undefined}
            onClick={() => select(key)}
          >
            {ui[key]}
          </button>
        ))}
      </nav>
      {active === "summary" && (
        <div className={s.grid}>
          {state.internal && !state.draft && <div className={s.metrics}>
            <div><span>{t("sold")}</span><strong>{n(sold)} {capacity != null && <small>/ {n(capacity)}</small>}</strong></div>
            <div><span>{copy("ticketRevenue")}</span><strong>{n(revenue)} {revenue != null && <small>RON</small>}</strong></div>
            <div><span>{t("checked")}</span><strong>{n(scanned)} {eligible != null && <small>/ {n(eligible)}</small>}</strong></div>
            {free != null && <div><span>{copy("freePlaces")}</span><strong>{n(free)}</strong></div>}
          </div>}
          <section className={s.panel}>
            {state.internal ? (
              <>
                <h2>{copy("quickTickets")}</h2>
                {!!capacity && sold != null && <progress aria-label={ui.sold} value={sold} max={capacity} />}
                <table className={s.types}>
                  <thead>
                    <tr>
                      <th>{ui.type}</th>
                      <th>{ui.price}</th>
                      <th>{ui.sold}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {event.ticketTypes?.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <Ticket size={17} />
                          {item.name}
                        </td>
                        <td>{item.priceRon != null ? n(item.priceRon) + " RON" : "—"}</td>
                        <td>
                          {n(item.ticketsSold)} / {n(item.capacity)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!event.ticketTypes?.length && <p>{labels("dashboardNav.noTicketTypes")}</p>}
              </>
            ) : (
              <h2>{labels("dashboardNav.externalTickets")}</h2>
            )}
          </section>
          <section className={s.panel}>
            <h2>{state.prepare ? ui.before : state.archive ? ui.details : ui.venue}</h2>
            {state.internal &&
              !state.draft &&
              !state.prepare &&
              row(ScanLine, t("checked"), scans, n(scanned) + " / " + n(eligible))}
            {(state.prepare || state.live) &&
              row(
                UsersRound,
                ui.team,
                ops,
                data && (data.scans.staff || data.cloakroom.staff ? t("assigned") : t("summaryUnassigned")),
              )}
            {!state.draft &&
              row(
                Shirt,
                t(state.archive ? "unclaimed" : "cloakroom"),
                desk,
                state.archive ? (
                  n(data?.cloakroom.storedItems)
                ) : <span style={{ color: availability.color }}>{availability.label}</span>,
              )}
            {state.canPrepare &&
              row(
                CloudDownload,
                t("offline"),
                offline,
                pending ? t("pending", { count: pending }) : prepared ? t("ready") : t("prepare"),
              )}
          </section>
          {showScans && (
            <section className={s.panel + " " + s.trend}>
              <h2>{t("scans")}</h2>
              <div className={s.amount}>
                {data.chart.total} <small>{copy("period")}</small>
              </div>
              <ScanChart chart={data.chart} overview />
              {data.scans.latest && <Link className={s.link} href={scans}>
                <ScanLine /><strong>{copy("lastAdmission")}</strong>
                {data.scans.latest.ticketType} · {new Date(data.scans.latest.at).toLocaleTimeString(i18n.language, { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" })}<ChevronRight />
              </Link>}
            </section>
          )}
          {failed && <RequestError onRetry={retry} />}
        </div>
      )}
      {active === "tickets" && (
        <DesktopTickets
          key={id}
          event={event}
          editTypes={readOnly ? undefined : () => router.push(edit + "&section=tickets")}
        />
      )}
      {active === "guests" && (
        <div className={s.guestLists} key={id}>
          <div className={s.switcher}>
            {(["invites", "codes"] as const).map(value => <button key={value} type="button" disabled={busy}
              data-testid={"studio-tab-" + value} aria-pressed={guestView === value} onClick={() => setGuestView(value)}>
              {copy(value === "invites" ? "quickInvites" : "discountCodes")}
            </button>)}
          </div>
          <StudioGuests key={guestView} {...part} invitations={guestView === "invites"} embedded />
        </div>
      )}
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

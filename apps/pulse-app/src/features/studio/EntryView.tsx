"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ChevronRight, CloudDownload, History, Keyboard, ScanLine, Search, Settings2, Ticket, Volume2, Vibrate, X } from "lucide-react";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import { useBackLayer } from "@/lib/navigation/useBackLayer";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { ActionButton } from "@/components/ui/ActionButton";
import { TicketQrCode } from "@/components/tickets/TicketQrCode";
import { useEntryAdmission, type EntryAccess } from "@/features/scanner/useEntryAdmission";
import type { TicketValidationWorkspaceModel } from "@/features/scanner/useTicketValidation";
import { ScannerManualDialog } from "@/features/scanner/presentation/ScannerManualDialog";
import { ScannerResultFeedback, gateClock } from "@/features/scanner/presentation/ScannerResultFeedback";
import { ValidationHistoryDrawer } from "@/features/scanner/presentation/ValidationHistoryDrawer";
import { EntryCamera } from "./EntryCamera";
import { EntrySummary } from "./EntrySummary";
import { StudioRoster } from "./StudioRoster";
import { entryLink } from "./edition";
import s from "./entry.module.css";

type Surface = "settings" | "search" | "history" | "manual" | "exit";

export function EntryView({ access, title, station, back, account, exit }: {
  access: EntryAccess;
  title: string;
  station: string;
  back?: ReactNode;
  account?: TicketValidationWorkspaceModel;
  exit?(): void;
}) {
  const { t, i18n } = useTranslation("studio");
  const { t: copy } = useTranslation();
  const ro = i18n.language.startsWith("ro");
  const labels = scannerLabels(ro);
  const event = account?.selectedEvent;
  const [panel, show] = useState<Surface>();
  const [history, log] = useState(false);
  const [focused, focus] = useState(true);
  const [visible, setVisible] = useState(true);
  const [desktop, wide] = useState(false);
  const [now, clock] = useState(Date.now);
  const admission = useEntryAdmission(access);
  const { result, validating, options, enabled, continuous } = admission;
  const [checking, indicate] = useState(false);
  const open = access.startsAt ? Date.parse(access.startsAt) : 0;
  const early = now < open;
  const closed = now >= Date.parse(access.endsAt);
  const online = access.online;
  const busy = validating || account?.preparingOffline || account?.syncingOffline;
  const manual = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLButtonElement>(null);
  const close = () => show(undefined);
  const inlineSearch = panel === "search" && desktop;
  useBackLayer(inlineSearch, close);
  useEffect(() => {
    const media = matchMedia("(min-width: 1000px) and (min-height: 540px)");
    const resize = () => wide(media.matches);
    const hide = () => setVisible(false);
    const update = () => {
      setVisible(!document.hidden);
      clock(Date.now());
    };
    const pause = () => focus(false);
    const resume = () => { focus(true); update(); };
    resize();
    update();
    media.addEventListener("change", resize);
    window.addEventListener("blur", pause);
    window.addEventListener("focus", resume);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      media.removeEventListener("change", resize);
      window.removeEventListener("blur", pause);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  useEffect(() => {
    if (!early && !closed) return;
    if (closed) return;
    const timer = setTimeout(() => clock(Date.now()), Math.min(2147483647, open - Date.now()));
    return () => clearTimeout(timer);
  }, [open, now, early, closed]);
  useEffect(() => {
    if (!validating) { indicate(false); return; }
    const timer = setTimeout(() => indicate(true), 175);
    return () => clearTimeout(timer);
  }, [validating]);
  useEffect(() => {
    if (!inlineSearch) return;
    const previous = search.current;
    return () => previous?.focus({ preventScroll: true });
  }, [inlineSearch]);
  useEffect(() => {
    if (!online) {
      log(false);
      if (panel === "search") close();
    }
  }, [online, panel]);
  const pending = account?.offlinePendingCount || 0;
  const conflicts = account?.offlineConflicts.length || 0;
  const connection = copy(online ? "validation.online" : "validation.offline");
  const totals = online && account?.totals;
  const instruction = ro ? "Doar online · acces temporar" : "Online only · temporary access";
  const canRead = visible && focused && !panel && !history && !busy && enabled && !closed && (!!account || online);
  const next = result && !continuous && result.status !== "uncertain";
  const list = event && panel === "search" && <StudioRoster event={event} close={close} scan={close}
    inline={desktop} initial="find" history={() => log(true)} />;
  const offline = event && <Link href={entryLink(event.id, "offline") + "&from=scan"} className={s.offline} data-testid="scanner-offline">
    <CloudDownload size={18} />
    {conflicts ? (ro ? "Conflicte" : "Conflicts") + " · " + conflicts : pending ? t("pending", { count: pending }) : t("offline")}
  </Link>;
  return <main className={s.entry + " native-barcode-scanner-ui"} data-testid="studio-entry"
    data-staff={!event?.canManage} data-studio-busy={!!busy} data-split={!!event && desktop}>
    <section className={s.viewport}>
      <EntryCamera active={visible && !closed} enabled={canRead} onRead={admission.camera}
        hideHint={!!result || validating} success={!enabled && result?.status === "valid"} />
      <header className={s.header}>
        {back}
        {exit && <button type="button" className={s.circle} aria-label={copy("common.close")} onClick={() => show("exit")}><X size={21}/></button>}
        <div className={s.edition}>
          <h1 title={title}>{title}</h1>
          <p data-online={online}>{[station, connection].filter(Boolean).join(" · ")}</p>
        </div>
        <button type="button" className={s.circle} disabled={validating} data-testid="scanner-settings"
          aria-label={t("entryOptions")} onClick={() => show("settings")}><Settings2 size={21} /></button>
      </header>
      {early && <div className={s.notice}>
        <strong>{ro ? "Mod de probă" : "Test mode"}</strong>
        <span>{ro ? "Acces de la " : "Entry from "}{gateClock(access.startsAt!, ro, true)}</span>
      </div>}
      <footer className={s.footer}>
        <div className={s.meta}>
          {event ? <button type="button" disabled={!online || validating} onClick={() => log(true)} data-testid="scanner-totals">
            <Ticket size={17} aria-hidden />{totals ? totals.totalScanned + " / " + totals.totalTickets : "—"} <ChevronRight size={16} aria-hidden />
          </button> : <span>{instruction}</span>}
          {!!(pending || conflicts || !online) && offline}
        </div>
        <div className={s.feedback}>
          {result ? <ScannerResultFeedback result={result} gate={station} startsAt={access.startsAt} endsAt={access.endsAt}
            snapshot={account?.offlineSnapshot?.generatedAt} /> : checking ?
            <p role="status">{ro ? "Se verifică…" : "Checking…"}</p> :
            !validating && <p>{account?.unconfirmed ?
              (ro ? "Rezultat neconfirmat · Repetă online codul anterior" : "Unconfirmed · Check the previous code online") :
              closed ? (ro ? "Acces încheiat" : "Entry closed") : early ?
              (ro ? "Scanează doar QR-ul de probă" : "Scan the test QR only") :
              !account && !online ? (ro ? "Reconectează-te pentru a scana" : "Reconnect to scan") :
              (ro ? "Gata de scanare" : "Ready to scan")}</p>}
          {continuous && <button type="button" className={s.repeat} onClick={admission.next}
            aria-label={ro ? "Scanează din nou același cod" : "Scan the same code again"}><ScanLine size={21}/></button>}
        </div>
        <div className={s.actions}>
          {result?.status === "uncertain" ? <ActionButton size="large" data-testid="scanner-retry" onClick={admission.retry} disabled={!online}>
            {ro ? "Verifică din nou" : "Check again"}
          </ActionButton> : next ? <ActionButton size="large" data-testid="scanner-next" onClick={admission.next}>
            {result?.status==="recheck" ? ro ? "Reverifică același cod" : "Check the same code" : labels.next}
          </ActionButton> : <>
            <ActionButton size="large" tone="secondary" ref={manual} data-testid="scanner-manual-toggle"
              disabled={closed || !!busy || !enabled || !account && !online || early} onClick={() => show("manual")}>
              <Keyboard size={19} aria-hidden />{ro ? "Introdu codul" : "Enter code"}
            </ActionButton>
            {event && <ActionButton size="large" tone="secondary" ref={search} data-testid="studio-entry-find"
              disabled={!online || !!busy} onClick={() => show("search")}><Search size={18} aria-hidden />{t("findTicket")}</ActionButton>}
          </>}
        </div>
      </footer>
    </section>
    {event && desktop && <aside className={s.side}>
      {inlineSearch ? <>
        <header className={s.tools}><h2>{t("findTicket")}</h2><button className={s.circle} onClick={close}
          data-testid="studio-lookup-close" aria-label={copy("common.close")}><X size={20} /></button></header>{list}
      </> : <EntrySummary event={event} active={visible && focused && online} totals={account?.totals}
        history={() => log(true)} online={online} />}
    </aside>}
    {!desktop && list}
    {panel === "manual" && <ScannerManualDialog onClose={close} onSubmit={admission.manual} online={online} />}
    {event && history && <ValidationHistoryDrawer eventId={event.id} title={title} startTime={event.startTime}
      totals={account?.totals} onClose={() => log(false)} />}
    {panel === "settings" && <ModalFrame open onClose={close} sheet label={t("entryOptions")} className={s.sheet}>
      <ModalHeader title={t("entryOptions")} description={title} onClose={close}/>
      <div className={s.options}>
        {([
          ["continuous", ScanLine, ro ? "Scanare continuă" : "Continuous scanning"],
          ["sound", Volume2, ro ? "Sunet" : "Sound"],
          ["vibration", Vibrate, ro ? "Vibrații" : "Vibration"],
        ] as const).map(([key, Icon, text]) => <button key={key} type="button" role="switch" aria-checked={options[key]}
          onClick={() => admission.toggle(key)} data-testid={"scanner-" + key}><Icon size={20} aria-hidden />{text}<i /></button>)}
        {event && <button type="button" disabled={!online} onClick={() => log(true)}><History size={19}/>{labels.viewHistory}</button>}
        {offline}
        {!event && <p>{instruction} · {copy("studioFlow.gateExpires")} {gateClock(access.endsAt, ro, true)}</p>}
        {early && <div className={s.testCode}>
          <TicketQrCode value="SPOTTR:CAMERA:TEST" size={168} alt={ro ? "QR de probă" : "Test QR"} />
          <p>{ro ? "Scanează cu un alt dispozitiv în modul de probă." : "Scan with another device in test mode."}</p>
        </div>}
      </div>
    </ModalFrame>}
    {panel === "exit" && <ModalFrame open onClose={close} sheet label={copy("common.close")} className={s.sheet}>
      <ModalHeader title={ro ? "Închizi sesiunea?" : "End session?"} description={title} onClose={close} />
      <div className={s.options}><ActionButton tone="danger" onClick={exit}>
        {ro ? "Închide sesiunea" : "End session"}
      </ActionButton></div>
    </ModalFrame>}
  </main>;
}

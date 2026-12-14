"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BackLink } from "@/components/BackLink";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { CalendarDays, CheckCircle2, ChevronLeft, CloudDownload, Keyboard, ScanLine, Search, Settings2 } from "lucide-react";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { useStudioPresence } from "./useStudioPresence";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import { useDataProvider } from "@/core/DataProviderContext";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { Input } from "@/components/ui/Field";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useTicketValidation, type TicketValidationWorkspaceModel } from "@/features/scanner/useTicketValidation";
import { ValidationCompanySetup } from "@/features/scanner/presentation/ValidationCompanySetup";
import { ValidationHistoryDrawer } from "@/features/scanner/presentation/ValidationHistoryDrawer";
import { ValidationEventPicker } from "@/features/scanner/presentation/ValidationEventPicker";
import { ValidationStaffPanel } from "@/features/scanner/presentation/ValidationStaffPanel";
import { StudioOffline } from "./StudioOffline";
import { ScannerResultFeedback } from "@/features/scanner/presentation/ScannerResultFeedback";
import { StudioRoster } from "./StudioRoster";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import { EntryCamera } from "./EntryCamera";
import { editionParent, entryLink, reportLink, returnToEdition } from "./edition";
import { useStudioDesktop } from "./useStudioDesktop";
import { AdmissionLookup } from "./DesktopScans";
import s from "./entry.module.css";

export function StudioEntry() {
  const params = useSearchParams();
  const id = params.get("eventId") || "";
  const { user } = useDataProvider();
  if (!user) return null;
  return <Entry key={user.properties.id + ":" + id} id={id} />;
}

function Entry({ id }: { id: string }) {
  const router = useRouter();
  const desktop = useStudioDesktop();
  const [selectedEventId, setSelectedEventId] = useState(id);
  // Refresh authorization on resume without opening the camera over an active lookup.
  const [lookup, openLookup] = useState<"search" | "history">();
  const model = useTicketValidation({ selectedEventId, setSelectedEventId, studio: true });
  const { selectedEvent: event, eventsLoading, setEventsLoading, profileLoading, isOrganizer, setReload, t } = model;
  const [active, setActive] = useState(true);
  const [expired, setExpired] = useState(false);
  const params = useSearchParams();
  const from = params.get("from");
  const back = from === "picker" ? "/studio/scan" : !isOrganizer ? "/studio?choose=1" : editionParent(id, params) ??
    (from === "scans" ? reportLink(id, "scans") : "/studio");
  useEffect(() => {
    function pause() { setActive(false); }
    function resume() {
      if (document.hidden) return pause();
      setEventsLoading(true);
      setSelectedEventId(id);
      setReload(n => n + 1);
      setActive(true);
    }
    function restore(e: PageTransitionEvent) { if (e.persisted) resume(); }
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", restore);
    window.addEventListener("online", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("online", resume);
    };
  }, [id, setReload, setEventsLoading]);
  useEffect(() => {
    if (!event) return;
    let timer: ReturnType<typeof setTimeout>;
    const end = Date.parse(event.endTime);
    function checkEnd() {
      const remaining = end - Date.now();
      setExpired(!(remaining > 0));
      if (remaining > 0) timer = setTimeout(checkEnd, Math.min(remaining, 2147483647));
    }
    checkEnd();
    return () => clearTimeout(timer);
  }, [event]);
  useEffect(() => {
    if (!id && event) router.push("/studio/scan?eventId=" + encodeURIComponent(event.id) + "&from=picker");
  }, [router, event, id]);
  if (eventsLoading || profileLoading || !active) return <RequestProgress className="min-h-dvh justify-center" />;
  if (!id) return <main className="app-page-spacing mx-auto max-w-4xl space-y-4 pb-[var(--page-bottom)]" data-testid="validation-event-list">
    <header className="flex items-center gap-3">
      <Link href={back} aria-label={t("common.back")} className={s.circle}><ChevronLeft /></Link>
      <h1 className="text-2xl font-bold">{t("validation.title")}</h1>
    </header>
    <ValidationEventPicker model={model} admittingOnly={desktop} />
  </main>;
  if (event && event.id === id && (expired || Date.parse(event.endTime) <= Date.now())) {
    return <StudioOffline model={model} back={() => returnToEdition(router, back)} />;
  }
  if (!event || event.id !== id || event.status !== "published") {
    return <main className="space-y-4 p-6">
      <BackLink canReturnTo={path => path === back} href={back} className={s.circle} aria-label={t("common.back")}><ChevronLeft /></BackLink>
      <RequestError message={t("scanner.sessionUnavailable")} onRetry={() => { setSelectedEventId(id); setReload(n => n + 1); }} />
    </main>;
  }
  if (isOrganizer && event.canManage && (!model.companyReady || model.profileReadError)) {
    return <main className="mx-auto max-w-xl p-6">
      <BackLink canReturnTo={path => path === back} href={back} className={s.circle} aria-label={t("common.back")}><ChevronLeft /></BackLink>
      <ValidationCompanySetup model={model.company} />
    </main>;
  }
  if (desktop && lookup) return <AdmissionLookup event={event} pane={lookup} show={openLookup} close={()=>openLookup(undefined)} />;
  return <Viewfinder model={model} back={back} openLookup={desktop ? openLookup : undefined}/>;
}

function Viewfinder({ model, back, openLookup }: {
  model: TicketValidationWorkspaceModel;
  back: string;
  openLookup?(pane: "search" | "history"): void;
}) {
  const { t, i18n } = useTranslation("studio");
  const { selectedEvent, result, totals, validating, isOnline, error, offlinePendingCount, clearResult } = model;
  const { user } = useDataProvider();
  const event = selectedEvent!;
  useStudioPresence(event.id, "entry", isOnline && event.canManage === false);
  const labels = scannerLabels(i18n.language.startsWith("ro"));
  const action = useSearchParams().get("action");
  const router = useRouter();
  const [panel, show] = useState<"search" | "settings" | "history" | "team" | "offline" | undefined>(
    action === "offline" || (action === "team" && event.canManage) ? action : undefined,
  );
  const desktop = useStudioDesktop();
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!typing) return;
    function dismiss(event: PointerEvent) {
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && active !== event.target) active.blur();
    }
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [typing]);
  const busy = validating || model.syncingOffline || model.preparingOffline || model.savingStaff;
  const blocked = !!panel || !!result || validating || !!error || typing || !!model.validationHash;
  const close = () => show(undefined);
  const history = () => openLookup ? openLookup("history") : show("history");
  const find = () => openLookup ? openLookup("search") : show("search");
  const connection = isOnline ? model.t("validation.online") : model.t("validation.offline");
  const progress = isOnline && totals ? totals.totalScanned + " / " + totals.totalTickets : "—";
  const scope = event.canManage ? "all" : "mine";
  const recent = useCachedClientQuery<ReadableSchema<"ValidationScanHistoryResponse"> | null>(
    isOnline && !panel && totals?.totalScanned && event.canManage ?
      "studio:gate:" + user?.properties.id + ":" + event.id + ":" + totals.totalScanned : null,
    () => ApiClient.instance.get("/dashboard/ticket-validation/events/{id}/scans", {
      params: { path: { id: event.id }, query: { scope, limit: 5 } }, cache: "no-store",
    }), null,
  );
  const status = <span className={s.status} data-online={isOnline}>{connection}</span>;
  if (panel === "offline") {
    return <StudioOffline model={model} back={() => action === "offline" ? returnToEdition(router, back) : close()} />;
  }
  const lookup = <button type="button" data-testid="studio-entry-find" onClick={find} className={s.find} disabled={!isOnline || busy}>
    <Search size={19} aria-hidden />{t("findTicket")}
  </button>;
  const backControl = <BackLink canReturnTo={path => path === back} aria-label={model.t("common.back")} href={back} className={s.circle}
    aria-disabled={busy} onClick={e => { if (busy) e.preventDefault(); }}><ChevronLeft size={24} /></BackLink>;
  const heading = <header className={s.header}>
    {backControl}<h1>{t("scan")}</h1>
    <div className={s.badge}><img src="/spottr-logo.svg" alt="" width={20} height={20} /><span>{event.title}</span></div>
    {status}
    <button className={s.circle} type="button" disabled={busy} aria-label={t("entryOptions")}
      onClick={() => show("settings")}><Settings2 size={20} /></button>
  </header>;
  return <main className={s.entry} data-testid="studio-entry" data-staff={!event.canManage} data-studio-busy={busy} data-entry-desktop={desktop || undefined}>
    {event.canManage ? heading : <aside className={s.person}>
      <section>
        {event.bannerUrl && <img src={event.bannerUrl} alt="" />}
        <h2>{event.title}</h2><p>{[event.locationName, formatEventDateShort(event.startTime), formatEventTime(event.startTime)].join("　·　")}</p>
      </section>
      <div>
        <strong>{user?.properties.username}</strong><p>{t("entry")}</p>
        <h3><ScanLine size={21} />{event.locationName || t("entry")}</h3>
        <Link href={back}><CalendarDays size={18} />{t("events")}</Link>
      </div>
    </aside>}
    <section className={s.viewport}>
      {!event.canManage && <header className={s.staffHead}>
        {backControl}<div><h1>{t("scan")}</h1><p>{event.title} · {event.locationName}</p></div>
        <button type="button" disabled={busy} className={s.circle} aria-label={t("offline")} onClick={() => show("offline")}>
          <CloudDownload size={20} /></button>
      </header>}
      {result || error || validating ? <div className={s.result}>
        {validating ? <RequestProgress /> : <>
          {result && <ScannerResultFeedback result={result} totals={totals} />}
          {error && <p role="alert">{error}</p>}
          <button type="button" data-testid="scanner-next" disabled={busy} onClick={clearResult}>{labels.next}</button>
          <button type="button" disabled={busy || !isOnline} onClick={history}>{labels.viewHistory}</button>
        </>}
      </div> : <>
        <div className={s.focus}>
          {!blocked && <EntryCamera onRead={model.submitValidationHash} />}
          <div className={s.hint}><h2>{event.canManage ? t("scanHint") : labels.scan}</h2><p>{t("positionQR")}</p></div>
        </div>
        {desktop && !event.canManage && isOnline && <div className={s.staffLookups}>{lookup}<button type="button" disabled={busy} onClick={history}>{labels.viewHistory}</button></div>}
        {event.canManage ? !desktop && lookup : <div className={s.station}>{event.locationName} {status}</div>}
        <form className={s.code + " ui-input-shell ui-input-shell--brand"} onSubmit={e => { e.preventDefault(); e.currentTarget.querySelector("input")?.blur(); }}>
          <Keyboard size={22} aria-hidden />
          <Input bare data-testid="scanner-code-input" value={model.validationHash} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
            onChange={e => model.setValidationHash(e.target.value)} aria-label={t("enterCode")} placeholder={t("enterCode")}
            enterKeyHint="done" onKeyDown={e => {
              if (!e.nativeEvent.isComposing && (e.key === "Escape" || e.key === "Enter")) {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }} autoComplete="off" autoCapitalize="characters" spellCheck={false} type="search" maxLength={256} />
          <button type="button" data-testid="scanner-validate" disabled={busy || !model.validationHash.trim()}
            onClick={() => void model.submitValidationHash(model.validationHash, true)}>{t("verify")}</button>
        </form>
      </>}
      <div className={s.phone}>
        <button type="button" onClick={history} disabled={busy || !isOnline}>{progress} {t("checked")}</button>
        <button type="button" data-testid="scanner-offline" disabled={busy} className={s.circle} onClick={() => show("offline")} aria-label={t("offline")}>
          <CloudDownload size={20} /></button>
        {status}
      </div>
      {!!offlinePendingCount && <p role="status">{t("pending", { count: offlinePendingCount })}</p>}
    </section>
    {event.canManage && <aside className={s.summary}>
      <h2>{event.locationName || t("entry")}</h2>
      <p><strong>{isOnline ? totals?.totalScanned ?? "—" : "—"}</strong> / {isOnline ? totals?.totalTickets ?? "—" : "—"} {t("checked")}</p>
      {isOnline && totals && totals.totalTickets > 0 && <progress max={totals.totalTickets} value={totals.totalScanned} />}
      <div><h3>{t("recentEntries")}</h3><button type="button" onClick={history} disabled={!isOnline}>{t("viewAll")}</button></div>
      {recent.error || recent.refreshError ? <RequestError onRetry={recent.retry} /> :
        isOnline && totals?.totalScanned === 0 ? <p>{t("noScans")}</p> :
          isOnline && recent.data?.scans?.map(item => <article key={item.ticketId}>
            <span>{item.ticketType}<small>{item.scannedBy?.name}</small></span>
            <CheckCircle2 size={17} aria-hidden /><time>{formatEventTime(item.validatedAt)}</time>
          </article>)}
      {lookup}
    </aside>}
    {panel === "history" && <ValidationHistoryDrawer eventId={event.id} title={event.title} startTime={event.startTime}
      totals={totals} onClose={close} onScan={close} />}
    {panel === "search" && <StudioRoster event={event} close={close} scan={close} history={history} />}
    {panel && panel !== "history" && panel !== "search" && <ModalFrame open onClose={close} dismissible={!busy} sheet
      label={t(panel === "team" ? "entry" : "entryOptions")}>
      <ModalHeader title={event.title} onClose={close} disabled={busy} />
      <div className={s.options}>
        {panel === "team" && event.canManage && <ValidationStaffPanel model={model} />}
        {panel === "settings" && <>
          <button type="button" onClick={history}>{labels.viewHistory}</button>
          {event.canManage && <button type="button" onClick={() => router.push(entryLink(event.id, "team") + "&from=scan")}>{labels.team}</button>}
          <button type="button" onClick={() => show("offline")}>{t("offline")}</button>
        </>}
        {model.notice && <p role="status">{model.notice}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </ModalFrame>}
  </main>;
}

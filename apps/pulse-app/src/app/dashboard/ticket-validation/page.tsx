"use client";

import { ValidationCompanySetup } from "../../../features/scanner/presentation/ValidationCompanySetup";
import { ValidationScanPanel } from "../../../features/scanner/presentation/ValidationScanPanel";
import { ValidationStaffPanel } from "../../../features/scanner/presentation/ValidationStaffPanel";
import { ValidationAccessPanel } from "../../../features/scanner/presentation/ValidationAccessPanel";

import { useTicketValidation } from "../../../features/scanner/useTicketValidation";


import { useEffect, useRef, useState } from "react";
import { ValidationHistoryDrawer } from "@/features/scanner/presentation/ValidationHistoryDrawer";
import { ArrowLeft, ChevronRight, Loader2, Ticket, WifiOff } from "lucide-react";

import { useDataProvider } from "@/core/DataProviderContext";


import { useRouter } from "next/navigation";
import { isNativePlatform } from "@/lib/native/platform";
import { manageLink } from "@/features/studio/edition";
import { StudioRedirect } from "../components/StudioRedirect";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import { ValidationEventPicker } from "@/features/scanner/presentation/ValidationEventPicker";

import { ActionButton as UIActionButton } from '@/components/ui/ActionButton';


export default function TicketValidationPage() {
  const { user } = useDataProvider();
  const [studio, route] = useState<boolean>();
  useEffect(() => {
    // Capacitor camera and older cached shells still need their prepared scanner.
    route(!isNativePlatform() && navigator.onLine);
  }, []);
  if (studio === undefined) return null;
  if (studio) return <StudioRedirect to="/studio/scan" />;
  return <TicketValidationAccount key={user?.properties.id} />;
}

function TicketValidationAccount() {
  const [selectedEventId, setSelectedEventId] = useState("");
  const attempted = useRef(false);
  return <TicketValidationWorkspace key={selectedEventId} attempted={attempted}
    selectedEventId={selectedEventId} setSelectedEventId={setSelectedEventId} />;
}

function TicketValidationWorkspace(props: Parameters<typeof useTicketValidation>[0] & { attempted: { current: boolean } }) {
  const model = useTicketValidation(props);
  const router = useRouter();
  const launch = useRef<HTMLButtonElement>(null);
  const {
    company,
    companyReady,
    creatingScannerAccess,
    error,
    eventHeading,
    events,
    eventsLoading,
    i18n,
    isOnline,
    isOrganizer,
    notice,
    preparingOffline,
    profileLoading,
    profileReadError,
    savingStaff,
    scanHistoryOpen,
    selectedEvent,
    selectedEventId,
    setActiveTab,
    setScanHistoryOpen,
    setSelectedEventId,
    syncingOffline,
    t,
    validating,
    validationTab,
  } = model;
  const labels = scannerLabels(i18n.language.startsWith("ro"));
  const busy = validating || preparingOffline || syncingOffline || savingStaff || creatingScannerAccess;
  const back = () => {
    if (busy) return;
    if (validationTab !== "scan") return setActiveTab("scan");
    if (model.result || error && selectedEvent) return model.clearResult();
    const params = new URLSearchParams(location.search);
    if (params.get("from") === "studio") return router.push(isOrganizer ? "/studio" : "/studio?choose=1");
    if (selectedEventId && selectedEventId !== params.get("eventId")) return setSelectedEventId("");
    if (params.get("from") === "event" && params.get("eventId")) {
      return router.push(manageLink(params.get("eventId")!, params.get("origin") === "dashboard" ? "studio" : "studio-events"));
    }
    router.push(isOrganizer ? "/studio" : "/users/me");
  };
  const backControl = <button type="button" onClick={back} disabled={busy} aria-label={t("common.back")}
    className="grid size-11 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.07] disabled:opacity-50">
    <ArrowLeft size={20}/>
  </button>;

  useEffect(() => {
    if (props.attempted.current || eventsLoading || selectedEventId) return;
    props.attempted.current = true;
    const requested = new URLSearchParams(location.search).get("eventId");
    if (requested && events.some(event => event.id === requested)) setSelectedEventId(requested);
  }, [props.attempted, events, eventsLoading, selectedEventId, setSelectedEventId]);

  if (isOrganizer && !profileLoading && (!companyReady || profileReadError)) {
    return (
      <main className="text-foreground pb-[max(32px,var(--native-safe-bottom))]">
        <div className="app-page-spacing mx-auto max-w-2xl space-y-4">
          {backControl}<ValidationCompanySetup model={company} />
        </div>
      </main>
    );
  }

  if (!selectedEvent) return (
    <main className="text-foreground pb-[max(32px,var(--native-safe-bottom))]">
      <div className="mx-auto max-w-[1200px] space-y-4 px-5 pt-4 sm:px-8 lg:pt-7" data-testid="validation-event-list">
        <header className="space-y-2">
          <div className="flex items-center gap-3">
            {backControl}
            <h1 ref={eventHeading} tabIndex={-1} className="text-[28px] leading-9 font-bold tracking-tight outline-none lg:text-[32px]">{t("validation.title")}</h1>
          </div>
          <p className="text-sm text-muted-foreground">{labels.choose}</p>
        </header>
        {eventsLoading || profileLoading || !!selectedEventId ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" />{t("validation.loadingEvents")}</p>
        ) : <ValidationEventPicker model={model}/>}
      </div>
    </main>
  );

  return (
    <main data-studio-operation="active" data-studio-busy={busy} className="text-foreground pb-[max(24px,var(--native-safe-bottom))]">
      <div className="mx-auto max-w-[1200px] space-y-4 px-5 pt-4 sm:px-8 lg:pt-7">
        <div className="flex items-center gap-3">
          {backControl}
          <h1 className="flex-1 text-[28px] leading-9 font-bold tracking-tight outline-none lg:text-[32px]" ref={eventHeading} tabIndex={-1}>
            {validationTab === "links" ? labels.quick : validationTab === "team" ? labels.team : isOnline ? labels.validate : labels.offlineTitle}
          </h1>
          <UIActionButton className="max-lg:!hidden" tone="secondary" disabled={busy} onClick={() => setSelectedEventId("")}>{t("dashboardNav.events")}</UIActionButton>
        </div>
        <section data-testid="validation-selected-event">
          <button type="button" data-testid="validation-change-event" onClick={() => setSelectedEventId("")}
            aria-label={t("validation.changeEvent") + " · " + selectedEvent.title}
            disabled={validating || preparingOffline || syncingOffline || savingStaff || creatingScannerAccess}
            className="flex min-h-[68px] w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.07] p-2.5 text-left disabled:opacity-50 lg:border-transparent lg:bg-transparent lg:p-0">
            {selectedEvent.bannerUrl ?
              <img src={selectedEvent.bannerUrl} alt="" className="size-11 shrink-0 rounded-xl object-cover"/> :
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/[0.06]"><Ticket className="size-5 text-primary" /></span>}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base font-semibold">{selectedEvent.title}</span>
              <span className="block truncate text-sm text-muted-foreground">{new Date(selectedEvent.startTime).toLocaleDateString(i18n.language,{day:"numeric",month:"short"})} · {selectedEvent.locationName}</span>
            </span>
            {!isOnline ? <WifiOff aria-label={t("validation.offline")} className="size-4 text-amber-300" /> :
              Date.parse(selectedEvent.startTime) <= Date.now() && Date.parse(selectedEvent.endTime) > Date.now() &&
              <span className="text-xs font-medium text-primary">{i18n.language.startsWith("ro") ? "Live acum" : "Live now"}</span>}
            <ChevronRight className="size-5 shrink-0 text-muted-foreground"/>
          </button>
        </section>

        <section id="validation-panel" className={validationTab === "scan" ? "min-w-0" : "max-w-3xl space-y-6"}>

        {validationTab !== "scan" && selectedEvent?.canManage && isOrganizer && !companyReady &&
          <ValidationCompanySetup model={company} />}

        {validationTab === "scan" && (
          <ValidationScanPanel model={model} launch={launch} />
        )}

        {validationTab === "team" && selectedEvent?.canManage && (
          <ValidationStaffPanel model={model} />
        )}

        {validationTab === "links" && selectedEvent?.canManage && (
          <ValidationAccessPanel model={model} />
        )}

        </section>
        {notice && <p className="text-sm text-primary">{notice}</p>}
        {error && <p className="text-sm text-red-400">{error}</p>}
      </div>
      {scanHistoryOpen && selectedEvent && <ValidationHistoryDrawer key={selectedEvent.id}
        eventId={selectedEvent.id} title={selectedEvent.title} startTime={selectedEvent.startTime}
        totals={model.totals} onScan={model.admissionsClosed ? undefined : () => {
          setScanHistoryOpen(false);
          model.clearResult();
          requestAnimationFrame(() => launch.current?.click());
        }} onClose={() => setScanHistoryOpen(false)} />}
    </main>
  );
}

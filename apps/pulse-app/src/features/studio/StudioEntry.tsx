"use client";

import { useEffect, useState } from "react";
import { BackLink } from "@/components/BackLink";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { useDataProvider } from "@/core/DataProviderContext";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useTicketValidation } from "@/features/scanner/useTicketValidation";
import { ValidationCompanySetup } from "@/features/scanner/presentation/ValidationCompanySetup";
import { ValidationEventPicker } from "@/features/scanner/presentation/ValidationEventPicker";
import { useStudioPresence } from "./useStudioPresence";
import { StudioDock } from "./StudioWorkspace";
import { StudioOffline } from "./StudioOffline";
import { EntryView } from "./EntryView";
import { editionParent, entryLink, reportLink, returnToEdition } from "./edition";
import { useStudioDesktop } from "./useStudioDesktop";
import s from "./entry.module.css";

export function StudioEntry() {
  const params = useSearchParams();
  const id = params.get("eventId") || "";
  const { user } = useDataProvider();
  if (!user) return null;
  const scope = [user.properties.id, user.properties.role, id].join(":");
  return <Entry key={scope} id={id} scope={scope} />;
}

function Entry({ id, scope }: { id: string; scope: string }) {
  const router = useRouter();
  const desktop = useStudioDesktop();
  const [selectedEventId, setSelectedEventId] = useState(id);
  const model = useTicketValidation({ selectedEventId, setSelectedEventId, studio: true });
  const { selectedEvent: event, eventsLoading, setEventsLoading, profileLoading, isOrganizer, setReload, t } = model;
  const [active, setActive] = useState(true);
  const [expired, setExpired] = useState(false);
  const params = useSearchParams();
  const from = params.get("from");
  const offline = params.get("action") === "offline";
  const back = from === "scan" ? entryLink(id, "scan") : !isOrganizer ? "/studio?choose=1" :
    from === "picker" ? "/studio/scan" : editionParent(id, params) ?? (from === "scans" ? reportLink(id, "scans") : "/studio");
  useStudioPresence(event?.id, "entry", active && model.isOnline && event?.canManage === false && !expired);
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
    const end = Date.parse(event.accessEndsAt ?? event.endTime);
    function checkEnd() {
      const remaining = end - Date.now();
      setExpired(!(remaining > 0));
      if (remaining > 0) timer = setTimeout(checkEnd, Math.min(remaining, 2147483647));
    }
    checkEnd();
    return () => clearTimeout(timer);
  }, [event]);
  if (eventsLoading || profileLoading || !active) return <RequestProgress className="min-h-dvh justify-center" />;
  if (!id) return <>
    <main className="app-page-spacing mx-auto max-w-4xl space-y-4 pb-[var(--page-bottom)]" data-testid="validation-event-list">
      <h1 className="text-2xl font-bold">{t("studioFlow.scanTab")}</h1>
      <ValidationEventPicker model={model} />
    </main>
    {!desktop && isOrganizer && <StudioDock selection="scan" />}
  </>;
  const backControl = <BackLink data-testid="studio-entry-back" canReturnTo={path => path === back ||
    ["/studio", "/studio/event", "/studio/report", "/studio/manage"].includes(path.split("?")[0])}
    href={back} className={s.circle} aria-label={t("common.back")}><ChevronLeft size={24} /></BackLink>;
  if (!event || event.id !== id || event.status !== "published") {
    return <main className="space-y-4 p-6">
      {backControl}
      <RequestError message={model.denied ? (model.i18n.language.startsWith("ro") ?
        "Accesul de scanare a expirat" : "Scanner access expired") : model.error || t("scanner.sessionUnavailable")}
        onRetry={() => { setSelectedEventId(id); setReload(n => n + 1); }} />
    </main>;
  }
  if (offline || expired || model.admissionsClosed) {
    return <StudioOffline model={model} back={() => returnToEdition(router, back)} />;
  }
  if (isOrganizer && event.canManage && (!model.companyReady || model.profileReadError)) {
    return <main className="mx-auto max-w-xl p-6">
      {backControl}<ValidationCompanySetup model={model.company} />
    </main>;
  }
  return <EntryView account={model} title={event.title} station={event.locationName} back={backControl}
    access={{ scope, startsAt: event.accessStartsAt ?? event.startTime, endsAt: event.accessEndsAt ?? event.endTime,
      online: model.isOnline, request: model.request, offline: model.validateOfflineTicket, expired: model.expired }} />;
}

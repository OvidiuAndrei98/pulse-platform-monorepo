"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, Clock3, CloudDownload, RefreshCw, ShieldCheck, Smartphone, Ticket, TriangleAlert } from "lucide-react";
import { phoneCopy } from "@packages/app-core/studio/phoneEvent";
import { scannerOutcome } from "@packages/app-core/tickets/scanner";
import { useDataProvider } from "@/core/DataProviderContext";
import type { TicketValidationWorkspaceModel } from "@/features/scanner/useTicketValidation";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import settings from "@/components/profile/ProfileSettings.module.css";
import { useStudioDesktop } from "./useStudioDesktop";
import s from "./offline.module.css";

export function StudioOffline({ model, back }: { model: TicketValidationWorkspaceModel; back: () => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: local } = useTranslation("studio");
  const { user } = useDataProvider();
  const { selectedEvent, offlineSnapshot, offlinePendingCount: pending, offlineConflicts, offlineConfirmed,
    isOnline, preparingOffline, syncingOffline, checkingConnection, notice, error, totals } = model;
  const wide = useStudioDesktop();
  const words = phoneCopy(i18n.language.startsWith("ro"));
  const event = selectedEvent!;
  const snapshot = offlineSnapshot?.eventId === event.id ? offlineSnapshot : undefined;
  const [review, setReview] = useState(false);
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState("");
  const [now, clock] = useState(Date.now);
  const mounted = useRef(false);
  const ready = !!snapshot && Date.parse(snapshot.expiresAt) > now;
  const busy = preparingOffline || syncingOffline || checkingConnection || checking;
  const conflicts = offlineConflicts.filter(row => row.eventId === event.id);
  const warning = conflicts.length > 0 || !isOnline || pending > 0;
  const Icon = busy ? RefreshCw : warning ? TriangleAlert : ready ? ShieldCheck : CloudDownload;
  const status = busy ? t("busy") : conflicts.length ? t("review") : !isOnline ? model.t("validation.offline") :
    ready ? t("prepared") : snapshot ? t("offlineExpired") : t("notReady");
  const heading = busy ? t(syncingOffline ? "resync" : "offlineStep") : conflicts.length ? t("reconcile") :
    pending ? local("pending", { count: pending }) : ready ? t("offlineReady") : local("prepareDevice");
  const description = busy ? t("offlineStatus") : conflicts.length ? t("reconcileHint") :
    pending ? t("waiting") : ready ? t("offlineLimits") : t("offlineHelp");
  const stamp = (value:string) => wide ? formatEventDateShort(value) + " · " + formatEventTime(value) :
    new Date(value).toLocaleString(i18n.language.startsWith("ro") ? "ro-RO" : "en-GB", {
      timeZone:"Europe/Bucharest", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit",
    });
  const timestamp = snapshot && stamp(snapshot.generatedAt);
  useEffect(() => {
    mounted.current = true;
    const timer = window.setInterval(() => clock(Date.now()), 10000);
    return () => { mounted.current = false; window.clearInterval(timer); };
  }, []);
  async function prepare() {
    if (busy) return;
    setFailure("");
    if (!isOnline) return model.reconnect();
    if (pending) return model.syncOfflineScans();
    if (conflicts.length && !review) return setReview(true);
    setChecking(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      stream.getTracks().forEach(track => track.stop());
    } catch { setFailure(t("offlineCamera")); return; }
    finally { setChecking(false); }
    if (mounted.current && !document.hidden) await model.prepareOffline();
  }
  return <main className={s.page} data-testid="studio-offline" data-ready={ready} data-warning={warning} data-studio-busy={busy}>
    <header>
      <button type="button" disabled={busy} data-testid="studio-offline-back" aria-label={t("goBack")}
        onClick={() => review ? setReview(false) : back()}><ChevronLeft /></button>
      <div><h1>{t("offline")}</h1>{wide && <p>{event.title}</p>}</div>
      <span><Smartphone size={17} />{t("device")}</span>
    </header>
    <section className={s.cover}>
      {event.bannerUrl && <img src={event.bannerUrl} alt="" />}
      <span>{status}</span>
      <h2>{event.title}</h2><p>{[event.locationName, ...(wide ? [formatEventDateShort(event.startTime), formatEventTime(event.startTime)] : [stamp(event.startTime)])].filter(Boolean).join("　·　")}</p>
    </section>
    <section className={s.summary}>
      <h3><ShieldCheck size={19} />{ready ? t("offlineReady") : t("ready")}</h3>
      <div><p><strong>{snapshot?.ticketCount ?? "—"}</strong>{t("stored")}</p>
        <p><strong>{pending}</strong>{t("pending")}</p><p><strong>{conflicts.length}</strong>{t("conflicts")}</p>
      </div>
    </section>
    <section className={s.work}>
      <h2><span><Icon size={22} /></span>{heading}</h2>
      <p>{description}</p>
      {busy && <div role="status">{t(checking ? "cameraCheck" : syncingOffline ? "resync" : "saveCheck")}<progress /></div>}
      <div className={wide ? s.rows : settings.surface+" "+s.rows}>
        {wide ? <p><Ticket />{snapshot ? t("stored") : t("tickets")}<span>{snapshot?.ticketCount ?? totals?.totalTickets ?? "—"}</span></p> : <>
          <p><Ticket />{words.availableTickets}<span>{totals?.totalTickets ?? "—"}</span></p>
          <p><Smartphone />{words.savedTickets}<span>{snapshot?.ticketCount ?? (error ? "—" : 0)}</span></p>
          <p><Clock3 />{t("updateTime")}<span>{timestamp || t("notYet")}</span></p>
        </>}
        {warning ? <>
          <p><RefreshCw />{t("pending")}<span>{pending}</span></p>
          <p><ShieldCheck />{t("confirmed")}<span>{offlineConfirmed}</span></p>
          <p><TriangleAlert />{t("conflicts")}<span>{conflicts.length}</span></p>
        </> : wide && <>
          <p><Clock3 />{t("updateTime")}<span>{timestamp || t("notYet")}</span></p>
          <p><Smartphone />{t("device")}<span>{wide ? user?.properties.username : ready ? t("prepared") : t("notReady")}</span></p>
        </>}
      </div>
      {review && conflicts.map(row => <article key={row.clientScanId}>
        <strong>{scannerOutcome(row.reason || row.serverStatus || "invalid", i18n.language.startsWith("ro")).title}</strong>
        <p>{row.ticketType} · {stamp(row.scannedAt)}</p>
      </article>)}
      {(failure || error) && <p role="alert">{failure || error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!busy && <footer>
        {!ready && <p>{t("offlineLimits")}</p>}
        <button type="button" data-testid="studio-prepare" onClick={prepare}>
          <Icon size={20} />{!isOnline ? t("connection") : pending ? t("resync") : conflicts.length && !review ? t("reconcile") :
            ready ? t("updateList") : local("prepareDevice")}
        </button>
        {snapshot && !pending && !conflicts.length && <button type="button" onClick={() => void model.removeOfflineData()}>{model.t("validation.offlineRemove")}</button>}
      </footer>}
    </section>
  </main>;
}

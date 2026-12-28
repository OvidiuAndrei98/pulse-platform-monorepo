"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, Clock3, CloudDownload, RefreshCw, ShieldCheck, Smartphone, Ticket, TriangleAlert } from "lucide-react";
import { phoneCopy } from "@packages/app-core/studio/phoneEvent";
import { scannerOutcome } from "@packages/app-core/tickets/scanner";
import type { TicketValidationWorkspaceModel } from "@/features/scanner/useTicketValidation";
import { useBackLayer } from "@/lib/navigation/useBackLayer";
import { isNativePlatform } from "@/lib/native/platform";
import settings from "@/components/profile/ProfileSettings.module.css";
import { useStudioDesktop } from "./useStudioDesktop";
import s from "./offline.module.css";

export function StudioOffline({ model, back }: { model: TicketValidationWorkspaceModel; back: () => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: local } = useTranslation("studio");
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
  const ro = i18n.language.startsWith("ro");
  const exclusive = process.env.NEXT_PUBLIC_EXCLUSIVE_ENTRY === "1" && event.canManage;
  const [partition, assign] = useState<{ gate: number; gates: number }>();
  const allocated = ready && snapshot?.gate && snapshot.gates ? { gate: snapshot.gate, gates: snapshot.gates } : undefined;
  const selection = allocated ?? partition;
  const invitations = snapshot?.invitationCount;
  useBackLayer(review, () => setReview(false));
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
  const stamp = (value:string) => new Date(value).toLocaleString(ro ? "ro-RO" : "en-GB", {
      timeZone:"Europe/Bucharest", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit",
    });
  const timestamp = snapshot && stamp(snapshot.generatedAt);
  const steps = [
    local("cameraCheck"), ro ? "Verificăm accesul și dispozitivul" : "Checking access and device",
    ro ? "Descărcăm lista" : "Downloading list", ro ? "Salvăm lista" : "Saving list",
    ro ? "Verificăm copia" : "Checking saved copy", ro ? "Salvăm scannerul" : "Caching scanner",
  ];
  const step = checking ? 0 : ["authorize", "download", "save", "verify", "assets"].indexOf(model.preparation) + 1;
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
    if (model.admissionsClosed) return;
    setChecking(true);
    try {
      if (isNativePlatform()) {
        const { BarcodeScanner } = await import("@capacitor-mlkit/barcode-scanning");
        const status = await BarcodeScanner.checkPermissions();
        if (status.camera !== "granted" && (await BarcodeScanner.requestPermissions()).camera !== "granted") throw new Error();
      } else {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        stream.getTracks().forEach(track => track.stop());
      }
    } catch { setFailure(t("offlineCamera")); return; }
    finally { setChecking(false); }
    if (mounted.current && !document.hidden) await model.prepareOffline(selection);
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
      <h2>{event.title}</h2><p>{[event.locationName, stamp(event.accessStartsAt ?? event.startTime)].filter(Boolean).join(" · ")}</p>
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
      {busy && <div role="status">{syncingOffline ? t("resync") : checkingConnection ? t("connection") : steps[step]}
        <progress value={syncingOffline || checkingConnection ? undefined : step} max={steps.length} /></div>}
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
        </>}
        <p><Smartphone />{ro ? "Acest dispozitiv" : "This device"}<span>{snapshot?.deviceId?.slice(-6) || "—"}</span></p>
        {snapshot && <p><Clock3 />{ro ? "Expiră" : "Expires"}<span>{stamp(snapshot.expiresAt)}</span></p>}
        {snapshot && invitations != null && <p><Ticket />{ro ? "Bilete · invitații" : "Tickets · invitations"}<span>
          {snapshot.ticketCount - invitations} · {invitations}
        </span></p>}
        {allocated && <p><ShieldCheck />{ro ? "Poartă exclusivă" : "Exclusive gate"}<span>{allocated.gate} / {allocated.gates}</span></p>}
      </div>
      {review && conflicts.map(row => <article key={row.clientScanId}>
        <strong>{scannerOutcome(row.reason || row.serverStatus || "invalid", i18n.language.startsWith("ro")).title}</strong>
        <p>{row.ticketType} · {stamp(row.scannedAt)} · {snapshot?.gate ? (ro ? "Poarta " : "Gate ") + snapshot.gate : event.locationName}</p>
      </article>)}
      {(failure || error) && <p role="alert">{failure || error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!busy && <footer>
        {exclusive && !allocated && !ready && !pending && !model.admissionsClosed && <fieldset className={s.partition}>
          <label><input type="checkbox" checked={!!partition}
            onChange={event => assign(event.target.checked ? { gate: 1, gates: 2 } : undefined)} />
            {ro ? "Împarte biletele între porți" : "Assign tickets exclusively by gate"}</label>
          {partition && <>
            <label>{ro ? "Număr de porți" : "Gate count"}
              <select value={partition.gates} onChange={event => assign({ gate: 1, gates: Number(event.target.value) })}>
                {Array.from({ length: 15 }, (_, i) => <option key={i}>{i + 2}</option>)}
              </select>
            </label>
            <label>{ro ? "Poarta acestui dispozitiv" : "Gate for this device"}
              <select value={partition.gate} onChange={event => assign({ ...partition, gate: Number(event.target.value) })}>
                {Array.from({ length: partition.gates }, (_, i) => <option key={i}>{i + 1}</option>)}
              </select>
            </label>
          </>}
        </fieldset>}
        {!pending && !model.admissionsClosed && <p>{ro
          ? "Descărcarea poate bloca transferurile și asignările. Ștergerea listei nu le reactivează. Lista poate omite vânzările, anulările și modificările recente."
          : "Downloading may lock transfers and assignments. Removing the list does not unlock them. Recent sales, cancellations and changes may be missing."}
          {" "}{selection ? (ro ? "Pregătește un singur dispozitiv pentru fiecare poartă." : "Prepare one device per gate.") :
            (ro ? "Două telefoane izolate pot accepta același bilet." : "Two disconnected devices can accept the same ticket.")}</p>}
        {model.admissionsClosed && <p>{ro ? "Acces încheiat. Poți transmite scanările restante." : "Entry closed. Pending scans can still be synced."}</p>}
        {(!model.admissionsClosed || !!pending || !!conflicts.length && !review || !isOnline) &&
        <button type="button" data-testid="studio-prepare" onClick={prepare}>
          <Icon size={20} />{!isOnline ? t("connection") : pending ? t("resync") : conflicts.length && !review ? t("reconcile") :
            ready ? t("updateList") : local("prepareDevice")}
        </button>}
        {snapshot && !allocated && !pending && !conflicts.length && <button type="button" onClick={() => void model.removeOfflineData()}>{model.t("validation.offlineRemove")}</button>}
      </footer>}
    </section>
  </main>;
}

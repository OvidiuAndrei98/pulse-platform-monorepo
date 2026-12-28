"use client";

import { Check, TriangleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { scannerLabels, scannerVerdict } from "@packages/app-core/tickets/scanner";
import type { EntryResult } from "../useEntryAdmission";
import s from "@/features/studio/entry.module.css";

export function gateClock(value: string, ro: boolean, date = false) {
  const when = new Date(value);
  if (!Number.isFinite(when.getTime())) return "";
  return when.toLocaleString(ro ? "ro-RO" : "en-GB", {
    timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit",
    ...(date && { day: "numeric", month: "short" }),
  });
}

export function ScannerResultFeedback({ result, gate, startsAt, endsAt, snapshot }: {
  result: EntryResult; gate?: string; startsAt?: string; endsAt: string; snapshot?: string;
}) {
  const { t, i18n } = useTranslation();
  const ro = i18n.language.startsWith("ro");
  const copy = scannerLabels(ro);
  const { status, reason, validatedAt, gateLabel, ticketType } = result;
  const duplicate = status === "already_validated" || status === "offline_duplicate";
  const granted = status === "valid";
  const warning = duplicate || status === "offline_valid" || status === "uncertain" || status === "recheck" || status === "test" || status === "test_only";
  const Icon = granted ? Check : warning ? TriangleAlert : X;
  let title = scannerVerdict(status, reason, ro);
  let detail = "";
  if (granted) {
    title = copy.valid;
    detail = [result.invitationLabel && (ro ? "Invitație" : "Invitation"), ticketType, gateLabel || gate].filter(Boolean).join(" · ");
  } else if (duplicate) {
    title = ro ? "Deja folosit" : "Already used";
    detail = [validatedAt && (ro ? "Intrare la " : "Entered at ") + gateClock(validatedAt, ro), gateLabel].filter(Boolean).join(", ");
  } else if (status === "offline_valid") {
    title = ro ? "Acceptat offline" : "Accepted offline";
    detail = [ticketType, ro ? "De sincronizat" : "Pending sync"].filter(Boolean).join(" · ");
  } else if (status === "offline_unknown") {
    title = ro ? "Nu apare în lista salvată" : "Missing from the saved list";
    detail = snapshot ? gateClock(snapshot, ro, true) : copy.reconnect;
  } else if (status === "other_gate" || reason === "other_gate") {
    title = ro ? "Prezintă biletul la poarta alocată" : "Use the assigned gate";
    detail = gateLabel || "";
  } else if (status === "offline_expired") title = t("validation.offlineExpired");
  else if (status === "offline_unprepared") title = t("validation.offlineUnprepared");
  else if (status === "offline_error") title = ro ? "Scanarea nu a fost salvată" : "Scan could not be saved";
  else if (status === "online_only") title = ro ? "Este necesară conexiunea la internet" : "Internet connection required";
  else if (status === "limited") title = copy.tooMany;
  else if (status === "uncertain") title = ro ? "Rezultat neconfirmat" : "Result unconfirmed";
  else if (status === "recheck") {
    title = ro ? "Rezultat neconfirmat" : "Result unconfirmed";
    detail = ro ? "Reconectează-te și verifică din nou codul anterior." : "Reconnect and check the previous code again.";
  }
  else if (status === "test") title = ro ? "Test reușit" : "Camera test passed";
  else if (status === "test_only") title = ro ? "Folosește QR-ul de probă" : "Use the test QR";
  else if (reason === "too_early" && startsAt) title = (ro ? "Acces de la " : "Entry from ") + gateClock(startsAt, ro, true);
  else if (reason === "entry_closed" || status === "closed") title = (ro ? "Ultima intrare la " : "Last entry at ") + gateClock(endsAt, ro, true);
  else if (status === "wrong_event" || reason === "wrong_event") title = ro ? "Bilet pentru alt eveniment" : "Ticket for a different event";
  else if (status === "revoked" || reason === "unavailable" || reason === "revoked") {
    detail = title;
    title = ro ? "Acces refuzat" : "Entry denied";
  }
  return <div role="status" aria-atomic="true" data-testid="scanner-result" data-status={status}
    data-tone={granted ? "success" : warning ? "warning" : "danger"} className={s.verdict}>
    <Icon aria-hidden size={27} strokeWidth={2.5} />
    <div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>
  </div>;
}

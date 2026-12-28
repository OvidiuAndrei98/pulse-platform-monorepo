"use client";

import { useEffect, useState } from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ApiError, type ReadableSchema } from "@packages/api-client/client";
import { PageLoadingState } from "@/components/ui/loading";
import { apiRoot } from "@/core/apiRoot";
import { EntryView } from "@/features/studio/EntryView";
import { forgetAttempt, type Attempt } from "@/features/scanner/useEntryAdmission";
import type { TicketValidation } from "@/features/scanner/useTicketValidation.contracts";
import s from "./scan.module.css";

type ScannerSession = ReadableSchema<"ScannerSessionResponse"> & { scope: string };
const scannerSessionKey = "pulse_scanner_session";

function clearSession() {
  try { sessionStorage.removeItem(scannerSessionKey); } catch { /* Memory-only session. */ }
}

async function quickCall<T>(route: "session" | "validate" | "validate-code", body: object, signal: AbortSignal, token?: string): Promise<T> {
  const response = await fetch(apiRoot + "/ticket-validation/quick-access/" + route, {
    method: "POST", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal,
    headers: {
      "Content-Type": "application/json", Accept: "application/json",
      ...(token && { Authorization: "Bearer " + token }),
    },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => undefined);
  if (!response.ok) throw new ApiError(response.status, "Scanner request failed", undefined, result);
  return result;
}

export default function ScanPage() {
  const { t } = useTranslation();
  const [session, setSession] = useState<ScannerSession>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [online, connect] = useState(true);
  const exit = () => {
    clearSession();
    if (session) forgetAttempt(session.scope);
    setSession(undefined);
    setError(t("scanner.sessionUnavailableError"));
  };
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const update = () => connect(navigator.onLine);
    update();
    window.addEventListener("online", update, { signal });
    window.addEventListener("offline", update, { signal });
    async function initializeSession() {
      if (signal.aborted) return;
      const token = new URLSearchParams(location.search).get("token") || new URLSearchParams(location.hash.slice(1)).get("token");
      try {
        let session: Partial<ScannerSession> | undefined;
        if (token) {
          window.history.replaceState(null, "", "/scan");
          clearSession();
          session = await quickCall<ScannerSession>("session", { token }, signal);
        } else {
          const saved = sessionStorage.getItem(scannerSessionKey);
          if (!saved) return;
          session = JSON.parse(saved);
        }
        if (signal.aborted) return;
        if (!session?.sessionToken || !session.expiresAt || !(Date.parse(session.expiresAt) > Date.now())) {
          throw new Error("INVALID_SESSION");
        }
        const current = { ...session, scope: session.scope ?? crypto.randomUUID() } as ScannerSession;
        try { sessionStorage.setItem(scannerSessionKey, JSON.stringify(current)); } catch { /* Memory-only session. */ }
        setSession(current);
      } catch {
        if (!signal.aborted) { clearSession(); setError(t("scanner.invalidLink")); }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    queueMicrotask(initializeSession);
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!session) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      const remaining = Date.parse(session.expiresAt) - Date.now();
      if (remaining <= 0) exit();
      else timer = setTimeout(check, Math.min(2147483647, remaining));
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [session]);
  if (loading) return <PageLoadingState label={t("common.loading")} className="min-h-screen" />;
  if (!session) return <main className={s.page}>
    <div className={s.content}>
      <header className={s.brand}>
        <img src="/spottr-logo-desktop.svg" alt="SPOTTR" width={108} height={18} />
        <span><ShieldCheck size={15} aria-hidden />{t("studioFlow.gateTemporary")}</span>
      </header>
      <section role="alert" className={s.unavailable}>
        <ShieldAlert size={36} aria-hidden />
        <h1>{t("scanner.sessionUnavailable")}</h1>
        <p>{error || t("scanner.openActiveLink")}</p>
      </section>
    </div>
  </main>;

  const request = ({ code, attemptId, value }: Attempt, signal: AbortSignal) =>
    quickCall<TicketValidation>(code ? "validate-code" : "validate", code ? { code, attemptId } :
      { validationHash: value, attemptId }, signal, session.sessionToken);
  const endsAt = session.accessEndsAt && Date.parse(session.accessEndsAt) < Date.parse(session.expiresAt)
    ? session.accessEndsAt : session.expiresAt;
  return <EntryView key={session.scope} exit={exit} title={session.eventTitle} station={session.label} access={{
    scope: session.scope, startsAt: session.accessStartsAt, endsAt, online, request, expired: exit,
  }} />;
}

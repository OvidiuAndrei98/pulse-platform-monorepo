"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock3, DoorOpen, Keyboard, MapPin, ScanBarcode, ShieldAlert, ShieldCheck, TriangleAlert } from "lucide-react";
import { gateTime } from "@packages/app-core/studio/gateAccess";
import { scannerLabels, scannerOutcome } from "@packages/app-core/tickets/scanner";
import { QrCameraScanner } from "@/components/tickets/QrCameraScanner";
import { useTranslation } from "react-i18next";
import { PageLoadingState } from "@/components/ui/loading";
import { apiRoot } from "@/core/apiRoot";
import { ActionButton } from "@/components/ui/ActionButton";
import { Input } from "@/components/ui/Field";
import s from "./scan.module.css";

type ScannerSession = {
  sessionToken: string;
  label: string;
  eventTitle: string;
  locationName: string;
  expiresAt: string;
};

type TicketValidation = {
  status: "valid" | "already_validated";
  ticketId: string;
  ticketType: string;
  eventTitle: string;
  validatedAt: string;
};

const scannerSessionKey = "pulse_scanner_session";

async function readJson(response: Response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "");
  return body;
}

export default function ScanPage() {
  const { t, i18n } = useTranslation();
  const ro = i18n.language.startsWith("ro");
  const labels = scannerLabels(ro);
  const [manual, setManual] = useState(false);
  const pending = useRef(false);
  const [session, setSession] = useState<ScannerSession>();
  const [loading, setLoading] = useState(true);
  const [validationHash, setValidationHash] = useState("");
  const [validating, setValidating] = useState(false);
  const [result, setResult] = useState<TicketValidation>();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function initializeSession() {
      if (controller.signal.aborted) return;
      const query = new URLSearchParams(window.location.search);
      const accessToken = query.get("token");
      if (!accessToken) {
        const cached = window.sessionStorage.getItem(scannerSessionKey);
        if (cached) {
          try {
            const parsed = JSON.parse(cached) as ScannerSession;
            if (new Date(parsed.expiresAt) > new Date()) setSession(parsed);
            else window.sessionStorage.removeItem(scannerSessionKey);
          } catch {
            window.sessionStorage.removeItem(scannerSessionKey);
          }
        }
        setLoading(false);
        return;
      }

      try {
        window.sessionStorage.removeItem(scannerSessionKey);
        const response = await fetch(`${apiRoot}/ticket-validation/quick-access/session`, {
          signal: controller.signal,
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ token: accessToken }),
        });
        const created = await readJson(response) as ScannerSession;
        if (controller.signal.aborted) return;
        if (!created.sessionToken || !(Date.parse(created.expiresAt) > Date.now())) throw new Error(t("scanner.invalidLink"));
        window.sessionStorage.setItem(scannerSessionKey, JSON.stringify(created));
        window.history.replaceState({}, "", "/scan");
        setSession(created);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error && err.message ? err.message : t("scanner.invalidLink"));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    // Only the active mount exchanges the link, including in Strict Mode.
    queueMicrotask(initializeSession);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!session) return;
    const check = () => {
      if (Date.parse(session.expiresAt) > Date.now()) return;
      window.sessionStorage.removeItem(scannerSessionKey);
      setSession(undefined);
      setError(t("scanner.sessionUnavailableError"));
    };
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, [session, t]);

  const submitValidationHash = async (hash: string) => {
    if (!session || pending.current || !hash.trim() || Date.parse(session.expiresAt) <= Date.now()) return;
    pending.current = true;
    setValidating(true);
    setError("");
    setResult(undefined);
    try {
      const response = await fetch(`${apiRoot}/ticket-validation/quick-access/validate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${session.sessionToken}`,
        },
        body: JSON.stringify({ validationHash: hash.trim() }),
      });
      if (response.status === 401 || response.status === 403) {
        window.sessionStorage.removeItem(scannerSessionKey);
        setSession(undefined);
        setError(t("scanner.sessionUnavailableError"));
        return;
      }
      const validated = await readJson(response) as TicketValidation;
      if (validated.status !== "valid" && validated.status !== "already_validated") {
        throw new Error(t("scanner.validationFailed"));
      }
      setResult(validated);
      setValidationHash("");
      setManual(false);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t("scanner.validationFailed"));
    } finally {
      pending.current = false;
      setValidating(false);
    }
  };

  if (loading) return <PageLoadingState label={t("common.loading")} className="min-h-screen" />;

  const outcome = result && scannerOutcome(result.status, ro);
  const ResultIcon = result?.status === "valid" ? CheckCircle2 : TriangleAlert;
  const clearFeedback = () => { setResult(undefined); setError(""); };

  return <main className={s.page}>
    <div className={s.content}>
      <header className={s.brand}>
        <img src="/spottr-logo-desktop.svg" alt="SPOTTR" width={108} height={18} />
        <span><ShieldCheck size={15} aria-hidden />{t("studioFlow.gateTemporary")}</span>
      </header>
      {!session ? <section role="alert" className={s.unavailable}>
        <ShieldAlert size={36} aria-hidden />
        <h1>{t("scanner.sessionUnavailable")}</h1>
        <p>{error || t("scanner.openActiveLink")}</p>
      </section> : <>
        <section>
          <h1>{session.eventTitle}</h1>
          {session.locationName && <p className={s.location}><MapPin size={16} aria-hidden />{session.locationName}</p>}
          <dl className={s.details}>
            <div>
              <dt><DoorOpen size={16} aria-hidden />{t("studioFlow.gateStation")}</dt>
              <dd>{session.label}</dd>
            </div>
            <div>
              <dt><Clock3 size={16} aria-hidden />{t("studioFlow.gateExpires")}</dt>
              <dd><time dateTime={session.expiresAt}>{gateTime(i18n.language, session.expiresAt)}</time></dd>
            </div>
          </dl>
        </section>

        <section className={s.actions} aria-label={t("scanner.validateTicket")}>
          <QrCameraScanner fullScreen disabled={validating} eventTitle={session.eventTitle}
            onStart={() => { clearFeedback(); setManual(false); setValidationHash(""); }}
            onScan={submitValidationHash} launchLabel={labels.scan} launchIcon={<ScanBarcode size={36} />}
            className={s.camera} />
          <ActionButton tone="secondary" size="large" data-testid="scanner-manual-toggle" aria-expanded={manual}
            disabled={validating} onClick={() => { clearFeedback(); setManual(!manual); setValidationHash(""); }}>
            <Keyboard size={20} aria-hidden />{t("validation.enterCodeManually")}
          </ActionButton>
          {manual && <form className={s.manual} onSubmit={event => {
            event.preventDefault();
            void submitValidationHash(validationHash);
          }}>
            <label htmlFor="gate-code">{t("scanner.validationHint")}</label>
            <Input id="gate-code" data-testid="scanner-code-input" autoFocus autoComplete="off" autoCorrect="off"
              spellCheck={false} autoCapitalize="none" placeholder={t("scanner.qrCode")}
              value={validationHash} disabled={validating} onChange={event => setValidationHash(event.target.value)} />
            <ActionButton data-testid="scanner-validate" type="submit" disabled={!validationHash.trim()} busy={validating}>
              {validating ? t("scanner.validating") : t("scanner.validate")}
            </ActionButton>
          </form>}
          {validating && !manual && <p role="status">{t("scanner.validating")}</p>}
          {result && outcome && <div className={s.result} data-status={result.status} role="status" data-testid="scanner-result">
            <ResultIcon size={25} aria-hidden />
            <div><h2>{outcome.title}</h2><strong>{result.ticketType}</strong><p>{outcome.hint}</p></div>
          </div>}
          {error && <div role="alert" className={s.result}><ShieldAlert size={20} aria-hidden />{error}</div>}
        </section>
      </>}
    </div>
  </main>;
}

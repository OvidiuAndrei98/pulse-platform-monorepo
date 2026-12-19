"use client";

import { ServerOff } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { sendCode, startServer, WakeError, type WakeConfig, type WakeIssue } from "@packages/api-client/staging-wake";
import { ActionButton } from "@/components/ui/ActionButton";
import { Field, Input } from "@/components/ui/Field";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { apiRoot } from "@/core/apiRoot";
import { confirmGatewayFailure, gatewayUnavailable, watchHealth, webWakeConfig } from "./stagingWake";

const config = typeof window !== "undefined" && process.env.NEXT_PUBLIC_STAGING_WEB === "1"
  ? webWakeConfig(window.location.origin, apiRoot,
      process.env.NEXT_PUBLIC_STAGING_WAKE_API_ID, process.env.NEXT_PUBLIC_STAGING_WAKE_CLIENT_ID)
  : null;

type FeedbackProps = {
  error: unknown;
  catalogError: unknown;
  foreground: boolean;
  onRetry: () => void;
  onReady: () => void;
};

export function HomeFeedback({ error, catalogError, foreground, onRetry, onReady }: FeedbackProps) {
  const { t } = useTranslation();
  const [confirmed, setConfirmed] = useState<unknown>();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!config || !(catalogError instanceof TypeError) || !foreground || !navigator.onLine || open) return;
    const controller = new AbortController();
    void confirmGatewayFailure(config, controller.signal).then(unavailable => {
      if (!controller.signal.aborted) setConfirmed(unavailable ? catalogError : undefined);
    });
    return () => controller.abort();
  }, [catalogError, foreground, open]);

  const offer = config && (gatewayUnavailable(catalogError) || (!!catalogError && confirmed === catalogError));
  // Keep the dialog mounted during Home's focus refresh when returning from Mail.
  return <>
    {!!error && <div className="app-page-gutter mx-auto mt-6 max-w-7xl">
      {offer ? <section data-testid="staging-unavailable" className="flex flex-col gap-4 rounded-3xl bg-card p-5 sm:flex-row sm:items-center">
        <h2 className="flex flex-1 items-center gap-3 text-lg font-semibold" role="status">
          <ServerOff aria-hidden size={20} className="shrink-0 text-muted-foreground" />
          {t("localHome.wake.offline")}
        </h2>
        <div className="flex flex-col gap-2 sm:flex-row">
          <ActionButton data-testid="staging-open" onClick={() => setOpen(true)}>{t("localHome.wake.start")}</ActionButton>
          <ActionButton tone="ghost" onClick={onRetry}>{t("localHome.wake.retry")}</ActionButton>
        </div>
      </section> : <RequestError onRetry={onRetry} />}
    </div>}
    {config && open && <WakeDialog config={config} foreground={foreground}
      onClose={() => setOpen(false)} onReady={() => { setOpen(false); onReady(); }} />}
  </>;
}

function WakeDialog({ config, foreground, onClose, onReady }: Pick<FeedbackProps, "foreground" | "onReady"> & {
  config: WakeConfig;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [session, setSession] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<WakeIssue>();
  const [deadline, setDeadline] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const ready = useRef(onReady);
  ready.current = onReady;
  const address = email.trim().toLowerCase();
  const valid = session ? /^\d{6,8}$/.test(code) : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address);
  const waiting = deadline > 0;
  const title = t(waiting ? "localHome.wake.waiting" : "localHome.wake.start");

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!busy) field.current?.focus({ preventScroll: true });
  }, [session, busy]);
  useEffect(() => {
    if (!foreground || !deadline) return;
    return watchHealth(config, deadline, healthy => {
      if (healthy) return ready.current();
      setIssue("timeout");
      setDeadline(0);
    });
  }, [config, deadline, foreground]);

  function close() {
    pending.current?.abort();
    onClose();
  }
  function waitForServer() {
    setIssue(undefined);
    setDeadline(Date.now() + 180000);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || pending.current || waiting || issue === "timeout") return;
    const request = new AbortController();
    pending.current = request;
    setIssue(undefined);
    setBusy(true);
    try {
      if (!session) {
        const challenge = await sendCode(config, address, request.signal);
        if (!request.signal.aborted) setSession(challenge);
      } else {
        await startServer(config, address, session, code, request.signal);
        if (!request.signal.aborted) {
          setSession("");
          setEmail("");
          waitForServer();
        }
      }
    } catch (error) {
      if (request.signal.aborted) return;
      const reason = error instanceof WakeError ? error.issue : "unavailable";
      setIssue(reason);
      if (reason !== "credentials") setSession("");
    } finally {
      pending.current = null;
      if (!request.signal.aborted) {
        setBusy(false);
        setCode("");
      }
    }
  }

  return <ModalFrame open onClose={close} label={title} testId="staging-sheet" initialFocusRef={field}>
    <ModalHeader title={title} onClose={close} />
    <div className="space-y-4 p-5">
      {waiting ? <RequestProgress label={t("localHome.wake.waitingHint")} /> : issue === "timeout" ? <>
        <p role="alert">{t("localHome.wake.timeout")}</p>
        <ActionButton className="w-full" onClick={waitForServer}>{t("localHome.wake.retry")}</ActionButton>
      </> : <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="break-words text-sm leading-6 text-muted-foreground" aria-live="polite">
          {session ? t("localHome.wake.sent", { email: address }) : t("localHome.wake.hint")}
        </p>
        <Field label={t(session ? "localHome.wake.code" : "localHome.wake.email")}
          error={issue && t("localHome.wake." + issue)}>
          {session ? <Input key="code" ref={field} disabled={busy} autoComplete="one-time-code"
            data-testid="staging-code" inputMode="numeric" maxLength={8} value={code}
            onChange={event => { setIssue(undefined); setCode(event.target.value.replace(/\D/g, "")); }} />
            : <Input key="email" ref={field} disabled={busy} autoComplete="email" autoCapitalize="none"
              data-testid="staging-email" type="email" maxLength={254} value={email}
              onChange={event => { setIssue(undefined); setEmail(event.target.value); }} />}
        </Field>
        <ActionButton type="submit" data-testid="staging-submit" busy={busy} disabled={!valid}>
          {t(session ? "localHome.wake.start" : "localHome.wake.send")}
        </ActionButton>
        {session && <ActionButton disabled={busy} tone="ghost" size="compact"
          onClick={() => { setCode(""); setSession(""); setIssue(undefined); }}>
          {t("localHome.wake.change")}
        </ActionButton>}
      </form>}
    </div>
  </ModalFrame>;
}

"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ExternalLink, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import type { Event, EventCancellationRequest } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import {ModalFrame} from "@/components/ui/ModalFrame";
import {ActionButton} from "@/components/ui/ActionButton";
import {Input as UIInput,TextArea as UITextArea} from '@/components/ui/Field';
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { ApiError } from "@packages/api-client/client";

export function EventCancellationManager({ event, onRequested }: { event: Event; onRequested?: () => void }) {
  const { t } = useTranslation();
  const { user } = useDataProvider();
  const [request, setRequest] = useState<EventCancellationRequest>();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [readStatus, setReadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setReadStatus("loading");
    void user.getEventCancellationRequest(event.id).then(value => {
      if (!active) return;
      setRequest(value);
      setReadStatus("ready");
    }, cause => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 404) {
        setRequest(undefined);
        setReadStatus("ready");
      } else setReadStatus("error");
    });
    return () => { active = false; };
  }, [event.id, user, attempt]);

  const active = request && ["pending", "refunding", "failed"].includes(request.status);
  const canRequest = readStatus === "ready" && !active && ["published", "scheduled"].includes(event.status);

  const submit = async () => {
    if (!user || !canRequest || submitting || reason.trim().length < 10) return;
    setSubmitting(true);
    try {
      const created = await user.requestEventCancellation(event.id, reason.trim(), evidenceUrl.trim() || undefined);
      setRequest(created);
      onRequested?.();
      setOpen(false);
      toast.success(t("eventCancellation.requested"));
    } catch {
      toast.error(t("eventCancellation.requestFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  if (readStatus === "loading") return <RequestProgress label={t("eventCancellation.title")} />;
  if (readStatus === "error") return <RequestError onRetry={() => setAttempt(value => value + 1)} />;
  if (!canRequest && !request) return null;

  return (
    <>
      <section className="mt-8 border-t border-white/10 pt-6">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-400/10 text-amber-300">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">{t("eventCancellation.title")}</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {active ? t(`eventCancellation.status.${request.status}`) : t("eventCancellation.description")}
            </p>
            {request?.adminNote && <p className="mt-3 rounded-xl bg-white/[0.04] p-3 text-sm text-muted-foreground">{request.adminNote}</p>}
            {request?.evidenceUrl && (
              <a href={request.evidenceUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                {t("eventCancellation.evidence")} <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
        {canRequest && (
          <button type="button" onClick={() => setOpen(true)} className="mt-5 h-11 w-full rounded-full border border-red-500/30 bg-red-500/10 text-sm font-semibold text-red-300 transition hover:bg-red-500/15">
            {t("eventCancellation.requestButton")}
          </button>
        )}
      </section>

      {open && (
        <ModalFrame open onClose={()=>setOpen(false)} dismissible={!submitting} label={t("eventCancellation.modalTitle")}>
          <div className="p-5">
            <div data-drawer-keyboard-header className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">{t("eventCancellation.modalTitle")}</h2>
              <button type="button" disabled={submitting} onClick={() => setOpen(false)} className="grid h-10 w-10 place-items-center rounded-full border border-white/10" aria-label={t("common.close")}><X className="h-4 w-4" /></button>
            </div>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("eventCancellation.modalDescription")}</p>
            <label className="mt-5 block text-xs font-semibold">
              {t("eventCancellation.reason")}
              <UITextArea value={reason} onChange={(event) => setReason(event.target.value)} rows={5} maxLength={4000} className="mt-2 w-full resize-none" />
            </label>
            <label className="mt-4 block text-xs font-semibold">
              {t("eventCancellation.evidenceUrl")}
              <UIInput type="url" inputMode="url" value={evidenceUrl} onChange={(event) => setEvidenceUrl(event.target.value)} placeholder="https://" className="mt-2 h-12 w-full" />
            </label>
            <div className="mt-6 flex gap-2">
              <ActionButton data-dialog-initial-focus tone="secondary" onClick={() => setOpen(false)} disabled={submitting} className="flex-1">{t("common.cancel")}</ActionButton>
              <ActionButton tone="danger" onClick={() => void submit()} disabled={submitting || reason.trim().length < 10} className="flex-1">
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}{t("eventCancellation.submit")}
              </ActionButton>
            </div>
          </div>
        </ModalFrame>
      )}
    </>
  );
}

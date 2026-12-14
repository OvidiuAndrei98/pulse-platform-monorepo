"use client";
import { useTranslation } from "react-i18next";
import { ApiClient } from "@packages/api-client/client";
import { useState, useRef } from "react";
import { useDataProvider } from "@/core/DataProviderContext";
import {
  refundEntry,
  type RefundAction,
  refundDecision,
  refundControls,
  refundErrorMessage,
  refundCopy,
  refundLines,
  validOrderId,
  emptyRefundDraft,
  type RefundQuote,
} from "@packages/app-core/studio/finance";

export function OrderRefund({ id, admin = false, action, onSubmitted }: { id: string; admin?: boolean; action?: RefundAction; onSubmitted?(): void }) {
  const ro = useTranslation().i18n.language.startsWith("ro");
  const organizer = useDataProvider().user?.properties.role === "organizer";
  const t = refundCopy(ro);
  const [quote, show] = useState<RefundQuote>();
  const [draft, set] = useState(emptyRefundDraft);
  const [busy, working] = useState(false);
  const [message, notify] = useState("");
  const lock = useRef(false);
  const decision = refundDecision(quote, draft, admin);
  const controls = quote && refundControls(quote, ro);
  const entry = refundEntry(action ?? "details", ro, organizer, quote);
  const update = (patch: Partial<typeof draft>) => set((prev) => ({ ...prev, confirmed: false, ...patch }));
  async function run(submit = false) {
    if (lock.current || !validOrderId(id) || (submit && (!decision || quote?.orderId !== id))) return;
    lock.current = true;
    working(true);
    notify("");
    try {
      const body: typeof decision = submit ? decision : null;
      const params = { path: { id } };
      const result = admin
        ? submit && decision && "responsibility" in decision
          ? await ApiClient.instance.post("/admin/refunds/{id}/cost", { params, body: decision })
          : await ApiClient.instance.get("/admin/refunds/{id}/cost", { params })
        : body
          ? await ApiClient.instance.post("/dashboard/finance/orders/{id}/refund", { params, body })
          : await ApiClient.instance.get("/dashboard/finance/orders/{id}/refund", { params });
      if (result.orderId.toLowerCase() !== id.toLowerCase()) throw new Error();
      show(result);
      if (submit) {
        notify(t.sent);
        onSubmitted?.();
      }
    } catch (error) {
      show(undefined);
      notify(refundErrorMessage(error, ro));
    } finally {
      set(emptyRefundDraft);
      working(false);
      lock.current = false;
    }
  }

  const input = "w-full rounded-xl border border-white/15 bg-black/30 p-3 text-white";
  return (
    <section className="my-3 grid gap-3 break-words text-sm" aria-busy={busy}>
      {!entry.preview && <button
        type="button"
        data-testid={entry.primary ? "payment-start-refund" : "payment-refund-details"}
        className={"min-h-11 rounded-full px-4 font-semibold disabled:opacity-50 " + (entry.primary ? "bg-primary text-white" : "border border-white/20")}
        disabled={busy}
        onClick={() => void run()}
      >
        {admin ? t.admin : entry.label}
      </button>}
      {!admin && entry.hint && <p className="text-muted-foreground" role="status">{entry.hint}</p>}
      {message && <p role="status">{message}</p>}
      {quote && (
        <div className="grid gap-1 text-muted-foreground">
          {refundLines(quote, ro, admin, action !== undefined).map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
      )}
      {quote?.eligible && controls && (admin ? quote.refundKind === "technical" : organizer) && (
        <fieldset className="grid gap-3" disabled={busy}>
          {admin && (
            <label>
              {controls.evidence}
              <input
                className={input}
                maxLength={160}
                value={draft.evidence}
                onChange={(e) => update({ evidence: e.target.value })}
              />
            </label>
          )}
          <label>
            {t.reason}
            <input
              className={input}
              maxLength={320}
              value={draft.reason}
              onChange={(e) => update({ reason: e.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={draft.confirmed}
              onChange={(e) => update({ confirmed: e.target.checked })}
            />{" "}
            {controls.confirm}
          </label>
          <button
            type="button"
            className="min-h-11 rounded-full bg-primary px-4 font-semibold text-white disabled:opacity-40"
            data-testid="payment-submit-refund"
            disabled={!decision}
            onClick={() => void run(true)}
          >
            {controls.submit}
          </button>
        </fieldset>
      )}
    </section>
  );
}

export function RefundLookup() {
  const [id, change] = useState("");
  const label = refundCopy(useTranslation().i18n.language.startsWith("ro")).order;
  return (
    <div className="my-4">
      <input
        className="w-full rounded-xl border border-white/15 bg-black/30 p-3"
        aria-label={label}
        placeholder={label}
        value={id}
        onChange={(e) => change(e.target.value.trim().toLowerCase())}
      />
      {validOrderId(id) && <OrderRefund key={id} id={id} admin />}
    </div>
  );
}

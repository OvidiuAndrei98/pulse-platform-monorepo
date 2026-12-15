"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { ApiClient } from "@packages/api-client/client";
import {
  PaymentFeed, PAYMENT_PAGE_SIZE, STUDIO_PAYMENTS_PATH, paymentCopy, paymentDate,
  paymentFields, paymentFilters, type StudioPayment,
} from "@packages/app-core/studio/payments";
import { refundCopy, validOrderId } from "@packages/app-core/studio/finance";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import type { OrganizerFinanceEvent } from "@/core/DataProvider";
import { FinanceFilters } from "./FinanceFilters";
import { OrderRefund } from "./OrderRefund";
import s from "./payments.module.css";

type Props = {
  sales: OrganizerFinanceEvent[];
  eventId?: string;
  refreshSales(): void;
  checking?: string;
  check?(id: string): Promise<boolean | undefined>;
};

function PaymentDetails({ item, close, checking, check, changed }: Pick<Props, "check" | "checking"> & {
  item: StudioPayment; close(): void; changed(message?: string): void;
}) {
  const { t, i18n } = useTranslation();
  const copy = paymentCopy(i18n.language);
  const fields = paymentFields(item, i18n.language);
  return <ModalFrame open onClose={close} label={copy.details} placement="side" sheet testId="payment-details"
    dismissible={!checking} preservePageScroll>
    <ModalHeader title={copy.details} onClose={close} disabled={!!checking} />
    <div className={s.detail} data-drawer-keyboard-scroll>
      <div className={s.hero}>
        <span className={s.state} style={{ color: fields.color }}>{fields.status}</span>
        {item.stripeLivemode === false && <small>{copy.test}</small>}
        <h3>{fields.amount}</h3>
        <p>{item.eventTitle}</p>
      </div>
      <dl className={s.facts}>
        <div className={s.identifier}><dt>{copy.id}</dt><dd>{item.orderId}</dd></div>
        {fields.facts.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
        {fields.refund && <div><dt>{copy.refund}</dt><dd>{t("refundAttention.status." + item.stripeRefundStatus)}</dd></div>}
      </dl>
      {item.errorMessage && <p className={s.error}>{t("refundAttention.operationError", { message: item.errorMessage })}</p>}
      {fields.reviewNotice && <p className={s.notice}>{t(fields.reviewNotice)}</p>}
      {fields.canReconcile && check && <div className={s.review}>
        <button type="button" disabled={!!checking} data-testid="payment-check" onClick={async () => {
          if (await check(item.orderId)) changed();
        }}>
          <RefreshCw size={17} aria-hidden />{t(checking ? "refundAttention.checking" : "refundAttention.checkStripe")}
        </button>
        <p>{t("studioFlow.ledger.hint")}</p>
      </div>}
      <OrderRefund id={item.orderId} action={fields.refundAction}
        onSubmitted={() => changed(refundCopy(i18n.language.startsWith("ro")).sent)} />
    </div>
  </ModalFrame>;
}

export function StudioPayments({ eventId, sales, checking, check, refreshSales }: Props) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const copy = paymentCopy(lang);
  const [feed] = useState(() => new PaymentFeed((body, signal) =>
    ApiClient.instance.post(STUDIO_PAYMENTS_PATH, { body, signal }), eventId));
  const { page, index, total, values, query, error, busy, reviewing } = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getSnapshot);
  const [selected, select] = useState<string>();
  const active = useRef(false);
  const rows = page?.items ?? [];
  const item = rows.find(row => row.orderId === selected);
  const filtered = !!query.trim() || !!Object.keys(values).length;
  const orderLookup = !eventId && !reviewing && !Object.keys(values).length && validOrderId(query.trim());
  const first = index * PAYMENT_PAGE_SIZE;
  const groups = paymentFilters(lang, sales, values, reviewing, !!eventId);
  useEffect(() => {
    let mounted = true;
    active.current = true;
    queueMicrotask(() => { if (mounted) feed.refresh(); });
    return () => { mounted = false; active.current = false; feed.stop(); };
  }, [feed]);
  const changed = (id: string, message?: string) => {
    if (!active.current) return;
    // The operator may have closed this drawer or opened a different order during the request.
    select(current => current === id ? undefined : current);
    if (message) toast.success(message);
    feed.refresh();
    refreshSales();
  };
  const turn = (next: () => void) => {
    next();
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  return <section className={s.payments} aria-label={copy.title}>
    <div className={s.toolbar}>
      {!eventId && <div className={s.switcher}>
        {([false, true] as const).map(review =>
          <button type="button" key={String(review)} aria-pressed={review === reviewing} aria-label={review ? copy.attention : undefined}
            data-testid={review ? "payments-attention" : "payments-all"} onClick={() => feed.showReview(review)}>
            {review ? copy.review : copy.all}
          </button>)}
      </div>}
      <div style={eventId ? {width:"100%",maxWidth:"none",flex:1}:undefined} className={s.filters}>
        <FinanceFilters query={query} values={values} groups={groups} count={feed.count} onPreview={feed.previewCount}
          onCancelPreview={feed.cancelPreview} onSearch={feed.search} onApply={feed.apply} placeholder={eventId ? copy.id : copy.search} />
      </div>
    </div>
    {error ? <RequestError message={copy.failed} onRetry={feed.refresh} /> :
      !page ? <RequestProgress /> : !rows.length ?
        <div role="status" className={s.empty}>{filtered ? t("studioFlow.ledger.noMatches") : reviewing ? copy.clear : copy.empty}
          {orderLookup && <OrderRefund key={query} id={query.trim().toLowerCase()} onSubmitted={feed.refresh} />}
        </div> :
        <div className={s.table} aria-busy={busy}>
          <div className={s.columns} aria-hidden>
            <span>{eventId ? copy.order : copy.event}</span><span>{eventId ? copy.tickets : copy.order}</span><span>{reviewing ? copy.updated : copy.date}</span>
            <span>{copy.status}</span><span>{copy.amount}</span>
          </div>
          {rows.map(row => {
            const field = paymentFields(row, lang);
            return <button type="button" key={row.orderId} className={s.row} aria-haspopup="dialog" disabled={busy}
              data-testid={"studio-refund-" + row.orderId} onClick={() => select(row.orderId)}>
              <strong className={s.event}>{eventId ? "#"+field.shortId : row.eventTitle}</strong>
              <span className={s.order}>{eventId ? row.ticketCount : "#"+field.shortId}</span>
              <span className={s.date}>{paymentDate(reviewing ? row.updatedAt : row.purchasedAt, lang)}</span>
              <span className={s.state} style={{ color: field.color }}>{field.status}</span>
              <strong className={s.amount}>{field.amount}</strong>
              <ChevronRight size={16} aria-hidden />
            </button>;
          })}
          {(index > 0 || !!page.nextCursor) && <footer className={s.pager}>
            <span role="status">{first + 1}–{first + rows.length} {copy.of} {total?.toLocaleString(lang)}</span>
            <button type="button" data-testid="payments-prev" disabled={!index || busy} aria-label={copy.previous} onClick={() => turn(feed.previous)}>
              <ChevronLeft size={18} aria-hidden /></button>
            <button type="button" data-testid="payments-next" disabled={!page.nextCursor || busy} aria-label={copy.next} onClick={() => turn(feed.next)}>
              <ChevronRight size={18} aria-hidden /></button>
          </footer>}
        </div>}
    {item && <PaymentDetails key={item.orderId} item={item} close={() => select(undefined)} checking={checking} check={check}
      changed={message => changed(item.orderId, message)} />}
  </section>;
}

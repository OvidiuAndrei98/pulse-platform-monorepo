"use client";

import type { StripeAccess } from "@packages/app-core/dashboard/financialStudio";
import { OrderRefund } from "./OrderRefund";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CalendarDays, ChevronLeft, ChevronRight, Clock3, ExternalLink, LineChart, ReceiptText, RotateCcw, Search, Wallet, type LucideIcon,
} from "lucide-react";
import { ApiClient } from "@packages/api-client/client";
import { validOrderId, studioRevenue } from "@packages/app-core/studio/finance";
import { documentAmount, filterFinance, financeFilters, reviewState } from "@packages/app-core/studio/documents";
import { studioFilterSelection, type StudioFilterValues } from "@packages/app-core/studio/filters";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import type { OrganizerFinanceEvent as Sale, RefundAttentionItem } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useClientQuery } from "@/lib/useClientQuery";
import { FinanceFilters } from "./FinanceFilters";
import { StudioDocuments } from "./StudioDocuments";
import s from "./studioFinance.module.css";

type Props = {
  sales: Sale[];
  refunds: RefundAttentionItem[];
  salesLoading: boolean;
  salesError: string;
  refundsLoading: boolean;
  refundsError: string;
  refreshSales(): void;
  refreshRefunds(): void;
  stripe: React.ReactNode;
  stripeAccess: StripeAccess;
  stripeBusy: boolean;
  stripeError: string;
  openStripe(): void;
  refundList(items: RefundAttentionItem[], summary: (item: RefundAttentionItem, expanded: boolean, toggle: () => void) => React.ReactNode): React.ReactNode;
};
type Page = "title" | "refunds" | "revenue" | "stripe";

function Money({ rows, compact }: { rows: Sale[]; compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const totals = studioRevenue(rows);
  const historic = rows.reduce((sum, item) => sum + (item.invoiceServiceFeeBani ?? 0), 0);
  const amount = (value: number | null) => value === null ? "—" : documentAmount(value, i18n.language);
  const bar = totals.grossCollectedBani && totals.beforeProcessorBani !== null ?
    Math.max(0, Math.min(1, totals.beforeProcessorBani / totals.grossCollectedBani)) : undefined;
  const line = (label: string, value: number | null, subtract = true) => <div>
    <span>{label}</span>
    <strong>{subtract && value ? "−" : ""}{amount(value)}</strong>
  </div>;
  return <section className={s.money} data-compact={!!compact} data-testid="studio-balance">
    <span>{t("studioFlow.ledger.net")}</span>
    <h2>{amount(totals.beforeProcessorBani).replace(" RON", "")} {totals.beforeProcessorBani !== null && <small>RON</small>}</h2>
    {!compact && bar !== undefined && <div className={s.bar}><span style={{ width: bar * 100 + "%" }} /></div>}
    {line(t("studioFlow.ledger.gross"), totals.grossCollectedBani, false)}
    {line(t("studioFlow.ledger.ticketValue"),totals.ticketValueBani,false)}
    {line(t("studioFlow.ledger.feeReturned"),totals.returnedFeeBani,false)}
    {line(t("studioFlow.ledger.fee"), totals.platformFeeBani == null ? null : totals.platformFeeBani - historic)}
    {historic > 0 && line(t("finance.invoiceServiceFee"), historic)}
    {line(t("studioFlow.ledger.returned"), totals.refundedBani)}
    <p>{t("studioFlow.ledger.estimated")}</p>
  </section>;
}

function Poster({ id }: { id: string }) {
  const { data } = useClientQuery("studio-sales-art:" + id, async () => {
    const event = await ApiClient.instance.get("/events/{id}", { params: { path: { id } } });
    return event.id === id ? event.bannerUrl : undefined;
  }, undefined);
  return data ? <img src={data} alt="" onError={e => { e.currentTarget.hidden = true; }} /> : <CalendarDays size={20} aria-hidden />;
}

function Sales({ items }: { items: Sale[] }) {
  const { t, i18n } = useTranslation();
  const [all, expand] = useState(false);
  const [selected, select] = useState<string>();
  const amount = (value: number | null) => value == null ? "—" : documentAmount(value, i18n.language);
  const totals = studioRevenue(items);
  const remaining = items.slice(2);
  return <section className={s.sales}>
    <h2>{t("studioFlow.ledger.sales")}</h2>
    {(all ? items : items.slice(0, 2)).map((item, index) => <article key={item.eventId}>
      <button type="button" aria-expanded={selected === item.eventId} data-testid={"studio-sale-" + item.eventId}
        onClick={() => select(selected === item.eventId ? undefined : item.eventId)}>
        {index < 2 && <Poster id={item.eventId} />}
        <span>{item.eventTitle}
          <small>{new Date(item.startTime).toLocaleDateString(i18n.language, { timeZone: DISCOVERY_TIME_ZONE })} ·{" "}
            {t("studioFlow.editor.count", { count: item.ticketsSold })}</small>
        </span>
        <strong>{amount(studioRevenue([item]).beforeProcessorBani)}</strong>
        <ChevronRight size={17} aria-hidden />
      </button>
      {selected === item.eventId && <Money rows={[item]} compact />}
    </article>)}
    {!!remaining.length && !all && <button type="button" className={s.more} onClick={() => expand(true)}>
      <CalendarDays size={18} aria-hidden />
      <span>{t("studioFlow.ledger.other", { count: remaining.length })}</span>
      <strong>{amount(studioRevenue(remaining).beforeProcessorBani)}</strong>
    </button>}
    <section className={s.metrics}>
      <p>{t("studioFlow.ledger.tickets")}<strong>{items.reduce((sum, item) => sum + item.ticketsSold, 0)}</strong></p>
      <p>{t("studioFlow.ledger.collected")}<strong>{amount(totals.grossCollectedBani).replace(" RON", "")}</strong></p>
      <p>{t("studioFlow.ledger.fees")}<strong>{amount(totals.platformFeeBani).replace(" RON", "")}</strong></p>
    </section>
  </section>;
}

export function StudioFinance(props: Props) {
  const { t, i18n } = useTranslation();
  const [page, navigate] = useState<Page>("title");
  const [criteria, change] = useState<Partial<Record<Page, { query: string; values: StudioFilterValues }>>>({});
  const { query, values } = criteria[page] ?? { query: "", values: {} };
  const currentRefund = page === "refunds";
  const groups = financeFilters(i18n.language, currentRefund ? props.refunds : props.sales, currentRefund, values);
  const sales = (draft: StudioFilterValues) => filterFinance(props.sales, query, draft);
  const refunds = (draft: StudioFilterValues) => filterFinance(props.refunds, query, draft);
  const tickets = sales(values).reduce((sum, item) => sum + item.ticketsSold, 0);
  const total = (draft: StudioFilterValues) => currentRefund ? refunds(draft).length : sales(draft).length;
  const error = currentRefund ? props.refundsError : props.salesError;
  const loading = currentRefund ? props.refundsLoading : props.salesLoading;
  const feedback = loading ? <RequestProgress /> : error ?
    <RequestError message={error} onRetry={currentRefund ? props.refreshRefunds : props.refreshSales} /> : null;
  const term = !!query.trim() || !!Object.keys(values).length;
  const period = studioFilterSelection(groups, values).find(item => item.key === "period")?.label ?? t("studioFlow.ledger.anytime");
  const go = (next: Page) => { navigate(next); window.scrollTo({ top: 0, behavior: "instant" }); };
  const action = (id: string, Icon: LucideIcon, label: string, value: string, onClick: () => void) =>
    <button type="button" data-testid={"studio-finance-" + id} onClick={onClick}>
      <Icon aria-hidden size={20} /><span>{label}</span><small>{value}</small><ChevronRight size={16} aria-hidden />
    </button>;
  const refundRow = (item: RefundAttentionItem, expanded: boolean, toggle: () => void) => {
    const processing = reviewState(item) === "processing";
    const Icon = processing ? Clock3 : RotateCcw;
    return <button type="button" className={s.refundRow} data-testid={"studio-refund-" + item.orderId} aria-expanded={expanded} onClick={toggle}>
      <Icon aria-hidden size={20} />
      <span>{t("studioFlow.docs.order")} {item.orderId.slice(0, 8).toUpperCase()}
        <small>{item.eventTitle} · {documentAmount(item.customerTotalBani, i18n.language)}</small>
      </span>
      <strong>{t(processing ? "studioFlow.ledger.processing" : "studioFlow.ledger.checkStatus")}</strong>
      <ChevronRight size={16} aria-hidden />
    </button>;
  };
  return <main className={s.page} data-testid="studio-finance">
    <header>
      <div>
        <h1 data-overview={page === "title"}>{t("studioFlow.ledger." + page)}</h1>
        {page !== "stripe" && !error && !loading && <p>{currentRefund ?
          t("studioFlow.ledger.attention", { count: total(values) }) : period + " · " + t("studioFlow.editor.count", { count: tickets })}</p>}
      </div>
      {page === "title" && <StudioDocuments trigger={show => <button type="button" onClick={show} aria-haspopup="dialog"
        data-testid="finance-documents-all" aria-label={t("studioFlow.docs.title")}><Search aria-hidden size={20} /></button>} />}
    </header>
    <div hidden={page !== "stripe"}>{props.stripe}</div>
    {page !== "stripe" && (page === "title" ? <>
        {feedback ?? <Money rows={props.sales} />}
        <h2>{t("studioFlow.ledger.activity")}</h2>
        <div className={s.activity}>
          {action("revenue", LineChart, t("studioFlow.ledger.revenue"), feedback ? "—" : t("studioFlow.filter.events", { count: props.sales.length }), () => go("revenue"))}
          {action("refunds", RotateCcw, t("studioFlow.ledger.refunds"), props.refundsLoading || props.refundsError ? "—" :
            t("studioFlow.ledger.check", { count: props.refunds.length }), () => go("refunds"))}
          <StudioDocuments collection="commission" trigger={show => action("commission", ReceiptText, t("studioFlow.docs.commission"),
            t("studioFlow.ledger.monthly"), show)} />
          {action("stripe", Wallet, t("studioFlow.ledger.stripe"), props.stripeAccess === "ready" ? t("studioFlow.ledger.connected") : "", () => go("stripe"))}
        </div>
        {props.stripeError && <p role="alert">{props.stripeError}</p>}
        <button type="button" className={s.primary} disabled={props.stripeBusy}
          onClick={() => props.stripeAccess !== "setup" ? props.openStripe() : go("stripe")}>
          <ExternalLink size={19} aria-hidden />{t(props.stripeAccess !== "setup" ? "studioFlow.ledger.external" : "studioFlow.ledger.settings")}
        </button>
      </> : feedback ?? <>
        <FinanceFilters query={query} values={values} groups={groups} count={total}
          placeholder={t(currentRefund ? "studioFlow.ledger.search" : "studioFlow.filter.search")}
          onSearch={next => change(old => ({ ...old, [page]: { values, query: next } }))}
          onApply={next => change(old => ({ ...old, [page]: { query, values: next } }))} />
        {currentRefund && validOrderId(query.trim()) ? <OrderRefund key={query.trim()} id={query.trim().toLowerCase()}/> : !total(values) && term ? <p role="status">{t("studioFlow.ledger.noMatches")}</p> :
          currentRefund ? <div className={s.refunds}>
            <h2>{t("studioFlow.ledger.issues")}</h2>
            {props.refundList(refunds(values), refundRow)}
            <p>{t("studioFlow.ledger.hint")}</p>
          </div> : total(values) ? <Sales key={JSON.stringify([query, values])} items={sales(values)} /> :
            <p role="status">{t("finance.noSales")}</p>}
      </>)}
    {page !== "title" && <button type="button" className={s.back} data-testid="studio-back-finance" onClick={() => go("title")}>
      <ChevronLeft size={17} aria-hidden />{t("studioFlow.docs.finance")}
    </button>}
  </main>;
}

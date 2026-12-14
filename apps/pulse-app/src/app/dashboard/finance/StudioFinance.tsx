"use client";

import type { StripeAccess } from "@packages/app-core/dashboard/financialStudio";
import { OrderRefund } from "./OrderRefund";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { StudioOption, StudioOptions } from "@/features/studio/StudioOptions";
import { studioAccountLink } from "@/features/studio/studioAccountLink";
import { useTranslation } from "react-i18next";
import {
  Files, Megaphone, ShoppingBag, Ticket, CalendarDays, ChevronLeft, ChevronRight, Clock3, ExternalLink, LineChart, ReceiptText, RotateCcw, Search, Wallet,
} from "lucide-react";
import { ApiClient } from "@packages/api-client/client";
import { ledgerSection, ledgerSections, studioRevenue, validOrderId, desktopLedger } from "@packages/app-core/studio/finance";
import { invoiceCollections, documentAmount, filterFinance, financeFilters, reviewState } from "@packages/app-core/studio/documents";
import { studioFilterSelection, type StudioFilterValues } from "@packages/app-core/studio/filters";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import type { OrganizerFinanceEvent as Sale, RefundAttentionItem } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useClientQuery } from "@/lib/useClientQuery";
import { FinanceFilters } from "./FinanceFilters";
import { useStudioDesktop } from "@/features/studio/useStudioDesktop";
import { useStudio } from "@/features/studio/StudioWorkspace";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import d from "@/features/studio/desktopLedger.module.css";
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
type Page = "title" | "refunds" | "revenue" | "stripe" | "invoices";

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
    {line(t("studioFlow.ledger.ticketValue"), totals.ticketValueBani, false)}
    {line(t("studioFlow.ledger.feeReturned"), totals.returnedFeeBani, false)}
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
  const params = useSearchParams();
  const [section, navigate] = useState<Exclude<Page, "stripe">>(params.get("view") === "refunds" ? "refunds" : "title");
  const desktop = useStudioDesktop();
  const page: Page = params.has("stripe") || params.get("view") === "stripe" ? "stripe" :
    desktop ? ledgerSection(params.get("view")) : section;
  const [criteria, change] = useState<Partial<Record<Page, { query: string; values: StudioFilterValues }>>>({});
  const { query, values } = criteria[page] ?? { query: "", values: {} };
  const currentRefund = page === "refunds";
  const groups = financeFilters(i18n.language, currentRefund ? props.refunds : props.sales, currentRefund, values);
  const sales = (draft: StudioFilterValues) => filterFinance(props.sales, query, draft);
  const refunds = (draft: StudioFilterValues) => filterFinance(props.refunds, query, draft);
  const activeRefunds = currentRefund ? refunds(values) : [];
  const refundId = currentRefund && !Object.keys(values).length && !activeRefunds.length && validOrderId(query.trim())
    ? query.trim().toLowerCase() : undefined;
  const tickets = sales(values).reduce((sum, item) => sum + item.ticketsSold, 0);
  const total = (draft: StudioFilterValues) => currentRefund ? refunds(draft).length : sales(draft).length;
  const error = currentRefund ? props.refundsError : props.salesError;
  const loading = currentRefund ? props.refundsLoading : props.salesLoading;
  const feedback = loading ? <RequestProgress /> : error ?
    <RequestError message={error} onRetry={currentRefund ? props.refreshRefunds : props.refreshSales} /> : null;
  const term = !!query.trim() || !!Object.keys(values).length;
  const period = studioFilterSelection(groups, values).find(item => item.key === "period")?.label ?? t("studioFlow.ledger.anytime");
  const go = (next: Page) => {
    if (next === "stripe") {
      const url = new URL(location.href);
      url.searchParams.set("view", "stripe");
      window.history.pushState({ studioFromFinance: true }, "", url);
    } else {
      navigate(next);
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const invoiceIcons = { buyer: Files, commission: ReceiptText, promotion: Megaphone };
  const accountRows = <>
    <StudioOption icon={Ticket} label={t("studioFlow.hub.invoicing")} data-testid="studio-finance-invoicing"
      target={studioAccountLink("invoicing") + "?from=finance"} />
    <StudioOption icon={ShoppingBag} label={t("studioFlow.hub.purchases")} data-testid="studio-finance-purchases"
      target={studioAccountLink("purchases") + "?from=finance"} />
  </>;
  const refundRow = (item: RefundAttentionItem, expanded: boolean, toggle: () => void) => {
    const processing = reviewState(item) === "processing";
    const Icon = processing ? Clock3 : RotateCcw;
    return <button type="button" className={s.refundRow} data-testid={"studio-refund-" + item.orderId} aria-expanded={expanded} onClick={toggle}>
      <Icon aria-hidden size={20} />
      <span>{t("studioFlow.docs.order")} {item.orderId.slice(0, 8).toUpperCase()}
        <small>{item.eventTitle} · {documentAmount(item.customerTotalBani, i18n.language)}</small>
      </span>
      <strong>{t(item.operationStatus === "requested" ? "refundAttention.rescheduled" : processing ? "studioFlow.ledger.processing" : "studioFlow.ledger.checkStatus")}</strong>
      <ChevronRight size={16} aria-hidden />
    </button>;
  };
  if (desktop) {
    const labels = desktopLedger(i18n.language);
    const switchPage = (next: Page) => {
      if (page === next) return;
      const url = new URL(location.href);
      url.searchParams.delete("stripe");
      url.searchParams.set("view", next);
      window.history.replaceState(null, "", url);
      window.scrollTo({ top: 0, behavior: "instant" });
    };
    return <main className={d.finance} data-testid="studio-finance">
      <header className={d.head}>
        <h1>{t("studioFlow.ledger.title")}</h1>
        {page === "revenue" && !feedback && <span>{values.eventId || values.period || query ? period : labels.events}　·　{t("studioFlow.editor.count", { count: tickets })}</span>}
      </header>
      <nav className={d.tabs} aria-label={t("studioFlow.ledger.title")}>
        {ledgerSections.map(key => <button type="button" key={key} data-testid={"studio-finance-" + key}
          onClick={() => switchPage(key)} aria-current={page === key ? "page" : undefined}>
          {t("studioFlow." + (key === "invoices" ? "docs.invoices" : key === "refunds" ? "ledger.payments" : "ledger." + key))}
        </button>)}
      </nav>
      {page === "invoices" ? <StudioDocuments inline /> : page === "stripe" ? props.stripe : <>
        {currentRefund && <StudioOptions>{accountRows}</StudioOptions>}
        {feedback ?? <RevenueTable items={sales(values)} period={values.period ? period : labels.events}
          payments={currentRefund ? <div className={s.refunds}>
            {refundId ? <OrderRefund key={refundId} id={refundId} /> :
              term && !activeRefunds.length ? <p role="status">{t("studioFlow.ledger.noMatches")}</p> : props.refundList(activeRefunds, refundRow)}
            <p>{t("studioFlow.ledger.hint")}</p></div> : undefined}
          filters={<FinanceFilters query={query} values={values} groups={groups} count={total}
            placeholder={t(currentRefund ? "studioFlow.ledger.search" : "studioFlow.filter.search")}
            onSearch={next => change(old => ({ ...old, [page]: { values, query: next } }))}
            onApply={next => change(old => ({ ...old, [page]: { query, values: next } }))} />}
          filtered={term} />}
      </>}
    </main>;
  }
  return <main className={s.page} data-testid="studio-finance">
    <header className={page === "stripe" ? s.stripeHeader : undefined}>
      {page === "stripe" && <Link href={studioAccountLink("finance")} replace data-testid="studio-back-finance"
        onClick={event => {
          if (window.history.state?.studioFromFinance && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
            event.preventDefault();
            window.history.back();
          }
        }}
        aria-label={t("studioFlow.docs.finance")}><ChevronLeft aria-hidden size={21} /></Link>}
      <div>
        <h1>{t("studioFlow.ledger." + page)}</h1>
        {page !== "stripe" && !error && !loading && <p>{currentRefund ?
          t("studioFlow.ledger.attention", { count: total(values) }) : period + " · " + t("studioFlow.editor.count", { count: tickets })}</p>}
      </div>
    </header>
    <div hidden={page !== "stripe"}>{props.stripe}</div>
    {page !== "stripe" && (page === "title" ? <>
        {feedback ?? <Money rows={props.sales} />}
        <StudioOptions className={s.accounts}>
          <StudioOption icon={LineChart} label={t("studioFlow.ledger.revenue")} data-testid="studio-finance-revenue"
            value={feedback ? "—" : t("studioFlow.filter.events", { count: props.sales.length })} target={() => go("revenue")} />
          <StudioOption icon={Wallet} tint="#79ebc8" label={t("studioFlow.ledger.stripe")} data-testid="studio-finance-stripe"
            value={props.stripeAccess === "ready" ? t("studioFlow.ledger.connected") : undefined} target={() => go("stripe")} />
        </StudioOptions>
        <div className={s.groups}>
          <section>
            <h2>{t("studioFlow.docs.invoices")}
              <StudioDocuments trigger={show => <button type="button" onClick={show} aria-haspopup="dialog"
                data-testid="finance-documents-all" aria-label={t("studioFlow.docs.title")}><Search aria-hidden size={19} /></button>} />
            </h2>
            <StudioOptions>
              {invoiceCollections.map(kind => <StudioDocuments key={kind} collection={kind} trigger={show =>
                <StudioOption icon={invoiceIcons[kind]} label={t("studioFlow.docs." + kind)} data-testid={"studio-finance-" + kind}
                  aria-haspopup="dialog" target={show} />} />)}
            </StudioOptions>
          </section>
          <section>
            <h2>{t("studioFlow.ledger.payments")}</h2>
            <StudioOptions>
              <StudioOption icon={RotateCcw} label={t("studioFlow.ledger.refunds")} data-testid="studio-finance-refunds"
                value={props.refundsLoading || props.refundsError ? "—" : props.refunds.length ? t("studioFlow.ledger.check", { count: props.refunds.length }) : undefined}
                target={() => go("refunds")} />
              {accountRows}
            </StudioOptions>
          </section>
        </div>
        {props.stripeError && <p role="alert">{props.stripeError}</p>}
        {props.stripeAccess !== "setup" && <button type="button" className={s.primary} disabled={props.stripeBusy} onClick={props.openStripe}>
          <ExternalLink size={19} aria-hidden />{t("studioFlow.ledger.external")}
        </button>}
      </> : feedback ?? <>
        <FinanceFilters query={query} values={values} groups={groups} count={total}
          placeholder={t(currentRefund ? "studioFlow.ledger.search" : "studioFlow.filter.search")}
          onSearch={next => change(old => ({ ...old, [page]: { values, query: next } }))}
          onApply={next => change(old => ({ ...old, [page]: { query, values: next } }))} />
        {refundId ? <OrderRefund key={refundId} id={refundId} /> : !total(values) && term ? <p role="status">{t("studioFlow.ledger.noMatches")}</p> :
          currentRefund ? <div className={s.refunds}>
            <h2>{t("studioFlow.ledger.issues")}</h2>
            {props.refundList(activeRefunds, refundRow)}
            <p>{t("studioFlow.ledger.hint")}</p>
          </div> : total(values) ? <Sales key={JSON.stringify([query, values])} items={sales(values)} /> :
            <p role="status">{t("finance.noSales")}</p>}
      </>)}
    {page !== "title" && page !== "stripe" && <button type="button" className={s.back} data-testid="studio-back-finance" onClick={() => go("title")}>
      <ChevronLeft size={17} aria-hidden />{t("studioFlow.docs.finance")}
    </button>}
  </main>;
}

function RevenueTable({ items, period, filters, payments, filtered }: {
  items: Sale[]; period: string; filters: React.ReactNode; payments?: React.ReactNode; filtered: boolean;
}) {
  const { t, i18n } = useTranslation();
  const labels = desktopLedger(i18n.language);
  const { events } = useStudio();
  const art = new Map(events.map(item => [item.id, item.bannerUrl]));
  const [detail, select] = useState<string>();
  const row = items.find(event => event.eventId === detail);
  const totals = studioRevenue(items);
  const amount = (value: number | null) => value == null ? "—" : documentAmount(value, i18n.language);
  const number = (value: number | null) => amount(value).replace(" RON", "");
  const metric = (name: string, value: number | null, note: string) => <div>
    <p>{name}</p><strong>{number(value)}{value !== null && <small> RON</small>}</strong><small>{note}</small>
  </div>;
  const close = () => select(undefined);
  return <>
    {!payments && <section className={d.totals} data-testid="studio-balance">
      {metric(labels.grossRevenue, totals.grossCollectedBani, labels.before)}
      {metric(labels.fee, totals.platformFeeBani, period)}
      {metric(labels.balance, totals.beforeProcessorBani, t("studioFlow.ledger.returned") + "　" + amount(totals.refundedBani))}
    </section>}
    <div className={d.toolbar}>
      <h2>{t(payments ? "studioFlow.ledger.refunds" : "studioFlow.events")}</h2>
      <div className={d.filters}>{filters}</div>
    </div>
    {payments ?? (!items.length ? <p role="status">{t(filtered ? "studioFlow.ledger.noMatches" : "finance.noSales")}</p> :
      <div className={d.table} data-type="sales">
        <div className={d.columns}>
          {[labels.event, labels.sold, labels.gross, labels.fee, labels.balance].map(key => <span key={key}>{key}</span>)}
        </div>
        {items.map(item => {
          const image = art.get(item.eventId);
          const money = studioRevenue([item]);
          return <button key={item.eventId} className={d.row} type="button" aria-haspopup="dialog"
            onClick={() => select(item.eventId)} data-testid={"studio-sale-" + item.eventId}>
            <span className={d.event}>
              {image ? <img src={image} alt="" loading="lazy" /> : <CalendarDays size={20} aria-hidden />}
              <strong>{item.eventTitle}<small>{new Date(item.startTime).toLocaleDateString(i18n.language.startsWith("ro") ? "ro-RO" : "en-GB", {
                timeZone: DISCOVERY_TIME_ZONE, day:"numeric", month:"short" })}</small></strong>
            </span>
            <span>{item.ticketsSold}</span><strong>{number(money.grossCollectedBani)}</strong>
            <span>{number(money.platformFeeBani)}</span><strong>{amount(money.beforeProcessorBani)}</strong><ChevronRight size={14} aria-hidden />
          </button>;
        })}
      </div>)}
    {row && !payments && <ModalFrame open onClose={close} label={row.eventTitle} placement="side" testId="studio-sales-detail">
      <ModalHeader title={row.eventTitle} onClose={close} description={t("studioFlow.editor.count", { count: row.ticketsSold })} />
      <div className={d.balance}><Money compact rows={[row]} /></div>
    </ModalFrame>}
  </>;
}

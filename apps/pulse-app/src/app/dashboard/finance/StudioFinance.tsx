"use client";

import { StudioPayments } from "./StudioPayments";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { PhoneAccountGroup as AccountGroup, PhoneAccountRow as AccountRow } from "@/features/studio/AccountSections";
import { studioAccountLink, studioInvoicesLink } from "@/features/studio/studioAccountLink";
import { useTranslation } from "react-i18next";
import {
  FileText, ShoppingBag, CalendarDays, ChevronLeft, ChevronRight, LineChart, ReceiptText, RotateCcw, Wallet,
} from "lucide-react";
import { ApiClient } from "@packages/api-client/client";
import b from "@/features/studio/brief.module.css";
import { financeOverviewCopy, ledgerSection, ledgerSections, studioRevenue, desktopLedger } from "@packages/app-core/studio/finance";
import { invoiceCollection, invoiceCollections, documentAmount, filterFinance, financeFilters, type Collection } from "@packages/app-core/studio/documents";
import { studioFilterSelection, type StudioFilterValues } from "@packages/app-core/studio/filters";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import type { OrganizerFinanceEvent as Sale } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useClientQuery } from "@/lib/useClientQuery";
import { FinanceFilters } from "./FinanceFilters";
import { useStudioDesktop } from "@/features/studio/useStudioDesktop";
import { useStudio } from "@/features/studio/StudioWorkspace";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import d from "@/features/studio/desktopLedger.module.css";
import { collectionIcon, StudioDocuments } from "./StudioDocuments";
import s from "./studioFinance.module.css";

type Props = {
  sales: Sale[];
  salesLoading: boolean;
  salesError: string;
  refreshSales(): void;
  stripe: React.ReactNode;
  checking?: string;
  check(id: string): Promise<boolean | undefined>;
};
type Page = "title" | "refunds" | "revenue" | "stripe" | "invoices";

function Money({ rows }: { rows: Sale[] }) {
  const { t, i18n } = useTranslation();
  const totals = studioRevenue(rows);
  const historic = rows.reduce((sum, item) => sum + (item.invoiceServiceFeeBani ?? 0), 0);
  const amount = (value: number | null) => value === null ? "—" : documentAmount(value, i18n.language);
  const line = (label: string, value: number | null, subtract = true) => <div>
    <span>{label}</span>
    <strong>{subtract && value ? "−" : ""}{amount(value)}</strong>
  </div>;
  return <section className={s.money} data-testid="studio-balance">
    <span>{t("studioFlow.ledger.net")}</span>
    <h2>{amount(totals.beforeProcessorBani).replace(" RON", "")} {totals.beforeProcessorBani !== null && <small>RON</small>}</h2>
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
      {selected === item.eventId && <Money rows={[item]} />}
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

function FinanceHome({ rows, feedback }: { rows: Sale[]; feedback: React.ReactNode }) {
  const { t, i18n } = useTranslation();
  const labels = financeOverviewCopy(i18n.language);
  const words = desktopLedger(i18n.language);
  const totals = studioRevenue(rows);
  const amount = (value: number | null) => value === null ? "—" : documentAmount(value, i18n.language);
  const link = (view: Page) => studioAccountLink("finance") + "?view=" + view;
  return <main className={b.page + " " + b.stack + " " + s.overview} data-testid="studio-finance">
    <header><h1>{t("studioFlow.ledger.title")}</h1><small>{words.events}</small></header>
    <AccountGroup>
      {feedback ? <div className={s.balance}>{feedback}</div> : <div className={s.balance} data-testid="studio-balance">
        <small>{words.balance}</small>
        <strong>{amount(totals.beforeProcessorBani)}</strong>
        <div><small>{words.grossRevenue}</small><span>{amount(totals.grossCollectedBani)}</span></div>
        <div><small>{t("studioFlow.ledger.returned")}</small><span>{amount(totals.refundedBani)}</span></div>
      </div>}
      <AccountRow testId="studio-finance-revenue" icon={LineChart} title={t("studioFlow.ledger.revenue")} href={link("revenue")} />
      <AccountRow testId="studio-finance-refunds" icon={RotateCcw} title={labels.payments} href={link("refunds")} />
    </AccountGroup>
    <AccountGroup title={t("studioFlow.docs.documents")}>
      <AccountRow testId="finance-documents-all" icon={FileText} title={labels.all} href={studioInvoicesLink()} />
      {invoiceCollections.map(kind => <AccountRow key={kind} testId={"studio-finance-" + kind}
        icon={collectionIcon(kind)} title={t("studioFlow.docs." + kind)} href={studioInvoicesLink(kind)} />)}
    </AccountGroup>
    <AccountGroup title={labels.documents}>
      <StudioDocuments preview />
    </AccountGroup>
    <AccountGroup title={labels.accounts}>
      <AccountRow testId="studio-finance-stripe" icon={Wallet} title={t("studioFlow.ledger.stripe")} href={link("stripe")} />
      <AccountRow testId="studio-finance-invoicing" icon={ReceiptText} title={t("studioFlow.hub.invoicing")} href={studioAccountLink("invoicing") + "?from=finance"} />
      <AccountRow testId="studio-finance-purchases" icon={ShoppingBag} title={t("studioFlow.hub.purchases")} href={studioAccountLink("purchases") + "?from=finance"} />
    </AccountGroup>
  </main>;
}

export function StudioFinance(props: Props) {
  const { t, i18n } = useTranslation();
  const params = useSearchParams();
  const desktop = useStudioDesktop();
  const view = params.get("view");
  const requested = params.get("eventId");
  const { events, user } = useStudio();
  const scope = requested ? events.find(item => item.id === requested && item.organizerId === user.properties.id) : undefined;
  const page: Page = params.has("stripe") || view === "stripe" ? "stripe" :
    desktop || requested || view ? ledgerSection(view) : "title";
  const collection = invoiceCollection(params.get("collection"));
  const [criteria, change] = useState<Partial<Record<Page, { query: string; values: StudioFilterValues }>>>({});
  const { query, values } = criteria[page] ?? { query: "", values: {} };
  const currentRefund = page === "refunds";
  const scopedSales = requested ? props.sales.filter(item => item.eventId === scope?.id) : props.sales;
  const groups = financeFilters(i18n.language, scopedSales, false, values, !!requested);
  const sales = (draft: StudioFilterValues) => filterFinance(scopedSales, query, draft, scope?.id);
  const payments = currentRefund && (!requested || scope) && <StudioPayments key={scope?.id} eventId={scope?.id} sales={scopedSales} refreshSales={props.refreshSales} checking={props.checking} check={props.check} />;
  const tickets = sales(values).reduce((sum, item) => sum + item.ticketsSold, 0);
  const total = (draft: StudioFilterValues) => sales(draft).length;
  const error = props.salesError;
  const loading = props.salesLoading;
  const feedback = requested && !scope ? <p role="status">{financeOverviewCopy(i18n.language).missingEvent}</p> :
    loading ? <RequestProgress /> : error ?
    <RequestError message={error} onRetry={props.refreshSales} /> : null;
  const term = !!query.trim() || !!Object.keys(values).length;
  const period = studioFilterSelection(groups, values).find(item => item.key === "period")?.label ?? t("studioFlow.ledger.anytime");
  if (page === "title") return <FinanceHome rows={props.sales} feedback={feedback} />;
  if (desktop) {
    const labels = desktopLedger(i18n.language);
    const switchPage = (next: Page, kind?: Collection) => {
      const url = new URL(location.href);
      url.searchParams.delete("stripe");
      url.searchParams.set("view", next);
      if (next === "invoices" && kind) url.searchParams.set("collection", kind);
      else url.searchParams.delete("collection");
      window.history.replaceState(null, "", url);
      window.scrollTo({ top: 0, behavior: "instant" });
    };
    return <main className={d.finance + " " + s.ledger} data-testid="studio-finance">
      <header className={d.head + " " + s.desktopHead}>
        <div>
          <h1>{t("studioFlow.ledger.title")}</h1>
          {scope && (page === "revenue" || currentRefund) ? <span>{scope.title}</span> :
            page === "revenue" && !requested && !feedback && <span>{values.eventId || values.period || query ? period : labels.events} · {t("studioFlow.editor.count", { count: tickets })}</span>}
        </div>
        <div className={b.row}>
          <Link className={b.pill} data-testid="studio-finance-purchases" href={studioAccountLink("purchases") + "?from=finance"}>
            <ShoppingBag />{t("studioFlow.hub.purchases")}
          </Link>
          <Link className={b.pill} data-testid="studio-finance-invoicing" href={studioAccountLink("invoicing") + "?from=finance"}>
            <ReceiptText />{t("studioFlow.hub.invoicing")}
          </Link>
        </div>
      </header>
      <nav className={d.tabs} aria-label={t("studioFlow.ledger.title")}>
        {ledgerSections.map(key => <button type="button" key={key} data-testid={"studio-finance-" + key}
          onClick={() => { if (page !== key) switchPage(key); }} aria-current={page === key ? "page" : undefined}>
          {t("studioFlow." + (key === "invoices" ? "docs.invoices" : key === "refunds" ? "ledger.payments" : "ledger." + key))}
        </button>)}
      </nav>
      {page === "invoices" ? <StudioDocuments collection={collection} switchKind={kind => switchPage("invoices", kind)} /> :
        page === "stripe" ? props.stripe : payments || feedback ||
        <RevenueTable items={sales(values)} period={scope?.title || (values.period ? period : labels.events)}
          filters={<FinanceFilters query={query} values={values} groups={groups} count={total}
            placeholder={t("studioFlow.filter.search")}
            onSearch={next => change(old => ({ ...old, [page]: { values, query: next } }))}
            onApply={next => change(old => ({ ...old, [page]: { query, values: next } }))} />}
          filtered={term} />}
    </main>;
  }
  if (page === "invoices") return <main className={s.page} data-testid="studio-finance">
    <StudioDocuments collection={collection} />
  </main>;
  return <main className={s.page} data-testid="studio-finance">
    <header className={page === "stripe" ? s.stripeHeader : undefined}>
      {page === "stripe" && <Link href={studioAccountLink("finance")} replace data-testid="studio-back-finance"
        aria-label={t("studioFlow.docs.finance")}><ChevronLeft aria-hidden size={21} /></Link>}
      <div>
        <h1>{t("studioFlow.ledger." + (currentRefund ? "payments" : page))}</h1>
        {page !== "stripe" && !feedback && (scope || !currentRefund) && <p>{currentRefund ? scope?.title : (scope?.title || period) + " · " + t("studioFlow.editor.count", { count: tickets })}</p>}
      </div>
    </header>
    {page === "stripe" ? props.stripe : payments || feedback || <>
        <FinanceFilters query={query} values={values} groups={groups} count={total}
          placeholder={t("studioFlow.filter.search")}
          onSearch={next => change(old => ({ ...old, [page]: { values, query: next } }))}
          onApply={next => change(old => ({ ...old, [page]: { query, values: next } }))} />
        {!total(values) && term ? <p role="status">{t("studioFlow.ledger.noMatches")}</p> : total(values) ? <Sales key={JSON.stringify([query, values])} items={sales(values)} /> :
            <p role="status">{t("finance.noSales")}</p>}
      </>}
  </main>;
}

function RevenueTable({ items, period, filters, filtered }: {
  items: Sale[]; period: string; filters: React.ReactNode; filtered: boolean;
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
    <section className={d.totals} data-testid="studio-balance">
      {metric(labels.grossRevenue, totals.grossCollectedBani, labels.before)}
      {metric(labels.fee, totals.platformFeeBani, period)}
      {metric(labels.balance, totals.beforeProcessorBani, t("studioFlow.ledger.returned") + "　" + amount(totals.refundedBani))}
    </section>
    <div className={d.toolbar}>
      <h2>{t("studioFlow.events")}</h2>
      <div className={d.filters}>{filters}</div>
    </div>
    {!items.length ? <p role="status">{t(filtered ? "studioFlow.ledger.noMatches" : "finance.noSales")}</p> :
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
      </div>}
    {row && <ModalFrame open onClose={close} label={row.eventTitle} placement="side" testId="studio-sales-detail">
      <ModalHeader title={row.eventTitle} onClose={close} description={t("studioFlow.editor.count", { count: row.ticketsSold })} />
      <div className={d.balance}><Money rows={[row]} /></div>
    </ModalFrame>}
  </>;
}

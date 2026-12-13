"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BookOpenText,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
} from "lucide-react";
import {
  type OrganizerFinanceEvent,
  type PlatformCommissionInvoice,
  type RefundAttentionItem,
} from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { formatEventDate } from "@/features/events/dateFormat";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { StripeAccountPanel } from "@/app/dashboard/components/StripeAccountPanel";
import { RefundAttentionList } from "@/app/dashboard/components/RefundAttentionList";
import { studioCopy, type StripeAccess } from "@packages/app-core/dashboard/financialStudio";
import { StudioDocuments } from "./StudioDocuments";
import { StudioFinance } from "./StudioFinance";
import { FinanceFilters } from "./FinanceFilters";
import { filterFinance, financeFilters } from "@packages/app-core/studio/documents";
import { studioRevenue } from "@packages/app-core/studio/finance";
import type { StudioFilterValues } from "@packages/app-core/studio/filters";
import {
  financialPanel,
  financialRoot,
  financialTitle,
  StudioMetrics,
} from "../components/FinancialUi";
const formatRon = (amount: number) =>
  new Intl.NumberFormat("ro-RO", {
    style: "currency",
    currency: "RON",
    maximumFractionDigits: 2,
  }).format(amount);

const SALES_PAGE_SIZE = 10;

export default function FinancePage() {
  const { user } = useDataProvider();
  return <Suspense fallback={null}><FinanceAccount key={JSON.stringify([user?.properties.id, user?.properties.role])} /></Suspense>;
}

function FinanceAccount() {
  const studio = useSearchParams().get("from") === "studio-account";
  const { user } = useDataProvider();
  const { t, i18n } = useTranslation();
  const labels = studioCopy(i18n.language);
  const [invoiceRequest, setInvoiceRequest] = useState(0);
  const [items, setItems] = useState<OrganizerFinanceEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [invoices, setInvoices] = useState<PlatformCommissionInvoice[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(true);
  const [invoicesError, setInvoicesError] = useState("");
  const [salesPage, setSalesPage] = useState(1);
  const [stripeAccess, setStripeAccess] = useState<StripeAccess>("setup");
  const [stripeDashboardLoading, setStripeDashboardLoading] = useState(false);
  const [stripeDashboardError, setStripeDashboardError] = useState("");
  const [refunds, setRefunds] = useState<RefundAttentionItem[]>([]);
  const [refundsLoading, setRefundsLoading] = useState(true);
  const [refundsError, setRefundsError] = useState("");
  const [reconcilingOrderId, setReconcilingOrderId] = useState<string>();
  const [salesSearch, searchSales] = useState("");
  const [refundSearch, searchRefunds] = useState("");
  const [salesFilters, filterSales] = useState<StudioFilterValues>({});
  const [refundFilters, filterRefunds] = useState<StudioFilterValues>({});

  const loadFinance = useCallback(
    async (showLoading = true) => {
      if (!user) return;
      if (showLoading) setLoading(true);
      setError("");
      try {
        setItems(await user.getOrganizerFinance());
      } catch {
        setError(t("finance.loadFailed"));
      } finally {
        if (showLoading) setLoading(false);
      }
    },
    [t, user],
  );

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  const loadRefunds = useCallback(
    async (showLoading = true) => {
      if (!user) return;
      if (showLoading) setRefundsLoading(true);
      setRefundsError("");
      try {
        setRefunds(await user.listOrganizerRefundsRequiringAttention());
      } catch {
        setRefundsError(t("refundAttention.loadFailed"));
      } finally {
        if (showLoading) setRefundsLoading(false);
      }
    },
    [t, user],
  );

  useEffect(() => {
    void loadRefunds();
  }, [loadRefunds]);

  useEffect(() => {
    if (!user || studio) return;

    let active = true;
    setInvoicesLoading(true);
    setInvoicesError("");
    void user
      .getPlatformCommissionInvoices()
      .then((data) => {
        if (active) setInvoices(data);
      })
      .catch(() => {
        if (active) setInvoicesError(t("finance.invoiceLoadFailed"));
      })
      .finally(() => {
        if (active) setInvoicesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [t, user, invoiceRequest, studio]);

  useEffect(() => {
    const onReturn = () => setStripeDashboardLoading(false);
    window.addEventListener("pageshow", onReturn);
    return () => window.removeEventListener("pageshow", onReturn);
  }, []);

  const openStripeDashboard = async () => {
    if (!user) return;

    setStripeDashboardLoading(true);
    setStripeDashboardError("");
    try {
      const { url } = await user.createStripeDashboardLoginLink();
      window.location.assign(url);
    } catch {
      setStripeDashboardError(t("dashboard.stripeDashboardFailed"));
      setStripeDashboardLoading(false);
    }
  };

  const reconcileRefund = async (orderId: string) => {
    if (!user || reconcilingOrderId) return;
    setReconcilingOrderId(orderId);
    try {
      const result = await user.reconcileOrganizerRefund(orderId);
      toast[result.requiresAttention ? "info" : "success"](
        t(
          result.requiresAttention
            ? "refundAttention.stillPartial"
            : "refundAttention.fullyRefunded",
        ),
      );
      await Promise.all([loadRefunds(false), loadFinance(false)]);
    } catch {
      toast.error(t("refundAttention.checkFailed"));
    } finally {
      setReconcilingOrderId(undefined);
    }
  };

  const matching = useMemo(() => filterFinance(items, salesSearch, salesFilters), [items, salesSearch, salesFilters]);
  const matchingRefunds = filterFinance(refunds, refundSearch, refundFilters);
  const ledger = studioRevenue(matching);
  const totals = useMemo(
    () =>
      matching.reduce(
        (result, item) => ({
          grossRevenueRon: result.grossRevenueRon + item.grossRevenueRon,
          customerTicketingFeeBani:
            result.customerTicketingFeeBani + item.customerTicketingFeeBani,
          platformFeeBani: result.platformFeeBani + item.platformFeeBani,
          ticketsSold: result.ticketsSold + item.ticketsSold,
          refundsNeedingAttention:
            result.refundsNeedingAttention + item.refundsNeedingAttention,
        }),
        {
          grossRevenueRon: 0,
          customerTicketingFeeBani: 0,
          platformFeeBani: 0,
          ticketsSold: 0,
          refundsNeedingAttention: 0,
        },
      ),
    [matching],
  );
  const platformFeeRon = totals.platformFeeBani / 100;
  const invoiceFeeRon =
    matching.reduce((sum, item) => sum + (item.invoiceServiceFeeBani ?? 0), 0) /
    100;
  const hasHistoricalInvoiceFees = invoiceFeeRon > 0;
  const customerTotalRon =
    totals.grossRevenueRon + totals.customerTicketingFeeBani / 100;
  const hasSales = (item: OrganizerFinanceEvent) => !!(item.ticketsSold || item.platformFeeBani ||
    item.grossCollectedBani || item.refundedBani || item.refundsNeedingAttention);
  const sales = matching.filter(hasSales);
  const revenueRows = items.filter(hasSales);
  const salesFiltered = !!salesSearch.trim() || Object.keys(salesFilters).length > 0;
  const formatBani = (amount: number | null) => amount === null ? "—" : formatRon(amount / 100);
  const salesPageCount = Math.max(1, Math.ceil(sales.length / SALES_PAGE_SIZE));
  const visibleSales = sales.slice(
    (salesPage - 1) * SALES_PAGE_SIZE,
    salesPage * SALES_PAGE_SIZE,
  );

  useEffect(() => {
    setSalesPage((page) => Math.min(page, salesPageCount));
  }, [salesPageCount]);

  if (studio) return <StudioFinance sales={error ? [] : revenueRows} refunds={refundsError ? [] : refunds}
    salesLoading={loading} salesError={error} refundsLoading={refundsLoading} refundsError={refundsError}
    refreshSales={() => void loadFinance()} refreshRefunds={() => void loadRefunds()}
    stripeAccess={stripeAccess} stripeBusy={stripeDashboardLoading} stripeError={stripeDashboardError}
    openStripe={() => void openStripeDashboard()} stripe={<StripeAccountPanel onAccessChange={setStripeAccess} />}
    refundList={(rows, summary) => <RefundAttentionList summary={summary} items={rows} loading={false} reconcilingOrderId={reconcilingOrderId}
      onReconcile={id => void reconcileRefund(id)} />} />;

  return (
    <main className={financialRoot}>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="hidden text-3xl font-bold tracking-tight lg:block">
            {t("finance.title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{labels.finance}</p>
        </div>
        {stripeAccess !== "setup" && (
          <button
            type="button"
            onClick={openStripeDashboard}
            disabled={stripeDashboardLoading}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-white/10 bg-[#1c1c1e] px-5 text-sm font-semibold transition hover:bg-white/15 disabled:opacity-50"
          >
            {stripeDashboardLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ExternalLink className="h-4 w-4" />
            )}
            {labels.stripe}
          </button>
        )}
      </header>
      <StudioDocuments />

      {stripeDashboardError && (
        <p className="mt-4 border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {stripeDashboardError}
        </p>
      )}

      {loading ? (
        <div className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div
              key={item}
              className="h-28 animate-pulse border border-white/10 bg-white/[0.035]"
            />
          ))}
        </div>
      ) : error ? (
        <p className="mt-7 border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}{" "}
          <button
            type="button"
            className="min-h-11 px-2 font-semibold"
            onClick={() => void loadFinance()}
          >
            {labels.refresh}
          </button>
        </p>
      ) : (
        <>
          <section className="mt-4">
            <div className="mb-4">
              <FinanceFilters query={salesSearch} placeholder={t("studioFlow.filter.search")}
                onSearch={value => { setSalesPage(1); searchSales(value); }}
                values={salesFilters} groups={financeFilters(i18n.language, revenueRows, false, salesFilters)}
                count={draft => filterFinance(revenueRows, salesSearch, draft).length}
                onApply={values => { setSalesPage(1); filterSales(values); }} />
            </div>
            <StudioMetrics
              items={[
                {
                  label: t("finance.grossRevenue"),
                  value: ledger.grossCollectedBani == null ? formatRon(customerTotalRon) : formatBani(ledger.grossCollectedBani),
                  hint: labels.paidByCustomers,
                },
                {
                  label: t("finance.glowFee"),
                  value: formatRon(platformFeeRon - invoiceFeeRon),
                  hint: labels.fees,
                },
                {
                  label: t("studioFlow.ledger.net"),
                  value: formatBani(ledger.beforeProcessorBani),
                  hint: labels.beforeStripe,
                },
                {
                  label: t("finance.ticketsSold"),
                  value: totals.ticketsSold.toLocaleString("ro-RO"),
                  hint: t("finance.confirmedPayments"),
                },
              ]}
            />
            <p className="mt-3 text-sm text-muted-foreground" aria-live="polite">
              {t("studioFlow.ledger.returned")} {formatBani(ledger.refundedBani)} ·{" "}
              {t("studioFlow.ledger.processor")} {formatBani(ledger.processorFeeBani)} ·{" "}
              {t("studioFlow.ledger.estimated")} {formatBani(ledger.estimatedPayoutBani)}
            </p>
            {hasHistoricalInvoiceFees && (
              <p className="mt-3 text-sm text-muted-foreground">
                {t("finance.invoiceServiceFee")} · {formatRon(invoiceFeeRon)} ·{" "}
                {t("finance.invoiceServiceFeeHint")}
              </p>
            )}
          </section>

          <p className="mt-4 text-sm leading-6 text-muted-foreground">
            {t("finance.estimateNote")}
          </p>

          {totals.refundsNeedingAttention > 0 && (
            <p className="mt-4 border border-amber-400/25 bg-amber-400/[0.08] px-4 py-3 text-sm text-amber-100">
              {t("finance.refundsNeedAttention", {
                count: totals.refundsNeedingAttention,
              })}
            </p>
          )}
        </>
      )}

      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <div>
            {!!refunds.length && <div className="mb-4">
              <FinanceFilters query={refundSearch} placeholder={t("studioFlow.ledger.search")} values={refundFilters}
                groups={financeFilters(i18n.language, refunds, true, refundFilters)} onSearch={searchRefunds}
                count={draft => filterFinance(refunds, refundSearch, draft).length} onApply={filterRefunds} />
            </div>}
            {!matchingRefunds.length && refunds.length && !refundsError && !refundsLoading ?
              <p role="status">{t("studioFlow.ledger.noMatches")}</p> : <RefundAttentionList
              items={matchingRefunds}
              loading={refundsLoading}
              error={refundsError}
              reconcilingOrderId={reconcilingOrderId}
              onReconcile={(orderId) => void reconcileRefund(orderId)}
            />}
            {refundsError && (
              <button
                className="min-h-11 text-sm text-primary"
                type="button"
                onClick={() => void loadRefunds()}
              >
                {labels.refresh}
              </button>
            )}
          </div>

          {!loading && !error && (
            <section className="mt-6">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h2 className={financialTitle}>{labels.activity}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t("finance.successfulOrders")}
                  </p>
                </div>
                <span className="text-xs font-medium text-muted-foreground">
                  {t("finance.withSales", { count: sales.length })}
                </span>
              </div>

              {sales.length ? (
                <div className="overflow-hidden rounded-[20px] border border-white/10 bg-[#121214]">
                  <div
                    className={`hidden gap-4 border-b border-white/10 px-4 py-3 text-[10px] font-bold uppercase tracking-wide text-muted-foreground md:grid ${hasHistoricalInvoiceFees ? "grid-cols-[minmax(0,1.6fr)_0.7fr_0.9fr_0.9fr_0.9fr_0.9fr]" : "grid-cols-[minmax(0,1.6fr)_0.7fr_0.9fr_0.9fr_0.9fr]"}`}
                  >
                    <span>{t("finance.event")}</span>
                    <span>{t("finance.tickets")}</span>
                    <span>{t("finance.revenue")}</span>
                    <span>{t("finance.commission")}</span>
                    {hasHistoricalInvoiceFees && (
                      <span>{t("finance.invoiceServiceFee")}</span>
                    )}
                    <span>{t("studioFlow.ledger.net")}</span>
                  </div>
                  <div className="divide-y divide-white/10">
                    {visibleSales.map((item) => {
                      const commissionRon = item.platformFeeBani / 100;
                      const eventCustomerTotalRon =
                        item.grossRevenueRon +
                        item.customerTicketingFeeBani / 100;
                      return (
                        <article
                          key={item.eventId}
                          className={`grid gap-3 px-4 py-4 md:items-center md:gap-4 ${hasHistoricalInvoiceFees ? "md:grid-cols-[minmax(0,1.6fr)_0.7fr_0.9fr_0.9fr_0.9fr_0.9fr]" : "md:grid-cols-[minmax(0,1.6fr)_0.7fr_0.9fr_0.9fr_0.9fr]"}`}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">
                              {item.eventTitle}
                            </p>
                            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                              <CalendarDays className="h-3.5 w-3.5" />{" "}
                              {formatEventDate(item.startTime)}
                            </p>
                          </div>
                          <FinanceCell
                            label={t("finance.tickets")}
                            value={item.ticketsSold.toLocaleString("ro-RO")}
                          />
                          <FinanceCell
                            label={t("finance.revenue")}
                            value={item.grossCollectedBani == null ? formatRon(eventCustomerTotalRon) : formatBani(item.grossCollectedBani)}
                          />
                          <FinanceCell
                            label={t("finance.commission")}
                            value={formatRon(
                              commissionRon -
                                (item.invoiceServiceFeeBani ?? 0) / 100,
                            )}
                            muted
                          />
                          {hasHistoricalInvoiceFees && (
                            <FinanceCell
                              label={t("finance.invoiceServiceFee")}
                              value={formatRon(
                                (item.invoiceServiceFeeBani ?? 0) / 100,
                              )}
                              muted
                            />
                          )}
                          <FinanceCell
                            label={t("studioFlow.ledger.net")}
                            value={formatBani(studioRevenue([item]).beforeProcessorBani)}
                            primary
                          />
                        </article>
                      );
                    })}
                  </div>
                  {salesPageCount > 1 && (
                    <div className="flex items-center justify-between gap-3 border-t border-white/10 px-4 py-3">
                      <span className="text-xs text-muted-foreground">
                        {t("finance.page", {
                          current: salesPage,
                          total: salesPageCount,
                        })}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setSalesPage((page) => Math.max(1, page - 1))
                          }
                          disabled={salesPage === 1}
                          aria-label={t("finance.previousPage")}
                          className="grid h-11 w-11 place-items-center rounded-full border border-white/15 text-muted-foreground transition hover:bg-white/5 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSalesPage((page) =>
                              Math.min(salesPageCount, page + 1),
                            )
                          }
                          disabled={salesPage === salesPageCount}
                          aria-label={t("finance.nextPage")}
                          className="grid h-11 w-11 place-items-center rounded-full border border-white/15 text-muted-foreground transition hover:bg-white/5 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div
                  className={financialPanel + " text-sm text-muted-foreground"}
                >
                  {t(salesFiltered ? "studioFlow.ledger.noMatches" : "finance.noSales")}
                </div>
              )}
            </section>
          )}
        </div>
        <div className="min-w-0 space-y-6">
          <section>
            <div className="flex items-start gap-3">
              <div>
                <h2 className={financialTitle}>{t("finance.glowInvoices")}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("finance.invoiceHint")}
                </p>
              </div>
            </div>
            <StudioDocuments collection="commission" />
            {invoicesLoading ? (
              <div className="mt-4 h-24 animate-pulse border border-white/10 bg-white/[0.025]" />
            ) : invoicesError ? (
              <p className="mt-4 border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                {invoicesError}{" "}
                <button
                  type="button"
                  className="min-h-11 px-2 font-semibold"
                  onClick={() => setInvoiceRequest((n) => n + 1)}
                >
                  {labels.refresh}
                </button>
              </p>
            ) : invoices.length ? (
              <div className="mt-4 divide-y divide-white/10 rounded-[20px] border border-white/10 bg-[#121214]">
                {invoices.map((invoice) => (
                  <article
                    key={invoice.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-4 py-4"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold capitalize">
                          {new Intl.DateTimeFormat(i18n.language, {
                            month: "long",
                            year: "numeric",
                            timeZone: "UTC",
                          }).format(
                            new Date(`${invoice.periodStart}T00:00:00Z`),
                          )}
                        </p>
                        <span className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                          {t(`invoicing.status.${invoice.status}`)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("finance.invoiceTransactions", {
                          count: invoice.transactionCount,
                        })}
                        {" · "}
                        {formatRon(invoice.totalFeeBani / 100)}
                      </p>
                    </div>
                    {invoice.documentUrl && (
                      <a
                        href={invoice.documentUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/10 px-3 text-xs font-semibold transition hover:bg-white/5"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        {t("finance.downloadInvoice", {
                          series: invoice.series,
                          number: invoice.number,
                        })}
                      </a>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <div className={financialPanel + " mt-4"}>
                <div className="flex items-start gap-3">
                  <BookOpenText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <p className="text-sm leading-6 text-muted-foreground">
                    {t("finance.noInvoices")}
                  </p>
                </div>
              </div>
            )}
          </section>
          <StripeAccountPanel onAccessChange={setStripeAccess} />
        </div>
      </div>
    </main>
  );
}

function FinanceCell({
  label,
  value,
  muted,
  primary,
}: {
  label: string;
  value: string;
  muted?: boolean;
  primary?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 md:block">
      <span className="text-xs text-muted-foreground md:hidden">{label}</span>
      <span
        className={`text-sm font-semibold ${primary ? "text-primary" : muted ? "text-muted-foreground" : "text-foreground"}`}
      >
        {value}
      </span>
    </div>
  );
}

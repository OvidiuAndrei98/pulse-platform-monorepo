"use client";

import {
  ArrowLeft,
  ExternalLink,
  Link2Off,
  Loader2,
  ReceiptText,
  RefreshCw,
  Check,
} from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  invoiceConnection,
  invoiceDraft,
  invoiceSelection,
  invoiceSelectionIssue,
  studioCopy,
} from "@packages/app-core/dashboard/financialStudio";
import {
  financialPanel,
  financialRoot,
  financialTitle,
  StudioMetrics,
  StudioTabs,
} from "../components/FinancialUi";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  type BillingInvoice,
  type InvoicingSettings,
  type OrganizerProfile,
  type InvoicingProviderOptions,
  type InvoicingSettingsPayload,
} from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { ThemedSelect } from "@/features/events/form/ThemedSelect";
import { ActionButton as UIActionButton } from "@/components/ui/ActionButton";
import { Input as UIInput } from "@/components/ui/Field";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { startVisiblePolling } from "@/lib/visiblePolling";
import { invoicesPending } from "@packages/app-core/dashboard/polling";
import { StudioDocuments } from "../finance/StudioDocuments";
import { StudioInvoicing } from "./StudioInvoicing";

const defaultSettings: InvoicingSettingsPayload = {
  provider: "oblio",
  enabled: true,
  accountEmail: "",
  apiToken: "",
  companyVatCode: "",
  seriesName: "",
  vatName: "",
  vatPercentage: 0,
  sendEmail: true,
  sendToSpv: true,
};

export default function InvoicingPage() {
  return <Suspense fallback={<RequestProgress />}><InvoicingRoute /></Suspense>;
}

function InvoicingRoute() {
  const { user } = useDataProvider();
  const studio = useSearchParams().get("from") === "studio-account";
  return <InvoicingAccount key={JSON.stringify([user?.properties.id, user?.properties.role, studio])} studio={studio} />;
}

function InvoicingAccount({ studio }: { studio: boolean }) {
  const { user } = useDataProvider();
  const { t, i18n } = useTranslation();
  const labels = studioCopy(i18n.language);
  const [tab, setTab] = useState<"integration" | "history">("integration");
  const [savedProvider, setSavedProvider] = useState<string>();
  const [saved, remember] = useState<InvoicingSettings>();
  const [company, setCompany] = useState<OrganizerProfile>();
  const [editing, edit] = useState(false);
  const write = useRef(false);
  const invoiceLoad = useRef(0);
  const [settings, setSettings] =
    useState<InvoicingSettingsPayload>(defaultSettings);
  const [connected, setConnected] = useState(false);
  const [invoices, setInvoices] = useState<BillingInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [settingsError, setSettingsError] = useState(false);
  const [settingsAttempt, setSettingsAttempt] = useState(0);
  const [invoiceStatus, setInvoiceStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [retrying, setRetrying] = useState<string | null>(null);
  const [providerOptions, setProviderOptions] =
    useState<InvoicingProviderOptions | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const loadInvoices = useCallback(async () => {
    if (!user) return;
    const generation = ++invoiceLoad.current;
    try {
      const updated = await user.listBillingInvoices();
      if (generation !== invoiceLoad.current) return;
      setInvoices(updated);
      setInvoiceStatus("ready");
    } catch {
      if (generation === invoiceLoad.current) setInvoiceStatus("error");
      return false;
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    setSettingsError(false);
    void user
      .getInvoicingSettings()
      .then(async (current) => {
        if (!active) return;
        if (studio) {
          const currentCompany = await user.getOrganizerProfile();
          if (!active) return;
          setCompany(currentCompany);
        }
        remember(current);
        setConnected(current.connected);
        setSavedProvider(current.connected ? current.provider : undefined);
        const next: InvoicingSettingsPayload = {
          provider: current.provider ?? "oblio",
          enabled: current.connected ? current.enabled : true,
          accountEmail: current.accountEmail ?? "",
          apiToken: "",
          companyVatCode: current.companyVatCode ?? "",
          seriesName: current.seriesName ?? "",
          vatName: current.vatName ?? "",
          vatPercentage: current.vatPercentage ?? 0,
          sendEmail: current.connected ? current.sendEmail : true,
          sendToSpv: current.connected ? current.sendToSpv : true,
        };
        setSettings(next);
        if (current.connected && !studio) {
          try {
            const options = await user.getInvoicingProviderOptions({
              provider: next.provider,
              accountEmail: next.accountEmail,
              companyVatCode: next.companyVatCode,
            });
            if (active) setProviderOptions(options);
          } catch {
            if (active) toast.error(t("invoicing.optionsLoadFailed"));
          }
        }
      })
      .catch(() => {
        if (active) setSettingsError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user, settingsAttempt, studio]);

  useEffect(() => {
    if (!studio) void loadInvoices();
  }, [loadInvoices, studio]);
  const pendingInvoices = invoicesPending(invoices);
  useEffect(() => {
    if (!pendingInvoices) return;
    return startVisiblePolling(loadInvoices, 10_000);
  }, [pendingInvoices, loadInvoices]);

  const stats = useMemo(
    () => ({
      issued: invoices.filter((invoice) => invoice.status === "issued").length,
      inProgress: invoices.filter(
        (invoice) =>
          invoice.status === "pending" ||
          invoice.status === "processing" ||
          invoice.status === "dispatching" ||
          invoice.refundStatus === "pending" ||
          invoice.refundStatus === "processing",
      ).length,
      attention: invoices.filter(
        (invoice) =>
          invoice.status === "failed" ||
          invoice.status === "needs_review" ||
          invoice.refundStatus === "failed" ||
          invoice.refundStatus === "needs_review",
      ).length,
    }),
    [invoices],
  );

  const update = <K extends keyof InvoicingSettingsPayload>(
    key: K,
    value: InvoicingSettingsPayload[K],
  ) => {
    if (loadingOptions || saving || disconnecting || settings[key] === value)
      return;
    if (
      key === "provider" ||
      key === "accountEmail" ||
      key === "apiToken" ||
      key === "companyVatCode"
    ) {
      setProviderOptions(null);
    }
    setSettings((current) => ({
      ...current,
      [key]: value,
      ...(studio && (key === "accountEmail" || key === "companyVatCode") ? { apiToken: "" } : {}),
      ...(key === "provider"
        ? { apiToken: "", seriesName: "", vatName: "", vatPercentage: 0 }
        : {}),
    }));
  };

  const connection = invoiceConnection(settings, saved, company);
  const loadProviderOptions = async () => {
    if (!user || loadingOptions || write.current || (studio && !connection.ready)) return;
    write.current = true;
    setLoadingOptions(true);
    setProviderOptions(null);
    try {
      const options = await user.getInvoicingProviderOptions(connection.options);
      setProviderOptions(options);
      setSettings((current) => ({
        ...current,
        ...invoiceSelection(options, current),
      }));
      if (!invoiceSelectionIssue(options, invoiceSelection(options, settings)))
        toast.success(t("invoicing.optionsLoaded"));
    } catch {
      toast.error(t("invoicing.optionsLoadFailed"));
    } finally {
      write.current = false;
      setLoadingOptions(false);
    }
  };

  const save = async () => {
    if (!user || saving || write.current || !canSave) return;
    write.current = true;
    setSaving(true);
    try {
      const result = await user.saveInvoicingSettings(connection.payload);
      remember(result);
      setConnected(result.connected);
      setSettings((current) => ({
        ...current,
        apiToken: "",
        enabled: result.enabled,
      }));
      setSavedProvider(result.connected ? settings.provider : undefined);
      if (studio) edit(false);
      else if (result.connected) {
        setTab("history");
        void loadInvoices();
      }
      toast.success(t("invoicing.saved"));
    } catch {
      toast.error(t("invoicing.saveFailed"));
    } finally {
      write.current = false;
      setSaving(false);
    }
  };

  const disconnect = async () => {
    if (!user || disconnecting || write.current) return;
    write.current = true;
    setDisconnecting(true);
    try {
      await user.disconnectInvoicing();
      setConnected(false);
      remember(undefined);
      edit(false);
      setSavedProvider(undefined);
      setSettings(defaultSettings);
      setProviderOptions(null);
      setConfirmDisconnect(false);
      toast.success(t("invoicing.disconnected"));
    } catch {
      toast.error(t("invoicing.disconnectFailed"));
    } finally {
      write.current = false;
      setDisconnecting(false);
    }
  };

  const retry = async (id: string) => {
    if (!user || retrying) return;
    setRetrying(id);
    try {
      await user.retryBillingInvoice(id);
      await loadInvoices();
      toast.success(t("invoicing.retryQueued"));
    } catch {
      toast.error(t("invoicing.retryFailed"));
    } finally {
      setRetrying(null);
    }
  };

  const busy = saving || loadingOptions || disconnecting;
  const canLoad = studio ? connection.ready :
    settings.accountEmail.trim() &&
    settings.companyVatCode.trim() &&
    (savedProvider === settings.provider || settings.apiToken?.trim());
  const selectionIssue = providerOptions
    ? invoiceSelectionIssue(providerOptions, settings)
    : null;
  const canSave = canLoad && providerOptions && !selectionIssue;
  if (studio && !editing && !loading && !settingsError) {
    return <StudioInvoicing saved={saved} choose={provider => {
      setSettings(invoiceDraft(provider, saved, company));
      setProviderOptions(null);
      edit(true);
    }} />;
  }
  return (
    <main className={financialRoot} data-studio-busy={busy}>
      {studio && editing && <button type="button" className="mb-4 flex min-h-11 items-center gap-3 text-sm" disabled={busy}
        onClick={() => { edit(false); setSettings(defaultSettings); setProviderOptions(null); }}>
        <ArrowLeft size={18} aria-hidden />{labels.integration}
      </button>}
      <header className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="hidden text-3xl font-bold tracking-tight lg:block">
            {studio && editing ? settings.provider === "oblio" ? "Oblio" : "SmartBill" : t("invoicing.title")}
          </h1>
          <p className="max-w-2xl text-sm leading-5 text-muted-foreground lg:mt-1">
            {labels.buyerInvoices}
          </p>
        </div>
        {connected && tab === "integration" && (!studio || savedProvider === settings.provider) && (
          <button
            type="button"
            onClick={() => setConfirmDisconnect(true)}
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm hover:bg-white/10 disabled:opacity-50"
          >
            <Link2Off size={16} /> {t("invoicing.disconnect")}{" "}
            {savedProvider === "oblio" ? "Oblio" : "SmartBill"}
          </button>
        )}
      </header>
      {!studio && <StudioTabs
        labels={{ integration: labels.integration, history: labels.history }}
        value={tab}
        onChange={setTab}
      />}

      {tab === "integration" &&
        (loading ? (
          <div className="mt-7 h-72 animate-pulse rounded-2xl border border-white/10 bg-white/[0.03]" />
        ) : settingsError ? (
          <RequestError
            className="mt-7"
            message={t("invoicing.loadFailed")}
            onRetry={() => setSettingsAttempt((value) => value + 1)}
          />
        ) : studio && !connection.verified ? (
          <p role="status">{t("studioFlow.billing.verified")}</p>
        ) : (
          <section className="mt-4 grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <fieldset disabled={busy} className="min-w-0">
              {!studio && <><h2 className={financialTitle}>{labels.provider}</h2>
              <div className="mt-4 grid gap-2.5">
                {(["oblio", "smartbill"] as const).map((provider) => (
                  <button
                    key={provider}
                    type="button"
                    onClick={() => update("provider", provider)}
                    aria-pressed={settings.provider === provider}
                    className={`flex min-h-[78px] items-center justify-between gap-3 rounded-2xl border p-4 text-left ${settings.provider === provider ? "border-primary bg-[#1c1418]" : "border-white/10 bg-[#121214] hover:border-white/20"}`}
                  >
                    <span>
                      <span className="text-sm font-semibold">
                        {provider === "oblio" ? "Oblio" : "SmartBill"}
                      </span>
                      <span className="mt-1 block text-sm text-muted-foreground">
                        {savedProvider === provider
                          ? labels.saved
                          : savedProvider
                            ? labels.afterVerification
                            : t("invoicing.providers." + provider)}
                      </span>
                    </span>
                    {settings.provider === provider && (
                      <span className="text-sm font-semibold">
                        {labels.selected}
                      </span>
                    )}
                  </button>
                ))}
              </div></>}

              <h2 className={financialTitle + " mt-5"}>{labels.credentials}</h2>
              <div className="mt-4 grid items-end gap-4 sm:grid-cols-2">
                <Input
                  label={t("invoicing.accountEmail")}
                  type="email"
                  value={settings.accountEmail}
                  onChange={(value) => update("accountEmail", value)}
                  autoComplete="username"
                />
                <Input
                  label={
                    (studio ? connection.reuse : savedProvider === settings.provider)
                      ? t("invoicing.apiTokenKeep")
                      : t("invoicing.apiToken")
                  }
                  type="password"
                  value={settings.apiToken ?? ""}
                  onChange={(value) => update("apiToken", value)}
                  autoComplete="new-password"
                />
                <Input
                  label={t("invoicing.companyVatCode")}
                  value={settings.companyVatCode}
                  onChange={(value) => update("companyVatCode", value)}
                />
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => void loadProviderOptions()}
                    disabled={busy || !canLoad}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-white/10 bg-[#1c1c1e] px-4 text-sm font-semibold hover:bg-white/15 disabled:opacity-50"
                  >
                    {loadingOptions ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    {loadingOptions
                      ? t("invoicing.loadingOptions")
                      : t("invoicing.loadOptions")}
                  </button>
                </div>
                {providerOptions && (
                  <>
                    <SelectField
                      label={t("invoicing.seriesName")}
                      value={settings.seriesName}
                      onChange={(value) => update("seriesName", value)}
                      placeholder={t("invoicing.selectSeries")}
                      options={providerOptions.series.map((option) => ({
                        value: option.name,
                        label: option.name,
                      }))}
                    />
                    <SelectField
                      label={t("invoicing.vatRate")}
                      value={vatRateValue(
                        settings.vatName,
                        settings.vatPercentage,
                      )}
                      onChange={(value) => {
                        const option = providerOptions.vatRates.find(
                          (rate) =>
                            vatRateValue(rate.name, rate.percentage) === value,
                        );
                        if (option)
                          setSettings((current) => ({
                            ...current,
                            vatName: option.name,
                            vatPercentage: option.percentage,
                          }));
                      }}
                      placeholder={t("invoicing.selectVatRate")}
                      options={providerOptions.vatRates.map((option) => ({
                        value: vatRateValue(option.name, option.percentage),
                        label: option.name
                          ? `${option.name} · ${option.percentage}%`
                          : t("invoicing.noVat"),
                      }))}
                    />
                  </>
                )}
              </div>
              {studio && settings.accountEmail && !connection.validEmail && <p role="status">{t("studioFlow.billing.email")}</p>}
              {studio && settings.companyVatCode && !connection.validCui && <p role="status">{t("studioFlow.billing.cui")}</p>}
              {selectionIssue && (
                <p role="status" className="mt-3 text-sm text-[#ff899c]">
                  {labels[selectionIssue]}
                </p>
              )}
            </fieldset>
            <div>
              <h2 className={financialTitle}>{labels.automation}</h2>
              <div className="mt-4 divide-y divide-white/10 rounded-[20px] border border-white/10 bg-[#121214] px-4">
                <Toggle
                  disabled={busy}
                  checked={settings.enabled}
                  onChange={(value) => update("enabled", value)}
                  label={t("invoicing.enabled")}
                  hint={t("invoicing.enabledHint")}
                />
                <Toggle
                  disabled={busy}
                  checked={settings.sendEmail}
                  onChange={(value) => update("sendEmail", value)}
                  label={t("invoicing.sendEmail")}
                  hint={t("invoicing.sendEmailHint")}
                />
                {settings.provider === "oblio" ? (
                  <Toggle
                    disabled={busy}
                    checked={settings.sendToSpv}
                    onChange={(value) => update("sendToSpv", value)}
                    label={t("invoicing.sendToSpv")}
                    hint={t("invoicing.sendToSpvHint")}
                  />
                ) : (
                  <p className="rounded-xl border border-white/10 bg-black/20 px-3.5 py-3 text-xs leading-5 text-muted-foreground">
                    {t("invoicing.smartBillSpvHint")}
                  </p>
                )}
              </div>

              <p className="mt-4 text-sm leading-5 text-muted-foreground">
                {t("invoicing.integrationHint")} {t("invoicing.subtitle")}
              </p>
              {studio && <p className="mt-3 text-sm text-muted-foreground">{t("studioFlow.billing.card")}</p>}
              <div className="mt-5 flex flex-col">
                <UIActionButton
                  type="button"
                  onClick={save}
                  disabled={busy || !canSave}
                  className="inline-flex min-h-12 items-center justify-center gap-2 px-5 text-sm font-semibold transition hover:brightness-110 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check size={18} />
                  )}

                  {saving
                    ? t("invoicing.verifying")
                    : t("invoicing.saveAndVerify")}
                </UIActionButton>
              </div>
            </div>
          </section>
        ))}

      {tab === "history" && (
        <section className="mt-6">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h2 className={financialTitle}>
                {t("invoicing.invoiceHistory")}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("invoicing.invoiceHistoryHint")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadInvoices()}
              aria-label={t("invoicing.refresh")}
              className="grid h-11 w-11 place-items-center rounded-lg border border-white/10 text-muted-foreground transition hover:bg-white/5 hover:text-white"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>

          <StudioDocuments collection="buyer" onRetryQueued={() => void loadInvoices()} />
          {invoiceStatus === "ready" && (
            <div className="mt-4">
              <StudioMetrics
                items={[
                  { label: labels.issued, value: String(stats.issued) },
                  { label: labels.processing, value: String(stats.inProgress) },
                  { label: labels.attention, value: String(stats.attention) },
                ]}
              />
            </div>
          )}

          {invoiceStatus === "loading" && <RequestProgress className="mt-4" />}
          {invoiceStatus === "error" && (
            <RequestError
              className="mt-4"
              onRetry={() => void loadInvoices()}
            />
          )}
          {invoices.length ? (
            <div
              className={
                financialPanel +
                " mt-4 divide-y divide-white/10 overflow-hidden !p-0"
              }
            >
              {invoices.map((invoice) => (
                <article key={invoice.id} className="p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold">
                          {invoice.eventTitle}
                        </p>
                        <Status
                          status={invoice.status}
                          label={t(
                            `invoicing.status.${invoice.status === "dispatching" ? "processing" : invoice.status}`,
                          )}
                        />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {invoice.customerName} · {invoice.customerEmail}
                      </p>
                      <p className="mt-2 text-xs text-white/45">
                        {new Date(invoice.createdAt).toLocaleString()} ·{" "}
                        {invoice.totalAmountRon} RON
                      </p>
                      {invoice.errorMessage && (
                        <p className="mt-3 max-w-2xl rounded-lg bg-red-500/[0.08] px-3 py-2 text-xs leading-5 text-red-300">
                          {invoice.errorMessage}
                        </p>
                      )}
                      {invoice.refundStatus && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-muted-foreground">
                            {t("invoicing.refundDocument")}
                          </span>
                          <Status
                            status={invoice.refundStatus}
                            label={t(
                              `invoicing.status.${invoice.refundStatus}`,
                            )}
                          />
                          {invoice.refundErrorMessage && (
                            <span className="w-full rounded-lg bg-red-500/[0.08] px-3 py-2 leading-5 text-red-300">
                              {invoice.refundErrorMessage}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {invoice.documentUrl && (
                        <a
                          href={invoice.documentUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/10 px-3 text-xs font-semibold transition hover:bg-white/5"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />{" "}
                          {invoice.series} {invoice.number}
                        </a>
                      )}
                      {invoice.refundDocumentUrl && (
                        <a
                          href={invoice.refundDocumentUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/10 px-3 text-xs font-semibold transition hover:bg-white/5"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />{" "}
                          {t("invoicing.refundShort")} {invoice.refundSeries}{" "}
                          {invoice.refundNumber}
                        </a>
                      )}
                      {(invoice.status === "failed" ||
                        invoice.status === "needs_review" ||
                        invoice.refundStatus === "failed" ||
                        invoice.refundStatus === "needs_review") && (
                        <button
                          type="button"
                          onClick={() => void retry(invoice.id)}
                          disabled={Boolean(retrying)}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-primary/25 px-3 text-xs font-semibold text-primary transition hover:bg-primary/10 disabled:opacity-50"
                        >
                          {retrying === invoice.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          {t("invoicing.retry")}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : invoiceStatus === "ready" ? (
            <div className="mt-4 flex items-start gap-3 rounded-2xl border border-dashed border-white/15 p-6 text-sm text-muted-foreground">
              <ReceiptText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{" "}
              {t("invoicing.noInvoices")}
            </div>
          ) : null}
        </section>
      )}
      <ModalFrame
        open={confirmDisconnect}
        onClose={() => setConfirmDisconnect(false)}
        label={t("invoicing.disconnect")}
        dismissible={!disconnecting}
      >
        <ModalHeader
          title={t("invoicing.disconnect")}
          onClose={() => setConfirmDisconnect(false)}
          disabled={disconnecting}
        />
        <div className="space-y-5 px-5 pb-5">
          <p className="text-sm leading-6 text-muted-foreground">
            {t("invoicing.disconnectConfirm")}
          </p>
          <div className="flex flex-wrap gap-3">
            <UIActionButton
              tone="secondary"
              data-dialog-initial-focus
              disabled={disconnecting}
              onClick={() => setConfirmDisconnect(false)}
            >
              {t("common.cancel")}
            </UIActionButton>
            <UIActionButton
              tone="danger"
              busy={disconnecting}
              onClick={() => void disconnect()}
            >
              {t("invoicing.disconnect")}
            </UIActionButton>
          </div>
        </div>
      </ModalFrame>
    </main>
  );
}

function vatRateValue(name: string, percentage: number) {
  return `${name}\u0000${percentage}`;
}

function SelectField({
  label,
  ...props
}: { label: string } & React.ComponentProps<typeof ThemedSelect>) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-white/70">
        {label}
      </span>
      <ThemedSelect {...props} />
    </label>
  );
}

function Input({
  label,
  value,
  onChange,
  type = "text",
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
} & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type"
>) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      <UIInput
        {...props}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="dashboard-billing-input h-11 w-full transition"
      />
    </label>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint: string;
  disabled?: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-4">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="mt-1 block text-xs leading-5 text-muted-foreground">
          {hint}
        </span>
      </span>
      <input
        role="switch"
        type="checkbox"
        disabled={disabled}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-white/25 after:absolute after:top-1 after:left-1 after:size-5 after:rounded-full after:bg-white checked:bg-primary checked:after:translate-x-5 disabled:opacity-50"
      />
    </label>
  );
}

function Status({
  status,
  label,
}: {
  status: BillingInvoice["status"];
  label: string;
}) {
  const color =
    status === "issued"
      ? "bg-emerald-500/10 text-emerald-300"
      : status === "failed" || status === "needs_review"
        ? "bg-red-500/10 text-red-300"
        : "bg-amber-500/10 text-amber-200";
  return (
    <span className={`rounded-full px-2 py-1 text-xs font-medium ${color}`}>
      {label}
    </span>
  );
}

import React, { useEffect, useState, useRef } from "react";
import { Pressable, View, useWindowDimensions } from "react-native";
import {
  ExternalLink,
  Link2Off,
  ReceiptText,
  RefreshCw,
  Check,
  Search,
} from "lucide-react-native";
import { Grid, SmallButton, SectionTitle, Status, p } from "./managementUi";
import { invoiceStats } from "./managementData";
import { invoicesPending } from "@packages/app-core/dashboard/polling";
import { useDashboardPolling } from "./useDashboardPolling";
import {
  invoiceSelection,
  invoiceSelectionIssue,
  studioCopy,
} from "@packages/app-core/dashboard/financialStudio";
import { fin, StudioMetrics, StudioTabs } from "./FinancialUi";
import type { components } from "@packages/api-client/schema";
import { accountApi } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { Feedback, Loading, useOpenLink } from "../ui/common";
import {
  Action,
  Confirm,
  Field,
  Select,
  Toggle,
  useAction,
  useDashboardQuery,
  dColors as colors,
} from "./common";
import type { InvoiceSettings } from "./data";
type S = components["schemas"];
export { Finance } from "./FinanceSummary";
const defaults: InvoiceSettings = {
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
export function Invoicing({onDocuments}: {onDocuments?: (collection?: "buyer" | "commission" | "promotion") => void}) {
  const [tab, setTab] = useState<"integration" | "history">("integration");
  const { copy, language } = usePreferences(),
    labels = studioCopy(language),
    query = useDashboardQuery<S["InvoicingSettingsResponse"]>(
      "/dashboard/invoicing/settings",
    ),
    invoices = useDashboardQuery<S["BillingInvoiceResponse"][] | null>(
      "/dashboard/invoicing/invoices",
    );
  useDashboardPolling(invoices.refetch, true, invoicesPending(invoices.data) ? 10_000 : 60_000);
  const [settings, setSettings] = useState<InvoiceSettings>(defaults),
    [options, setOptions] = useState<S["InvoicingProviderOptionsResponse"]>(),
    [disconnect, setDisconnect] = useState(false),
    [initialized, setInitialized] = useState(false),
    action = useAction(),
    link = useOpenLink();
  const autoLoaded = useRef(false);
  useEffect(() => {
    if (query.data && !initialized) {
      const d = query.data;
      setSettings({
        ...defaults,
        vatPercentage: d.vatPercentage ?? 0,
        provider: d.provider ?? "oblio",
        accountEmail: d.accountEmail ?? "",
        companyVatCode: d.companyVatCode ?? "",
        seriesName: d.seriesName ?? "",
        vatName: d.vatName ?? "",
        apiToken: "",
        enabled: d.connected ? d.enabled : true,
        sendEmail: d.connected ? d.sendEmail : true,
        sendToSpv: d.connected ? d.sendToSpv : true,
      });
      setInitialized(true);
    }
  }, [query.data, initialized]);
  const change = <K extends keyof InvoiceSettings>(
    key: K,
    value: InvoiceSettings[K],
  ) => {
    if (settings[key] === value || action.busy) return;
    if (
      ["provider", "accountEmail", "apiToken", "companyVatCode"].includes(key)
    )
      setOptions(undefined);
    setSettings((old) => ({
      ...old,
      [key]: value,
      ...(key === "provider"
        ? { apiToken: "", seriesName: "", vatName: "", vatPercentage: 0 }
        : {}),
    }));
  };
  const load = () => {
    if (action.busy) return;
    setOptions(undefined);
    void action.run(
      () =>
        accountApi<S["InvoicingProviderOptionsResponse"]>(
          "/dashboard/invoicing/options",
          {
            method: "POST",
            body: {
              provider: settings.provider,
              accountEmail: settings.accountEmail.trim(),
              apiToken: settings.apiToken?.trim() || undefined,
              companyVatCode: settings.companyVatCode.trim(),
            },
          },
        ),
      undefined,
      (value) => {
        setOptions(value);
        setSettings((old) => ({ ...old, ...invoiceSelection(value, old) }));
      },
    );
  };
  useEffect(() => {
    if (initialized && query.data?.connected && !autoLoaded.current) {
      autoLoaded.current = true;
      load();
    }
  }, [initialized, query.data?.connected]);
  const stats = invoiceStats(invoices.data ?? []),
    { width } = useWindowDimensions(),
    wide = width >= 640,
    desktop = width >= 1024;
  const savedProvider = query.data?.connected
    ? query.data?.provider
    : undefined;
  const canLoad =
    settings.accountEmail.trim() &&
    settings.companyVatCode.trim() &&
    (savedProvider === settings.provider || settings.apiToken?.trim());
  const selectionIssue = options
    ? invoiceSelectionIssue(options, settings)
    : null;
  const canSave = canLoad && options && !selectionIssue;
  return (
    <View testID="dashboard-invoicing" style={{ gap: 16 }}>
      {desktop && <Text style={p.title}>{copy("invoicing.title")}</Text>}
      <Text style={fin.muted}>{labels.buyerInvoices}</Text>
      {onDocuments && <SmallButton title={copy("studioFlow.docs.show")} icon={Search} onPress={() => onDocuments("buyer")} />}
      {savedProvider && tab === "integration" && (
        <Pressable
          accessibilityRole="button"
          disabled={action.busy}
          onPress={() => setDisconnect(true)}
          style={[p.row, { minHeight: 44, justifyContent: "center" }]}
        >
          <Link2Off size={16} color={colors.text} />
          <Text style={fin.label}>
            {copy("invoicing.disconnect")}{" "}
            {savedProvider === "oblio" ? "Oblio" : "SmartBill"}
          </Text>
        </Pressable>
      )}
      <StudioTabs
        labels={{ integration: labels.integration, history: labels.history }}
        value={tab}
        onChange={setTab}
      />
      {tab === "integration" &&
        (query.isPending ? (
          <Loading />
        ) : query.isError ? (
          <Feedback
            title={copy("invoicing.loadFailed")}
            retry={() => void query.refetch()}
          />
        ) : (
          <View style={{ gap: 24, flexDirection: desktop ? "row" : "column" }}>
            <View style={{ gap: 16, flex: desktop ? 3 : undefined }}>
              <Text style={fin.heading}>{labels.provider}</Text>
              <View style={{ gap: 10 }}>
                {(["oblio", "smartbill"] as const).map((provider) => (
                  <Pressable
                    key={provider}
                    accessibilityRole="radio"
                    aria-checked={settings.provider === provider}
                    accessibilityState={{
                      checked: settings.provider === provider,
                      disabled: action.busy,
                    }}
                    disabled={action.busy}
                    onPress={() => change("provider", provider)}
                    style={[
                      fin.panel,
                      {
                        borderRadius: 16,
                        minHeight: 78,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                      },
                      settings.provider === provider && {
                        borderColor: colors.accent,
                        backgroundColor: "#1c1418",
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={fin.label}>
                        {provider === "oblio" ? "Oblio" : "SmartBill"}
                      </Text>
                      <Text style={fin.muted}>
                        {savedProvider === provider
                          ? labels.saved
                          : savedProvider
                            ? labels.afterVerification
                            : copy("invoicing.providers." + provider)}
                      </Text>
                    </View>
                    {settings.provider === provider && (
                      <Text style={fin.label}>{labels.selected}</Text>
                    )}
                  </Pressable>
                ))}
              </View>
              <Text style={fin.heading}>{labels.credentials}</Text>
              <Grid sm={2} gap={16}>
                <Field
                  label={copy("invoicing.accountEmail")}
                  value={settings.accountEmail}
                  onChange={(value) => change("accountEmail", value)}
                  disabled={action.busy}
                  inputStyle={{ borderRadius: 12 }}
                />
                <Field
                  label={copy(
                    savedProvider === settings.provider
                      ? "invoicing.apiTokenKeep"
                      : "invoicing.apiToken",
                  )}
                  value={settings.apiToken ?? ""}
                  onChange={(value) => change("apiToken", value)}
                  password
                  disabled={action.busy}
                  inputStyle={{ borderRadius: 12 }}
                />
                <Field
                  label={copy("invoicing.companyVatCode")}
                  value={settings.companyVatCode}
                  onChange={(value) => change("companyVatCode", value)}
                  disabled={action.busy}
                  inputStyle={{ borderRadius: 12 }}
                />
                <View style={{ justifyContent: "flex-end", flexGrow: 1 }}>
                  <Action
                    title={copy("invoicing.loadOptions")}
                    secondary
                    icon={RefreshCw}
                    onPress={load}
                    disabled={action.busy || !canLoad}
                    style={{ minHeight: 48, borderRadius: 999 }}
                  />
                </View>
                {options && (
                  <Select
                    label={copy("invoicing.seriesName")}
                    placeholder={copy("invoicing.selectSeries")}
                    value={settings.seriesName}
                    options={options.series.map((value) => ({
                      value: value.name,
                      label: value.name,
                    }))}
                    onChange={(value) => change("seriesName", value)}
                    disabled={action.busy}
                  />
                )}
                {options && (
                  <Select
                    label={copy("invoicing.vatRate")}
                    placeholder={copy("invoicing.selectVatRate")}
                    value={`${settings.vatName}\u0000${settings.vatPercentage}`}
                    options={options.vatRates.map((value) => ({
                      value: `${value.name}\u0000${value.percentage}`,
                      label: value.name
                        ? `${value.name} · ${value.percentage}%`
                        : copy("invoicing.noVat"),
                    }))}
                    onChange={(value) => {
                      const rate = options.vatRates.find(
                        (rate) =>
                          `${rate.name}\u0000${rate.percentage}` === value,
                      );
                      if (rate)
                        setSettings((old) => ({
                          ...old,
                          vatName: rate.name,
                          vatPercentage: rate.percentage,
                        }));
                    }}
                    disabled={action.busy}
                  />
                )}
              </Grid>
              {selectionIssue && (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[fin.muted, { color: colors.danger }]}
                >
                  {labels[selectionIssue]}
                </Text>
              )}
              {!options && savedProvider === settings.provider && (
                <Text style={p.tiny}>
                  {settings.seriesName} · {settings.vatName} ·{" "}
                  {settings.vatPercentage}%
                </Text>
              )}
            </View>
            <View style={{ gap: 16, flex: desktop ? 2 : undefined }}>
              <Text style={fin.heading}>{labels.automation}</Text>
              <View style={[fin.panel, { gap: 16 }]}>
                {(["enabled", "sendEmail"] as const).map((key) => (
                  <View key={key} style={{ gap: 4 }}>
                    <Toggle
                      label={copy("invoicing." + key)}
                      value={settings[key]}
                      onChange={(v) => change(key, v)}
                      disabled={action.busy}
                    />
                    <Text style={fin.muted}>
                      {copy("invoicing." + key + "Hint")}
                    </Text>
                  </View>
                ))}
                {settings.provider === "oblio" ? (
                  <View style={{ gap: 4 }}>
                    <Toggle
                      label={copy("invoicing.sendToSpv")}
                      value={settings.sendToSpv}
                      onChange={(v) => change("sendToSpv", v)}
                      disabled={action.busy}
                    />
                    <Text style={fin.muted}>
                      {copy("invoicing.sendToSpvHint")}
                    </Text>
                  </View>
                ) : (
                  <Text
                    style={[p.tiny, p.panel, { borderRadius: 12, padding: 14 }]}
                  >
                    {copy("invoicing.smartBillSpvHint")}
                  </Text>
                )}
              </View>
              <Text style={fin.muted}>{copy("invoicing.integrationHint")}</Text>
              <Text style={fin.muted}>{copy("invoicing.subtitle")}</Text>
              {action.feedback}
              <View>
                <Action
                  title={copy("invoicing.saveAndVerify")}
                  icon={Check}
                  disabled={action.busy || !canSave}
                  onPress={() =>
                    void action.run(
                      () =>
                        accountApi<S["InvoicingSettingsResponse"]>(
                          "/dashboard/invoicing/settings",
                          {
                            method: "PUT",
                            body: {
                              ...settings,
                              accountEmail: settings.accountEmail.trim(),
                              companyVatCode: settings.companyVatCode.trim(),
                              apiToken: settings.apiToken?.trim() || undefined,
                            },
                          },
                        ),
                      "invoicing.saved",
                      (value) => {
                        setSettings((old) => ({
                          ...old,
                          apiToken: "",
                          enabled: value.enabled,
                        }));
                        if (value.connected) setTab("history");
                        void query.refetch();
                      },
                    )
                  }
                  style={{ minHeight: 48, borderRadius: 999 }}
                />
              </View>
            </View>
          </View>
        ))}
      {tab === "history" && (
        <View style={{ gap: 16 }}>
          {action.feedback}
          <SectionTitle
            title={copy("invoicing.invoiceHistory")}
            subtitle={copy("invoicing.invoiceHistoryHint")}
            right={
              <SmallButton
                label={copy("invoicing.refresh")}
                icon={RefreshCw}
                onPress={() => void invoices.refetch()}
                disabled={invoices.isFetching}
              />
            }
          />
          {!!invoices.data && (
            <StudioMetrics
              items={[
                { label: labels.issued, value: String(stats.issued) },
                { label: labels.processing, value: String(stats.inProgress) },
                { label: labels.attention, value: String(stats.attention) },
              ]}
            />
          )}
          {invoices.isPending ? (
            <Loading />
          ) : invoices.isError ? (
            <Feedback
              title={copy("invoicing.loadFailed")}
              retry={() => void invoices.refetch()}
            />
          ) : !invoices.data?.length ? (
            <View
              style={[
                p.empty,
                p.row,
                { borderRadius: 16, alignItems: "flex-start" },
              ]}
            >
              <ReceiptText size={16} color={colors.accent} />
              <Text style={[p.muted, { flex: 1 }]}>
                {copy("invoicing.noInvoices")}
              </Text>
            </View>
          ) : (
            <View style={[fin.panel, { padding: 0, overflow: "hidden" }]}>
              {invoices.data.map((invoice, index) => (
                <View
                  key={invoice.id}
                  style={{
                    padding: wide ? 20 : 16,
                    borderTopWidth: index ? 1 : 0,
                    borderTopColor: "#ffffff1a",
                    flexDirection: wide ? "row" : "column",
                    gap: 12,
                  }}
                >
                  <View
                    style={{ flex: wide ? 1 : undefined, minWidth: 0, gap: 4 }}
                  >
                    <View style={[p.row, { flexWrap: "wrap" }]}>
                      <Text style={p.label}>{invoice.eventTitle}</Text>
                      <InvoiceStatus
                        status={invoice.status}
                        label={copy(
                          "invoicing.status." +
                            (invoice.status === "dispatching"
                              ? "processing"
                              : invoice.status),
                        )}
                      />
                    </View>
                    <Text style={p.tiny}>
                      {invoice.customerName} · {invoice.customerEmail}
                    </Text>
                    <Text
                      style={[p.tiny, { color: "#ffffff73", marginTop: 4 }]}
                    >
                      {new Date(invoice.createdAt).toLocaleString()} ·{" "}
                      {invoice.totalAmountRon} RON
                    </Text>
                    {!!invoice.errorMessage && (
                      <Text
                        style={[
                          p.warning,
                          {
                            color: "#fca5a5",
                            backgroundColor: "#ef444414",
                            borderWidth: 0,
                            borderRadius: 8,
                            marginTop: 8,
                          },
                        ]}
                      >
                        {invoice.errorMessage}
                      </Text>
                    )}
                    {invoice.refundStatus && (
                      <View style={[p.row, { flexWrap: "wrap", marginTop: 8 }]}>
                        <Text style={p.tiny}>
                          {copy("invoicing.refundDocument")}
                        </Text>
                        <InvoiceStatus
                          status={invoice.refundStatus}
                          label={copy(
                            "invoicing.status." + invoice.refundStatus,
                          )}
                        />
                        {!!invoice.refundErrorMessage && (
                          <Text
                            style={[
                              p.warning,
                              {
                                width: "100%",
                                color: "#fca5a5",
                                backgroundColor: "#ef444414",
                                borderWidth: 0,
                                borderRadius: 8,
                              },
                            ]}
                          >
                            {invoice.refundErrorMessage}
                          </Text>
                        )}
                      </View>
                    )}
                  </View>
                  <View
                    style={[
                      p.row,
                      { alignSelf: "flex-start", flexWrap: "wrap" },
                    ]}
                  >
                    {!!invoice.documentUrl && (
                      <SmallButton
                        title={`${invoice.series ?? ""} ${invoice.number ?? ""}`}
                        icon={ExternalLink}
                        onPress={() => void link.open(invoice.documentUrl!)}
                      />
                    )}
                    {!!invoice.refundDocumentUrl && (
                      <SmallButton
                        title={`${copy("invoicing.refundShort")} ${invoice.refundSeries ?? ""} ${invoice.refundNumber ?? ""}`}
                        icon={ExternalLink}
                        onPress={() =>
                          void link.open(invoice.refundDocumentUrl!)
                        }
                      />
                    )}
                    {[invoice.status, invoice.refundStatus].some(
                      (status) =>
                        status === "failed" || status === "needs_review",
                    ) && (
                      <SmallButton
                        title={copy("invoicing.retry")}
                        icon={RefreshCw}
                        disabled={action.busy}
                        onPress={() =>
                          void action.run(
                            () =>
                              accountApi(
                                `/dashboard/invoicing/invoices/${invoice.id}/retry`,
                                { method: "POST" },
                              ),
                            "invoicing.retryQueued",
                          )
                        }
                      />
                    )}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      )}
      {!!link.error && (
        <Text style={{ color: colors.danger }}>
          {copy("feedback.loadFailed")}
        </Text>
      )}
      {disconnect && (
        <Confirm
          title={copy("invoicing.disconnect")}
          detail={copy("invoicing.disconnectConfirm")}
          busy={action.busy}
          onClose={() => setDisconnect(false)}
          onConfirm={() =>
            void action.run(
              () =>
                accountApi("/dashboard/invoicing/settings", {
                  method: "DELETE",
                }),
              "invoicing.disconnected",
              () => {
                setSettings(defaults);
                setOptions(undefined);
                void query.refetch();
                setDisconnect(false);
              },
            )
          }
        />
      )}
    </View>
  );
}
function InvoiceStatus({ status, label }: { status: string; label: string }) {
  return (
    <Status
      label={label}
      tone={
        status === "issued"
          ? "green"
          : status === "failed" || status === "needs_review"
            ? "red"
            : "amber"
      }
    />
  );
}

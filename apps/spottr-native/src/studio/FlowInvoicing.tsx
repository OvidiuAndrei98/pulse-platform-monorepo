import React, { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { financeOverviewCopy, invoiceProviders } from "@packages/app-core/studio/finance";
import { accountSections, PhoneAccountGroup } from "./AccountSections";
import { useStudioDesktop } from "./useStudioDesktop";
import { brief as b } from "./EventBrief";
import { Check, FileText, Link2Off, ReceiptText, RefreshCw } from "lucide-react-native";
import type { components } from "@packages/api-client/schema";
import {
  invoiceConnection, invoiceDraft, invoiceSelection, invoiceSelectionIssue, studioCopy,
} from "@packages/app-core/dashboard/financialStudio";
import type { Collection } from "@packages/app-core/studio/documents";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { Action, Confirm, Field, Select, Toggle, useAction, useDashboardQuery } from "../dashboard/common";
import type { InvoiceSettings, OrganizerProfile } from "../dashboard/data";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { Feedback } from "../ui/common";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { SettingsBack } from "./SettingsBack";
import { FlowBack, useFlowText } from "./FlowControls";
import { useRailLock } from "./StudioRail";
import { studioHeader, flowColors as c, useFlowLayout } from "./flowTheme";

type Settings = components["schemas"]["InvoicingSettingsResponse"];
type Options = components["schemas"]["InvoicingProviderOptionsResponse"];
type Provider = InvoiceSettings["provider"];
type Props = {
  active?: boolean;
  dock?: React.ReactNode;
  open(page: "profile" | "purchases" | "promotions" | "finance" | "invoicing"): void;
  onDocuments(collection?: Collection): void;
  exit(): void;
};
const name = (id: Provider) => id === "oblio" ? "Oblio" : "SmartBill";
const path = "/dashboard/invoicing/settings";

function BillingSection({ title, children }: { title: string; children: React.ReactNode }) {
  const expanded = useStudioDesktop();
  const { width } = useFlowLayout();
  if (!expanded) return <PhoneAccountGroup title={title}>
    <View style={{ padding: 16, gap: 14 }}>{children}</View>
  </PhoneAccountGroup>;
  return <View style={[b.panel, { flex: width >= 1040 ? 1 : undefined, gap: 14 }]}>
    <Text style={b.h2}>{title}</Text>
    {children}
  </View>;
}

function Integration({ provider, saved, company, busy, run, changed, profile }: {
  provider: Provider; saved: Settings; company: OrganizerProfile; busy: boolean;
  run: ReturnType<typeof useAction>["run"]; changed(): void; profile(): void;
}) {
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const labels = studioCopy(language);
  const { width } = useFlowLayout();
  const columns = width >= 1040;
  const [draft, update] = useState(() => invoiceDraft(provider, saved, company));
  const [options, setOptions] = useState<Options>();
  const [disconnect, confirm] = useState(false);
  const connection = invoiceConnection(draft, saved, company);
  const issue = options && invoiceSelectionIssue(options, draft);
  const load = () => {
    if (!connection.ready || busy) return;
    setOptions(undefined);
    void run(() => accountApi<Options>("/dashboard/invoicing/options", { method: "POST", body: connection.options }),
      undefined, result => {
        setOptions(result);
        update(old => ({ ...old, ...invoiceSelection(result, old) }));
      });
  };
  const save = () => {
    if (!connection.ready || busy || !options || issue) return;
    void run(() => accountApi<Settings>(path, { method: "PUT", body: connection.payload }), "invoicing.saved", changed);
  };
  const credential = (key: "accountEmail" | "companyVatCode" | "apiToken") => {
    const invalid = key === "accountEmail" && !connection.validEmail ? "email" :
      key === "companyVatCode" && !connection.validCui ? "cui" : undefined;
    return <Field label={copy("invoicing." + (key === "apiToken" && connection.reuse ? "apiTokenKeep" : key))}
      testID={"flow-billing-" + key} value={draft[key] ?? ""} password={key === "apiToken"} disabled={busy}
      error={draft[key] && invalid ? t("billing." + invalid) : undefined}
      onChange={value => {
        if (busy) return;
        setOptions(undefined);
        update(old => ({ ...old, [key]: value, ...(key === "apiToken" ? {} : { apiToken: "" }) }));
      }} />;
  };
  const changeRate = (index: string) => {
    const rate = options?.vatRates[Number(index)];
    if (rate && !busy) update(old => ({ ...old, vatName: rate.name, vatPercentage: rate.percentage }));
  };
  const toggle = (key: "enabled" | "sendEmail" | "sendToSpv") => <View style={{ gap: 5 }}>
    <Toggle label={copy("invoicing." + key)} value={draft[key]} disabled={busy}
      onChange={value => update(old => ({ ...old, [key]: value }))} />
    <Text style={s.muted}>{copy("invoicing." + key + "Hint")}</Text>
  </View>;
  return <View style={{ gap: 23 }}>
    {!connection.verified ? <View style={{ gap: 16 }}>
      <Text style={s.label}>{t("billing.verified")}</Text>
      <Action title={t("hub.profile")} secondary onPress={profile} />
    </View> : <>
      <View style={{ flexDirection: columns ? "row" : "column", gap: 16, alignItems: columns ? "flex-start" : "stretch" }}>
        <BillingSection title={labels.credentials}>
          {credential("accountEmail")}
          {credential("companyVatCode")}
          {credential("apiToken")}
          <Action testID="flow-billing-options" title={copy("invoicing.loadOptions")} icon={RefreshCw}
            secondary disabled={busy || !connection.ready} onPress={load} />
          {options && <>
            <Select label={copy("invoicing.seriesName")} value={draft.seriesName} disabled={busy}
              placeholder={copy("invoicing.selectSeries")}
              options={options.series.map(row => ({ value: row.name, label: row.name }))}
              onChange={seriesName => update(old => ({ ...old, seriesName }))} />
            <Select label={copy("invoicing.vatRate")} disabled={busy} placeholder={copy("invoicing.selectVatRate")}
              value={String(options.vatRates.findIndex(rate => rate.name === draft.vatName && rate.percentage === draft.vatPercentage))}
              options={options.vatRates.map((rate, index) => ({ value: String(index),
                label: rate.name ? rate.name + " · " + rate.percentage + "%" : copy("invoicing.noVat") }))}
              onChange={changeRate} />
          </>}
          {issue && <Text style={s.label} accessibilityLiveRegion="polite">{labels[issue]}</Text>}
          {!options && !!draft.seriesName && <Text style={s.muted}>{[draft.seriesName, draft.vatName, draft.vatPercentage + "%"].filter(Boolean).join(" · ")}</Text>}
        </BillingSection>
        <BillingSection title={labels.automation}>
          <View style={{ gap: 18 }}>
            {toggle("enabled")}
            {toggle("sendEmail")}
            {provider === "oblio" ? toggle("sendToSpv") : <Text style={s.muted}>{copy("invoicing.smartBillSpvHint")}</Text>}
            <Text style={s.muted}>{t("billing.card")}</Text>
          </View>
          <Text style={s.muted}>{copy("invoicing.integrationHint")}</Text>
        </BillingSection>
      </View>
      <Action testID="flow-billing-save" title={copy("invoicing.saveAndVerify")} icon={Check}
        disabled={busy || !connection.ready || !options || !!issue} onPress={save} />
    </>}
    {saved.connected && saved.provider === provider && <Action testID="flow-billing-disconnect" icon={Link2Off} secondary
      title={copy("invoicing.disconnect") + " " + name(provider)} disabled={busy} onPress={() => confirm(true)} />}
    {disconnect && <Confirm title={copy("invoicing.disconnect")} detail={copy("invoicing.disconnectConfirm")} busy={busy}
      onClose={() => confirm(false)} onConfirm={() => void run(() => accountApi(path, { method: "DELETE" }), "invoicing.disconnected", changed)} />}
  </View>;
}

function Workspace({ active = true, id, dock, open, onDocuments, exit }: Props & { id: string }) {
  const expandedLayout = useStudioDesktop();
  const { AccountGroup, AccountRow } = accountSections(expandedLayout);
  const { wide, desktop, top, bottom, pad, inset, width } = useFlowLayout();
  const { language, t } = useFlowText();
  const { copy } = usePreferences("copy");
  const labels = studioCopy(language);
  const [provider, choose] = useState<Provider>();
  const settings = useDashboardQuery<Settings>(path, active);
  const company = useDashboardQuery<OrganizerProfile>("/dashboard/organizer/profile/" + encodeURIComponent(id), active && !!provider);
  const action = useAction();
  useRailLock(active && action.busy);
  const back = useStudioBack(active, () => {
    if (action.busy) return;
    if (provider) { choose(undefined); action.clear(); }
    else exit();
  }, !!provider || action.busy);
  const pending = settings.isPending || !!provider && company.isPending;
  const failed = settings.isError || !!provider && company.isError;
  const invoices = () => onDocuments("buyer");
  const foot = wide ? bottom + (desktop ? 42 : 16) : inset + 5;
  const words = financeOverviewCopy(language);
  const columns = width >= 1040;
  const content = <View style={[b.stack, columns && b.columns]}>
    <View style={columns && { flex: 3 }}>
      <AccountGroup title={words.providers}>
        {invoiceProviders(language, settings.data).map(({ provider, title, detail, value, active }, index) =>
          <AccountRow key={provider} first={index === 0} testID={"flow-billing-" + provider}
            icon={ReceiptText} title={title} detail={detail} value={value} success={active}
            onPress={() => { action.clear(); choose(provider); }} />)}
      </AccountGroup>
    </View>
    <View style={columns && { flex: 2 }}>
      <AccountGroup title={labels.history}>
        <AccountRow first testID="flow-billing-history" icon={FileText} title={words.buyerHistory} onPress={invoices} />
      </AccountGroup>
    </View>
  </View>;
  return <StudioBackBoundary {...back} enabled={active}>
    <KeyboardAvoidingView testID="flow-invoicing" style={{ flex: 1, backgroundColor: c.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={{ flex: 1, flexDirection: "row", paddingHorizontal: pad, paddingTop: top, paddingBottom: foot, gap: desktop ? 37 : 26, width:"100%", alignSelf:"center", maxWidth:1334 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={studioHeader}>
            {(!expandedLayout || provider) && <SettingsBack onPress={back.back} />}
            <View style={{ flex: 1, gap: 4 }}>
              <Text accessibilityRole="header" style={[b.title, !wide && { fontSize: 24, lineHeight: 30 }]}>
                {provider ? name(provider) : copy("invoicing.title")}
              </Text>
              <Text style={b.sub}>{provider ? copy("invoicing.title") : settings.data?.connected ? labels.buyerInvoices : words.setup}</Text>
            </View>
          </View>
          <ScrollView key={provider ?? "integration"} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
            style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 16 }}>
            {failed ? <Feedback title={copy("invoicing.loadFailed")} retry={() => {
              void settings.refetch(); if (provider) void company.refetch();
            }} /> : pending ? <ActivityIndicator color={c.pink} /> : provider && settings.data && company.data ?
              <Integration provider={provider} saved={settings.data} company={company.data} busy={action.busy}
                run={action.run} changed={() => { choose(undefined); void settings.refetch(); }} profile={() => open("profile")} /> : content}
          </ScrollView>
          {action.feedback}
        </View>
      </View>
      {wide && dock}
    </KeyboardAvoidingView>
  </StudioBackBoundary>;
}

export function FlowInvoicing(props: Props) {
  const { user } = useAuth("account");
  if (!user || (user.role !== "organizer" && user.role !== "admin")) return <FlowBack onPress={props.exit} />;
  return <Workspace key={JSON.stringify([user.id, user.role])} id={user.id} {...props} />;
}

const s = StyleSheet.create({
  label: { color: c.ink, fontSize: 15, fontWeight: "600", lineHeight: 20, letterSpacing: -.4, flexShrink: 1 },
  muted: { color: c.muted, fontSize: 13.5, lineHeight: 18, letterSpacing: -.23, flexShrink: 1 },
});

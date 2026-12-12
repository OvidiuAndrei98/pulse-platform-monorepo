import React, { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Check, ChevronRight, Files, FileText, Link2Off, ReceiptText, RefreshCw } from "lucide-react-native";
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
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { FlowBack, useFlowText } from "./FlowControls";
import { HubNavigation } from "./FlowHub";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Settings = components["schemas"]["InvoicingSettingsResponse"];
type Options = components["schemas"]["InvoicingProviderOptionsResponse"];
type Provider = InvoiceSettings["provider"];
type Props = {
  active?: boolean;
  dock?: React.ReactNode;
  open(page: "profile" | "purchases" | "promotions" | "finance" | "invoicing"): void;
  onOverview(): void;
  onDocuments(collection?: Collection): void;
  exit(): void;
};
const name = (id: Provider) => id === "oblio" ? "Oblio" : "SmartBill";
const path = "/dashboard/invoicing/settings";

function Integration({ provider, saved, company, busy, run, changed, profile }: {
  provider: Provider; saved: Settings; company: OrganizerProfile; busy: boolean;
  run: ReturnType<typeof useAction>["run"]; changed(): void; profile(): void;
}) {
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const labels = studioCopy(language);
  const { wide } = useFlowLayout();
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
      <View style={{ flexDirection: wide ? "row" : "column", gap: 22 }}>
        <View style={{ flex: wide ? 1 : undefined, gap: 14 }}>
          <Text style={s.heading}>{labels.credentials}</Text>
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
          {!options && draft.seriesName && <Text style={s.muted}>{[draft.seriesName, draft.vatName, draft.vatPercentage + "%"].filter(Boolean).join(" · ")}</Text>}
        </View>
        <View style={{ flex: wide ? 1 : undefined, gap: 14 }}>
          <Text style={s.heading}>{labels.automation}</Text>
          <View style={[s.box, { gap: 18, padding: 16 }]}>
            {toggle("enabled")}
            {toggle("sendEmail")}
            {provider === "oblio" ? toggle("sendToSpv") : <Text style={s.muted}>{copy("invoicing.smartBillSpvHint")}</Text>}
            <Text style={s.muted}>{t("billing.card")}</Text>
          </View>
          <Text style={s.muted}>{copy("invoicing.integrationHint")}</Text>
        </View>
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

function Workspace({ active = true, id, account, dock, open, onOverview, onDocuments, exit }: Props & { id: string; account: string }) {
  const { wide, desktop, width, top, bottom, pad, inset, height } = useFlowLayout();
  const { language, t } = useFlowText();
  const { copy } = usePreferences("copy");
  const labels = studioCopy(language);
  const [provider, choose] = useState<Provider>();
  const settings = useDashboardQuery<Settings>(path, active);
  const company = useDashboardQuery<OrganizerProfile>("/dashboard/organizer/profile/" + encodeURIComponent(id), active && !!provider);
  const action = useAction();
  const back = useStudioBack(active, () => {
    if (action.busy) return;
    if (provider) { choose(undefined); action.clear(); }
    else exit();
  });
  const pending = settings.isPending || !!provider && company.isPending;
  const failed = settings.isError || !!provider && company.isError;
  const invoices = () => onDocuments("buyer");
  const offset = wide ? desktop ? top : top - 6 : top + 6;
  const foot = wide ? bottom + (desktop ? 42 : 16) : inset + 5;
  const tablet = wide && !desktop;
  const content = <>
    <View style={s.line}>
      <Text style={[s.heading, { flex: 1 }]}>{labels.integration}</Text>
      <MotionPressable accessibilityRole="button" testID="flow-billing-history" style={s.link} onPress={invoices}>
        <Text style={[s.label, { color: "#FF3663" }]}>{labels.history}</Text>
      </MotionPressable>
    </View>
    <LinearGradient colors={["#211B25", "#2B1F29", "#60182D"]} start={{ x: 0, y: .2 }} end={{ x: 1, y: .55 }}
      style={[s.box, { minHeight: tablet ? 148 : 171, marginTop: tablet ? 13 : 23, padding: 19, justifyContent: "space-between", gap: 12 }]}>
      {Array.from({ length: 7 }, (_, i) => <View key={i} style={{ position: "absolute", top: -98 - i * 12,
        right: -40 - i * 12, width: 130 + i * 24, height: 130 + i * 24, borderRadius: 180, borderWidth: 1, borderColor: "#FFFFFF15" }} />)}
      <ReceiptText color={c.pink} size={34} />
      <Text style={[s.heading, { fontSize: wide ? 25 : 20 }]}>{t("billing.issue")}</Text>
      <Text style={[s.muted, { color: "#EBE0E7", fontSize: 14 }]}>{t("billing.after")}</Text>
    </LinearGradient>
    <Text style={[s.heading, { marginTop: tablet ? 20 : 24, marginBottom: tablet ? 18 : 28 }]}>{t("billing.choose")}</Text>
    <View style={[s.box, { paddingHorizontal: 15 }]}>
      {(["oblio", "smartbill"] as const).map(item => {
        const Icon = item === "oblio" ? Files : ReceiptText;
        const connected = settings.data?.connected && item === settings.data.provider;
        return <MotionPressable key={item} testID={"flow-billing-" + item} accessibilityRole="button" style={s.line}
          onPress={() => { action.clear(); choose(item); }}>
          <Icon color={c.pink} size={19} />
          <View style={[s.line, { flex: 1, minHeight: tablet ? 89 : 102, paddingVertical: 9,
            borderTopWidth: item === "smartbill" ? 1 : 0, borderColor: c.line }]}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.label}>{name(item)}</Text>
              <Text style={[s.muted, !wide && { fontSize: 12 }]}>{t("billing." + item)}</Text>
              {connected && <Text style={[s.muted, { color: c.green }]}>
                {settings.data?.enabled ? copy("invoicing.connected") : t("billing.paused")}
              </Text>}
            </View>
            <ChevronRight color={c.muted} size={16} />
          </View>
        </MotionPressable>;
      })}
    </View>
    <Text style={[s.muted, { marginTop: tablet ? 30 : 36 }]}>{t("billing.hint")}</Text>
  </>;
  return <StudioBackBoundary {...back} enabled={active}>
    <KeyboardAvoidingView testID="flow-invoicing" style={{ flex: 1, backgroundColor: c.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={{ flex: 1, flexDirection: "row", paddingHorizontal: pad, paddingTop: offset, paddingBottom: foot, gap: desktop ? 37 : 26 }}>
        {wide && <ScrollView showsVerticalScrollIndicator={false} style={{ width: Math.min(desktop ? 378 : 328, width * .31), flexGrow: 0 }}
          contentContainerStyle={{ minHeight: height - offset - foot }}>
          <HubNavigation current="invoicing" account={account || t("account")} open={open} overview={onOverview} close={back.back} disabled={action.busy} hideBack={!provider} />
        </ScrollView>}
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={[s.line, { minHeight: wide ? 88 : 61, gap: 12, alignItems: "flex-start" }]}>
            {!wide && <FlowBack onPress={back.back} />}
            <View style={{ flex: 1, paddingBottom: 8, gap: 4 }}>
              <Text accessibilityRole="header" style={[s.heading, { fontSize: desktop ? 37 : wide ? 33 : 23 }]}>
                {provider ? name(provider) : copy("invoicing.title")}
              </Text>
              <Text style={s.muted}>{labels.buyerInvoices}</Text>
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
          {!provider && <Action secondary title={t("billing.view")} icon={FileText} testID="flow-billing-documents"
            style={{ minHeight: 54, borderRadius: 28, backgroundColor: "#24242A" }} onPress={invoices} />}
        </View>
      </View>
      {wide && dock}
    </KeyboardAvoidingView>
  </StudioBackBoundary>;
}

export function FlowInvoicing(props: Props) {
  const { user } = useAuth("account");
  if (!user || (user.role !== "organizer" && user.role !== "admin")) return <FlowBack onPress={props.exit} />;
  return <Workspace key={JSON.stringify([user.id, user.role])} id={user.id} account={user.username || ""} {...props} />;
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 15 },
  link: { minHeight: 44, justifyContent: "center" },
  box: { borderWidth: 1, borderColor: c.line, borderRadius: 19, overflow: "hidden", backgroundColor: c.panel },
  heading: { color: c.ink, fontSize: 20, fontWeight: "700", letterSpacing: -.85, flexShrink: 1 },
  label: { color: c.ink, fontSize: 15, fontWeight: "600", lineHeight: 20, letterSpacing: -.4, flexShrink: 1 },
  muted: { color: c.muted, fontSize: 13.5, lineHeight: 18, letterSpacing: -.23, flexShrink: 1 },
});

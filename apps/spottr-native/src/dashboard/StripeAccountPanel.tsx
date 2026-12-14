import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { ArrowUpRight, Building2, ChevronRight, CircleHelp, CreditCard, FileText, Landmark, RefreshCw, Unplug, Wallet, type LucideIcon } from "lucide-react-native";
import { accountApi } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { Feedback, Loading, useOpenLink } from "../ui/common";
import { useAction, useDashboardQuery } from "./common";
import { AGREEMENT_VERSION, type OrganizerProfile } from "./data";
import { useOrganizerFlow } from "./useOrganizerFlow";
import { studioCopy } from "@packages/app-core/dashboard/financialStudio";
import { studioStripeAccount } from "@packages/app-core/studio/finance";
import { AppModal } from "../ui/AppModal";
import { Company, type CompanyDraft } from "./DashboardCompany";
import { OrganizerAgreement } from "./OrganizerDocuments";
import { useStudioDesktop } from "../studio/useStudioDesktop";
import { FlowButton } from "../studio/FlowControls";
import { flowColors as c } from "../studio/flowTheme";

export function StripeAccountPanel({
  profile: company,
  loading: profileLoading,
  error: profileError,
  onRetry: retryProfile,
  onCompany,
  onAgreement,
  onStripeInfo,
  returning,
}: {
  profile?: OrganizerProfile;
  loading: boolean;
  error: boolean;
  onRetry(): void;
  onCompany(): void;
  onAgreement(): void;
  onStripeInfo(): void;
  returning?: boolean;
}) {
  const { copy, language } = usePreferences();
  const labels = studioCopy(language);
  const action = useAction();
  const flow = useOrganizerFlow();
  const link = useOpenLink();
  const [disconnect, setDisconnect] = useState(false);
  const desktop = useStudioDesktop();
  const [dialog, show] = useState<"company" | "agreement" | "companyAgreement">();
  const [draft, setDraft] = useState<CompanyDraft>();
  const [saving, setSaving] = useState(false);
  const showCompany = desktop ? () => show("company") : onCompany;
  const showAgreement = desktop ? () => show("agreement") : onAgreement;
  const closeDialog = () => {
    if (dialog === "companyAgreement") return show("company");
    setDraft(undefined);
    show(undefined);
  };
  const [wide, setWide] = useState(false);
  const { fontScale } = useWindowDimensions();
  const busy = flow.busy || action.busy;
  const refresh = () => void flow.refresh({ flow: "connect" });
  useEffect(() => {
    if (returning) refresh();
  }, [returning]);
  const linked = Boolean(company?.stripeAccountId);
  const status = useDashboardQuery<OrganizerProfile>("/dashboard/stripe/status", linked);
  // Only the status endpoint verifies the current dashboard and responsibilities.
  const profile = linked ? status.data : company;
  const loading = profileLoading || (linked && status.isPending);
  const error = profileError || (linked && (status.isError || profile?.stripeAccountId !== company?.stripeAccountId));
  const onRetry = () => {
    retryProfile();
    if (linked) void status.refetch();
  };
  const state = studioStripeAccount(profile, AGREEMENT_VERSION);

  const connect = () =>
    void flow.start(async () => {
      const result = await accountApi<{ url: string }>(
        `/dashboard/stripe/account-link?client=${flow.client}`,
        { method: "POST" },
      );
      return { url: result.url, expected: { flow: "connect" } };
    });
  const open = () => void action.run(
    () => accountApi<{ url: string }>("/dashboard/stripe/login-link", { method: "POST" }),
    undefined, result => void link.open(result.url),
  );
  const actions = {
    company: [Building2, showCompany], agreement: [FileText, showAgreement],
    connect: [ArrowUpRight, connect], resume: [ArrowUpRight, connect], open: [ArrowUpRight, open],
  } as const satisfies Record<typeof state.action, readonly [LucideIcon, () => void]>;
  const [Icon, onPress] = actions[state.action];

  if (loading) return <Loading />;
  if (error || (profile?.verificationStatus === "approved" && !profile.isVerified))
    return <Feedback title={copy("dashboard.paymentsStatusFailed")} retry={onRetry} />;

  const capability = (Glyph: LucideIcon, label: string, enabled: boolean) => (
    <View style={s.row}>
      <Glyph size={19} color={c.pink} />
      <Text style={s.label}>{label}</Text>
      <Text style={[s.value, enabled && s.enabled]}>{enabled ? labels.enabled : labels.disabled}</Text>
    </View>
  );
  const item = (id: string, Glyph: LucideIcon, label: string, press: () => void, danger = false) => (
    <Pressable testID={"stripe-" + id} accessibilityRole="button" disabled={busy} onPress={press}
      style={({ pressed }) => [s.row, pressed && { opacity: .7 }]}>
      <Glyph size={19} color={c.pink} />
      <Text style={[s.label, danger && { color: c.pink }]}>{label}</Text>
      {!danger && <ChevronRight size={16} color={c.muted} />}
    </Pressable>
  );
  return (
    <View testID="stripe-account-panel" style={s.page}
      onLayout={({ nativeEvent }) => setWide(nativeEvent.layout.width >= 640 * Math.max(1, fontScale))}>
      <View style={[s.panel, s.summary, wide && s.horizontal]}>
        <View style={s.identity}>
          <View style={s.mark}><Wallet size={24} color={c.pink} /></View>
          <View style={{ flex: 1, gap: 5 }}>
            <Text style={s.name}>{state.name || copy("dashboard.stripePayments")}</Text>
            <Text accessibilityLiveRegion="polite" style={[s.description, state.status === "active" && s.enabled]}>
              {state.status === "reconnect" ? copy("dashboard.reconnectExpress") : copy("studioFlow.stripeAccount.status." + state.status)}
            </Text>
            {state.reconnect && !state.accepted && <Text style={s.description}>{copy("dashboard.reconnectExpress")}</Text>}
          </View>
        </View>
        <FlowButton id={"stripe-" + state.action} icon={Icon} disabled={busy} onPress={onPress} squircle stacked
          label={copy("studioFlow.stripeAccount.action." + state.action)}
          compactStyle={{ minHeight: 48, paddingHorizontal: 20, ...(wide && { maxWidth: "48%" }) }} />
      </View>
      <View style={[s.groups, wide && { flexDirection: "row" }]}>
        {state.linked && (
          <View style={[s.panel, wide && s.column]}>
            <View style={s.heading}>
              <Text accessibilityRole="header" style={s.title}>{copy("studioFlow.ledger.payments")}</Text>
              <Pressable testID="stripe-refresh" accessibilityLabel={copy("studioFlow.stripeAccount.refresh")}
                accessibilityRole="button" disabled={busy} accessibilityState={{ busy: flow.busy }}
                style={({ pressed }) => [s.refresh, (pressed || busy) && { opacity: .55 }]} onPress={refresh}>
                <RefreshCw size={17} color={c.ink} />
              </Pressable>
            </View>
            {capability(CreditCard, labels.charges, !!profile?.stripeChargesEnabled)}
            <View style={s.divider} />
            {capability(Landmark, labels.transfers, !!profile?.stripePayoutsEnabled)}
          </View>
        )}
        <View style={[s.panel, wide && s.column]}>
          <View style={s.heading}>
            <Text accessibilityRole="header" style={s.title}>{copy("studioFlow.stripeAccount.manage")}</Text>
          </View>
          {state.linked && state.action !== "open" && <>
            {item("history", ArrowUpRight, copy("studioFlow.ledger.external"), open)}
            <View style={s.divider} />
          </>}
          {item("info", CircleHelp, copy("dashboard.stripeExplainer"), onStripeInfo)}
          {state.linked ? <>
            <View style={s.divider} />
            {item("disconnect", Unplug, copy("studioFlow.stripeAccount.disconnect"), () => setDisconnect(true), true)}
          </> : state.verified && <>
            <View style={s.divider} />
            {item("details", Building2, copy("studioFlow.profileSettings.company"), showCompany)}
          </>}
        </View>
      </View>
      {!disconnect && action.feedback}
      {flow.error && flow.feedback}
      {link.error && <Text accessibilityRole="alert" style={s.description}>{copy("dashboard.stripeDashboardFailed")}</Text>}
      {dialog && <AppModal open onClose={closeDialog} dismissible={!saving}
        title={copy(dialog === "company" ? "studioFlow.profileSettings.company" : "studioFlow.profileSettings.agreement")}>
        <View testID="stripe-company-dialog" style={{ gap: 14 }}>
          {dialog === "company" ? <>
            <Company profile={company} loading={profileLoading} error={profileError} onRetry={retryProfile}
              draft={draft} onBusyChange={setSaving}
              onAgreement={values => { setDraft(values); show("companyAgreement"); }} />
            {!!company?.fiscalAddress && <Text selectable style={s.description}>{company.fiscalAddress}</Text>}
          </> : <OrganizerAgreement profile={company} loading={profileLoading} error={profileError} onRetry={retryProfile}
            titledPanel onCompany={showCompany} onAccepted={closeDialog} />}
        </View>
      </AppModal>}
      {disconnect && (
        <AppModal open presentation="sheet" title={copy("dashboard.disconnectStripeTitle")} dismissible={!action.busy}
          onClose={() => setDisconnect(false)}
          footer={<FlowButton id="stripe-confirm-disconnect" label={copy("dashboard.confirmDisconnectStripe")}
            onPress={() => void action.run(
              () => accountApi("/dashboard/stripe/account", { method: "DELETE" }),
              "dashboard.stripeDisconnected", () => setDisconnect(false),
            )} icon={Unplug} squircle disabled={action.busy} />}>
          <Text style={s.description}>{copy("dashboard.disconnectStripeHint")}</Text>
          {action.feedback}
        </AppModal>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  page: { gap: 16 },
  panel: { backgroundColor: c.panel, borderRadius: 22, borderCurve: "continuous", paddingHorizontal: 18, paddingVertical: 8 },
  summary: { paddingVertical: 20, gap: 20 },
  horizontal: { flexDirection: "row", alignItems: "center", paddingHorizontal: 22, paddingVertical: 24 },
  identity: { flexDirection: "row", flexGrow: 1, flexShrink: 1, gap: 14, alignItems: "center" },
  mark: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: "#381520" },
  name: { color: c.ink, fontWeight: "700", fontSize: 20, lineHeight: 24, letterSpacing: -.65 },
  description: { color: c.muted, fontSize: 14, lineHeight: 20 },
  groups: { gap: 16 },
  column: { flex: 1, minWidth: 0 },
  heading: { flexDirection: "row", alignItems: "center", minHeight: 52, gap: 10 },
  title: { flex: 1, fontSize: 18, fontWeight: "700", letterSpacing: -.55, color: c.ink },
  refresh: { height: 44, width: 44, borderRadius: 22, backgroundColor: "#29292F", alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", gap: 12, alignItems: "center", minHeight: 58, paddingVertical: 12 },
  label: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: "500", letterSpacing: -.3, color: c.ink },
  value: { color: c.muted, fontSize: 14, lineHeight: 19, maxWidth: "42%" },
  enabled: { color: c.green },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 31, backgroundColor: c.line },
});

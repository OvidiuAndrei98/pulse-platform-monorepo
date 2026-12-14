import React, { useState } from "react";
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View, type ViewStyle } from "react-native";
import { ArrowLeft, Languages, Laptop, LogOut, Pencil, KeyRound, Building2, ChevronRight, FileText, Megaphone, MonitorSmartphone, ReceiptText, Settings, Settings2, ShieldCheck, ShoppingBag, UsersRound, Wallet, type LucideIcon } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { Company, type CompanyDraft } from "../dashboard/DashboardCompany";
import { OrganizerAgreement } from "../dashboard/OrganizerDocuments";
import { useNavbarScroll } from "../navigation/useNavbarScroll";
import { dashboardApi, useAction } from "../dashboard/common";
import { AGREEMENT_VERSION } from "../dashboard/data";
import { ApiError } from "../data/http";
import { AppModal, AppSideMenu } from "../ui/AppModal";
import { ProfileSettingsRow } from "../profile/ProfileSettingsRow";
import { profilePanel, settingsStyles } from "../profile/settingsStyles";
import { MotionPressable } from "../ui/MotionPressable";
import { DesktopTableRow } from "./DesktopTableRow";
import { Text } from "../ui/Text";
import { Feedback } from "../ui/common";
import { usePreferences } from "../usePreferences";
import { RoundControl, useFlowText } from "./FlowControls";
import { AccountActions, EditPublicProfile, ProfileAvatar, SignOut } from "./FlowProfileActions";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";
import { desktopLedger } from "@packages/app-core/studio/finance";
import { d, ledgerInset } from "./DesktopLedger";
import { useStudioDesktop } from "./useStudioDesktop";
import { accessLost } from "./useOperations";

type Props = {
  account: string;
  active?: boolean;
  tools: boolean;
  open(page: "team" | "purchases" | "promotions" | "finance" | "invoicing"): void;
  close(): void;
  admin?(): void;
};
type Panel = "logout" | "settings" | "edit" | "company" | "agreement" | "companyAgreement" | "devices" | "actions";
type Item = { key: string; tint: string; icon: LucideIcon; title: string; value?: string; loading?: boolean; onPress(): void };

const groupStyle = Platform.OS === "web"
  ? { ...profilePanel, cornerShape: "superellipse(1.5)" } as ViewStyle
  : profilePanel;

function Rows({ items }: { items: Item[] }) {
  return <View style={groupStyle}>
    {items.map(({ key, icon, tint, title, value, loading, onPress }, i) =>
      <ProfileSettingsRow key={key} testID={(["purchases", "invoicing", "finance", "promotions"].includes(key) ? "flow-hub-" : "flow-profile-") + key} separator={i > 0}
        icon={icon} tileColor={tint} title={title} value={loading ? undefined : value} onPress={onPress}
        trailing={loading ? <ActivityIndicator size="small" color={c.muted} /> : undefined} />)}
  </View>;
}

export function useStudioProfile(active: boolean) {
  const { user } = useAuth("account");
  const organizer = user?.role === "admin" || user?.role === "organizer";
  const id = user?.id;
  return useQuery({
    queryKey: ["dashboard", id, "/dashboard/organizer/profile/" + id],
    enabled: active && organizer && !!id,
    retry: (count, error) => !accessLost(error) && count < 1,
    queryFn: async ({ signal }) => {
      try {
        const result = await dashboardApi.profile(id!, signal);
        if (result.userId !== id) throw new Error("WRONG_STUDIO_ACCOUNT");
        return result;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });
}

export function FlowProfile({ account, tools, close, admin, open, active = true }: Props) {
  const { user, controller } = useAuth("account");
  const { t } = useFlowText();
  const { copy, language, setLanguage } = usePreferences();
  const expandedLayout = useStudioDesktop();
  const lang = useAction();
  const { wide, desktop, width, pad, top, bottom } = useFlowLayout();
  const [panel, show] = useState<Panel>();
  const [companyDraft, setCompanyDraft] = useState<{ account: string; values: CompanyDraft }>();
  const dismiss = () => {
    if (panel === "companyAgreement") return show("company");
    setCompanyDraft(undefined);
    show(undefined);
  };
  const navbar = useNavbarScroll();
  const organizer = user?.role === "admin" || user?.role === "organizer";
  const id = user?.id;
  const profile = useStudioProfile(active);
  if (!organizer || !user) return null;
  const record = profile.isError || profile.data?.userId !== user.id ? undefined : profile.data;
  const verified = !!record?.isVerified && record.verificationStatus === "approved";
  const accepted = record?.organizerAgreementVersion === AGREEMENT_VERSION;
  const status = verified ? "verified" : record?.verificationStatus;
  const retry = () => void profile.refetch();
  const common = { profile: record, loading: profile.isPending, error: profile.isError, onRetry: retry };
  const inCompany = panel === "company";
  const agreement = panel === "agreement" || panel === "companyAgreement";
  const label = (name: string) => t("profileSettings." + name);
  const organization: Item[] = [
    { key: "company", title: label("company"), icon: FileText, tint: "#42adff", loading: profile.isPending,
      value: status && status !== "approved" ? label(status) : undefined, onPress: () => show("company") },
    { key: "agreement", title: label("agreement"), icon: ShieldCheck, tint: "#53d98a", loading: profile.isPending,
      value: accepted ? label("accepted") : undefined, onPress: () => show("agreement") },
  ];
  const personal: Item[] = [
    { key: "devices", title: label("devices"), icon: MonitorSmartphone, tint: "#bf9aff", value: label("device"), onPress: () => show("devices") },
    { key: "actions", title: t("hub.actions"), icon: Settings2, tint: "#bac2d0", onPress: () => show("actions") },
  ];
  const workspace: Item[] = [
    ...(tools ? [{ key: "team", title: t("railTeam"), icon: UsersRound, tint: c.pink, onPress: () => open("team") }] : []),
    { key: "promotions", title: t("hub.promotions"), icon: Megaphone, tint: c.pink, onPress: () => open("promotions") },
    { key: "finance", title: t("hub.finance"), icon: Wallet, tint: c.pink, onPress: () => open("finance") },
  ];
  const billing: Item[] = [
    { key: "invoicing", title: t("hub.invoicing"), icon: ReceiptText, tint: c.pink, onPress: () => open("invoicing") },
    { key: "purchases", title: t("hub.purchases"), icon: ShoppingBag, tint: c.pink, onPress: () => open("purchases") },
  ];
  const adminAction = user.role === "admin" ? admin : undefined;
  const section = (name: string, items: Item[]) => <View style={wide && { flex: 1, minWidth: 0 }}>
    <Text accessibilityRole="header" style={settingsStyles.section}>{name}</Text>
    <Rows items={items} />
  </View>;
  const settings = <>
    {section(label("organization"), organization)}
    {profile.isError && <Feedback compact title={copy("feedback.loadFailed")} retry={retry} />}
    {section(label("account"), personal)}
    {__DEV__ && React.createElement(require("../dev/TouchSetting").TouchSetting)}
  </>;
  const words = desktopLedger(language);
  const changeLanguage = () => {
    const next = language === "ro" ? "en" : "ro";
    void lang.run(() => controller.update({ preferredLanguage: next }), undefined, updated => {
      if (updated?.preferredLanguage === next) setLanguage(next);
    });
  };
  const entry = (key: string, Icon: LucideIcon, label: string, press: () => void, value?: string, success = false, first = false) =>
    <DesktopTableRow inset={21} first={first} onPress={press} testID={"flow-profile-" + key} disabled={key === "language" && lang.busy}
      style={{ gap:16, minHeight:73, paddingVertical:12 }}>
      <Icon color={c.pink} size={19} /><Text style={[d.strong, d.float]}>{label}</Text>
      {!!value && <Text style={[d.cell, success && { color:"#50edcb" }]}>{value}</Text>}
      <ChevronRight color={c.muted} size={14} />
    </DesktopTableRow>;
  return <View testID="flow-profile" style={{ flex: 1 }}>
    {expandedLayout ?
      <ScrollView {...studioScrollProps} testID="flow-hub" showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal:ledgerInset(width,pad), paddingTop:Math.max(23, top-11), paddingBottom:bottom }}>
        <View style={d.head}><Text accessibilityRole="header" style={d.title}>{t("railSettings")}</Text></View>
        <MotionPressable testID="flow-profile-edit" accessibilityRole="button" onPress={() => show("edit")}
          style={[d.panel,d.line,{paddingVertical:26,paddingHorizontal:23,gap:17}]}>
          <ProfileAvatar compact account={account} uri={user.avatarUrl} />
          <View style={[d.float,{gap:6}]}>
            <Text style={d.heading}>{account}</Text>
            <Text style={d.cell}>{t("organizer")}</Text>
          </View>
          <View style={[d.line,d.action,{backgroundColor:"#26262C",paddingHorizontal:18,gap:7}]}>
            <Pencil size={15} color={c.ink} /><Text style={d.strong}>{label("edit")}</Text>
          </View>
        </MotionPressable>
        <View style={{ flexDirection:width >= 1040 ? "row":"column", gap:20, marginTop:37 }}>
          <View style={[width >= 1040 && d.float, { gap:20 }]}>
            <Text accessibilityRole="header" style={d.heading}>{label("organization")}</Text>
            <View style={[d.panel,{overflow:"hidden"}]}>
              {entry("company", Building2, label("company"), () => show("company"), organization[0]?.value, verified, true)}
              {entry("agreement", FileText, label("agreement"), () => show("agreement"), organization[1]?.value, accepted)}
            </View>
            {profile.isError && <Feedback compact title={copy("feedback.loadFailed")} retry={retry} />}
          </View>
          <View style={[width >= 1040 && d.float, { gap:20 }]}>
            <Text accessibilityRole="header" style={d.heading}>{label("account")}</Text>
            <View style={[d.panel,{overflow:"hidden"}]}>
              {entry("language", Languages, copy("profile.language"), changeLanguage, copy(language === "ro" ? "profile.romanian" : "profile.english"), false, true)}
              {entry("devices", Laptop, label("device"), () => show("devices"), words.signedIn)}
              {entry("actions", KeyRound, words.password, () => show("actions"))}
              {entry("close", ArrowLeft, t("hub.spottr"), close)}
              {entry("signout", LogOut, copy("dashboardNav.logout"), () => show("logout"))}
            </View>
            {lang.feedback}
          </View>
        </View>
        {__DEV__ && React.createElement(require("../dev/TouchSetting").TouchSetting)}
      </ScrollView> :
      <ScrollView {...studioScrollProps} {...navbar} testID="flow-hub" showsVerticalScrollIndicator={false}
        style={Platform.OS === "web" && !wide ? { scrollPaddingBottom: bottom } as ViewStyle : undefined}
        contentContainerStyle={{ paddingHorizontal: pad, paddingTop: top, paddingBottom: bottom }}>
        <View style={[s.line, { justifyContent: "space-between", minHeight: 44, marginBottom: 24 }]}>
          <Text style={[s.title, desktop && { fontSize: 34 }]} accessibilityRole="header">{t(wide ? "railSettings" : "studio")}</Text>
          {!wide && <RoundControl label={t("railSettings")} id="flow-profile-settings" icon={Settings} onPress={() => show("settings")} />}
        </View>
        <MotionPressable accessibilityRole="button" testID="flow-profile-edit" onPress={() => show("edit")}
          style={[groupStyle, s.line, { padding: wide ? 22 : 18, gap: 14 }]}>
          <ProfileAvatar compact account={account} uri={user.avatarUrl} />
          <View style={{ flex: 1, gap: 5 }}>
            <Text style={s.name}>{account}</Text>
            <Text style={s.subtitle}>{t("organizer")}</Text>
          </View>
          {wide && <Text style={s.edit}>{label("edit")}</Text>}
          <ChevronRight size={16} color="#878795" />
        </MotionPressable>
        <View style={wide && { flexDirection: "row", gap: 16 }}>
          {section(t("hub.workspace"), workspace)}
          {section(wide ? t("hub.organize") : t("account"), billing)}
        </View>
        {wide && panel !== "settings" && <View style={{ flexDirection: "row", gap: 16 }}>{settings}</View>}
        <View style={[groupStyle, { marginTop: 24 }]}>
          <ProfileSettingsRow testID="flow-profile-close" icon={ArrowLeft} tileColor={c.pink}
            title={t("hub.spottr")} onPress={close} trailing={false} />
          <ProfileSettingsRow testID="flow-profile-signout" icon={LogOut} tileColor="#f87171" danger separator
            title={copy("dashboardNav.logout")} onPress={() => show("logout")} trailing={false} />
        </View>
      </ScrollView>}
      {panel === "logout" && <AppModal open presentation="sheet" title={copy("dashboardNav.logout")} onClose={dismiss}>
        <SignOut close={close} cancel={dismiss} />
      </AppModal>}
      {panel === "settings" && <AppModal presentation="sheet" open onClose={dismiss} title={t("railSettings")}>
        <View style={{ paddingBottom: 16 }}>{settings}</View>
      </AppModal>}
      {panel === "edit" && <EditPublicProfile key={user.id} dismiss={dismiss} />}
      {(panel === "actions" || panel === "devices") && <AccountActions compact={expandedLayout} key={user.id} devices={panel === "devices"}
        dismiss={dismiss} close={close} admin={adminAction} />}
      {agreement && expandedLayout ? <AppSideMenu open key={user.id + panel} title={label("agreement")} onClose={dismiss}>
        <OrganizerAgreement {...common} titledPanel onCompany={() => show("company")} onAccepted={dismiss} />
      </AppSideMenu> : (inCompany || agreement) && <AppModal key={user.id + panel} presentation="sheet" open title={label(agreement ? "agreement" : "company")} onClose={dismiss}>
        {inCompany && <View style={{ gap: 14 }}>
          <Company {...common} inSheet={width < 700} draft={companyDraft?.account === user.id ? companyDraft.values : undefined}
            onAgreement={values => { setCompanyDraft({ account: user.id, values }); show("companyAgreement"); }} />
          {!!record?.fiscalAddress && <Text selectable style={s.subtitle}>{record.fiscalAddress}</Text>}
        </View>}
        {agreement && <OrganizerAgreement {...common} onCompany={() => show("company")} onAccepted={dismiss} onHome={close} />}
      </AppModal>}
    </View>;
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  title: { color: c.ink, fontSize: 29, lineHeight: 39, fontWeight: "700", letterSpacing: -.99 },
  subtitle: { color: c.muted, fontSize: 13, lineHeight: 17, letterSpacing: -.2 },
  name: { color: c.ink, fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -.92 },
  edit: { color: c.pink, fontSize: 15, lineHeight: 19, fontWeight: "600", letterSpacing: -.4 },
});

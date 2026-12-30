import React, { useRef, useState } from "react";
import { Platform, ScrollView, StyleSheet, View, type ViewStyle } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootParamList } from "../navigation/types";
import { clubEntry, clubTools } from "@packages/app-core/venues/domain";
import { useStudioClubs } from "./useStudioClubs";
import { Box, CalendarDays, MapPin, ArrowLeft, Languages, Laptop, LogOut, KeyRound, Building2, FileText, Megaphone, ReceiptText, ShieldCheck, ShoppingBag, UsersRound, Wallet } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { Company, type CompanyDraft } from "../dashboard/DashboardCompany";
import { OrganizerAgreement } from "../dashboard/OrganizerDocuments";
import Animated, { useAnimatedRef, useAnimatedStyle, useScrollOffset, useSharedValue } from "react-native-reanimated";
import { BlurTargetView, BlurView } from "expo-blur";
import { pageLayout } from "../ui/pageLayout";
import { useReducedTransparencyPreference } from "../ui/useReducedTransparencyPreference";
import { useNavbarScroll } from "../navigation/useNavbarScroll";
import { StudioTabActive } from "./StudioTabPane";
import { dashboardApi, useAction } from "../dashboard/common";
import { AGREEMENT_VERSION } from "../dashboard/data";
import { ApiError } from "../data/http";
import { AppModal, AppSideMenu } from "../ui/AppModal";
import { accountSections } from "./AccountSections";
import { Text } from "../ui/Text";
import { Feedback } from "../ui/common";
import { usePreferences } from "../usePreferences";
import { useFlowText } from "./FlowControls";
import { AccountActions, EditPublicProfile, ProfileAvatar, SignOut } from "./FlowProfileActions";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";
import { brief as b } from "./EventBrief";
import { financeOverviewCopy, desktopLedger } from "@packages/app-core/studio/finance";
import { useStudioDesktop } from "./useStudioDesktop";
import { accessLost } from "./useOperations";

type Props = {
  account: string;
  tools: boolean;
  documents(): void;
  open(page: "team" | "purchases" | "promotions" | "finance" | "invoicing"): void;
  close(): void;
  admin?(): void;
};
type Panel = "logout" | "edit" | "company" | "agreement" | "companyAgreement" | "devices" | "actions";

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

// The big heading scrolls with the account. Its small counterpart is visual only.
// Observe the native offset separately so the dock keeps its own drag/momentum handlers.
function SettingsScroll({ title, children }: { title: string; children: React.ReactNode }) {
  const { top, bottom, pad, wide } = useFlowLayout();
  const desktop = useStudioDesktop();
  const active = React.useContext(StudioTabActive);
  const navbar = useNavbarScroll(active);
  const list = useAnimatedRef<ScrollView>();
  const target = useRef<React.ComponentRef<typeof BlurTargetView>>(null);
  const y = useScrollOffset(desktop ? null : list);
  const titleHeight = useSharedValue(b.title.lineHeight);
  const matte = useReducedTransparencyPreference();
  const large = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, Math.max(0, (y.value / titleHeight.value - .4) / .42)),
  }));
  const compact = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, (y.value / titleHeight.value - .7) / .45)),
  }));
  const header = pageLayout.headerHeight;
  const content = <ScrollView {...studioScrollProps} {...(!desktop && navbar)} scrollsToTop={active} ref={list} testID="flow-hub"
    showsVerticalScrollIndicator={false}
    style={Platform.OS === "web" && !wide ? { scrollPaddingBottom: bottom } as ViewStyle : undefined}
    contentContainerStyle={[b.stack, { paddingHorizontal: pad, paddingTop: top, paddingBottom: bottom }]}>
    {desktop ? <Text style={b.title} accessibilityRole="header">{title}</Text> :
      <Animated.View style={[large, { marginBottom: 12 - b.stack.gap }]} testID="studio-settings-heading"
        onLayout={({ nativeEvent: { layout } }) => { if (layout.height) titleHeight.value = layout.height; }}>
        <Text style={b.title} accessibilityRole="header">{title}</Text>
      </Animated.View>}
    {children}
  </ScrollView>;
  if (desktop) return content;
  return <>
    <BlurTargetView ref={target} style={{ flex: 1 }}>{content}</BlurTargetView>
    <Animated.View aria-hidden pointerEvents="none" testID="studio-settings-compact"
      style={[s.compact, { paddingTop: top }, matte && { backgroundColor: c.bg }, compact]}>
      {!matte && <BlurView tint="dark" intensity={36} blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus"
        style={StyleSheet.absoluteFill} />}
      <View style={[s.bar, { minHeight: header }]}>
        <Text style={s.compactTitle}>{title}</Text>
      </View>
      <View style={s.divider} />
    </Animated.View>
  </>;
}

export function FlowProfile(props: Props) {
  const active = React.useContext(StudioTabActive);
  const { data, isError, isPending, refetch } = useStudioProfile(active);
  return <ProfileContent {...props} data={data} isError={isError} isPending={isPending} refetch={refetch} />;
}

type ProfileData = Pick<ReturnType<typeof useStudioProfile>, "data" | "isError" | "isPending" | "refetch">;

const ProfileContent = React.memo(function ProfileContent({
  account, tools, documents, close, admin, open, ...profile
}: Props & ProfileData) {
  const { user, controller } = useAuth("account");
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  const clubs = useStudioClubs(user?.id, React.useContext(StudioTabActive));
  const { t } = useFlowText();
  const { copy, language, setLanguage } = usePreferences();
  const clubLabel = clubEntry(clubs.data?.account, user?.id ?? "", language === "ro", true);
  const expandedLayout = useStudioDesktop();
  const { AccountGroup, AccountRow } = accountSections(expandedLayout);
  const lang = useAction();
  const { width } = useFlowLayout();
  const [panel, show] = useState<Panel>();
  const [companyDraft, setCompanyDraft] = useState<{ account: string; values: CompanyDraft }>();
  const dismiss = () => {
    if (panel === "companyAgreement") return show("company");
    setCompanyDraft(undefined);
    show(undefined);
  };
  const organizer = user?.role === "admin" || user?.role === "organizer";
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
  const finance = financeOverviewCopy(language);
  const adminAction = user.role === "admin" ? admin : undefined;
  const words = desktopLedger(language);
  const changeLanguage = () => {
    const next = language === "ro" ? "en" : "ro";
    void lang.run(() => controller.update({ preferredLanguage: next }), undefined, updated => {
      if (updated?.preferredLanguage === next) setLanguage(next);
    });
  };
  const columns = expandedLayout && width >= 1040;
  return <View testID="flow-profile" style={{ flex: 1 }}>
      <SettingsScroll title={t("railSettings")}>
        <AccountGroup title={expandedLayout ? copy("nav.profile") : undefined}>
          <AccountRow first testID="flow-profile-edit" image={<ProfileAvatar compact account={account} uri={user.avatarUrl} />}
            title={account} detail={user.email} value={expandedLayout ? label("edit") : undefined} onPress={() => show("edit")} />
        </AccountGroup>
        <View style={[b.stack, columns && b.columns]}>
          <View style={[b.stack, columns && s.column]}>
            {!expandedLayout && <AccountGroup title={t("hub.workspace")}>
              {tools && <AccountRow first testID="flow-profile-team" icon={UsersRound} title={t("railTeam")} onPress={() => open("team")} />}
              <AccountRow first={!tools} testID="flow-hub-promotions" icon={Megaphone} title={t("hub.promotions")} onPress={() => open("promotions")} />
              <AccountRow testID="flow-hub-finance" icon={Wallet} title={t("hub.finance")} onPress={() => open("finance")} />
            </AccountGroup>}
            {clubs.data?.memberships.map(({ venue, role }) =>
              <AccountGroup key={venue.id} title={venue.name}>
                {clubTools(role, language === "ro").map(({ key, title }, index) =>
                  <AccountRow key={key} first={index === 0} testID={"club-" + key} title={title}
                    icon={{ requests: CalendarDays, design: Box, team: UsersRound, profile: Building2 }[key]}
                    onPress={() => navigation.navigate("Clubs", { workspace: venue.id, tool: key })} />)}
              </AccountGroup>)}
            <AccountGroup title={finance.billing}>
              <AccountRow first testID="flow-hub-invoicing" icon={ReceiptText} title={t("hub.invoicing")} onPress={() => open("invoicing")} />
              <AccountRow testID={expandedLayout ? "flow-hub-documents" : "flow-profile-documents"} icon={FileText}
                title={finance.all} onPress={documents} />
              <AccountRow testID="flow-hub-purchases" icon={ShoppingBag} title={t("hub.purchases")} onPress={() => open("purchases")} />
            </AccountGroup>
            <AccountGroup title={label("organization")}>
              {clubLabel && <AccountRow first testID="studio-clubs" icon={MapPin} title={clubLabel}
                onPress={() => navigation.navigate("Clubs", { from: "studio" })} />}
              <AccountRow first={!clubLabel} testID="flow-profile-company" icon={Building2} tint="#42adff" title={label("company")}
                value={status && status !== "approved" ? label(status) : undefined} success={verified} onPress={() => show("company")} />
              <AccountRow testID="flow-profile-agreement" icon={ShieldCheck} tint="#53d98a" title={label("agreement")}
                value={accepted ? label("accepted") : undefined} success={accepted} onPress={() => show("agreement")} />
              {profile.isError && <Feedback compact title={copy("feedback.loadFailed")} retry={retry} />}
            </AccountGroup>
          </View>
          <View style={[b.stack, columns && s.column]}>
            <AccountGroup title={label("account")}>
              <AccountRow first testID="flow-profile-language" icon={Languages} tint="#42adff" title={copy("profile.language")}
                value={copy(language === "ro" ? "profile.romanian" : "profile.english")} disabled={lang.busy} onPress={changeLanguage} />
              <AccountRow testID="flow-profile-devices" icon={Laptop} tint="#bf9aff" title={label("devices")}
                value={label("device")} onPress={() => show("devices")} />
              <AccountRow testID="flow-profile-actions" icon={KeyRound} tint="#bac2d0" title={words.password} onPress={() => show("actions")} />
              {__DEV__ && React.createElement(require("../dev/TouchSetting").TouchSetting, { inline: true })}
              {lang.feedback}
            </AccountGroup>
            <AccountGroup>
              <AccountRow first testID="flow-profile-close" icon={ArrowLeft} hideChevron title={t("hub.spottr")} onPress={close} />
              <AccountRow testID="flow-profile-signout" icon={LogOut} tint="#f87171" danger hideChevron title={copy("dashboardNav.logout")} onPress={() => show("logout")} />
            </AccountGroup>
          </View>
        </View>
      </SettingsScroll>
      {panel === "logout" && <AppModal open presentation="sheet" title={copy("dashboardNav.logout")} onClose={dismiss}>
        <SignOut close={close} cancel={dismiss} />
      </AppModal>}
      {panel === "edit" && <EditPublicProfile key={user.id} dismiss={dismiss} />}
      {(panel === "actions" || panel === "devices") && <AccountActions key={user.id} devices={panel === "devices"}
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
});

const s = StyleSheet.create({
  compact: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: "#07070999" },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: c.line },
  bar: { justifyContent: "center", alignItems: "center" },
  compactTitle: { fontSize: 17, fontWeight: "600", letterSpacing: -.45, color: c.ink },
  column: { flex: 1 },
  subtitle: { color: c.muted, fontSize: 13, lineHeight: 17, letterSpacing: -.2 },
});

import { openAccountPage } from '../navigation/accountNavigation';
import { AccentPressable } from '../ui/AccentPressable';
import { GlassPressable } from '../ui/GlassPressable';
import { SavedEventRows, profilePanel } from '../profile/SavedEventRows';
import { SPOTTR_SUPPORT_EMAIL } from '@packages/app-core/legal/publicLegalDocuments';
import { uploadProfileAvatar } from "../profile/avatar";
import { DeleteAccountSheet } from "../profile/DeleteAccountSheet";
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Pressable as NativePressable,
  StyleSheet,
  Switch,
  Linking,
  View,
} from "react-native";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { MotionPressable as Pressable } from "../ui/MotionPressable";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import {
  Bookmark,
  Camera,
  Check,
  CircleAlert,
  ChevronRight,
  CircleHelp,
  FileText,
  Globe2,
  Lock,
  LogOut,
  Mail,
  QrCode,
  Receipt,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Ticket,
  UserRound,
  ShieldCheck,
  UsersRound,
  type LucideIcon,
} from "lucide-react-native";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import {
  useHiddenCategories,
  PreferencesSheet,
} from "../profile/PreferencesSheet";
import { QuickConnectSheet } from "../profile/QuickConnectSheet";
import { WardrobeCard } from "../wardrobe/WardrobeScreen";
import { ProfileDisclosure, PROFILE_DISCLOSURE_MOTION } from "../profile/ProfileDisclosure";
import { ProfileEmptyState } from '../profile/ProfileEmptyState';
import { ProfileDetailsEditor } from '../profile/ProfileDetailsEditor';
import { FormScrollView } from '../ui/KeyboardForms';
import { TicketSheet } from "../profile/TicketSheet";
import { Text } from "../ui/Text";
import { EventImage, Feedback, Loading } from "../ui/common";
import { colors } from "../ui/theme";
import { WEB_URL } from "../config";
import type { RootParamList } from "../navigation/types";
import { AuthButton, AuthMessage } from "./AuthScreen";
import { useTicketList, useTickets } from "../data/useTickets";
import { ProfileWalletRail } from "../profile/ProfileWalletRail";
import { useWalletPresentation } from "../profile/useWalletPresentation";
import { profileTicketGroups } from "../profile/ticketGroups";
import { useEventClock } from "../data/useEventClock";
import { useNavbarScroll } from '../navigation/useNavbarScroll';
import { nativeCrashReporting } from '../diagnostics/runtime';

const profileGutter=20;
type ProfileAction = "avatar" | "password" | "language" | "privacy" | "details";
type ProfileNotice = { kind: "error" | "success"; key: string };
const actionMessages: Record<ProfileAction, { success?: string; error: string }> = {
  avatar: { error: "profile.imageUploadFailed" },
  password: { success: "profile.resetSent", error: "profile.resetFailed" },
  language: { error: "profile.languageFailed" },
  privacy: { error: "profile.privacyUpdateFailed" },
  details: { error: "profile.updateFailed" },
};

/** Focus changes update fetching and auth without rebuilding the account UI. */
function ProfileActivity({ watchAdmission }: { watchAdmission: boolean }) {
  const focused = useIsFocused(), auth = useAuth('account');
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  useTickets(focused, watchAdmission);
  useQuery({...validationAccessOptions(auth.user?.id),enabled:focused&&!!auth.user});
  useEffect(() => {
    if (focused && auth.ready && !auth.user) navigation.navigate('Auth', { returnTab: 'Profile' });
  }, [focused, auth.ready, auth.user, navigation]);
  return null;
}
function validationAccessOptions(accountId?:string) {
  return {queryKey:['validation-access',accountId],queryFn:async({signal}:{signal:AbortSignal})=>{
    const result=await accountApi<unknown>('/dashboard/ticket-validation/events',{signal});
    if(result===null)return [];
    if(!Array.isArray(result))throw new Error('Invalid validation events');
    return result;
  }};
}

function ProfileSectionHeading({title,testID,action}:{title:string;testID?:string;action?:{label:string;testID:string;onPress:()=>void}}) {
  return <View testID={testID} style={s.sectionHeading}>
    <Text accessibilityRole="header" style={s.section}>{title}</Text>
    {action&&<Pressable testID={action.testID} accessibilityRole="button"
      hitSlop={{top:12,bottom:12,left:6,right:6}} onPress={action.onPress} style={s.seeAll}>
      <Text style={s.more}>{action.label}</Text>
    </Pressable>}
  </View>;
}

function ProfileSavedEvents() {
  const { copy, saved, savedLoading, savedError, retrySaved, actionError } = usePreferences();
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  const explore = () => navigation.navigate('Tabs', { screen: 'Explore' });
  return (<View style={s.profileSection}>
          <ProfileSectionHeading title={copy("userProfile.savedEvents")} testID="profile-saved-heading"
            action={saved.length>4?{label:copy("common.seeAll"),testID:"profile-saved-all",onPress:()=>openAccountPage(navigation,'SavedEvents')}:undefined}/>
          {actionError && <AuthMessage text={copy("feedback.actionFailed")} />}
          {savedLoading ? <Loading /> : savedError ? <Feedback title={copy("feedback.loadFailed")} retry={retrySaved} /> : saved.length ? (
            <SavedEventRows events={saved.slice(0,4)} />
          ) : (
            <ProfileEmptyState testID="profile-empty-saved" icon={Bookmark} title={copy('userProfile.noSavedEvents')} onExplore={explore} />
          )}
        </View>);
}

export function ProfileScreen() {
  const navbarScroll = useNavbarScroll();
  const auth = useAuth('account'),
    { copy, language, setLanguage } = usePreferences('copy');
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>(),
    safe = useSafeAreaInsets();
  const [supportError,setSupportError]=useState(false);
  const [row, setRow] = useState(""),
    [sheet, setSheet] = useState<"preferences" | "connect" | "delete" | null>(
      null,
    );
  const wallet = useWalletPresentation(auth.user?.id);
  const [activeAction, setActiveAction] = useState<ProfileAction | null>(null),
    [notices, setNotices] = useState<Partial<Record<ProfileAction, ProfileNotice>>>({});
  const busy = activeAction !== null;
  const tickets = useTicketList(),
    hidden = useHiddenCategories(),
    pending = useRef(false);
  const now = useEventClock();
  const validationEvents = useQuery({...validationAccessOptions(auth.user?.id),enabled:false});
  useEffect(() => {
    setRow("");
    setSheet(null);
    setNotices({});
  }, [auth.user?.id]);
  const groups = useMemo(() => profileTicketGroups(tickets.data ?? [], 'active', now), [tickets.data, now]);
  if (!auth.ready || !auth.user) return <><ProfileActivity watchAdmission={false} /><Loading /></>;
  const user = auth.user;
  const explore = () => navigation.navigate('Tabs', { screen: 'Explore' });
  const clearNotice = (action: ProfileAction) =>
    setNotices(old => ({ ...old, [action]: undefined }));
  const run = async (action: ProfileAction, operation: () => Promise<unknown>) => {
    if (pending.current) return;
    pending.current = true;
    setActiveAction(action);
    clearNotice(action);
    const token = auth.controller.getToken();
    try {
      const result = await operation();
      // Cancelled image picking and stale session updates are not successful saves.
      if (auth.controller.getToken() !== token || result === false || result === null) return false;
      const successMessage = actionMessages[action].success;
      if (successMessage)
        setNotices(old => ({ ...old, [action]: { kind: "success", key: successMessage } }));
      return true;
    } catch (cause) {
      if (auth.controller.getToken() === token)
        setNotices(old => ({ ...old, [action]: {
          kind: "error",
          key: cause instanceof Error && cause.message.startsWith("profile.")
            ? cause.message : actionMessages[action].error,
        } }));
      return false;
    } finally {
      pending.current = false;
      setActiveAction(null);
    }
  };
  const avatar = () => run("avatar", () => uploadProfileAvatar(auth.controller));
  const selectLanguage = async (next: "ro" | "en") => {
    if (pending.current) return;
    if (next === language) { setRow(""); return; }
    const saved = await run("language", async () => {
      const updated = await auth.controller.update({ preferredLanguage: next });
      if (updated) setLanguage(next);
      return updated;
    });
    if (saved) setRow("");
  };
  const toggle = (key: string) => {
    if (pending.current) return;
    Keyboard.dismiss();
    setRow((old) => (old === key ? "" : key));
  };
  return (
    <>
      <ProfileActivity watchAdmission={!!wallet.presented} />
      <FormScrollView
        {...navbarScroll}
        testID="profile-list"
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1, backgroundColor: "#000" }}
        contentContainerStyle={{
          paddingTop: Math.max(24, safe.top),
          paddingHorizontal: profileGutter,
          paddingBottom: 110,
          gap: 28,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View>
            <View style={s.avatar}>
              {user.avatarUrl ? (
                <EventImage
                  uri={user.avatarUrl}
                  style={StyleSheet.absoluteFill}
                />
              ) : (
                <UserRound color={colors.muted} size={40} />
              )}
            </View>
            <AccentPressable fallback={Pressable}
              testID="profile-avatar-change"
              accessibilityRole="button"
              accessibilityLabel={copy("profile.changeAvatar")}
              accessibilityState={{ disabled: busy, busy: activeAction === 'avatar' }}
              hitSlop={7}
              disabled={busy}
              onPress={() => void avatar()}
              style={s.camera}
            >
              {activeAction === "avatar" ? <ActivityIndicator size="small" color="white" /> : <Camera size={17} color="white" />}
            </AccentPressable>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 7 }}>
            <Text numberOfLines={1} style={{ color: "white", fontWeight: "600", fontSize: 24 }}>
              {user.username}
            </Text>
            <View
              style={{ flexDirection: "row", gap: 6, alignItems: "center" }}
            >
              <Mail size={14} color={colors.muted} />
              <Text
                numberOfLines={1}
                style={{ color: colors.muted, fontSize: 14, flexShrink: 1 }}
              >
                {user.email}
              </Text>
            </View>
            <View style={s.member}>
              <Sparkles size={12} color={colors.accent} />
              <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, flexShrink: 1 }}>
                {copy("userProfile.memberSince", {
                  year: new Date(user.createdAt).getFullYear(),
                })}
              </Text>
            </View>
          </View>
          <GlassPressable fallback={Pressable}
            testID="profile-quick-connect"
            accessibilityRole="button"
            accessibilityLabel={copy("qr.quickConnect")}
            accessibilityHint={copy("qr.showOrScan")}
            onPress={() => setSheet("connect")}
            style={s.quickConnect}
          >
            <QrCode size={20} color={colors.accent} />
          </GlassPressable>
        </View>
        <ProfileFeedback action="avatar" notice={notices.avatar} />
        {auth.storageError && <AuthMessage text={copy("feedback.actionFailed")} />}
        {user.role !== "user" && (
          <Row
            icon={UserRound}
            title={copy("profile.yourAccount")}
            onPress={() => user.role === 'admin' ? navigation.navigate('Admin') : navigation.navigate('Dashboard', { section: 'profile' })}
          />
        )}
        <WardrobeCard />
        {user.role !== 'organizer' && !!validationEvents.data?.length && <Row icon={QrCode} title={copy('userProfile.ticketValidation')} hint={copy('userProfile.validationAccess', { count: validationEvents.data.length })} onPress={() => navigation.navigate('Scanner')}/>}
        <View style={s.profileSection}>
          <ProfileSectionHeading title={copy("tickets.title")} testID="profile-tickets-heading"
            action={{label:copy("common.seeAll"),testID:"profile-tickets-all",onPress:()=>openAccountPage(navigation,'Tickets')}}/>
          {tickets.isPending ? (
            <Loading />
          ) : tickets.isError && !tickets.data ? (
            <Feedback
              title={copy("feedback.loadFailed")}
              retry={() => void tickets.refetch()}
            />
          ) : groups.length ? (
            <ProfileWalletRail key={user.id} owner={user.id} groups={groups} now={now} onOpen={wallet.open} gutter={profileGutter}/>
          ) : (
            <ProfileEmptyState testID="profile-empty-tickets" icon={Ticket}
              title={copy('wallet.noUpcoming')}
              onExplore={explore} />
          )}
          <View style={s.panel}><Row testID="profile-orders" icon={Receipt} tileColor="#ff477e"
            title={copy("orders.title")}
            hint={copy("userProfile.ordersPayments")}
            onPress={() => openAccountPage(navigation, 'Orders')}
          /></View>
        </View>
        <ProfileSavedEvents />
        <View style={s.profileSection}>
          <ProfileSectionHeading title={copy("userProfile.accountSecurity")} testID="profile-account-heading"/>
          <View testID="profile-account-settings" style={s.panel}>
            <Row testID="profile-transfers" icon={Ticket} tileColor="#ffba52" title={copy('outings.transfers')} onPress={()=>navigation.navigate('TicketTransfers')}/>
            <Row
              testID="profile-details-toggle"
              separator
              tileColor="#ff477e"
              icon={UserRound}
              title={copy("userProfile.personalDetails")}
              hint={copy("userProfile.personalDetailsHint")}
              expanded={row === "details"}
              onPress={() => toggle("details")}
            />
            <ProfileDisclosure expanded={row === "details"} testID="profile-details-content">
              <ProfileDetailsEditor key={user.id} initialName={user.username} initialBio={user.bio??''}
                onSave={async details=>{
                  if(pending.current)return;
                  const token=auth.controller.getToken();
                  const saved=await run('details',()=>auth.controller.update(details));
                  return auth.controller.getToken()===token ? !!saved : undefined;
                }}
                onSaved={()=>setRow(current=>current==='details'?'':current)}/>
            </ProfileDisclosure>
            <Row
              testID="profile-password-toggle"
              tileColor="#bf9aff"
              separator
              icon={Lock}
              title={copy("userProfile.changePassword")}
              expanded={row === "password"}
              onPress={() => toggle("password")}
            />
            <ProfileDisclosure expanded={row === "password"} testID="profile-password-content">
              <View style={s.form}>
                <Text style={s.hint}>
                  {copy("profile.resetHint", { email: user.email })}
                </Text>
                <AuthButton
                  testID="profile-password-send"
                  title={copy(activeAction === "password" ? "profile.sending" : "profile.resetPassword")}
                  busy={busy}
                  onPress={() =>
                    void run("password", () =>
                      accountApi("/auth/forgot-password", {
                        method: "POST",
                        body: { email: user.email },
                        token: null,
                      }))
                  }
                />
                <ProfileFeedback action="password" notice={notices.password} />
              </View>
            </ProfileDisclosure>
            <Row
              testID="profile-language-toggle"
              tileColor="#42adff"
              separator
              icon={Globe2}
              title={copy("profile.language")}
              value={language === "ro" ? "Română" : "English"}
              disabled={busy}
              expanded={row === "language"}
              onPress={() => toggle("language")}
            />
            <ProfileDisclosure expanded={row === "language"} testID="profile-language-content">
              <View accessibilityRole="radiogroup" accessibilityLabel={copy("profile.language")} style={s.languageMenu}>
                {(["ro", "en"] as const).map(value => (
                  <NativePressable
                    key={value}
                    testID={`profile-language-${value}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: language === value, disabled: busy }}
                    aria-checked={language === value}
                    disabled={busy}
                    onPress={() => void selectLanguage(value)}
                    style={({ pressed }) => [s.languageOption, language === value && s.settingsSelected, pressed && s.settingsPressed, busy && s.settingsDisabled]}
                  >
                    <Text style={{ color: language === value ? colors.accent : colors.text, fontSize: 14 }}>{value === "ro" ? "Română" : "English"}</Text>
                    {language === value && <Check size={17} color={colors.accent} />}
                  </NativePressable>
                ))}
              </View>
            </ProfileDisclosure>
            {activeAction === "language" && <View style={s.rowFeedback}><Text accessibilityLiveRegion="polite" style={s.hint}>{copy("profile.saving")}</Text></View>}
            {notices.language && <View style={s.rowFeedback}><ProfileFeedback action="language" notice={notices.language} /></View>}
            {user.role === "user" && (
              <Row
                separator
                icon={SlidersHorizontal}
                tileColor="#ff9f3c"
                title={copy("hiddenCategories.preferencesTitle")}
                hint={
                  hidden.data?.length
                    ? copy("hiddenCategories.count", {
                        count: hidden.data.length,
                      })
                    : copy("hiddenCategories.preferencesHint")
                }
                onPress={() => setSheet("preferences")}
              />
            )}
            <Row
              separator
              icon={UsersRound}
              tileColor="#53d98a"
              title={copy("profile.attendancePrivacy")}
              hint={copy(
                user.showAttendancePublicly
                  ? "profile.attendanceVisible"
                  : "profile.attendanceHidden",
              )}
              trailing={
                <Switch
                  testID="profile-privacy-switch"
                  accessibilityLabel={copy("profile.attendancePrivacy")}
                  value={user.showAttendancePublicly}
                  disabled={busy}
                  trackColor={{ true: colors.accent, false: "#333" }}
                  onValueChange={(value) =>
                    void run("privacy", () =>
                      auth.controller.update({ showAttendancePublicly: value }),
                    )
                  }
                />
              }
            />
            {notices.privacy && <View style={s.rowFeedback}><ProfileFeedback action="privacy" notice={notices.privacy} /></View>}
            <Row
              testID="profile-delete-account"
              tileColor="#ff7378"
              separator
              icon={Trash2}
              title={copy("userProfile.deleteAccount")}
              danger
              onPress={() => setSheet("delete")}
            />
          </View>
        </View>
        <View style={s.profileSection}>
          <ProfileSectionHeading title={copy("userProfile.supportLegal")} testID="profile-support-heading"/>
          <View testID="profile-support-settings" style={s.panel}>
            <Row
              testID="profile-help-toggle"
              tileColor="#42adff"
              icon={CircleHelp}
              title={copy("userProfile.helpSupport")}
              hint={copy("userProfile.helpHint")}
              expanded={row === "help"}
              onPress={() => toggle("help")}
            />
            <ProfileDisclosure expanded={row === "help"} testID="profile-help-content">
              <Text style={[s.hint, s.help]}>
                {copy("userProfile.helpText")}
              </Text>
              <Row testID="profile-support-contact" icon={Mail} title={copy('profileWallet.contact')} hint={SPOTTR_SUPPORT_EMAIL} onPress={()=>{setSupportError(false);void Linking.openURL('mailto:'+SPOTTR_SUPPORT_EMAIL).catch(()=>setSupportError(true));}}/>
            </ProfileDisclosure>
            <Row
              separator
              icon={FileText}
              tileColor="#bac2d0"
              title={copy("userProfile.terms")}
              onPress={() => navigation.navigate('Legal', { document: 'terms' })}
            />
            <Row
              separator
              icon={ShieldCheck}
              tileColor="#53d98a"
              title={copy("userProfile.privacy")}
              onPress={() => navigation.navigate('Legal', { document: 'privacy' })}
            />
            {nativeCrashReporting && <CrashReportingSetting reporting={nativeCrashReporting} ro={language === 'ro'} />}
          </View>
        </View>
        {supportError && <AuthMessage text={copy("feedback.actionFailed")} />}
        <NativePressable testID="profile-logout"
          accessibilityRole="button"
          onPress={() => {
            void auth.controller.logout();
            navigation.navigate("Tabs", { screen: "Home" });
          }}
          style={({ pressed }) => [s.panel, s.logout, pressed && s.settingsPressed]}
        >
          <LogOut color="#f87171" size={16} />
          <Text style={{ color: "#f87171", fontSize: 14, fontWeight: "600" }}>
            {copy("userProfile.logout")}
          </Text>
        </NativePressable>
        <Text style={{ color: "#ffffff66", textAlign: "center", fontSize: 10 }}>
          SPOTTR
        </Text>
      </FormScrollView>
      {sheet === "preferences" && (
        <PreferencesSheet key={user.id} onClose={() => setSheet(null)} />
      )}
      {sheet === "connect" && (
        <QuickConnectSheet key={user.id} onClose={() => setSheet(null)} />
      )}
      {sheet === "delete" && <DeleteAccountSheet key={user.id} onClose={() => setSheet(null)} />}
      {wallet.presented && (
        <TicketSheet
          key={wallet.presented.owner+':'+wallet.presented.event.eventId}
          initialId={wallet.presented.id}
          initialMode={wallet.presented.mode}
          event={wallet.presented.event}
          preferUnused={false}
          tickets={(tickets.data ?? []).filter(item => item.eventId === wallet.presented!.event.eventId)}
          onClose={wallet.close}
        />
      )}
    </>
  );
}
function ProfileFeedback({ action, notice }: { action: ProfileAction; notice?: ProfileNotice }) {
  const { copy } = usePreferences();
  if (!notice) return null;
  const color = notice.kind === "error" ? "#f87171" : "#34d399";
  const Icon = notice.kind === "error" ? CircleAlert : Check;
  return (
    <View testID={`profile-${action}-feedback`} style={s.feedback}>
      <Icon size={15} color={color} style={{ marginTop: 2 }} />
      <Text accessibilityRole={notice.kind === "error" ? "alert" : undefined} accessibilityLiveRegion="polite" style={{ color, fontSize: 12, lineHeight: 18, flex: 1 }}>
        {copy(notice.key)}
      </Text>
    </View>
  );
}
function CrashReportingSetting({ reporting, ro }: { reporting: NonNullable<typeof nativeCrashReporting>; ro: boolean }) {
  const state = useSyncExternalStore(reporting.subscribe, reporting.snapshot);
  const title = ro ? 'Trimite rapoarte de crash' : 'Share crash reports';
  const update = (enabled: boolean) => { void reporting.setEnabled(enabled); };
  return <>
    <Row separator icon={CircleAlert} tileColor="#42adff" title={title}
      hint={ro ? 'Opțional, pe acest dispozitiv. Trimite versiunea aplicației, versiunea iOS și cadre tehnice pentru remedierea crashurilor, fără date de cont.'
        : 'Optional, on this device. Shares the app and iOS versions and technical frames to help fix crashes, without account details.'}
      trailing={<Switch testID="profile-native-crash-sharing" accessibilityLabel={title}
        value={state.enabled} disabled={!state.ready || state.busy || state.failed}
        trackColor={{ true: colors.accent, false: '#333' }} onValueChange={update} />} />
    {state.failed && <NativePressable accessibilityRole="button" style={s.rowFeedback}
      onPress={() => state.retryChoice !== undefined ? update(state.retryChoice) : void reporting.initialize()}>
      <Text accessibilityLiveRegion="polite" style={s.hint}>
        {ro ? 'Preferința nu a putut fi salvată sau citită. Încearcă din nou.' : 'The preference could not be saved or read. Try again.'}
      </Text>
    </NativePressable>}
  </>;
}

function Row({
  icon: Icon,
  tileColor,
  value,
  title,
  hint,
  onPress,
  trailing,
  disabled,
  danger,
  expanded,
  separator,
  testID,
}: {
  icon: LucideIcon;
  tileColor?: string;
  value?: string;
  title: string;
  hint?: string;
  onPress?: () => void;
  trailing?: React.ReactNode;
  disabled?: boolean;
  danger?: boolean;
  expanded?: boolean;
  separator?: boolean;
  testID?: string;
}) {
  const rotation = useSharedValue(0);
  useEffect(() => {
    rotation.value = withTiming(expanded ? 90 : 0, PROFILE_DISCLOSURE_MOTION);
    return () => cancelAnimation(rotation);
  }, [expanded, rotation]);
  const chevronMotion = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.value}deg` }] }));
  const foreground = danger ? "#f87171" : colors.text;
  const content = (
    <>
      <View style={tileColor ? s.settingsTile : s.rowIcon}>
        <Icon size={tileColor ? 20 : 19} color={tileColor ?? (danger || expanded ? foreground : colors.muted)} />
      </View>
      <View style={{ flex: 1 }}>
        <Text
          style={[tileColor ? s.settingsLabel : s.rowLabel, { color: foreground }]}
        >
          {title}
        </Text>
        {hint && <Text style={s.hint}>{hint}</Text>}
      </View>
      {value && <Text style={s.settingsValue}>{value}</Text>}
      {trailing ?? <Animated.View style={chevronMotion}><ChevronRight size={16} color={expanded ? colors.accent : colors.muted} /></Animated.View>}
    </>
  );
  return (
    <View>
      {separator && <View style={s.separator} />}
      {onPress ? (
        <NativePressable
          testID={testID}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!disabled, ...(expanded === undefined ? {} : { expanded }) }}
          aria-expanded={expanded}
          onPress={onPress}
          disabled={disabled}
          style={({ pressed }) => [s.row, tileColor && s.settingsRow, expanded && s.settingsSelected, pressed && s.settingsPressed, disabled && s.settingsDisabled]}
        >
          {content}
        </NativePressable>
      ) : (
        <View style={[s.row, tileColor && s.settingsRow]}>{content}</View>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 2,
    borderColor: "#ff004466",
    backgroundColor: "#ffffff0d",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  camera: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  member: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "#ffffff1a",
    backgroundColor: "#ffffff0d",
    paddingHorizontal: 10,
    paddingVertical: 4,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
  },
  profileSection: { gap: 12 },
  section: { flex: 1, fontSize: 18, fontWeight: "600", color: "white" },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  seeAll: { alignSelf: 'stretch', justifyContent: 'center', flexShrink: 0 },
  more: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  hint: { fontSize: 12, lineHeight: 18, color: colors.muted, marginTop: 3 },
  panel: profilePanel,
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: "#38383a", marginLeft: 54, marginRight: 14 },
  settingsRow: { minHeight: 50, paddingVertical: 9, paddingHorizontal: 14 },
  settingsSelected: { backgroundColor: "#252527" },
  settingsPressed: { backgroundColor: "#303032" },
  settingsDisabled: { opacity: 0.5 },
  settingsTile: { width: 28, height: 28, flexShrink: 0, borderRadius: 8, borderCurve: "continuous", backgroundColor: "#121214", alignItems: "center", justifyContent: "center" },
  settingsLabel: { fontSize: 16, lineHeight: 22, fontWeight: "500" },
  settingsValue: { maxWidth: "44%", color: colors.muted, fontSize: 15, textAlign: "right" },
  rowLabel: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
    minHeight: 60,
  },
  rowIcon: {
    width: 20,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  quickConnect: {
    width: 44,
    height: 44,
    flexShrink: 0,
    alignSelf: 'center',
    borderRadius: 22,
    backgroundColor: "#ffffff0d",
    borderWidth: 1,
    borderColor: "#ffffff1a",
    alignItems: "center",
    justifyContent: "center",
  },
  form: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 20, gap: 10 },
  languageMenu: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16, gap: 4 },
  languageOption: { minHeight: 44, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  feedback: { flexDirection: "row", alignItems: "flex-start", gap: 7 },
  rowFeedback: { paddingHorizontal: 16, paddingBottom: 16 },
  help: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 20, marginTop: 0, lineHeight: 20 },
  logout: {
    minHeight: 50,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    alignItems: "center",
  },
});

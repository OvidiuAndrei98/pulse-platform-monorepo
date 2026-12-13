import React, { useEffect, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { ArrowUpRight, Camera, Check, Globe2, KeyRound, LogOut, MonitorSmartphone, Shield } from "lucide-react-native";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { Action, Field, useAction } from "../dashboard/common";
import { uploadProfileAvatar } from "../profile/avatar";
import { OrganizerAccountClosure } from "../profile/OrganizerAccountClosure";
import { offlineScanner } from "../scanner/runtime";
import { AppModal } from "../ui/AppModal";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { EventImage, Loading } from "../ui/common";
import { usePreferences } from "../usePreferences";
import { useFlowText } from "./FlowControls";
import { flowColors as c } from "./flowTheme";

export function ProfileAvatar({ account, uri, compact }: { account: string; uri?: string; compact?: boolean }) {
  const avatar = [s.avatar, compact && { width: 56, height: 56, borderRadius: 28 }];
  return uri ? <EventImage fallback="neutral" style={avatar} uri={uri} /> :
    <View style={avatar}><Text style={s.initials}>{Array.from(account).slice(0, 2).join("")}</Text></View>;
}

export function EditPublicProfile({ dismiss }: { dismiss(): void }) {
  const inSheet = useWindowDimensions().width < 700;
  const { user, controller } = useAuth("account");
  const { t } = useFlowText();
  const { copy } = usePreferences("copy");
  const edit = useAction(), avatar = useAction();
  const [name, setName] = useState(user?.username ?? "");
  const [bio, setBio] = useState(user?.bio ?? "");
  const [discard, setDiscard] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const dirty = name !== user?.username || bio !== (user?.bio ?? "");
  const busy = edit.busy || avatar.busy;
  const invalid = name.trim().length < 3;
  const save = () => {
    setAttempted(true);
    if (invalid || busy || !dirty) return;
    void edit.run(() => controller.update({ username: name.trim(), bio: bio.trim() }), "profile.updateSuccess", saved => {
      if (!saved) return;
      setName(saved.username);
      setBio(saved.bio ?? "");
    });
  };
  return <AppModal key={discard ? "discard" : "edit"} open presentation="sheet"
    title={t(discard ? "profileSettings.discard" : "profileSettings.edit")} dismissible={!busy}
    onClose={() => discard ? setDiscard(false) : dirty ? setDiscard(true) : dismiss()}>
    {discard ? <>
      <Action title={t("profileSettings.keepEditing")} onPress={() => setDiscard(false)} />
      <Action danger title={t("profileSettings.discardAction")} onPress={dismiss} />
    </> : <>
      <MotionPressable accessibilityRole="button" disabled={busy} testID="flow-profile-avatar"
        accessibilityLabel={copy("profile.changeAvatar")} style={s.line}
        onPress={() => void avatar.run(() => uploadProfileAvatar(controller))}>
        <ProfileAvatar account={user?.username ?? ""} uri={user?.avatarUrl} />
        <Camera size={19} color={c.pink} />
        <Text style={s.title}>{copy("profile.changeAvatar")}</Text>
      </MotionPressable>
      {avatar.feedback}
      <Field inSheet={inSheet} label={copy("profile.displayName")} testID="flow-profile-name" maxLength={50} value={name}
        disabled={busy} onChange={value => { setName(value); edit.clear(); }}
        error={attempted && invalid ? copy("profile.displayNameTooShort") : undefined} />
      <Field inSheet={inSheet} label={copy("profile.bio")} testID="flow-profile-bio" maxLength={500} multiline value={bio}
        disabled={busy} placeholder={copy("profile.bioPlaceholder")} onChange={value => { setBio(value); edit.clear(); }} />
      {edit.feedback}
      <Action testID="flow-profile-save" title={copy(edit.busy ? "profile.saving" : "profile.saveChanges")}
        disabled={busy || !dirty} onPress={save} />
    </>}
  </AppModal>;
}

export function SignOut({ cancel, close }: { cancel(): void; close(): void }) {
  const { user, controller } = useAuth("account");
  const { t } = useFlowText();
  const { copy } = usePreferences("copy");
  const [pending, setPending] = useState<number | null>();
  const id = user?.id;
  useEffect(() => {
    let active = true;
    if (id) void offlineScanner.pendingCount(id).then(count => {
      if (active) setPending(count);
    }, () => {
      if (active) setPending(null);
    });
    return () => { active = false; };
  }, [id]);
  return <>
    <Text style={s.body}>{t("profileSettings.drafts")}</Text>
    {pending === undefined ? <Loading /> : pending !== 0 &&
      <Text accessibilityRole="alert" style={[s.body, { color: "#FFC66C" }]}>
        {pending === null ? t("profileSettings.unknown") : t("profileSettings.unsynced", { count: pending })}
      </Text>}
    <Action secondary title={t("goBack")} onPress={cancel} />
    <Action danger testID="flow-profile-signout-confirm" icon={LogOut} title={copy("dashboardNav.logout")}
      disabled={pending === undefined || !id} onPress={() => {
        if (controller.getSnapshot().user?.id !== id) return;
        close();
        void controller.logout();
      }} />
  </>;
}

export function AccountActions({ devices, dismiss, close, admin, compact }: {
  compact?: boolean; devices: boolean; dismiss(): void; close(): void; admin?(): void;
}) {
  const { controller, user } = useAuth("account");
  const { language, setLanguage, copy } = usePreferences();
  const { t } = useFlowText();
  const lang = useAction(), password = useAction();
  const [sent, setSent] = useState(false);
  const [logout, setLogout] = useState(false);
  const busy = lang.busy || password.busy;
  const changeLanguage = () => {
    const next = language === "ro" ? "en" : "ro";
    void lang.run(() => controller.update({ preferredLanguage: next }), undefined, updated => {
      if (updated?.preferredLanguage === next) setLanguage(next);
    });
  };
  const requestReset = () => {
    if (!user?.email || sent || busy) return;
    void password.run(() => accountApi("/auth/forgot-password", {
      method: "POST", token: null, body: { email: user.email },
    }), undefined, () => setSent(true));
  };
  return <AppModal key={logout ? "logout" : "account"} open presentation="sheet"
    dismissible={!busy} onClose={() => logout ? setLogout(false) : dismiss()}
    title={logout ? copy("dashboardNav.logout") : t(devices ? "profileSettings.devices" : "hub.actions")}>
    {logout ? <SignOut close={close} cancel={() => setLogout(false)} /> : <>
      {devices ? <>
        <View style={s.line}>
          <MonitorSmartphone color={c.pink} size={20} />
          <Text style={s.title}>{t("profileSettings.device")}</Text>
        </View>
        <Text style={s.body}>{t("profileSettings.local")}</Text>
        <Text selectable style={s.title}>{user?.email}</Text>
      </> : <>
        {!compact && <Action secondary testID="flow-profile-language" icon={Globe2} disabled={busy}
          title={copy("profile.language") + " · " + copy(language === "ro" ? "profile.romanian" : "profile.english")}
          onPress={changeLanguage} />}
        {lang.feedback}
        <Text style={s.body}>{copy("profile.resetHint", { email: user?.email || copy("profile.yourAccount") })}</Text>
        <Action secondary testID="flow-profile-reset" icon={sent ? Check : KeyRound}
          title={copy(password.busy ? "profile.sending" : sent ? "profile.linkSent" : "profile.resetPassword")}
          disabled={busy || sent || !user?.email} onPress={requestReset} />
        {password.feedback}
        {admin && user?.role === "admin" &&
          <Action secondary testID="flow-profile-admin" disabled={busy} icon={Shield} title={t("hub.admin")} onPress={admin} />}
        <Action secondary testID="flow-profile-close" disabled={busy} icon={ArrowUpRight} title={t("hub.spottr")} onPress={close} />
      </>}
      {(!compact || devices) && <Action secondary disabled={busy} icon={LogOut} title={copy("dashboardNav.logout")}
        testID="flow-profile-signout" onPress={() => setLogout(true)} />}
      {!devices && <OrganizerAccountClosure />}
    </>}
  </AppModal>;
}

const s = StyleSheet.create({
  avatar: { width: 70, height: 70, borderRadius: 35, backgroundColor: "#30262F", borderWidth: 1, borderColor: "#ffffff12",
    alignItems: "center", justifyContent: "center" },
  initials: { color: c.ink, fontSize: 26, lineHeight: 33, fontWeight: "600", letterSpacing: -.8 },
  line: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { color: c.ink, fontSize: 16, fontWeight: "600", flexShrink: 1 },
  body: { color: c.muted, fontSize: 15, lineHeight: 21 },
});

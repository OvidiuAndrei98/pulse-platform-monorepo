import { pageTop } from "../ui/pageLayout";
import React, { useCallback, useEffect, useState, useMemo, useRef } from "react";
import {
  AppState,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  KeyboardAvoidingView,
  StyleSheet,
} from "react-native";
import {
  useNavigation,
  useRoute,
  useIsFocused,
} from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Activity,
  Bell,
  Search,
  Menu,
  UserRound,
  ArrowLeft,
} from "lucide-react-native";
import { useAuth, accountApi } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { FormInput } from "../ui/FormInput";
import { colors } from "../ui/theme";
import {
  groups,
  canOpenSection,
  tabs,
  type AdminSection,
} from "@packages/app-core/admin/navigation";
import {
  legacy,
  label,
  accessData,
  needsTestSetup,
  otpTimeout,
  type Transport,
  type Access,
  type Go,
  idOK,
} from "@packages/app-core/admin/console";
import { Workspace } from "./Workspace";
import { ClubReviews } from "./ClubReviews";
import { queryClient } from "../data/queries";
import { Button } from "./ConsoleButton";
export function AdminShell({
  section,
  children,
}: {
  section: AdminSection;
  children: React.ReactNode;
}) {
  const { controller, user } = useAuth("account"),
    { language } = usePreferences("copy"),
    ro = language === "ro",
    t = (v: string) => label(v, ro);
  const nav = useNavigation<any>(),
    route = useRoute<any>(),
    focused = useIsFocused(),
    safe = useSafeAreaInsets(),
    wide = useWindowDimensions().width >= 980;
  const [renew, reauth] = useState(false);
  const [access, set] = useState<Access>(),
    [error, fail] = useState(""),
    [code, enter] = useState(""),
    [busy, wait] = useState(false),
    [profile, toggle] = useState(false);
  const token = controller.getToken(),
    api = useMemo<Transport>(
      () => async (op, body, signal) => {
        const data = await accountApi("/admin/" + op, {
          token,
          method: "POST",
          body,
          signal,
        });
        if (token !== controller.getToken()) throw Error();
        return data;
      },
      [controller, token],
    );
  const pending = useRef<AbortController | null>(null);
  const check = useCallback(async (value = "") => {
    if (pending.current) return;
    wait(true);
    fail("");
    enter("");
    const ctrl = (pending.current = new AbortController());
    try {
      const a = accessData(await api("access", { code: value }, ctrl.signal));
      if (pending.current === ctrl) {
        set(a);
        if (a.state === "verified") reauth(false);
        if (value && a.state === "mfa") fail("badCode");
      }
    } catch {
      if (pending.current === ctrl) {
        set(undefined);
        fail("failed");
      }
    } finally {
      if (pending.current === ctrl) {
        wait(false);
        pending.current = null;
      }
    }
  }, [api]);
  useEffect(() => {
    if (!focused) return;
    void check();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
      else if (state === "background") {
        pending.current?.abort();
        pending.current = null;
        set(undefined);
      }
    });
    return () => {
      pending.current?.abort();
      pending.current = null;
      sub.remove();
    };
  }, [check, focused]);
  useEffect(() => {
    if (access?.state !== "verified") {
      if (access)
        queryClient.removeQueries({
          predicate: (q) =>
            String(q.queryKey[0]).startsWith("admin-") ||
            q.queryKey[0] === "client-errors",
        });
      return;
    }
    if (!focused) return;
    const timer = setTimeout(() => {
      if (access.stagingSession) {
        set(undefined);
        void check();
      } else {
        set({ ...access, state: "mfa" });
      }
    }, otpTimeout(access));
    return () => clearTimeout(timer);
  }, [access, check, focused]);
  const go: Go = (key, id) => {
    toggle(false);
    const params = {
      section: key,
      id: key === "organizers" ? undefined : id,
      organizerId: key === "organizers" ? id : undefined,
    };
    if (id && nav.push) nav.push("Admin", params);
    else nav.navigate("Admin", params);
  };
  const back = () => (nav.canGoBack() ? nav.goBack() : go("overview"));
  const logout = () => void controller.logout().catch(() => fail("failed"));
  const can = (section: AdminSection) => canOpenSection(section, access?.permissions ?? []);
  const setup = needsTestSetup(access);
  const menu = (
    <ScrollView contentContainerStyle={s.list}>
      {groups.map(
        (g) =>
          g.items.some(can) && (
            <View key={g.title[0]} style={{ gap: 3 }}>
              <Text style={s.sub}>{g.title[ro ? 0 : 1]}</Text>
              {g.items
                .filter(can)
                .filter((k) => k !== "style-guide")
                .map((k) => (
                  <Button
                    key={k}
                    title={t(k)}
                    press={() => go(k)}
                    active={section === k}
                  />
                ))}
            </View>
          ),
      )}
      <Button
        testID="admin-organizer-account"
        title="SPOTTR Studio"
        press={() => nav.navigate("Dashboard")}
      />
    </ScrollView>
  );
  const id = route.params?.id;
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{
        flex: 1,
        paddingTop: pageTop(safe.top),
        paddingBottom: safe.bottom,
        paddingHorizontal: Math.max(safe.left, safe.right),
        backgroundColor: colors.bg,
      }}
    >
      <View style={s.head}>
        {nav.canGoBack() && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("back")}
            onPress={back}
            style={s.icon}
          >
            <ArrowLeft size={20} color={colors.text} />
          </Pressable>
        )}
        <View style={{ flex: 1 }}>
          <Text style={s.sub}>
            SPOTTR · {t(access?.environment || "unknown")}
          </Text>
          <Text accessibilityRole="header" style={s.title}>
            {t(section)}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("profile")}
          onPress={() => toggle(!profile)}
          style={s.icon}
        >
          <UserRound color={colors.text} size={19} />
        </Pressable>
      </View>
      {profile ? (
        <ScrollView contentContainerStyle={s.list}>
          {access?.state === "verified" && !access.stagingSession && (
            <Button
              title={t("reauth")}
              press={() => {
                toggle(false);
                reauth(true);
                enter("");
                set({ ...access!, state: "mfa" });
              }}
            />
          )}
          <Button
            title={ro ? "Înapoi la profil" : "Back to profile"}
            press={() =>
              nav.navigate("Tabs", {
                screen: "Profile",
                ...(Platform.OS === "ios"
                  ? { params: { screen: "ProfileHome" } }
                  : {}),
              })
            }
          />
          <Button title={t("logout")} press={logout} />
        </ScrollView>
      ) : access?.state !== "verified" || renew ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.list}
        >
          <Text
            accessibilityRole={!access && error ? "alert" : "header"}
            style={s.title}
          >
            {t(setup ? "testSetup" : access?.state || error || "loading")}
          </Text>
          {setup && user && (
            <View>
              <Text style={s.sub}>{t("ownAccountId")}</Text>
              <Text selectable style={s.sub}>{user.id}</Text>
            </View>
          )}
          {access?.state === "mfa" && (
            <FormInput
              accessibilityLabel={t("mfa")}
              textContentType="oneTimeCode"
              keyboardType="number-pad"
              maxLength={6}
              value={code}
              onChangeText={enter}
            />
          )}
          {!!access && !!error && (
            <Text accessibilityRole="alert" style={s.sub}>
              {t(error)}
            </Text>
          )}
          <Button
            disabled={busy}
            title={t(access?.state === "mfa" ? "confirm" : "recheck")}
            press={() => void check(code)}
            active
          />
        </ScrollView>
      ) : (
        <>
          <View style={{ flex: 1, flexDirection: "row" }}>
            {wide && (
              <View style={{ width: 224 }}>
                {menu}
                <Button title={t("search")} press={() => go("search")} />
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              {!can(section) || (id && !idOK(id)) ? (
                <Text style={s.sub}>{t("denied")}</Text>
              ) : section === "more" ? (
                menu
              ) : section === "venues" ? (
                <ClubReviews ro={ro} username={user!.username} />
              ) : legacy.includes(section) ? (
                children
              ) : (
                <Workspace
                  key={section + id}
                  {...{ user: user!.id, api, access, ro, section, id, go }}
                />
              )}
            </View>
          </View>
          {!wide && (
            <View style={s.tabs}>
              {tabs.map((key, i) => {
                const Icon = [Activity, Bell, Search, Menu][i]!,
                  selected =
                    (tabs.includes(section) ? section : "more") === key;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => go(key)}
                    style={[s.icon, { flex: 1, paddingVertical: 8, gap: 3 }]}
                  >
                    <Icon
                      size={20}
                      color={selected ? colors.accent : colors.muted}
                    />
                    <Text
                      style={{
                        fontWeight: "600",
                        color: selected ? colors.text : colors.muted,
                        fontSize: 12,
                      }}
                    >
                      {t(key)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </>
      )}
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
  list: { padding: 16, gap: 18 },
  head: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  sub: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "600",
    paddingVertical: 5,
  },
  title: { fontSize: 19, fontWeight: "700", color: colors.text },
  icon: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: "center",
    alignItems: "center",
  },
  tabs: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.line,
  },
});

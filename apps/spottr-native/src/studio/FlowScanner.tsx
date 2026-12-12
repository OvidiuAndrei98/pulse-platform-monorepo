import React, { useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import { usePreventRemove } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CameraView, useCameraPermissions } from "expo-camera";
import { LinearGradient } from "expo-linear-gradient";
import { useScanKeyboard } from "../scanner/useScanKeyboard";
import {
  KeyboardOff,
  ChevronLeft,
  Settings2,
  Volume2,
  VolumeX,
  Smartphone,
  Search,
  CheckCircle2,
  Keyboard as Keys,
} from "lucide-react-native";
import { scannerLabels, scannerOutcome } from "@packages/app-core/tickets/scanner";
import { useAuth } from "../auth/AuthProvider";
import { useScannerController } from "../scanner/useScannerController";
import { useGateExperience } from "../scanner/useGateExperience";
import { scannerApi } from "../scanner/runtime";
import { ScannerFrame } from "../scanner/ScannerGateDialogs";
import { useStudioBack, StudioBackBoundary } from "../dashboard/StudioBack";
import { Logo } from "../ui/Logo";
import { GlassPressable } from "../ui/GlassPressable";
import { GlassInputSurface } from "../ui/GlassInputSurface";
import { AppModal } from "../ui/AppModal";
import { Loading, Feedback } from "../ui/common";
import { Text } from "../ui/Text";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { useFlowText } from "./FlowControls";
import { Meter } from "./FlowHome";

export function FlowScanner({
  id,
  exit,
  offlineAccess,
}: {
  id: string;
  exit: () => void;
  offlineAccess: () => void;
}) {
  const m = useScannerController({ eventId: id, embedded: true });
  const { user, controller } = useAuth("account"),
    token = controller.getToken();
  const { t } = useFlowText(),
    { width, height, wide, pad, inset, top } = useFlowLayout();
  const [permission, request, check] = useCameraPermissions();
  const [fault, setFault] = useState(false),
    [settings, setSettings] = useState(false),
    [flash, setFlash] = useState(false);
  const [code, setCode] = useState("");
  const keyboard = useScanKeyboard(),
    { typing } = keyboard;
  const { event, focused, foreground, offline, result, error, copy, offlineState } = m;
  const busy = m.busy || m.work;
  const present = focused && foreground;
  const eligible =
    event?.id === id &&
    !m.events.isError &&
    !m.offlineError &&
    !offlineState?.revoked &&
    Date.parse(event.endTime) > Date.now();
  const needsApproval =
    m.organizer && !offline && m.profile.isSuccess && m.profile.data?.verificationStatus !== "approved";
  const active = !!(eligible && present && !needsApproval && m.authenticated);
  const blocked = !!permission && !permission.granted && !permission.canAskAgain && Platform.OS !== "web";
  const camera = active && permission?.granted && !fault && !settings;
  const experience = useGateExperience({ visible: !!camera, active, result, error, busy });
  const { toggle, settings: prefs } = experience;
  const client = useQueryClient();
  const checks = useQuery({
    queryKey: ["studio-last-scans", user?.id, id],
    enabled: !!(token && active && wide && !offline),
    queryFn: ({ signal }) => scannerApi.historyPage(id, token!, "all", undefined, signal),
    retry: false,
    staleTime: 15000,
  });
  useEffect(() => {
    if (result?.status !== "valid") return;
    void client.invalidateQueries({ queryKey: ["studio-operations", user?.id, user?.role, id] });
    void client.invalidateQueries({ queryKey: ["studio-last-scans", user?.id, id] });
  }, [client, result, id, user?.id, user?.role]);
  useEffect(() => {
    if (!present) {
      setFlash(false);
      setCode("");
    } else if (Platform.OS !== "web") {
      void check().catch(() => setFault(true));
    }
  }, [present, check]);
  const back = useStudioBack(true, () => {
    if (typing) return keyboard.dismiss();
    if (busy) return;
    if (settings) setSettings(false);
    else if (result || error) m.clearResult();
    else exit();
  });
  usePreventRemove(busy, () => {});
  const handle = useRef<((value: string) => void) | undefined>(undefined);
  // Always let AdmissionGate inspect stationary frames, even during cooldown.
  handle.current =
    camera && !typing && !code && !result && !error ? (value) => m.submit(value, "camera") : undefined;
  const history = (initialSection: "history" | "tickets") => {
    if (!event || offline || busy) return;
    setCode("");
    m.navigation.navigate("ScannerHistory", {
      studio: true,
      fromCamera: true,
      eventId: id,
      eventTitle: event.title,
      startTime: event.startTime,
      locationName: event.locationName,
      bannerUrl: event.bannerUrl,
      initialSection,
    });
  };
  const unavailable = m.events.isError || m.offlineError || !eligible || needsApproval;
  const title = event?.title || t("scan");
  const ready = !!permission?.granted && !fault;
  const open = () => {
    setFault(false);
    if (blocked) void Linking.openSettings().catch(() => setFault(true));
    else void request().catch(() => setFault(true));
  };
  const canVerify = active && !busy && !!code.trim() && !result && !error;
  const verify = () => {
    if (canVerify) {
      keyboard.dismiss();
      m.submit(code.trim(), "manual");
      setCode("");
    }
  };
  const totals = m.totals.isError || offline ? undefined : m.totals.data;
  const count = totals
    ? totals.totalScanned + " / " + totals.totalTickets + " " + t("admitted").toLocaleLowerCase()
    : "";
  const pending = offlineState?.scans.filter((x) => x.status === "pending").length ?? 0;
  const status = offline ? copy("validation.offline") : copy("validation.online");
  const statusLine = (
    <View style={[s.row, { gap: 7, flexShrink: 1 }]}>
      <View
        style={{ height: 7, width: 7, borderRadius: 4, backgroundColor: offline ? "#ffc25a" : c.green }}
      />
      <Text style={{ color: c.ink, flexShrink: 1, fontSize: 13 }}>
        {!wide && count ? count + "   ·   " : ""}
        {status}
        {pending ? " · " + pending + " " + t("pending") : ""}
      </Text>
    </View>
  );
  const badge = (
    <View style={[s.row, s.badge, { maxWidth: wide ? "40%" : "56%" }]}>
      <Logo size={20} />
      <Text numberOfLines={1} style={[s.text, { flexShrink: 1 }]}>
        {title}
      </Text>
    </View>
  );
  const heading = (
    <View style={[s.row, { justifyContent: "space-between", gap: 12 }]}>
      <View style={[s.row, { gap: 15 }, wide && { flex: 1 }]}>
        <GlassPressable
          accessibilityRole="button"
          disabled={busy}
          testID="flow-camera-back"
          accessibilityLabel={t("goBack")}
          onPress={back.back}
          style={s.round}
        >
          <ChevronLeft size={24} color={c.ink} />
        </GlassPressable>
        {wide && <Text style={[s.text, { fontSize: 26, fontWeight: "700" }]}>{t("scan")}</Text>}
      </View>
      {badge}
      <View style={[s.row, { gap: 15, justifyContent: "flex-end" }, wide && { flex: 1 }]}>
        {wide && active && statusLine}
        <GlassPressable
          accessibilityRole="button"
          disabled={busy}
          testID="flow-camera-settings"
          accessibilityLabel={t("controls")}
          onPress={() => setSettings(true)}
          style={s.round}
        >
          <Settings2 size={20} color={c.ink} />
        </GlassPressable>
      </View>
    </View>
  );
  const find = !offline && (
    <GlassPressable
      accessibilityRole="button"
      testID="flow-camera-find"
      disabled={busy}
      style={[
        s.row,
        s.badge,
        {
          alignSelf: wide ? "stretch" : "center",
          minWidth: 172,
          minHeight: wide ? 58 : 46,
          justifyContent: "center",
        },
      ]}
      onPress={() => history("tickets")}
    >
      <Search size={18} color={c.ink} />
      <Text style={s.text}>{t("find")}</Text>
    </GlassPressable>
  );
  const frame = Math.min(
    wide ? width * 0.255 : width * 0.66,
    wide ? height * 0.4 : height * 0.31,
    wide ? 360 : 290,
  );
  const outcome = scannerOutcome(result?.status ?? "", m.ro);
  const message =
    error ||
    outcome.title ||
    (result?.status === "uncertain"
      ? scannerLabels(m.ro).uncertain
      : result
        ? copy(
            (
              {
                accepted: "validation.offlineValid",
                duplicate: "validation.offlineDuplicate",
                expired: "validation.offlineExpired",
                unknown: "validation.offlineUnknown",
                unprepared: "validation.offlineUnprepared",
              } as Record<string, string>
            )[result.status] ?? "validation.invalidTicket",
          )
        : "");
  const input = (
    <GlassInputSurface
      style={[s.row, { minHeight: 55, paddingHorizontal: 6, borderRadius: 32, gap: 8 }]}
      fallbackMaterialStyle={{ backgroundColor: c.panel }}
    >
      {typing ? (
        <Pressable
          accessibilityRole="button"
          testID="flow-hide-keyboard"
          accessibilityLabel={t("dismissKeyboard")}
          onPress={keyboard.dismiss}
          style={[s.row, { width: 44, justifyContent: "center" }]}
        >
          <KeyboardOff color={c.ink} size={20} />
        </Pressable>
      ) : (
        wide && <Keys color={c.muted} size={19} style={{ marginLeft: 14 }} />
      )}
      <TextInput
        testID="flow-manual-code"
        ref={keyboard.ref}
        {...keyboard.inputProps}
        maxLength={256}
        accessibilityLabel={t("enter")}
        placeholder={t("enter")}
        placeholderTextColor={c.muted}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        style={{
          position: "relative",
          color: c.ink,
          flex: 1,
          paddingHorizontal: 12,
          minWidth: 0,
          minHeight: 44,
          fontSize: 16,
        }}
        value={code}
        onChangeText={setCode}
        editable={!busy}
      />
      <Pressable
        testID="flow-verify"
        accessibilityRole="button"
        disabled={!canVerify}
        onPress={verify}
        style={[
          s.row,
          {
            minHeight: 44,
            backgroundColor: canVerify ? c.pink : "#2C2C34",
            borderRadius: 28,
            paddingHorizontal: 23,
          },
        ]}
      >
        <Text style={[s.text, { color: canVerify ? c.ink : c.muted }]}>{t("verify")}</Text>
      </Pressable>
    </GlassInputSurface>
  );
  const preview = camera && (
    <>
      <CameraView
        testID="flow-camera"
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={flash}
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onMountError={() => {
          setFault(true);
          setFlash(false);
        }}
        onBarcodeScanned={(e) => handle.current?.(e.data)}
      />
      <LinearGradient
        pointerEvents="none"
        colors={["#0009", "#0001", "#0002", "#000D", "#000F"]}
        locations={[0, 0.3, 0.5, 0.75, 1]}
        style={StyleSheet.absoluteFill}
      />
    </>
  );
  const controls = ["sound", "vibration"] as const;
  const body = (
    <View style={{ flex: 1, backgroundColor: c.bg }} testID="flow-camera-page">
      {!wide && preview}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: pad,
            paddingTop: top + 6,
            paddingBottom: inset + 6,
            gap: wide ? 14 : 20,
          }}
        >
          {heading}
          {m.events.isPending ? (
            <Loading />
          ) : unavailable ? (
            <Feedback title={m.offlineError || t("unavailable")} retry={() => void m.events.refetch()} />
          ) : (
            <View style={{ flex: 1, flexDirection: wide ? "row" : "column", gap: 22 }}>
              <View
                style={[
                  { flex: wide ? 1.42 : 1, justifyContent: "space-between", gap: 18 },
                  wide && s.framePanel,
                ]}
              >
                {wide && preview}
                <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 14 }}>
                  {typing ? (
                    <Text style={s.head}>{t("enter")}</Text>
                  ) : code && ready ? (
                    <Pressable
                      accessibilityRole="button"
                      style={s.badge}
                      testID="flow-camera-resume"
                      onPress={() => setCode("")}
                    >
                      <Text style={s.text}>{t("resumeCamera")}</Text>
                    </Pressable>
                  ) : message ? (
                    <View
                      accessibilityLiveRegion="polite"
                      style={{
                        alignItems: "center",
                        padding: 24,
                        borderRadius: 28,
                        backgroundColor: c.panel,
                        gap: 12,
                      }}
                    >
                      <Text style={[s.head, { color: error ? "#FF7391" : outcome.color }]}>{message}</Text>
                      {outcome.hint && <Text style={s.note}>{outcome.hint}</Text>}
                      {result && "ticketType" in result && <Text style={s.text}>{result.ticketType}</Text>}
                      <Pressable
                        testID="flow-camera-next"
                        accessibilityRole="button"
                        style={s.badge}
                        onPress={m.clearResult}
                      >
                        <Text style={s.text}>{t("goOn")}</Text>
                      </Pressable>
                    </View>
                  ) : !ready ? (
                    <View style={{ gap: 14, alignItems: "center" }}>
                      <Text style={s.head}>{fault ? t("noCamera") : t("scanTitle")}</Text>
                      <Pressable
                        testID="flow-camera-allow"
                        accessibilityRole="button"
                        onPress={open}
                        style={s.badge}
                      >
                        <Text style={s.text}>
                          {blocked ? t("settings") : fault ? t("retry") : t("permission")}
                        </Text>
                      </Pressable>
                    </View>
                  ) : (
                    <>
                      <View
                        pointerEvents="none"
                        style={{ height: frame, marginTop: wide ? 0 : 20, marginBottom: wide ? 25 : 22 }}
                      >
                        <ScannerFrame active={!!camera && !busy && !code} />
                      </View>
                      <Text style={[s.head, wide && { fontSize: 25 }]}>{t("scanTitle")}</Text>
                      <Text style={s.note}>{t("scanHint")}</Text>
                    </>
                  )}
                </View>
                {!wide && !typing && find}
                {input}
                {!wide && !typing && (
                  <View style={[s.row, { justifyContent: "space-between", gap: 8 }]}>
                    {statusLine}
                    <View style={[s.row, { gap: 6 }]}>
                      {controls.map((key, i) => {
                        const Icon = i ? Smartphone : prefs.sound ? Volume2 : VolumeX;
                        return (
                          <GlassPressable
                            key={key}
                            accessibilityRole="switch"
                            accessibilityState={{ checked: prefs[key] }}
                            accessibilityLabel={t(key)}
                            onPress={() => toggle(key)}
                            style={s.round}
                          >
                            <Icon size={20} color={prefs[key] ? c.ink : c.muted} />
                          </GlassPressable>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
              {wide && (
                <View style={[s.framePanel, { flex: 1, gap: 22, backgroundColor: "#121215" }]}>
                  <Text style={s.head}>{t("admitted")}</Text>
                  <Text style={[s.head, { fontSize: 46 }]}>
                    {totals?.totalScanned ?? "—"}
                    <Text style={s.note}> / {totals?.totalTickets ?? "—"}</Text>
                  </Text>
                  <Meter value={totals?.totalScanned} max={totals?.totalTickets} />
                  <View style={[s.row, { justifyContent: "space-between" }]}>
                    <Text style={s.head}>{t("recent")}</Text>
                    {!offline && (
                      <Pressable accessibilityRole="button" onPress={() => history("history")} style={s.row}>
                        <Text style={[s.text, { color: c.pink }]}>{t("all")}</Text>
                      </Pressable>
                    )}
                  </View>
                  <View style={{ flex: 1 }}>
                    {!offline && !checks.isError && checks.data ? (
                      checks.data.scans.length ? (
                        checks.data.scans.slice(0, height < 900 ? 3 : 5).map((scan) => (
                          <View
                            key={scan.ticketId}
                            style={[
                              s.row,
                              { gap: 12, borderBottomWidth: 1, borderColor: c.line, minHeight: 60 },
                            ]}
                          >
                            <CheckCircle2 size={18} color={c.green} />
                            <Text style={[s.text, { flex: 1 }]}>{scan.ticketType}</Text>
                            <Text style={s.note}>
                              {new Date(scan.validatedAt).toLocaleTimeString("en-GB", {
                                hour: "2-digit",
                                minute: "2-digit",
                                timeZone: "Europe/Bucharest",
                              })}
                            </Text>
                          </View>
                        ))
                      ) : (
                        <Text style={s.note}>{t("noScans")}</Text>
                      )
                    ) : (
                      <Text style={s.note}>{offline ? status : checks.isError ? t("opsError") : "—"}</Text>
                    )}
                  </View>
                  {find}
                </View>
              )}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      {settings && (
        <AppModal title={t("controls")} open onClose={() => setSettings(false)}>
          {controls.map((k) => (
            <View key={k} style={[s.row, { justifyContent: "space-between" }]}>
              <Text style={s.text}>{t(k)}</Text>
              <Switch accessibilityLabel={t(k)} value={prefs[k]} onValueChange={() => toggle(k)} />
            </View>
          ))}
          {Platform.OS !== "web" && ready && (
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <Text style={s.text}>{t("flash")}</Text>
              <Switch accessibilityLabel={t("flash")} value={flash} onValueChange={setFlash} />
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSettings(false);
              offlineAccess();
            }}
            style={s.badge}
          >
            <Text style={s.text}>{t("offline")}</Text>
          </Pressable>
        </AppModal>
      )}
    </View>
  );
  return (
    <StudioBackBoundary enabled {...back}>
      {body}
    </StudioBackBoundary>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  framePanel: {
    borderRadius: 30,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: c.line,
    padding: 26,
    overflow: "hidden",
  },
  text: { fontSize: 14, color: c.ink, fontWeight: "500" },
  head: { fontSize: 19, color: c.ink, fontWeight: "600", letterSpacing: -0.5 },
  note: { fontSize: 15, color: c.muted },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 20,
    minHeight: 40,
    borderRadius: 42,
    backgroundColor: "#19191DF0",
    borderWidth: 1,
    borderColor: c.line,
  },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#202025E8",
    borderWidth: 1,
    borderColor: c.line,
  },
});

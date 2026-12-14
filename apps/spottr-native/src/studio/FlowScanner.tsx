import React, { useEffect, useRef, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSearchKeyboardEvents } from "../screens/useSearchKeyboardEvents";
import { smoothMorphPhase } from "../screens/searchMorph";
import { usePreventRemove } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CameraView, useCameraPermissions } from "expo-camera";
import { LinearGradient } from "expo-linear-gradient";
import { useScanKeyboard } from "../scanner/useScanKeyboard";
import { ScanKeyboardArea } from "../scanner/ScanKeyboardArea";
import {
  KeyboardOff,
  ChevronLeft,
  Settings2,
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
import { FormInput } from "../ui/FormInput";
import { KeyboardFooter } from "../ui/KeyboardForms";
import { AppModal } from "../ui/AppModal";
import { Loading, Feedback } from "../ui/common";
import { Text } from "../ui/Text";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { StudioCapsule, useFlowText } from "./FlowControls";
import { useStudioDesktop } from "./useStudioDesktop";
import { DesktopScans } from "./DesktopScans";
import { useRailLock } from "./StudioRail";
import { Meter } from "./FlowHome";
import { useStudioPresence } from "./useStudioPresence";

export function FlowScanner({
  id,
  exit,
  offlineAccess,
}: {
  id: string;
  exit: () => void;
  offlineAccess: () => void;
}) {
  const desktop = useStudioDesktop();
  const [lookup, setLookup] = useState<"history"|"tickets">();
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
  const hasCode = !!code.trim();
  const manual = typing || hasCode;
  const motion = useScannerMotion(typing, hasCode, wide);
  const submitted = useRef(false);
  const [statusHeight, setStatusHeight] = useState(44);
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
  useStudioPresence(id, "entry", active && !offline && event?.canManage === false);
  const blocked = !!permission && !permission.granted && !permission.canAskAgain && Platform.OS !== "web";
  const canLookup = desktop && eligible && !needsApproval && m.authenticated && !offline;
  const panel = canLookup ? lookup : undefined;
  useRailLock(desktop && busy);
  const camera = active && !panel && permission?.granted && !fault && !settings;
  const experience = useGateExperience({ visible: !!camera, active, result, error, busy });
  const { toggle, settings: prefs } = experience;
  const client = useQueryClient();
  const checks = useQuery({
    queryKey: ["studio-last-scans", user?.id, id],
    enabled: !!(token && active && wide && !offline && !panel),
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
  const back = useStudioBack(
    true,
    () => {
      if (typing) return keyboard.dismiss();
      if (busy) return;
      if (panel) setLookup(undefined);
      else if (settings) setSettings(false);
      else if (result || error) m.clearResult();
      else exit();
    },
    !!(typing || settings || result || error || panel),
  );
  usePreventRemove(busy, () => {});
  const handle = useRef<((value: string) => void) | undefined>(undefined);
  // Always let AdmissionGate inspect stationary frames, even during cooldown.
  handle.current =
    camera && !manual && !result && !error
      ? (value) => {
          if (!keyboard.engaged.current) m.submit(value, "camera");
        }
      : undefined;
  const history = (initialSection: "history" | "tickets") => {
    if (!event || offline || busy) return;
    if (desktop) {
      keyboard.dismiss();
      handle.current = undefined;
      setLookup(initialSection);
      return;
    }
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
  useEffect(() => {
    if (!canLookup) setLookup(undefined);
  }, [canLookup]);
  const unavailable = m.events.isError || m.offlineError || !eligible || needsApproval;
  const title = event?.title || t("scan");
  const ready = !!permission?.granted && !fault;
  const open = () => {
    setFault(false);
    if (blocked) void Linking.openSettings().catch(() => setFault(true));
    else void request().catch(() => setFault(true));
  };
  const canVerify = active && !busy && hasCode && !result && !error;
  const verify = () => {
    if (canVerify && !submitted.current) {
      submitted.current = true;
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
    <View testID="flow-camera-connection" style={[s.row, { gap: 7, flexShrink: 1, marginLeft: "auto" }]}>
      <View
        style={{ height: 7, width: 7, borderRadius: 4, backgroundColor: offline ? "#ffc25a" : c.green }}
      />
      <Text style={{ color: c.ink, flexShrink: 1, fontSize: 13 }}>
        {status}
        {pending ? " · " + pending + " " + t("pending") : ""}
      </Text>
    </View>
  );
  const tablet = desktop && width < 960;
  const compact = height < 660;
  const landscape = !wide && height < 480;
  const badge = (
    <GlassInputSurface interactive={false} testID="flow-camera-event"
      style={[s.badge, { width: tablet ? 142 : 168, maxWidth: wide ? "40%" : "56%", minHeight: 38 }]}>
      <Logo size={20} />
      <Text numberOfLines={1} style={[s.text, { flexShrink: 1 }]}>
        {title}
      </Text>
    </GlassInputSurface>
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
        {wide && <Text style={[s.text, { fontSize: tablet ? 21 : 26, fontWeight: "700", flexShrink:1 }]}>{t("scan")}</Text>}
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
    <StudioCapsule
      accessibilityRole="button"
      testID="flow-camera-find"
      disabled={busy}
      style={[
        s.row,
        s.badge,
        {
          alignSelf: wide ? "stretch" : "center",
          minWidth: 172,
          height: wide ? 58 : 46,
          flexShrink: 0,
          flexGrow: 0,
          justifyContent: "center",
        },
      ]}
      onPress={() => history("tickets")}
    >
      <Search size={18} color={c.ink} />
      <Text numberOfLines={1} adjustsFontSizeToFit style={[s.text, { flexShrink: 1 }]}>{t("find")}</Text>
    </StudioCapsule>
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
      style={[s.row, s.code, Platform.OS === "web" && typing && s.codeFocus]}
      fallbackMaterialStyle={{ backgroundColor: c.panel }}
    >
      <Animated.View pointerEvents={typing ? "auto" : "none"} aria-hidden={!typing}
        style={[{ position: "absolute", left: 5 }, motion.dismiss]}>
        <Pressable
          accessibilityRole="button"
          testID="flow-hide-keyboard"
          accessibilityLabel={t("dismissKeyboard")}
          onPress={keyboard.dismiss}
          style={[s.row, { width: 44, justifyContent: "center" }]}
        >
          <KeyboardOff color={c.ink} size={20} />
        </Pressable>
      </Animated.View>
      {wide && <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 18 }, motion.keys]}>
        <Keys color={c.muted} size={19} />
      </Animated.View>}
      <Animated.View style={[{ flex: 1, minWidth: 0 }, motion.field]}>
        <FormInput
          variant="bare"
          focusOwner="container"
          nativeID="flow-manual-code"
          testID="flow-manual-code"
          ref={keyboard.ref}
          {...keyboard.inputProps}
          maxLength={256}
          accessibilityLabel={t("enter")}
          placeholder={t("enter")}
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
          onChangeText={(value) => {
            submitted.current = false;
            setCode(value);
          }}
          editable={!busy}
        />
      </Animated.View>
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
        onBarcodeScanned={manual ? undefined : (e) => handle.current?.(e.data)}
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
  if (panel && event) return <StudioBackBoundary enabled {...back}>
    <DesktopScans event={event} lookup pane={panel} change={setLookup} close={()=>setLookup(undefined)}/>
  </StudioBackBoundary>;
  const body = (
    <View style={{ flex: 1, backgroundColor: c.bg }} testID="flow-camera-page">
      {!wide && preview}
      <View
        style={{
          flex: 1,
          paddingHorizontal: pad,
          paddingTop: top,
          paddingBottom: inset + 6,
          gap: compact ? 6 : wide ? 14 : 20,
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
                { flex: wide ? 1.42 : 1, justifyContent: "space-between", gap: landscape ? 4 : 18 },
                wide && s.framePanel,
                tablet && {padding:14},
              ]}
            >
              {wide && preview}
              <View testID="flow-camera-preview" style={{ flex: 1, gap: compact ? 8 : 18 }}>
                <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: compact ? 6 : 14 }}>
                  {message ? (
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
                  ) : !permission && !fault ? (
                    <Loading />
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
                      <Animated.View
                        pointerEvents="none"
                        style={[{
                          height: frame,
                          flexShrink: 1,
                          marginTop: wide || compact ? 0 : 32,
                          marginBottom: compact ? 0 : wide ? 25 : 22,
                        }, motion.frame]}
                      >
                        <ScannerFrame active={!!camera && !busy && !manual} />
                      </Animated.View>
                      <View style={{ alignSelf: "stretch" }}>
                        <Animated.View
                          accessibilityElementsHidden={manual}
                          importantForAccessibility={manual ? "no-hide-descendants" : "auto"}
                          style={[{ gap: compact ? 4 : 12, alignItems: "center" }, motion.instructions]}
                        >
                          <Text style={[s.head, wide && { fontSize: 25 }]}>{t("scanTitle")}</Text>
                          {!compact && <Text style={s.note}>{t("scanHint")}</Text>}
                        </Animated.View>
                        {hasCode && (
                          <Animated.View pointerEvents={typing ? "none" : "auto"} aria-hidden={typing}
                            style={[
                              StyleSheet.absoluteFill, motion.resume,
                              { alignItems: "center", justifyContent: "center" },
                            ]}
                          >
                            <Pressable
                              accessibilityRole="button"
                              style={[s.badge, { minHeight: 46 }]}
                              testID="flow-camera-resume"
                              onPress={() => setCode("")}
                            >
                              <Text style={[s.text, { flexShrink: 1 }]}>{t("resumeCamera")}</Text>
                            </Pressable>
                          </Animated.View>
                        )}
                      </View>
                    </>
                  )}
                </View>
                {!wide && !landscape && find && (
                  <Animated.View pointerEvents={typing ? "none" : "auto"} aria-hidden={typing} style={motion.lookup}>
                    {find}
                  </Animated.View>
                )}
              </View>
              {/* Pan an empty surface while editing. The header, preview and frame never scroll with the gesture. */}
              {Platform.OS !== "web" && (
                <ScrollView
                  style={StyleSheet.absoluteFill}
                  pointerEvents={typing ? "auto" : "none"}
                  scrollEnabled={typing}
                  contentContainerStyle={{ flexGrow: 1 }}
                  keyboardDismissMode={
                    Platform.OS === "android" && Number(Platform.Version) < 30 ? "on-drag" : "interactive"
                  }
                  keyboardShouldPersistTaps="never"
                  alwaysBounceVertical
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  showsVerticalScrollIndicator={false}
                  scrollsToTop={false}
                  contentInsetAdjustmentBehavior="never"
                  automaticallyAdjustKeyboardInsets={false}
                >
                  <View style={{ flex: 1 }} />
                </ScrollView>
              )}
              <KeyboardFooter offset={{ opened: inset + 6 + (wide ? 26 : statusHeight + 18) - 8 }}>
                {input}
              </KeyboardFooter>
              {!wide && (
                <Animated.View
                  onLayout={(e) => setStatusHeight(e.nativeEvent.layout.height)}
                  style={[s.row, { justifyContent: "space-between", gap: 8, paddingHorizontal: 4 }, motion.status]}
                >
                  {!!count && (
                    <Pressable testID="flow-camera-count" accessibilityRole="button"
                      accessibilityLabel={count + ", " + scannerLabels(m.ro).viewHistory} hitSlop={10}
                      disabled={typing || busy || offline} onPress={() => history("history")} style={{ flexShrink: 1 }}>
                      <Text style={{ color: c.ink, fontSize: 13 }}>{count}</Text>
                    </Pressable>
                  )}
                  {landscape && find}
                  {statusLine}
                </Animated.View>
              )}
            </View>
            {wide && (
              <ScrollView
                style={[s.framePanel, { flex: 1, padding: 0, backgroundColor: "#121215" }]}
                contentContainerStyle={{ flexGrow: 1, padding: tablet ? 14 : 26, gap: 22 }}
              >
                <Text style={s.head}>{t("admitted")}</Text>
                <Text style={[s.head, { fontSize: 46 }]}>
                  {totals?.totalScanned ?? "—"}
                  <Text style={s.note}> / {totals?.totalTickets ?? "—"}</Text>
                </Text>
                <Meter value={totals?.totalScanned} max={totals?.totalTickets} />
                <View style={[s.row, { justifyContent: "space-between" }]}>
                  <Text style={[s.head, tablet && {fontSize:16,textAlign:"left",flexShrink:1}]}>{t("recent")}</Text>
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
              </ScrollView>
            )}
          </View>
        )}
      </View>
      {settings && (
        <AppModal title={t("controls")} open presentation="sheet" onClose={() => setSettings(false)}>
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
      <ScanKeyboardArea field="flow-manual-code">{body}</ScanKeyboardArea>
    </StudioBackBoundary>
  );
}
// Editing pauses admission immediately. Only the visual transition follows
// the keyboard, including partial dismissal and a cancelled interactive drag.
function useScannerMotion(typing: boolean, hasCode: boolean, wide: boolean) {
  const progress = useSharedValue(0);
  const manualCode = useSharedValue(0);
  const follow = (event: { progress: number }) => {
    "worklet";
    progress.value = Math.max(0, Math.min(1, event.progress));
  };
  useSearchKeyboardEvents({ onMove: follow, onInteractive: follow, onEnd: follow });
  useEffect(() => {
    if (Platform.OS === "web") progress.value = withTiming(typing ? 1 : 0, { duration: 200 });
  }, [typing, progress]);
  useEffect(() => {
    manualCode.value = withTiming(hasCode ? 1 : 0, { duration: 140 });
  }, [hasCode, manualCode]);
  const field = useAnimatedStyle(() => ({ marginLeft: wide ? 38 : 38 * progress.value }));
  const dismiss = useAnimatedStyle(() => ({ opacity: smoothMorphPhase(progress.value, .25, .92) }));
  const keys = useAnimatedStyle(() => ({ opacity: 1 - smoothMorphPhase(progress.value, 0, .35) }));
  const frame = useAnimatedStyle(() => ({ opacity: 1 - .6 * Math.max(manualCode.value, progress.value) }));
  const instructions = useAnimatedStyle(() => ({
    opacity: (1 - smoothMorphPhase(progress.value, 0, .64)) * (1 - manualCode.value),
  }));
  const resume = useAnimatedStyle(() => ({ opacity: 1 - smoothMorphPhase(progress.value, 0, .6) }));
  const lookup = useAnimatedStyle(() => ({ opacity: 1 - smoothMorphPhase(progress.value, 0, .29) }));
  const status = useAnimatedStyle(() => ({ opacity: 1 - smoothMorphPhase(progress.value, 0, .22) }));
  return { field, dismiss, keys, frame, instructions, resume, lookup, status };
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  code: { minHeight: 55, paddingHorizontal: 6, borderRadius: 32, gap: 8 },
  codeFocus: { outlineWidth: 2, outlineOffset: 0, outlineColor: c.pink, outlineStyle: "solid" },
  framePanel: {
    borderRadius: 30,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: c.line,
    padding: 26,
    overflow: "hidden",
  },
  text: { fontSize: 14, color: c.ink, fontWeight: "500" },
  head: { textAlign: "center", fontSize: 18, color: c.ink, fontWeight: "600", letterSpacing: -0.5 },
  note: { textAlign: "center", fontSize: 14, color: c.muted },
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

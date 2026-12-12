import React, { useEffect, useRef, useState, type ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { CameraView, type useCameraPermissions } from "expo-camera";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useIsFocused } from "@react-navigation/native";
import { ArrowLeft, KeyboardOff, Pencil, ScanLine, Users, Vibrate, Volume2, VolumeX, X } from "lucide-react-native";
import { useScanKeyboard } from "./useScanKeyboard";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import { usePreferences } from "../usePreferences";
import { AccentPressable } from "../ui/AccentPressable";
import { AccentPressableFallback } from "../ui/AccentPressableFallback";
import { Button } from "../ui/common";
import { FormInput } from "../ui/FormInput";
import { GlassButtonGroup } from "../ui/GlassButtonGroup";
import { GlassInputSurface } from "../ui/GlassInputSurface";
import { GlassPressable } from "../ui/GlassPressable";
import { GlassPressableFallback } from "../ui/GlassPressableFallback";
import { GlassSurface } from "../ui/GlassSurface";
import { Logo } from "../ui/Logo";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { useReducedMotionPreference } from "../ui/useReducedMotionPreference";
import { useReducedTransparencyPreference } from "../ui/useReducedTransparencyPreference";
import type { GateStatus } from "./GateToolbar";
import type { ScanSource } from "./admission";
import type { useGateExperience } from "./useGateExperience";
import { scannerFrameSize } from "./cameraFrame";
import { registerCameraReturn } from "./scannerCameraReturn";

const COLUMN_PADDING = 20;
const SWEEP_INSET_PERCENT = 12;

function ScanLineSweep() {
  const reduced = useReducedMotionPreference();
  const progress = useSharedValue(reduced ? 0.5 : 0);
  useEffect(() => {
    if (reduced) {
      progress.value = 0.5;
      return;
    }
    progress.value = 0;
    progress.value = withRepeat(
      withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.Never }),
      -1,
      true,
      undefined,
      ReduceMotion.Never,
    );
    return () => cancelAnimation(progress);
  }, [progress, reduced]);
  // Translate a frame-sized layer. Its percentage follows the actual square
  // during keyboard transitions without measuring it or restarting the loop.
  const motion = useAnimatedStyle(() => {
    const position = SWEEP_INSET_PERCENT + (100 - 2 * SWEEP_INSET_PERCENT) * progress.value;
    return { transform: [{ translateY: `${position}%` as const }] };
  });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, motion]}>
      <View testID="scanner-scan-line" style={[s.laser, s.sweep]} />
    </Animated.View>
  );
}

export function ScannerFrame({ active }: { active: boolean }) {
  return <View testID="scanner-camera-frame" style={s.frame}>
    {[s.topLeft, s.topRight, s.bottomLeft, s.bottomRight].map((style, i) => (
      <View key={i} style={[s.corner, style]} />
    ))}
    {active && <ScanLineSweep />}
  </View>;
}

type Props = {
  camera: boolean;
  setCamera(value: boolean): void;
  manual: boolean;
  setManual(value: boolean): void;
  cameraError: boolean;
  setCameraError(value: boolean): void;
  permission: ReturnType<typeof useCameraPermissions>[0];
  requestPermission: ReturnType<typeof useCameraPermissions>[1];
  experience: ReturnType<typeof useGateExperience>;
  foreground: boolean;
  gateStatus?: GateStatus;
  active: boolean;
  busy: boolean;
  cooling: boolean;
  eventTitle?: string;
  eventId?: string;
  onScan(value: string, source?: ScanSource): void;
  feedback: ReactNode;
  allowShortCode: boolean;
  onHistory?(): void;
  onOpenCamera?(): void;
  hasFeedback?: boolean;
  totals?: { totalScanned: number; totalTickets: number };
};

export function ScannerGateDialogs(props: Props) {
  const {
    camera,
    manual,
    setCamera,
    setManual,
    cameraError,
    setCameraError,
    permission,
    requestPermission,
    experience,
    foreground,
    gateStatus,
    active,
    busy,
    cooling,
    onScan,
    eventId,
    eventTitle,
    feedback,
    onHistory,
    onOpenCamera,
    totals,
    allowShortCode,
    hasFeedback,
  } = props;
  const { language, copy } = usePreferences(),
    ro = language === "ro",
    labels = scannerLabels(ro);
  const insets = useSafeAreaInsets(),
    focused = useIsFocused(),
    { height, width } = useWindowDimensions();
  const reducedTransparency = useReducedTransparencyPreference();
  const IconButton = reducedTransparency ? GlassPressableFallback : GlassPressable;
  const LabelButton = reducedTransparency ? AccentPressableFallback : AccentPressable;
  const EventBadge = reducedTransparency ? View : GlassSurface;
  const [code, setCode] = useState(""),
    [returnToCamera, setReturnToCamera] = useState(false);
  const scanning = useRef(false);
  const keyboard = useScanKeyboard();
  const liveSubmit = useRef<((value: string) => void) | undefined>(undefined);
  const visible = (camera || manual) && focused,
    liveCamera = camera && !manual && permission?.granted && !cameraError && foreground;
  const offline = gateStatus?.connection === "offline";
  const temporary = !!gateStatus?.quick;
  const shortCodes = allowShortCode && !temporary && !offline;
  const canVerify = !!code.trim() && active && !busy && !cooling;
  const close = () => {
    setCamera(false);
    setManual(false);
    setCode("");
  };
  useEffect(() => {
    if (eventId && onOpenCamera && !temporary)
      return registerCameraReturn(eventId, () => setReturnToCamera(true));
  }, [eventId, onOpenCamera, temporary]);
  useEffect(() => {
    if (!focused || !returnToCamera || !foreground || busy) return;
    setReturnToCamera(false);
    if (active) onOpenCamera?.();
  }, [active, focused, foreground, returnToCamera, busy, onOpenCamera]);
  useEffect(() => {
    if (!visible || (!busy && !cooling)) scanning.current = false;
  }, [visible, busy, cooling]);
  const safe = { paddingTop: Math.max(24, insets.top + 8), paddingBottom: Math.max(20, insets.bottom) };
  const title = eventTitle || copy("validation.scanTab");
  const submit = (value: string, source: ScanSource) => {
    if (!active || !value.trim()) return;
    // AdmissionGate must see each decoded frame, even during cooldown,
    // otherwise a stationary QR appears to have left the viewfinder.
    if (source === "camera" && (offline || temporary)) {
      onScan(value.trim(), source);
      return;
    }
    if (busy || cooling || scanning.current) return;
    scanning.current = true;
    close();
    onScan(value.trim(), source);
  };
  // Expo Web's decoder can retain the callback from the first camera frame.
  // Resolve connectivity, busy status and the current event at scan time.
  liveSubmit.current = liveCamera && visible && !code && !keyboard.typing ? (value) => submit(value, "camera") : undefined;
  if (!visible) return null;
  const permissionScreen = camera && !manual && (!permission?.granted || cameraError);
  const settingsOnly = permission && !permission.canAskAgain && !permission.granted && Platform.OS !== "web";
  const allowCamera = async () => {
    try {
      if (settingsOnly) {
        await Linking.openSettings();
        return;
      }
      setCameraError(false);
      await requestPermission();
    } catch {
      setCameraError(true);
    }
  };
  const hasCameraStatus = temporary || offline || !!gateStatus?.pending;
  const compact = height < 580;
  const frameHeight = Math.min(scannerFrameSize(width - 2 * COLUMN_PADDING, height), height * 0.42);
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={keyboard.typing ? keyboard.dismiss : close}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.screen}>
        {liveCamera && (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onMountError={() => setCameraError(true)}
            onBarcodeScanned={(event) => liveSubmit.current?.(event.data)}
          />
        )}
        {liveCamera && (
          <LinearGradient
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            colors={["#000a", "#0002", "#0002", "#000d", "#000e"]}
            locations={[0, 0.27, 0.5, 0.72, 1]}
          />
        )}
        {permissionScreen ? (
          <ScrollView contentContainerStyle={[s.column, safe, { gap: 24, flexGrow: 1 }]}>
            <View style={s.row}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontWeight: "700", color: colors.accent, fontSize: 14 }}>
                  {copy("validation.title")}
                </Text>
                <Text style={[s.strong, { fontSize: 20 }]}>{title}</Text>
              </View>
              <IconButton
                accessibilityRole="button"
                accessibilityLabel={copy("common.close")}
                onPress={close}
                style={s.round}
              >
                <X size={20} color="white" />
              </IconButton>
            </View>
            <View style={{ flexGrow: 1, justifyContent: "center", gap: 20 }}>
              <Text style={{ fontSize: 24, textAlign: "center", color: "white" }}>
                {ro ? "Permite accesul la cameră" : "Allow camera access"}
              </Text>
              <LinearGradient
                colors={["#171214", "#40141f", "#171214"]}
                style={[s.permission, { height: Math.min(334, height * 0.395) }]}
              >
                <View style={{ alignItems: "center", justifyContent: "center" }}>
                  <ScanLine color="white" size={60} />
                  <View style={[s.laser, { top: 29, width: 88 }]} />
                </View>
                <Text style={[s.strong, { fontSize: 14 }]}>
                  {ro ? "Camera este oprită" : "Camera is off"}
                </Text>
              </LinearGradient>
              <Text style={[s.muted, { fontSize: 16, lineHeight: 24 }]}>
                {ro
                  ? "Folosești camera pentru a citi biletele și invitațiile. Poți introduce și codul manual."
                  : "Use the camera to scan tickets and invitations. You can also enter the code manually."}
              </Text>
              {cameraError && (
                <Text accessibilityLiveRegion="polite" style={s.warn}>
                  {ro
                    ? "Camera nu este disponibilă. Introdu codul manual."
                    : "Camera unavailable. Enter the code manually."}
                </Text>
              )}
            </View>
            <View style={{ gap: 12 }}>
              <Button
                title={
                  settingsOnly
                    ? ro
                      ? "Deschide setările"
                      : "Open settings"
                    : ro
                      ? "Permite accesul"
                      : "Allow camera"
                }
                onPress={allowCamera}
              />
              <LabelButton
                accessibilityRole="button"
                glassColor={colors.profilePanel}
                onPress={() => {
                  setManual(true);
                  setCamera(false);
                }}
                style={s.secondary}
              >
                <Pencil size={18} color="white" />
                <Text style={s.strong}>{copy("validation.enterCodeManually")}</Text>
              </LabelButton>
            </View>
          </ScrollView>
        ) : (
          <View style={[s.column, safe, { flex: 1 }]}>
            <GlassButtonGroup style={[s.row, { justifyContent: "space-between" }]}>
              <IconButton
                accessibilityRole="button"
                accessibilityLabel={copy("common.close")}
                onPress={keyboard.typing ? keyboard.dismiss : close}
                style={s.round}
              >
                <ArrowLeft size={20} color="white" />
              </IconButton>
              <EventBadge style={s.badge} interactive={false}>
                <Logo size={18} />
                <Text
                  testID="scanner-gate-event"
                  numberOfLines={1}
                  style={[s.strong, { fontSize: 14, flexShrink: 1 }]}
                >
                  {title}
                </Text>
              </EventBadge>
              {onHistory && !temporary ? (
                <IconButton
                  accessibilityRole="button"
                  accessibilityLabel={labels.entries}
                  onPress={() => {
                    close();
                    onHistory();
                  }}
                  style={s.round}
                >
                  <Users size={19} color="white" />
                </IconButton>
              ) : (
                <View style={{ width: 46 }} />
              )}
            </GlassButtonGroup>
            <View
              style={{
                flex: 1,
                minHeight: 0,
                justifyContent: "center",
                alignItems: "center",
                overflow: "hidden",
                paddingVertical: 10,
              }}
            >
              {/* Only distribute spare height. The keyboard can take it all before the square shrinks. */}
              <View style={{ flex: 1 }} />
              {liveCamera ? (
                <View
                  testID="scanner-camera-viewport"
                  pointerEvents="none"
                  style={{
                    width: "100%",
                    height: frameHeight,
                    flexShrink: 1,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <ScannerFrame active={active && !busy && !cooling && !code && !keyboard.typing} />
                </View>
              ) : manual && !compact ? (
                <ScanLine size={60} color={colors.accent} />
              ) : null}
              {!compact && (
                <Text style={[s.strong, s.instruction]}>
                  {manual
                    ? copy("validation.enterCodeManually")
                    : ro
                      ? "Scanează biletul sau invitația"
                      : "Scan the ticket or invitation"}
                </Text>
              )}
              <View style={{ flex: compact || hasFeedback ? 1 : offline ? 1.8 : 2 }} />
            </View>
            {(busy || hasFeedback) && (
              <ScrollView
                keyboardShouldPersistTaps="handled"
                style={{ flexGrow: 0, maxHeight: height * 0.38 }}
                contentContainerStyle={{ gap: 8, paddingBottom: 8, backgroundColor: "#000b" }}
              >
                {feedback}
              </ScrollView>
            )}
            {!active && (
              <Text style={s.warn}>
                {ro ? "Scanarea este indisponibilă momentan." : "Scanning is temporarily unavailable."}
              </Text>
            )}
            {hasCameraStatus && (
              <Text testID="scanner-gate-pending" style={[s.muted, { marginBottom: 8 }]}>
                {temporary
                  ? ro
                    ? "Link temporar · necesită internet"
                    : "Temporary link · internet required"
                  : ro
                    ? (gateStatus?.pending ?? 0) + " scanări nesincronizate"
                    : (gateStatus?.pending ?? 0) + " unsynced scans"}
              </Text>
            )}
            {manual && offline && allowShortCode && <Text style={s.warn}>{labels.onlineOnly}</Text>}
            <GlassInputSurface style={s.form} tintColor="rgba(0,0,0,0.28)">
              {keyboard.typing && (
                <Pressable testID="scanner-hide-keyboard" accessibilityRole="button"
                  accessibilityLabel={copy("studioFlow.dismissKeyboard")} onPress={keyboard.dismiss}
                  style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
                  <KeyboardOff size={20} color="white" />
                </Pressable>
              )}
              <FormInput
                testID="scanner-code-input"
                variant="bare"
                focusOwner="container"
                placeholder={
                  shortCodes ? (ro ? "Cod de pe bilet" : "Ticket code") : copy("validation.pasteQr")
                }
                accessibilityLabel={shortCodes ? labels.manual : copy("validation.pasteQr")}
                placeholderTextColor={colors.muted}
                autoFocus={manual}
                value={code}
                onChangeText={setCode}
                editable={active && !busy}
                maxLength={256}
                autoComplete="off"
                autoCorrect={false}
                autoCapitalize="none"
                spellCheck={false}
                ref={keyboard.ref}
                {...keyboard.inputProps}
                style={{ height: 48, minWidth: 0, flex: 1, fontSize: 16, color: "white" }}
              />
              <LabelButton
                testID="scanner-validate"
                nativePressEffect={false}
                fallback={Pressable}
                glassColor={canVerify ? colors.action : colors.raised}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canVerify }}
                disabled={!canVerify}
                onPress={() => submit(code, "manual")}
                style={[s.submit, canVerify && { backgroundColor: colors.action }]}
              >
                <Text style={[s.strong, { fontSize: 14 }]}>{ro ? "Verifică" : "Verify"}</Text>
              </LabelButton>
            </GlassInputSurface>
            <GlassButtonGroup style={[s.row, { justifyContent: "center", gap: 7, paddingTop: 6, flexWrap: "wrap" }]}>
              <View
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 4,
                  backgroundColor: offline ? "#fde68a" : "#78d8ba",
                }}
              />
              {!!totals && !offline && (
                <Text style={[s.strong, { fontSize: 14 }]}>
                  {totals.totalScanned} / {totals.totalTickets} {labels.entries.toLowerCase()} ·
                </Text>
              )}
              <Text testID="scanner-gate-network" style={s.muted}>
                {offline
                  ? "Offline"
                  : gateStatus?.connection === "online"
                    ? "Online"
                    : ro
                      ? "Se verifică"
                      : "Checking"}
              </Text>
              {(["sound", "vibration"] as const).map((name) => {
                if (name === "vibration" && Platform.OS === "web") return null;
                const on = experience.settings[name],
                  disabled = name === "sound" && !experience.soundAvailable;
                const Icon = name === "vibration" ? Vibrate : on ? Volume2 : VolumeX;
                return (
                  <IconButton
                    key={name}
                    testID={"scanner-" + name}
                    accessibilityRole="switch"
                    accessibilityLabel={
                      name === "sound" ? (ro ? "Sunet" : "Sound") : ro ? "Vibrație" : "Vibration"
                    }
                    aria-checked={on}
                    accessibilityState={{ checked: on, disabled }}
                    disabled={disabled}
                    onPress={() => experience.toggle(name)}
                    style={[s.round, s.toggle]}
                  >
                    <Icon size={18} color={on && !disabled ? "white" : colors.muted} />
                  </IconButton>
                );
              })}
            </GlassButtonGroup>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "black" },
  column: { paddingHorizontal: COLUMN_PADDING, width: "100%", maxWidth: 540, alignSelf: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  round: {
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 23,
    borderWidth: 1,
    borderColor: "#ffffff1a",
    backgroundColor: "#101012c9",
  },
  toggle: { width: 44, height: 44, borderRadius: 22 },
  badge: {
    paddingHorizontal: 22,
    minHeight: 42,
    flexShrink: 1,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#ffffff1a",
    backgroundColor: "#101012c9",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  strong: { color: "white", fontSize: 16, fontWeight: "700" },
  instruction: {
    textAlign: "center",
    marginTop: 28,
    textShadowColor: "#000",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  muted: { fontSize: 14, color: colors.muted, textAlign: "center" },
  warn: { fontSize: 13, color: "#fde68a", textAlign: "center", marginBottom: 8 },
  permission: {
    justifyContent: "center",
    alignItems: "center",
    gap: 24,
    borderWidth: 1,
    borderColor: "#ffffff1a",
    borderRadius: 22,
  },
  secondary: {
    minHeight: 48,
    gap: 10,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#ffffff1a",
    backgroundColor: colors.profilePanel,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  form: {
    minHeight: 64,
    paddingHorizontal: 8,
    paddingLeft: 20,
    borderRadius: 32,
    backgroundColor: "#101012e6",
    gap: 8,
    borderWidth: 1,
    borderColor: "#ffffff1a",
    flexDirection: "row",
    alignItems: "center",
  },
  submit: {
    minHeight: 48,
    width: "35%",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#ffffff1a",
    backgroundColor: "#1d1519",
    justifyContent: "center",
    alignItems: "center",
  },
  laser: { height: 2, position: "absolute", backgroundColor: colors.accent },
  sweep: { left: "7.5%", right: "7.5%", top: -1, boxShadow: `0 0 7px 1px ${colors.accent}` },
  frame: { height: "100%", aspectRatio: 1, overflow: "hidden" },
  corner: {
    position: "absolute",
    borderColor: colors.accent,
    width: "33%",
    height: "33%",
    maxWidth: 40,
    maxHeight: 40,
  },
  topLeft: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 26 },
  topRight: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 26 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 26 },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 26,
  },
});

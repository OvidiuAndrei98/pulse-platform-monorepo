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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useIsFocused } from "@react-navigation/native";
import { ArrowLeft, Pencil, ScanLine, Users, Vibrate, Volume2, VolumeX, X } from "lucide-react-native";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import { usePreferences } from "../usePreferences";
import { Button } from "../ui/common";
import { FormInput } from "../ui/FormInput";
import { Logo } from "../ui/Logo";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import type { GateStatus } from "./GateToolbar";
import type { ScanSource } from "./admission";
import type { useGateExperience } from "./useGateExperience";
import { scannerFrameSize } from "./cameraFrame";
import { registerCameraReturn } from "./scannerCameraReturn";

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
    { height } = useWindowDimensions();
  const [code, setCode] = useState(""),
    [size, setSize] = useState(0),
    [returnToCamera, setReturnToCamera] = useState(false);
  const scanning = useRef(false);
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
  const safe = { paddingTop: Math.max(24, insets.top + 8), paddingBottom: Math.max(28, insets.bottom) };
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
  liveSubmit.current = liveCamera && visible && !code ? (value) => submit(value, "camera") : undefined;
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
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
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
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={copy("common.close")}
                onPress={close}
                style={s.round}
              >
                <X size={20} color="white" />
              </Pressable>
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
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setManual(true);
                  setCamera(false);
                }}
                style={s.secondary}
              >
                <Pencil size={18} color="white" />
                <Text style={s.strong}>{copy("validation.enterCodeManually")}</Text>
              </Pressable>
            </View>
          </ScrollView>
        ) : (
          <View style={[s.column, safe, { flex: 1 }]}>
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={copy("common.close")}
                onPress={close}
                style={s.round}
              >
                <ArrowLeft size={20} color="white" />
              </Pressable>
              <View style={s.badge}>
                <Logo size={18} />
                <Text
                  testID="scanner-gate-event"
                  numberOfLines={1}
                  style={[s.strong, { fontSize: 14, flexShrink: 1 }]}
                >
                  {title}
                </Text>
              </View>
              {onHistory && !temporary ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={labels.entries}
                  onPress={() => {
                    close();
                    onHistory();
                  }}
                  style={s.round}
                >
                  <Users size={19} color="white" />
                </Pressable>
              ) : (
                <View style={{ width: 44 }} />
              )}
            </View>
            <View
              style={{
                flex: 1,
                minHeight: 0,
                justifyContent: "center",
                alignItems: "center",
                gap: compact ? 8 : 28,
                paddingBottom: compact || hasFeedback ? 0 : height * (offline ? 0.094 : 0.119),
              }}
            >
              {liveCamera ? (
                <View
                  testID="scanner-camera-viewport"
                  pointerEvents="none"
                  style={{
                    width: "100%",
                    aspectRatio: 1 / 0.76,
                    flexShrink: 1,
                    alignItems: "center",
                    justifyContent: "center",
                    maxHeight: Math.min(340, height * 0.42),
                  }}
                  onLayout={({ nativeEvent: { layout } }) =>
                    setSize(Math.min(scannerFrameSize(layout.width, layout.width), layout.height))
                  }
                >
                  <View testID="scanner-camera-frame" style={{ height: size, width: size }}>
                    {[s.topLeft, s.topRight, s.bottomLeft, s.bottomRight].map((style, i) => (
                      <View
                        key={i}
                        style={[
                          s.corner,
                          style,
                          { height: Math.min(40, size / 3), width: Math.min(40, size / 3) },
                        ]}
                      />
                    ))}
                    {size > 80 && (
                      <View style={[s.laser, { left: 20, right: 20, top: Math.min(32, size * 0.14) }]} />
                    )}
                  </View>
                </View>
              ) : manual && !compact ? (
                <ScanLine size={60} color={colors.accent} />
              ) : null}
              {!compact && (
                <Text style={[s.strong, { textAlign: "center" }]}>
                  {manual
                    ? copy("validation.enterCodeManually")
                    : ro
                      ? "Scanează biletul sau invitația"
                      : "Scan the ticket or invitation"}
                </Text>
              )}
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
            <View style={s.form}>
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
                returnKeyType="done"
                onSubmitEditing={() => submit(code, "manual")}
                style={{ height: 48, minWidth: 0, flex: 1, fontSize: 16, color: "white" }}
              />
              <Pressable
                testID="scanner-validate"
                accessibilityRole="button"
                accessibilityState={{ disabled: !canVerify }}
                disabled={!canVerify}
                onPress={() => submit(code, "manual")}
                style={[s.submit, canVerify && { backgroundColor: colors.action }]}
              >
                <Text style={[s.strong, { fontSize: 14 }]}>{ro ? "Verifică" : "Verify"}</Text>
              </Pressable>
            </View>
            <View style={[s.row, { justifyContent: "center", gap: 7, paddingTop: 6, flexWrap: "wrap" }]}>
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
                  <Pressable
                    key={name}
                    testID={"scanner-" + name}
                    accessibilityRole="switch"
                    accessibilityLabel={
                      name === "sound" ? (ro ? "Sunet" : "Sound") : ro ? "Vibrație" : "Vibration"
                    }
                    aria-checked={on}
                    accessibilityState={{ checked: on, disabled }}
                    disabled={disabled}
                    hitSlop={4}
                    onPress={() => experience.toggle(name)}
                    style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}
                  >
                    <Icon size={16} color={on && !disabled ? "white" : colors.muted} />
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "black" },
  column: { paddingHorizontal: 20, width: "100%", maxWidth: 540, alignSelf: "center" },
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
  corner: { position: "absolute", borderColor: colors.accent },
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

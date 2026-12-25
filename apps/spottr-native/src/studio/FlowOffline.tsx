import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { usePreventRemove } from "@react-navigation/native";
import { useCameraPermissions } from "expo-camera";
import { LinearGradient } from "expo-linear-gradient";
import {
  Clock,
  CloudDownload,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Ticket,
  TriangleAlert,
} from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { useScannerController } from "../scanner/useScannerController";
import { offlinePackageStatus, PreparationError, type PreparationProgress } from "../scanner/preparation";
import { useEventClock } from "../data/useEventClock";
import { phoneCopy } from "@packages/app-core/studio/phoneEvent";
import { scannerOutcome } from "@packages/app-core/tickets/scanner";
import { EventImage, Feedback, Loading } from "../ui/common";
import { Text } from "../ui/Text";
import { phonePanel } from "./AccountSections";
import { FlowBack, PosterTitle, useFlowText } from "./FlowControls";
import { Meter } from "./FlowHome";
import { studioPageHeading, flowColors as c, useFlowLayout } from "./flowTheme";
import { accessLost } from "./useOperations";

const phase = { camera: "cameraCheck", access: "accessCheck", sync: "resync", package: "saveCheck" } as const;
function stamp(value: string, lang: string) {
  return new Date(value).toLocaleString(lang === "ro" ? "ro-RO" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Bucharest",
  });
}
export function FlowOffline({ id, exit }: { id: string; exit: () => void }) {
  const { t, language } = useFlowText();
  const { top, inset, pad, wide, desktop } = useFlowLayout();
  const [progress, setProgress] = useState<PreparationProgress>();
  const [failure, setFailure] = useState("");
  const [review, setReview] = useState(false);
  const { user } = useAuth("account"),
    client = useQueryClient();
  const [permission, request] = useCameraPermissions();
  const model = useScannerController({ eventId: id, embedded: true });
  const { event, offlineState: local, work, offline, offlineError } = model;
  const snapshot = local?.snapshot;
  useEventClock(undefined, snapshot ? Date.parse(snapshot.expiresAt) : undefined);
  const allowed =
    event?.id === id && !model.events.isError && !local?.revoked && !accessLost(model.totals.error);
  const ready = allowed && offlinePackageStatus(local, Date.now()) === "ready";
  const scans = local?.scans ?? [];
  const pending = scans.filter((row) => row.status === "pending").length;
  const confirmed = scans.filter((row) => row.status === "synced").length;
  const conflicts = scans.filter((row) => row.status === "conflict");
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const busy = work || !!progress;
  const back = useStudioBack(true, () => {
    if (!busy) {
      if (review) setReview(false);
      else exit();
    }
  }, !!review);
  usePreventRemove(busy, () => {});
  async function update() {
    if (busy || !allowed || offlineError) return;
    setFailure("");
    if (offline) {
      await model.reconnect();
      return;
    }
    if (pending) {
      model.syncOfflinePackage();
      return;
    }
    try {
      await model.prepare(
        async () => !!permission?.granted || (await request()).granted,
        (p) => {
          if (mounted.current) setProgress(p);
        },
      );
    } catch (error) {
      const key = error instanceof PreparationError ? error.code : "";
      if (mounted.current && key !== "cancelled")
        setFailure(
          t(
            key === "camera"
              ? "offlineCamera"
              : key === "access" || key === "ended" || accessLost(error)
                ? "edition.denied"
                : key === "storage"
                  ? "offlineStorage"
                  : "listFailed",
          ),
        );
    } finally {
      if (mounted.current) setProgress(undefined);
      void client.invalidateQueries({ queryKey: ["studio-offline-ready", user?.id, id] });
    }
  }
  const status = progress
    ? "busy"
    : conflicts.length
      ? "review"
      : offline
        ? "pending"
        : ready
          ? "prepared"
          : snapshot
            ? "offlineExpired"
            : "notReady";
  const accent = conflicts.length || offline ? "#FFB865" : ready ? c.green : c.pink;
  const Icon = conflicts.length ? TriangleAlert : ready ? ShieldCheck : CloudDownload;
  const CTA = offline ? "connection" : pending ? "resync" : ready ? "updateList" : "edition.device";
  const summary = [
    ["stored", snapshot?.ticketCount ?? "—"],
    ["pending", pending],
    ["conflicts", conflicts.length],
  ] as const;
  const words=phoneCopy(language==="ro");
  const rows = !wide ? [
    {icon:Ticket,label:"availableTickets",value:model.totals.isError ? "—" : model.totals.data?.totalTickets ?? "—"},
    {icon:Smartphone,label:"savedTickets",value:snapshot?.ticketCount ?? (local?0:"—")},
    {icon:Clock,label:"updateTime",value:snapshot ? stamp(snapshot.generatedAt,language) : t("notYet")},
  ] : [
    {
      icon: Ticket,
      label: snapshot ? "stored" : "edition.ticketList",
      value:
        snapshot?.ticketCount ?? (model.totals.isError ? undefined : model.totals.data?.totalTickets) ?? "—",
    },
    {
      icon: Clock,
      label: "updateTime",
      value: snapshot ? stamp(snapshot.generatedAt, language) : t("notYet"),
    },
    { icon: Smartphone, label: "device", value: ready ? t("prepared") : t("notReady") },
  ];
  const card = (
    <View style={[s.panel, !wide && phonePanel, { gap: 16 }]}>
      <View style={s.row}>
        <ShieldCheck size={18} color={accent} />
        <Text style={s.medium}>{t("device")}</Text>
      </View>
      <View style={[s.row, { alignItems: "flex-start" }]}>
        {summary.map(([label, value]) => (
          <View key={label} style={{ flex: 1, gap: 6 }}>
            <Text style={[s.heading, { fontSize: 26 }]}>{value}</Text>
            <Text style={s.note}>{t(label)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
  const next = !!conflicts.length && !review && !pending;
  return (
    <StudioBackBoundary enabled {...back}>
      <View testID="flow-offline-page" style={{ flex: 1, backgroundColor: c.bg, paddingTop: top }}>
        <View style={[studioPageHeading, { paddingHorizontal: pad }]}>
          <FlowBack onPress={back.back} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text accessibilityRole="header" style={[s.heading, { fontSize: wide ? 31 : 24 }]}>
              {t(review ? "reconcile" : "offline")}
            </Text>
          </View>
          {wide && (
            <View style={[s.row, s.badge]}>
              <Smartphone color={c.muted} size={16} />
              <Text style={s.medium}>{t("device")}</Text>
            </View>
          )}
        </View>
        {model.events.isPending ? (
          <Loading />
        ) : !allowed || offlineError ? (
          <Feedback title={offlineError || t("unavailable")} retry={() => void model.reconnect()} />
        ) : !local ? (
          <Loading />
        ) : (
          <ScrollView
            contentContainerStyle={{
              flexGrow: 1,
              paddingHorizontal: pad,
              paddingBottom: inset + 6,
              gap: wide ? 24 : 26,
              flexDirection: wide ? "row" : "column",
            }}
          >
            <View style={{ flex: wide ? 0.93 : undefined, gap: 22 }}>
              <View
                style={{
                  borderRadius: 26,
                  borderCurve: "continuous",
                  overflow: "hidden",
                  backgroundColor: c.panel,
                  minHeight: wide ? 355 : 184,
                  flex: wide ? 1 : undefined,
                }}
              >
                <EventImage uri={event?.bannerUrl} fadeIn={false} style={StyleSheet.absoluteFill} />
                <LinearGradient
                  style={{ flexGrow: 1, padding: wide ? 26 : 17, gap: 10 }}
                  colors={["#0003", "#0002", "#070709ed"]}
                >
                  <View style={[s.row, s.badge, { alignSelf: "flex-start" }]}>
                    <View style={{ backgroundColor: accent, height: 7, width: 7, borderRadius: 4 }} />
                    <Text style={s.medium}>{offline ? model.copy("validation.offline") : t(status)}</Text>
                  </View>
                  <View style={{ flexGrow: 1 }} />
                  <PosterTitle title={event?.title ?? ""} size={wide ? (desktop ? 75 : 64) : 38} />
                  {event && (
                    <Text style={s.medium}>
                      {[event.locationName, stamp(event.startTime, language)].filter(Boolean).join("   ·   ")}
                    </Text>
                  )}
                </LinearGradient>
              </View>
              {wide && card}
            </View>
            <View style={wide ? [s.panel, { flex: 1, padding: 26, gap: 24 }] : { gap: 20, flexGrow: 1 }}>
              <View style={{ gap: 14 }}>
                <View style={[s.row, wide && { alignItems: "flex-start", flexDirection: "column", gap: 22 }]}>
                  <View
                    style={{
                      alignItems: "center",
                      justifyContent: "center",
                      width: wide ? 54 : 40,
                      height: wide ? 54 : 40,
                      borderRadius: 15,
                      backgroundColor: accent + "1C",
                    }}
                  >
                    <Icon color={accent} size={wide ? 27 : 21} />
                  </View>
                  <Text style={[s.heading, { fontSize: wide ? 29 : 19 }]}>
                    {t(
                      progress
                        ? "offlineStep"
                        : review
                          ? "reconcile"
                          : ready
                            ? "offlineReady"
                            : "edition.device",
                    )}
                  </Text>
                </View>
                <Text style={s.note}>
                  {t(
                    review
                      ? "reconcileHint"
                      : pending
                        ? "waiting"
                        : progress && ready
                          ? "offlineStatus"
                          : ready
                            ? "offlineLimits"
                            : "offlineHelp",
                  )}
                </Text>
              </View>
              {progress && (
                <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
                  <Text style={s.medium}>{t(phase[progress.step])}</Text>
                  <Meter
                    max={4}
                    value={Object.keys(phase).indexOf(progress.step) + (progress.status === "done" ? 1 : 0)}
                  />
                </View>
              )}
              <View style={[s.panel, wide ? {backgroundColor:"#212126"} : phonePanel, { paddingVertical: 2 }]}>
                {rows.map(({ icon: Glyph, label, value }, i) => (
                  <View key={label} style={[s.row, { minHeight: wide ? 62 : 54 }, i !== 0 && s.line]}>
                    <Glyph size={18} color={c.muted} />
                    <Text style={[s.medium, { flex: 1 }]}>{label==="savedTickets"||label==="availableTickets" ? words[label] : t(label)}</Text>
                    <Text style={s.note}>{value}</Text>
                  </View>
                ))}
              </View>
              {!wide && !!scans.length && card}
              {!!scans.length && (
                <Text style={s.note}>
                  {t("confirmed")} · {confirmed}
                </Text>
              )}
              {review &&
                conflicts.map((row) => (
                  <View key={row.clientScanId} style={[s.row, s.line, { minHeight: 66 }]}>
                    <TriangleAlert size={18} color={accent} />
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={s.medium}>
                        {row.ticketType} · {stamp(row.scannedAt, language)}
                      </Text>
                      <Text style={s.note}>
                        {scannerOutcome(row.serverStatus ?? "", model.ro).title || t("review")}
                      </Text>
                    </View>
                  </View>
                ))}
              {failure || model.error || model.notice ? (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[s.note, { color: failure || model.error ? "#FF839E" : c.green }]}
                >
                  {failure || model.error || model.notice}
                </Text>
              ) : null}
              <View style={{ flexGrow: 1 }} />
              {!ready && !review && <Text style={s.note}>{t("offlineLimits")}</Text>}
              <Pressable
                testID="flow-prepare"
                disabled={busy}
                accessibilityRole="button"
                accessibilityState={{ busy, disabled: busy }}
                onPress={next ? () => setReview(true) : () => void update()}
                style={({ pressed }) => [
                  s.row,
                  {
                    justifyContent: "center",
                    gap: 9,
                    padding: 12,
                    minHeight: 55,
                    borderRadius: 36,
                    backgroundColor: ready && !next && !offline && !pending ? "#2B2B32" : c.pink,
                    opacity: pressed ? 0.82 : 1,
                  },
                ]}
              >
                {next ? <TriangleAlert color={c.ink} size={20} /> : <RefreshCw color={c.ink} size={18} />}
                <Text style={s.medium}>{t(busy ? "busy" : next ? "reconcile" : CTA)}</Text>
              </Pressable>
            </View>
          </ScrollView>
        )}
      </View>
    </StudioBackBoundary>
  );
}
const s = StyleSheet.create({
  panel: { backgroundColor: c.panel, padding: 18, borderRadius: 24, borderCurve: "continuous" },
  medium: { fontSize: 15, color: c.ink, flexShrink: 1, fontWeight: "500" },
  heading: { color: c.ink, fontWeight: "700", flexShrink: 1, letterSpacing: -0.6 },
  note: { fontSize: 14, lineHeight: 20, color: c.muted, flexShrink: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 11 },
  line: { borderTopWidth: 1, borderColor: c.line },
  badge: { borderRadius: 50, backgroundColor: "#070709c9", paddingVertical: 8, paddingHorizontal: 15 },
});

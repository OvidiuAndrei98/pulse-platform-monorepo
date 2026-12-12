import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import {
  FileText,
  ScanLine,
  Shirt,
  Settings2,
  Ellipsis,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  UsersRound,
  CalendarDays,
  Ticket,
  Pencil,
  Plus,
} from "lucide-react-native";
import { studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import type { StudioHomeMode } from "@packages/app-core/studio/flow";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import type { DashboardEvent } from "../dashboard/data";
import { Text } from "../ui/Text";
import { EventImage } from "../ui/common";
import { GlassPressable } from "../ui/GlassPressable";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { FlowBrand, FlowButton, PosterTitle, RoundControl, useFlowText } from "./FlowControls";
import { FlowMetrics, formatAmount } from "./FlowMetrics";

export type FlowTarget =
  "scanner" | "wardrobe" | "social" | "scans" | "event" | "team" | "offline" | "edit" | "new" | "history";
type Props = {
  event?: DashboardEvent;
  mode: StudioHomeMode;
  data?: StudioOperations;
  error: boolean;
  retry: () => void;
  switcher: React.ReactNode;
  open: (target: FlowTarget) => void;
  prepared?: boolean;
  history: boolean;
};
export function EditionPicker({
  count,
  show,
  plain = false,
}: {
  count: number;
  show: () => void;
  plain?: boolean;
}) {
  const { t } = useFlowText();
  const body = (
    <>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: "#FF366A" }} />
      <Text style={{ color: c.ink, fontSize: 13, fontWeight: "500", flexShrink: 1 }}>
        {count > 1 ? t("liveCount", { count }) : t("live")}
      </Text>
      {count > 1 && <ChevronDown color={c.ink} size={15} />}
    </>
  );
  return count > 1 ? (
    <GlassPressable
      accessibilityRole="button"
      testID="flow-picker"
      onPress={show}
      style={[s.badge, plain && { backgroundColor: "transparent", borderWidth: 0 }]}
    >
      {body}
    </GlassPressable>
  ) : (
    <View style={s.badge}>{body}</View>
  );
}
export function Meter({ value, max }: { value?: number; max?: number }) {
  if (value == null || !max) return null;
  return (
    <View style={{ height: 6, borderRadius: 4, backgroundColor: "#303037", overflow: "hidden" }}>
      <LinearGradient
        style={{ height: 6, borderRadius: 4, width: (Math.min(1, value / max) * 100 + "%") as `${number}%` }}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        colors={[c.pink, "#FF4A77"]}
      />
    </View>
  );
}
function HomeSales({
  event,
  data,
  live,
  open,
}: {
  event: DashboardEvent;
  data?: StudioOperations;
  live: boolean;
  open: Props["open"];
}) {
  const { wide, desktop, width } = useFlowLayout(),
    { t, language } = useFlowText();
  const fallback = studioEventMetrics(event);
  const sold = event.externalTicketUrl ? undefined : (data?.totalTicketsSold ?? fallback.sold);
  const scans = event.externalTicketUrl ? undefined : (data?.scans.totalScanned ?? fallback.scanned);
  const revenue = event.externalTicketUrl
    ? undefined
    : data
      ? data.totalRevenueBani == null
        ? undefined
        : data.totalRevenueBani / 100
      : fallback.revenue;
  const num = (v?: number) => formatAmount(v, language);
  const amount = (large = false) => (
    <Text style={[s.value, { fontSize: large ? (desktop ? 64 : 55) : wide ? 25 : width < 360 ? 19 : 24 }]}>
      {num(revenue)}
      {revenue != null && (
        <Text style={{ fontWeight: "600", color: c.ink, fontSize: large ? 18 : live ? 12 : 19 }}> RON</Text>
      )}
    </Text>
  );
  const capacity = fallback.capacity;
  const stats = [
    { label: "sold", n: sold, max: capacity },
    { label: "admitted", n: scans, max: data?.scans.totalTickets ?? sold },
  ];
  if (wide && live)
    return (
      <View style={{ flex: 1, justifyContent: "space-between", gap: 18 }}>
        <View>
          <View style={[s.line, { justifyContent: "space-between" }]}>
            <Text style={[s.muted, { fontSize: 16 }]}>{t("income")}</Text>
            <Pressable
              onPress={() => open("event")}
              accessibilityRole="button"
              style={[s.badge, { backgroundColor: c.panel, minHeight: 44 }]}
            >
              <Settings2 size={17} color={c.ink} />
              <Text style={s.medium}>{t("manage")}</Text>
            </Pressable>
          </View>
          {amount(true)}
        </View>
        {stats.map(({ label, n, max }) => (
          <View key={label} style={{ gap: 14 }}>
            <View style={[s.line, { justifyContent: "space-between" }]}>
              <Text style={s.medium}>{t(label)}</Text>
              <Text style={s.medium}>
                {num(n)}
                {max != null ? " / " + num(max) : ""}
              </Text>
            </View>
            <Meter value={n} max={max} />
          </View>
        ))}
      </View>
    );
  return (
    <View style={{ gap: 10 }}>
      <View style={[s.line, { alignItems: "flex-start", minHeight: live ? 58 : 54 }]}>
        {stats.slice(0, live ? 2 : 1).map(({ n, label }, i) => (
          <View
            key={label}
            style={{
              gap: 4,
              flex: live ? (i === 0 ? 0.85 : 1.13) : 1,
              paddingLeft: i ? 14 : 0,
              borderLeftWidth: i ? 1 : 0,
              borderColor: c.line,
            }}
          >
            <Text style={s.muted}>{t(label)}</Text>
            <Text style={[s.value, { fontSize: width < 360 ? 19 : 24 }]}>
              {num(n)}
              {!live && capacity ? " / " + num(capacity) : ""}
            </Text>
          </View>
        ))}
        <View
          style={{
            gap: 4,
            flex: live ? 1.52 : 1,
            paddingLeft: live ? 14 : 0,
            borderLeftWidth: live ? 1 : 0,
            borderColor: c.line,
          }}
        >
          <Text style={s.muted}>{t("revenue")}</Text>
          {amount()}
        </View>
      </View>
      {!live && <Meter value={sold} max={capacity} />}
    </View>
  );
}
function Preparation({
  event,
  open,
  data,
  prepared,
  draft,
}: {
  event: DashboardEvent;
  open: Props["open"];
  data?: StudioOperations;
  prepared?: boolean;
  draft: boolean;
}) {
  const { wide } = useFlowLayout(),
    { t } = useFlowText();
  const rows = draft
    ? [
        {
          icon: CalendarDays,
          key: "venue",
          value: event.locationName && Date.parse(event.startTime) ? "saved" : "review",
          destination: "edit" as const,
        },
        { icon: Ticket, key: "access", value: "review", destination: "edit" as const },
      ]
    : [
        {
          icon: UsersRound,
          key: "team",
          value: data ? (data.scans.staff ? "assigned" : "setup") : "",
          destination: "team" as const,
        },
        {
          icon: Shirt,
          key: "wardrobe",
          value: data ? (data.cloakroom.zones ? "configured" : "setup") : "",
          destination: "wardrobe" as const,
        },
        ...(!event.externalTicketUrl
          ? [
              {
                icon: CloudDownload,
                key: "offline",
                value: prepared == null ? "" : prepared ? "prepared" : "notReady",
                destination: "offline" as const,
              },
            ]
          : []),
      ];
  return (
    <View
      style={
        draft
          ? {
              borderRadius: 22,
              borderCurve: "continuous",
              backgroundColor: c.panel,
              paddingHorizontal: 16,
              borderWidth: 1,
              borderColor: c.line,
            }
          : undefined
      }
    >
      {rows.map(({ key, icon: Icon, value, destination }, i) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          testID={"flow-prepare-" + key}
          onPress={() => open(destination)}
          style={({ pressed }) => [s.line, { gap: 14, opacity: pressed ? 0.7 : 1 }]}
        >
          <Icon color={draft ? c.pink : c.ink} size={20} />
          <View
            style={[
              s.line,
              {
                gap: 6,
                flex: 1,
                minHeight: wide ? 72 : draft ? 59 : 54,
                borderTopWidth: i ? 1 : 0,
                borderColor: c.line,
              },
            ]}
          >
            <Text style={[s.medium, { flex: 1 }]}>{t(key)}</Text>
            <Text
              style={{
                color:
                  draft || !value ? c.muted : value === "notReady" || value === "setup" ? "#FFBA60" : c.green,
                fontSize: 14,
                fontWeight: "500",
                flexShrink: 1,
              }}
            >
              {value ? t(value) : "—"}
            </Text>
            {draft && <ChevronRight size={15} color={c.muted} />}
          </View>
        </Pressable>
      ))}
    </View>
  );
}
export function FlowHome({ mode, event, data, open, prepared, retry, error, switcher, history }: Props) {
  const { wide, desktop, width, height, pad, bottom, top } = useFlowLayout();
  const { t, language } = useFlowText();
  const live = mode === "live",
    upcoming = mode === "upcoming",
    draft = mode === "draft",
    empty = !event;
  const h = wide
    ? Math.max(350, Math.min(495, height * (desktop ? 0.448 : 0.422)))
    : live
      ? 318
      : upcoming
        ? 295
        : 394;
  const date = event && new Date(event.startTime);
  const locale = language === "ro" ? "ro-RO" : "en-GB";
  const valid = date && Number.isFinite(date.getTime());
  const day = valid
    ? date.toLocaleDateString(locale, {
        timeZone: "Europe/Bucharest",
        day: "numeric",
        month: "short",
        weekday: !wide && !live ? "short" : undefined,
      })
    : "";
  const time = valid
    ? date.toLocaleTimeString(locale, {
        timeZone: "Europe/Bucharest",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "";
  const venue = event?.locationName || event?.city;
  const meta = (wide && !live ? [day, venue, time] : [venue, day, time]).filter(Boolean).join("   ·   ");
  const main = () => open(draft ? "edit" : event ? "event" : "new");
  const primary = live ? (
    <View style={[s.line, { gap: wide ? 13 : 10 }]}>
      {!event?.externalTicketUrl && (
        <FlowButton
          id="flow-scan"
          icon={ScanLine}
          label={t("scan")}
          wide={wide}
          onPress={() => open("scanner")}
        />
      )}
      <FlowButton
        id="flow-cloakroom"
        light
        icon={Shirt}
        label={t("wardrobe")}
        wide={wide}
        onPress={() => open("wardrobe")}
      />
    </View>
  ) : (
    <View style={s.line}>
      <FlowButton
        id="flow-primary"
        wide={wide}
        label={t(draft ? "resumeAction" : empty ? "newEvent" : "manageEvent")}
        icon={draft ? Pencil : empty ? Plus : Settings2}
        onPress={main}
      />
    </View>
  );
  return (
    <ScrollView
      testID={"flow-home-" + mode}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingHorizontal: wide ? pad : 0,
        paddingTop: wide ? top : 0,
        paddingBottom: bottom,
      }}
    >
      <View
        style={{
          flexDirection: wide ? "row" : "column",
          gap: wide ? (desktop ? 30 : 24) : 0,
          minHeight: wide && !live ? height - top - bottom - 12 : undefined,
        }}
      >
        <View
          style={[
            s.poster,
            {
              minHeight: h,
              paddingHorizontal: wide ? 32 : pad,
              paddingTop: wide ? 22 : top + (empty ? 14 : 4),
              paddingBottom: wide ? 32 : 22,
            },
            wide && { flex: live ? 1.43 : 1.09, borderRadius: 30 },
          ]}
        >
          <EventImage key={event?.id} uri={event?.bannerUrl} fadeIn={false} style={StyleSheet.absoluteFill} />
          <LinearGradient
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            colors={["#070709E6", "#07070914", "#07070922", "#070709df", c.bg]}
            locations={[0, 0.36, 0.48, 0.84, 1]}
          />
          <View style={[s.line, { justifyContent: "space-between", gap: 12 }]}>
            {!wide && <FlowBrand />}
            {live ? (
              switcher
            ) : !empty ? (
              <View style={s.badge}>
                {draft ? <Pencil size={15} color={c.ink} /> : <CalendarDays size={15} color={c.ink} />}
                <Text style={s.badgeText}>
                  {draft
                    ? t("draft")
                    : valid && typeof Intl.RelativeTimeFormat === "function"
                      ? new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
                          Math.max(0, Math.round((date.getTime() - Date.now()) / 86400000)),
                          "day",
                        )
                      : t("next")}
                </Text>
              </View>
            ) : null}
            {wide && live && <RoundControl label={t("manage")} onPress={main} icon={Ellipsis} />}
          </View>
          <View style={{ gap: wide && !live ? 26 : live ? 5 : 12 }}>
            <View style={[s.line, { justifyContent: "space-between", gap: 8 }]}>
              <PosterTitle
                title={event?.title || (wide ? "SPOTTR STUDIO" : t(history ? "next" : "first"))}
                size={wide ? (desktop ? 100 : 84) : width < 360 ? 39 : empty ? 41 : 52}
              />
              {!wide && live && (
                <RoundControl label={t("manage")} id="flow-manage" onPress={main} icon={Ellipsis} />
              )}
            </View>
            <Text style={{ fontSize: wide ? 18 : 14, lineHeight: wide ? 24 : 19, color: c.ink }}>
              {event ? meta : t(wide || history ? "organizer" : "firstHint")}
            </Text>
          </View>
        </View>
        <View
          style={{
            flex: wide ? 1 : undefined,
            marginHorizontal: wide ? 0 : pad,
            paddingTop: wide ? (live ? 4 : 38) : live ? 8 : 18,
            justifyContent: wide && (empty || draft) ? "flex-start" : "space-between",
            gap: wide ? 30 : live ? 19 : 24,
            minHeight: !wide && !live && !empty ? Math.max(334, height - h - bottom - 4) : undefined,
          }}
        >
          {wide && !live && (
            <Text style={[s.heading, { fontSize: 32 }]}>
              {t(empty ? (history ? "nextOwn" : "firstAction") : draft ? "resume" : "next")}
            </Text>
          )}
          {event && (live || upcoming) && <HomeSales event={event} live={live} data={data} open={open} />}
          {upcoming && <Text style={s.heading}>{t("ready")}</Text>}
          {(draft || empty) && (
            <View style={{ gap: 18, paddingTop: wide ? 0 : 14 }}>
              {!wide && <Text style={s.heading}>{t(draft ? "finish" : "basics")}</Text>}
              <Text
                style={[s.muted, { fontSize: 15, lineHeight: 21, marginBottom: empty && !wide ? 62 : 0 }]}
              >
                {t(draft ? "private" : "basicsHint")}
              </Text>
            </View>
          )}
          {event && !live && (
            <Preparation event={event} data={data} open={open} prepared={prepared} draft={draft} />
          )}
          {upcoming && !event?.externalTicketUrl && <Text style={s.muted}>{t("offlineNote")}</Text>}
          {empty && wide && (
            <View
              style={{
                backgroundColor: c.panel,
                borderRadius: 22,
                borderCurve: "continuous",
                paddingHorizontal: 17,
              }}
            >
              {[FileText, CalendarDays, Ticket].map((Icon, i) => (
                <View key={i} style={[s.line, { gap: 14, minHeight: 68 }]}>
                  <Icon size={20} color={c.pink} />
                  <Text style={s.medium}>{t(["details", "venue", "access"][i]!)}</Text>
                </View>
              ))}
            </View>
          )}
          {wide && (draft || empty) && <View style={{ flex: 1 }} />}
          {primary}
          {empty && history && (
            <Pressable
              accessibilityRole="button"
              onPress={() => open("history")}
              style={{ alignItems: "center", padding: 15 }}
            >
              <Text style={s.medium}>{t("archive")}</Text>
            </Pressable>
          )}
        </View>
      </View>
      {error && (
        <Pressable accessibilityRole="button" style={{ padding: 14, alignItems: "center" }} onPress={retry}>
          <Text style={s.muted}>
            {t("opsError")} · {t("retry")}
          </Text>
        </Pressable>
      )}
      {live && (
        <View style={{ marginTop: wide ? (desktop ? 40 : 28) : 17 }}>
          <FlowMetrics external={!!event?.externalTicketUrl} data={data} open={open} />
        </View>
      )}
    </ScrollView>
  );
}
const s = StyleSheet.create({
  poster: { justifyContent: "space-between", overflow: "hidden", borderCurve: "continuous", gap: 28 },
  line: { alignItems: "center", flexDirection: "row" },
  badge: {
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    paddingHorizontal: 13,
    gap: 8,
    minHeight: 40,
    backgroundColor: "#13131BD9",
    borderRadius: 40,
    borderColor: c.line,
    borderWidth: 1,
    flexShrink: 1,
  },
  badgeText: { fontSize: 13, fontWeight: "500", color: c.ink, flexShrink: 1 },
  muted: { fontSize: 13, color: c.muted, lineHeight: 18 },
  value: { fontSize: 24, color: c.ink, fontWeight: "600", letterSpacing: -0.75 },
  heading: { fontSize: 20, fontWeight: "700", color: c.ink, letterSpacing: -0.55 },
  medium: { fontSize: 15, fontWeight: "500", color: c.ink },
});

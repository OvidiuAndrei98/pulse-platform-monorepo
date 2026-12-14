import React from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronRight, House, Megaphone, Pencil, Settings2, type LucideIcon } from "lucide-react-native";
import { dashboardEventCapabilities, dashboardEventStatus, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import type { DashboardEvent } from "../dashboard/data";
import { useEventClock } from "../data/useEventClock";
import { EventImage } from "../ui/common";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { FlowBack, PosterTitle, useFlowText } from "./FlowControls";
import { Meter } from "./FlowHome";
import { formatAmount } from "./FlowMetrics";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Props = {
  event: DashboardEvent;
  selected?: "manageEvent";
  back?(): void;
  overview?(): void;
  manage?(): void;
  edit?(): void;
  promote?(): void;
  disabled?: boolean;
  cover?: React.ReactNode;
  caption?: string;
  compact?: boolean;
  children?: React.ReactNode;
};

/** Shared left column on the wide management, edit and review screens. */
export function StudioEditorWorkspace({ event, selected, back, overview, manage, edit, promote, disabled, cover, caption, compact, children }: Props) {
  const { desktop, width } = useFlowLayout();
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const now = useEventClock(event);
  const { live, past } = dashboardEventCapabilities(event, now);
  const { sold, capacity, revenue, scanned } = studioEventMetrics(event);
  const status = live ? t("live") : !past && event.status === "published" ? t("filter.upcoming") : copy(dashboardEventStatus(event, now));
  const date = new Date(event.startTime);
  const day = Number.isFinite(date.getTime()) && date.toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB",
    { timeZone: DISCOVERY_TIME_ZONE, day: "numeric", month: "short" });
  const time = day && date.toLocaleTimeString("en-GB", { timeZone: DISCOVERY_TIME_ZONE, hour: "2-digit", minute: "2-digit" });
  const rows: [string, LucideIcon, (() => void) | undefined][] = [
    ["edition.overview", House, overview], ["manageEvent", Settings2, manage],
    ["mEdit", Pencil, edit], ["mNewPromo", Megaphone, promote],
  ];
  const number = (value?: number) => formatAmount(value, language);
  const metrics = [
    ["edition.sold", number(sold) + (capacity ? " / " + number(capacity) : ""), .34],
    ["income", number(revenue) + (revenue != null ? " RON" : ""), .41],
    ["admitted", number(scanned), .25],
  ] as const;
  const size = Math.min(desktop ? 27 : 23, width * .0195);
  const posterHeight = compact ? (children ? 174 : 200) : caption != null ? Math.min(360, Math.max(236, width * .222)) : desktop ? 402 : 336;
  const maxTitleSize = compact ? 44 : caption != null && width < 1200 ? 52 : 72;
  const titleSize = Math.min(maxTitleSize, Math.max(34, 72 * Math.sqrt(15 / event.title.length)));
  return <View style={{ gap: compact ? 14 : 19, flexGrow: 1 }}>
    <View style={[s.box, s.poster, { minHeight: posterHeight }]}>
      <EventImage style={StyleSheet.absoluteFill} uri={event.bannerUrl} fallback="neutral" fadeIn={false} />
      <LinearGradient style={StyleSheet.absoluteFill} colors={["#07070936", "#07070900", "#070709DB", c.bg]} locations={[0, .35, .9, 1]} />
      <View style={[s.line, { gap: 10 }, !!cover && { flexWrap: "wrap", paddingRight: 196 }]}>
        {back && <FlowBack onPress={back} />}
        <View style={[s.line, s.status, !!cover && { marginLeft: 0 }]}>
          {live && <View style={s.dot} />}
          <Text style={s.statusText}>{status}</Text>
        </View>
      </View>
      <View style={{ paddingHorizontal: 8, gap: compact ? 8 : 17 }}>
        <PosterTitle title={event.title} size={titleSize} />
        <Text style={s.meta}>{caption ?? [event.locationName || event.city, day, time].filter(Boolean).join("    ·    ")}</Text>
      </View>
      {cover}
    </View>
    {children ?? ((!event.externalTicketUrl || rows.some(([key,,run]) => key === selected || run)) && <View style={[s.box, s.workspace, caption != null && { flexGrow: 0, paddingBottom: 4 }]}>
      {!event.externalTicketUrl && <View style={{ paddingHorizontal: 13, paddingTop: 21, paddingBottom: desktop ? 19 : 15 }}>
        <View style={[s.line, { alignItems: "flex-start", marginBottom: desktop ? 24 : 18 }]}>
          {metrics.map(([key, value, flex]) => <View key={key} style={{ gap: 11, flex }}>
            <Text style={s.label}>{t(key)}</Text>
            <Text style={[s.amount, { fontSize: size, lineHeight: Math.ceil(size * 1.25), letterSpacing: -size * .048 }]}>{value}</Text>
          </View>)}
        </View>
        <Meter max={capacity} value={sold} />
      </View>}
      {rows.map(([key, Icon, onPress]) => {
        const current = key === selected;
        if (!onPress && !current) return null;
        return <MotionPressable key={key} accessibilityRole="button" disabled={disabled || !onPress}
          accessibilityState={{ selected: current }} testID={"flow-workspace-" + key} onPress={onPress}
          style={[s.line, s.nav, { minHeight: desktop ? 79.75 : 70.5 }, current && { backgroundColor: "#371623" }]}>
          <Icon color={c.pink} strokeWidth={1.8} size={21} />
          <Text style={s.navLabel}>{t(key)}</Text>
          {current ? <View style={s.dot} /> : <ChevronRight size={17} color="#898994" />}
        </MotionPressable>;
      })}
    </View>)}
  </View>;
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  box: { borderRadius: 24, borderCurve: "continuous", borderWidth: 1, borderColor: "#FBFBFC0F", overflow: "hidden" },
  poster: { justifyContent: "space-between", padding: 15, paddingBottom: 20, gap: 16 },
  status: { minHeight: 29, gap: 7, marginLeft: "auto", marginRight: 10, paddingHorizontal: 12, borderRadius: 20,
    backgroundColor: "#0A0A11C2", borderColor: "#FBFBFC1F", borderWidth: 1 },
  statusText: { color: c.ink, fontSize: 11.5, lineHeight: 15, fontWeight: "500", letterSpacing: -.17 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#FF3663" },
  meta: { color: c.ink, fontSize: 15, lineHeight: 19, letterSpacing: -.24 },
  workspace: { flexGrow: 1, backgroundColor: "#151519", paddingHorizontal: 8, paddingBottom: 13, rowGap: 4 },
  label: { color: "#A8A8B3", fontSize: 14, lineHeight: 18, letterSpacing: -.22 },
  amount: { color: c.ink, fontWeight: "600", fontVariant: ["tabular-nums"] },
  nav: { paddingHorizontal: 16, gap: 17, borderRadius: 16, borderCurve: "continuous" },
  navLabel: { flex: 1, color: c.ink, fontWeight: "500", fontSize: 16, lineHeight: 20, letterSpacing: -.4 },
});

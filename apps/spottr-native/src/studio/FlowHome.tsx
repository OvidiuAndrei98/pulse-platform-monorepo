import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { OverviewScroll } from "./StudioTabPane";
import { LinearGradient } from "expo-linear-gradient";
import {
  FileText,
  Shirt,
  Settings2,
  ChevronDown,
  ChevronRight,
  ScanLine,
  CloudDownload,
  UsersRound,
  CalendarDays,
  Ticket,
  Pencil,
  Plus,
} from "lucide-react-native";
import type { StudioHomeMode } from "@packages/app-core/studio/flow";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import type { DashboardEvent } from "../dashboard/data";
import { Text } from "../ui/Text";
import { GlassInputSurface } from "../ui/GlassInputSurface";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";
import { FlowBrand, FlowButton, StudioCapsule, useFlowText } from "./FlowControls";
import { WideOverview } from "./WideOverview";
import { EventSummary, LiveOverview, NextEditions } from "./LiveOverview";

export type FlowTarget =
  "scanner" | "wardrobe" | "social" | "scans" | "event" | "team" | "offline" | "edit" | "new" | "history";
type Props = {
  upcoming: readonly DashboardEvent[];
  onEvents: () => void;
  onEvent: (id: string) => void;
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
  show?: () => void;
  plain?: boolean;
}) {
  const { t } = useFlowText();
  const { wide } = useFlowLayout();
  const badge = [s.badge, wide && { minHeight: 42, borderWidth: 0, backgroundColor: "#18181D", paddingHorizontal: 17, gap: 10 }];
  const body = (
    <>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: "#FF366A" }} />
      <Text style={{ color: c.ink, fontSize: wide ? 14 : 13, fontWeight: "600", flexShrink: 1 }}>
        {count > 1 ? t("liveCount", { count }) : t("live")}
      </Text>
      {count > 1 && <ChevronDown color={c.ink} size={15} />}
    </>
  );
  return count > 1 && show ? (
    <StudioCapsule
      accessibilityRole="button"
      testID="flow-picker"
      onPress={show}
      style={[badge, plain && { backgroundColor: "transparent", borderWidth: 0 }]}
    >
      {body}
    </StudioCapsule>
  ) : (
    <GlassInputSurface interactive={false} style={badge}>{body}</GlassInputSurface>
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
export const FlowHome = React.memo(function FlowHome(props: Props) {
  const { mode, event, data, open, prepared, retry, error, history } = props;
  const { wide, desktop, pad, bottom, top } = useFlowLayout();
  const { t } = useFlowText();
  if (event && mode === "live") {
    const Overview = wide ? WideOverview : LiveOverview;
    return <Overview key={event.id} {...props} event={event} />;
  }
  const upcoming = mode === "upcoming";
  const draft = mode === "draft";
  const empty = !event;
  const main = () => open(draft ? "edit" : event ? "event" : "new");
  const primary = (
    <View style={[s.line, wide && { minWidth: 178, alignSelf: "flex-start" }]}>
      <FlowButton
        id="flow-primary"
        stacked={wide}
        label={t(draft ? "resumeAction" : empty ? "newEvent" : "manageEvent")}
        icon={draft ? Pencil : empty ? Plus : Settings2}
        onPress={main}
      />
    </View>
  );
  const label = event ? <View style={s.badge}>
    {draft ? <Pencil size={15} color={c.ink} /> : <CalendarDays size={15} color={c.ink} />}
    <Text style={s.badgeText}>{t(draft ? "draft" : "next")}</Text>
  </View> : null;
  const header = <>{wide ? <Text style={[s.title, desktop && { fontSize: 34 }]}>{t("overviewTitle")}</Text> : <FlowBrand />}{label}</>;
  // Share width only side by side. Stacked panels need their own content height.
  const column = desktop && { flex: 1, minWidth: 0 };
  const prep = <View style={[s.section, column]}>
    <Text style={s.heading}>{t(upcoming ? "ready" : draft ? "finish" : history ? "nextOwn" : "firstAction")}</Text>
    {!upcoming && <Text style={s.muted}>{t(draft ? "private" : "basicsHint")}</Text>}
    {event ? <Preparation event={event} data={data} open={open} prepared={prepared} draft={draft} /> :
      [FileText, CalendarDays, Ticket].map((Icon, index) => <View key={index} style={[s.line, { gap: 14, minHeight: 44 }]}>
        <Icon size={20} color={c.pink} /><Text style={s.medium}>{t(["details", "venue", "access"][index]!)}</Text>
      </View>)}
    {upcoming && !event?.externalTicketUrl && <>
      <Text style={s.muted}>{t("offlineNote")}</Text>
      <FlowButton id="flow-scan" squircle stacked label={t("scan")} icon={ScanLine} onPress={()=>open("scanner")}/>
    </>}
    {(!wide || !event) && primary}
    {empty && history && <Pressable accessibilityRole="button" onPress={() => open("history")} style={{ padding: 14 }}>
      <Text style={s.medium}>{t("archive")}</Text>
    </Pressable>}
  </View>;
  const next = event && upcoming && props.upcoming.some(other => other.id !== event.id) ?
    <View style={column}><NextEditions {...props} event={event} /></View> : null;
  if (wide && event) return <WideOverview {...props} event={event} switcher={label}
    preparation={{ mode: draft ? "draft" : "upcoming", action: primary, content:
      <View style={{ flexDirection: desktop ? "row" : "column", gap: 16 }}>
        {prep}
        {next}
      </View> }} />;
  return <OverviewScroll {...studioScrollProps} testID={"flow-home-" + mode} showsVerticalScrollIndicator={false}
    contentContainerStyle={{ paddingHorizontal: pad, paddingTop: top, paddingBottom: bottom }}>
    {event ? <EventSummary event={event} data={data} header={header} open={main} /> :
      <View style={[s.line, { minHeight: 44 }]}>{header}</View>}
    {error && <Pressable accessibilityRole="button" style={{ paddingVertical: 14 }} onPress={retry}>
      <Text style={s.muted}>{t("opsError")} · {t("retry")}</Text>
    </Pressable>}
    <View style={{ marginTop: 20 }}>{prep}</View>
    {next}
  </OverviewScroll>;
});
const s = StyleSheet.create({
  section: { backgroundColor: "#18181D", borderRadius: 22, padding: 18, gap: 14 },
  title: { color: c.ink, fontSize: 28, fontWeight: "700", letterSpacing: -1.15 },
  line: { alignItems: "center", flexDirection: "row" },
  badge: {
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    paddingHorizontal: 13,
    gap: 8,
    minHeight: 40,
    backgroundColor: "#202026",
    borderRadius: 40,
    borderColor: c.line,
    borderWidth: 1,
    flexShrink: 1,
  },
  badgeText: { fontSize: 13, fontWeight: "500", color: c.ink, flexShrink: 1 },
  muted: { fontSize: 13, color: c.muted, lineHeight: 18 },
  heading: { fontSize: 20, fontWeight: "700", color: c.ink, letterSpacing: -0.55 },
  medium: { fontSize: 15, fontWeight: "500", color: c.ink },
});

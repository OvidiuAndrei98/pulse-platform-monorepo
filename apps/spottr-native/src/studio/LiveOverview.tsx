import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronRight, ScanLine, Shirt, UsersRound } from "lucide-react-native";
import { studioDateParts, studioMonthScale, studioOverview, studioUpNext } from "@packages/app-core/studio/flow";
import { studioScanChart, type StudioOperations } from "@packages/app-core/studio/operations";
import type { DashboardEvent } from "../dashboard/data";
import { useNavbarScroll } from "../navigation/useNavbarScroll";
import { EventImage } from "../ui/common";
import { ProfileSettingsRow } from "../profile/ProfileSettingsRow";
import { profilePanel, settingsStyles } from "../profile/settingsStyles";
import { Text } from "../ui/Text";
import { FlowBrand, FlowButton, useFlowText } from "./FlowControls";
import { FlowChart, formatAmount } from "./FlowMetrics";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";
import type { FlowTarget } from "./FlowHome";

export type LiveProps = {
  active: boolean;
  event: DashboardEvent;
  upcoming: readonly DashboardEvent[];
  data?: StudioOperations;
  switcher: React.ReactNode;
  open: (target: FlowTarget) => void;
  onEvent: (id: string) => void;
  onEvents: () => void;
  retry: () => void;
  error: boolean;
};

function DateColumn({ event, main = false }: { event: DashboardEvent; main?: boolean }) {
  const { language } = useFlowText();
  const { day, month } = studioDateParts(event.startTime, language);
  const dayStyle = main ? s.mainDay : s.day;
  const monthSize = dayStyle.fontSize * studioMonthScale(month);
  return <View style={[s.date, main && s.mainDate]} accessible accessibilityLabel={day + " " + month}>
    <Text style={[s.dayLabel, dayStyle]}>{day}</Text>
    <Text style={[s.month, { fontSize: monthSize, lineHeight: Math.ceil(monthSize * 1.05) }]}>
      {month.toUpperCase()}
    </Text>
  </View>;
}

function Caption({ event, main = false }: { event: DashboardEvent; main?: boolean }) {
  const { language } = useFlowText();
  const { time } = studioDateParts(event.startTime, language);
  const venue = event.locationName || event.city;
  const style = main ? s.venue : s.secondary;
  return <View style={{ flexDirection: "row", alignItems: "baseline", gap: 7 }}>
    {!!venue && <Text numberOfLines={1} style={[style, { flexShrink: 1 }]}>{venue}</Text>}
    {!!venue && !!time && <Text style={style}>·</Text>}
    {!!time && <Text numberOfLines={1} style={style}>{time}</Text>}
  </View>;
}

export function NextEditions({ event, upcoming, onEvent, onEvents }: LiveProps) {
  const { t } = useFlowText();
  const rows = studioUpNext(upcoming, event.id);
  if (!rows.length) return null;
  const only = rows.length === 1 ? rows[0] : undefined;
  if (only) return <Pressable testID={"flow-upcoming-" + only.id} accessibilityRole="button" onPress={() => onEvent(only.id)}
    style={[s.line, { marginTop: 15, minHeight: 46, gap: 12 }]}>
    <EventImage uri={only.bannerUrl} style={[s.thumb, { width: 52, height: 42, borderRadius: 11 }]} fallback="neutral" fadeIn={false} />
    <View style={{ flex: 1 }}>
      <Text style={s.label} numberOfLines={2}>{only.title}</Text>
      <Text style={s.secondary} numberOfLines={1}>{[t("upNextTitle"), only.locationName || only.city].filter(Boolean).join(" · ")}</Text>
    </View>
    <DateColumn event={only} />
  </Pressable>;
  return <View style={{ marginTop: 16 }}>
    <View style={[s.line, { minHeight: 44, marginBottom: 5 }]}>
      <Text accessibilityRole="header" style={[s.label, { flex: 1, fontSize: 22, lineHeight: 28 }]}>{t("upNextTitle")}</Text>
      <Pressable accessibilityRole="button" onPress={onEvents} hitSlop={10}>
        <Text style={{ color: "#FF416B", fontSize: 14, fontWeight: "700" }}>{t("seeEvents")}</Text>
      </Pressable>
    </View>
    <View style={profilePanel}>
      {rows.map((item, index) => <Pressable key={item.id} accessibilityRole="button"
        testID={"flow-upcoming-" + item.id} style={[s.line, s.item]} onPress={() => onEvent(item.id)}>
        <EventImage uri={item.bannerUrl} style={s.thumb} fallback="neutral" fadeIn={false} />
        <View style={{ flex: 1, gap: 5 }}>
          <Text numberOfLines={2} style={s.label}>{item.title}</Text>
          <Caption event={item} />
        </View>
        <DateColumn event={item} />
        {index > 0 && <View style={s.separator} />}
      </Pressable>)}
    </View>
  </View>;
}

export function OverviewProgress({ value, max, white }: { value?: number; max?: number; white?: boolean }) {
  if (!max || value == null) return null;
  return <View style={[s.track, white !== undefined && { height: 6 }]}>
    <LinearGradient colors={white ? [c.ink, c.ink] : ["#FF0044", "#FF426E"]}
      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
      style={{ height: "100%", borderRadius: 4, width: Math.min(100, 100 * value / max) + "%" as `${number}%` }} />
  </View>;
}

export function EventSummary({ event, data, header, open, onTickets }: {
  event: DashboardEvent;
  data?: StudioOperations;
  header: React.ReactNode;
  open?: LiveProps["open"];
  onTickets?: () => void;
}) {
  const { t, language } = useFlowText();
  const { sold, capacity, revenue } = studioOverview(event, data);
  const external = !!event.externalTicketUrl?.trim();
  const fmt = (n?: number) => formatAmount(n, language);
  const feature = <>
    <EventImage uri={event.bannerUrl} fadeIn={false} fallback="neutral" style={s.photo} />
    <View style={[s.line, { marginTop: 10, gap: 10, alignItems: "stretch" }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text accessibilityRole="header" style={s.title}>{event.title}</Text>
        <Caption event={event} main />
      </View>
      <DateColumn event={event} main />
    </View>
  </>;
  return <>
    <View testID="flow-overview-header" style={[s.line, { minHeight: 44, marginBottom: 13, gap: 8 }]}>{header}</View>
    {open ? <Pressable accessibilityRole="button" testID="flow-featured" onPress={() => open(event.status === "draft" ? "edit" : "event")}>{feature}</Pressable>
      : <View testID="flow-edition-cover">{feature}</View>}
    {event.status === "draft" ? null : !external ? <View testID={open ? "flow-home-sales" : "flow-edition-sales"} style={{ marginTop: 12, gap: 9 }}>
      <View style={[s.line, { gap: 8, flexWrap: "wrap" }]}>
        <Pressable disabled={!onTickets && !open} accessibilityRole="button" hitSlop={7}
          onPress={onTickets ?? (() => open?.("event"))}>
          <Text style={s.label}>{fmt(sold)}<Text style={s.info}>{capacity ? "  / " + fmt(capacity) : ""} {t("soldLabel")}</Text></Text>
        </Pressable>
        <Pressable testID={open ? "flow-social" : undefined} disabled={!open} accessibilityRole="button"
          accessibilityLabel={t("social") + " · " + fmt(revenue)} hitSlop={7} onPress={() => open?.("social")}>
          <Text style={s.label}>{fmt(revenue)}{revenue != null && <Text style={s.info}>  RON</Text>}</Text>
        </Pressable>
      </View>
      <OverviewProgress value={sold} max={capacity} />
    </View> : open ? <Pressable accessibilityRole="button" testID="flow-social" style={{ paddingTop: 14 }} onPress={() => open("social")}>
      <Text style={s.info}>{t("social")} ›</Text>
    </Pressable> : <Text style={s.info}>{t("edition.external")}</Text>}
  </>;
}

export function LiveOverview(props: LiveProps) {
  const { t, language } = useFlowText();
  const { pad, top, bottom, narrow } = useFlowLayout();
  const { event, data, open, error, retry, switcher } = props;
  const internal = !event.externalTicketUrl?.trim();
  const { scanned, free } = studioOverview(event, data);
  const navbar = useNavbarScroll(props.active);
  const fmt = (n?: number) => formatAmount(n, language);
  const desk = data?.cloakroom;
  return <View style={{ flex: 1, backgroundColor: "#09090B" }}>
    <ScrollView {...studioScrollProps} {...navbar} testID="flow-home-live" showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: pad, paddingTop: top, paddingBottom: bottom }}>
      <EventSummary event={event} data={data} open={open} header={<><FlowBrand />{switcher}</>} />
      <View style={{ marginTop: 20, flexDirection: narrow ? "column" : "row", gap: 10 }}>
        {internal && <FlowButton squircle id="flow-scan" stacked={narrow} icon={ScanLine} label={t("scan")} onPress={() => open("scanner")} />}
        <FlowButton squircle id="flow-cloakroom" stacked={narrow} light icon={Shirt} label={t("wardrobe")} onPress={() => open("wardrobe")} />
      </View>
      {error && <Pressable accessibilityRole="button" style={{ paddingVertical: 12 }} onPress={retry}>
        <Text style={s.info}>{t("opsError")} · {t("retry")}</Text>
      </Pressable>}
      <View style={[profilePanel, { marginTop: 22 }]}>
        {internal && <>
          <ProfileSettingsRow testID="flow-scans" icon={ScanLine} tileColor={c.pink}
            title={fmt(scanned) + " " + t("checkLabel")}
            hint={scanned === 0 ? t("firstGuest") : data ? studioScanChart(data).total + " " + t("period") : "—"}
            onPress={() => open("scans")}
            trailing={data?.scans.staff ? <View style={[s.line, { gap: 5 }]}>
              <UsersRound color={c.muted} size={16} /><Text style={s.secondary}>{data.scans.staff}</Text>
              <ChevronRight size={16} color={c.muted} />
            </View> : undefined} />
          {data && scanned !== 0 && <View style={{ minHeight: 73, paddingHorizontal: 14 }}>
            <FlowChart data={data} overview />
          </View>}
        </>}
        <ProfileSettingsRow testID="flow-wardrobe" icon={Shirt} tileColor={c.pink} title={t("wardrobe")}
          separator={internal} onPress={() => open("wardrobe")}
          value={free != null && desk ? t("freeNow", { free, capacity: desk.capacity }) : desk ? t("edition.configure") : "—"}
          valueColor={free != null && desk ? "#55E4BE" : undefined} />
      </View>
      <NextEditions {...props} />
    </ScrollView>
  </View>;
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  photo: { width: "100%", aspectRatio: 3 / 2, borderRadius: 22, borderCurve: "continuous", overflow: "hidden" },
  thumb: { width: 60, height: 60, borderRadius: 14, borderCurve: "continuous" },
  title: { color: c.ink, fontSize: 32, lineHeight: 38, letterSpacing: -1.65, fontWeight: "700" },
  label: { color: c.ink, fontSize: 16, lineHeight: 20, fontWeight: "700", letterSpacing: -.55 },
  venue: { color: "#C3C3CD", fontSize: 14, lineHeight: 20, letterSpacing: -.35 },
  info: { color: "#ACACBA", fontSize: 13.5, lineHeight: 18, fontWeight: "500", letterSpacing: -.35 },
  secondary: { color: "#ACACBA", fontSize: 12, lineHeight: 16, letterSpacing: -.25 },
  date: { alignItems: "center", flexShrink: 0, minWidth: 28 },
  mainDate: { minWidth: 40, alignSelf: "flex-start", marginTop: 2 },
  dayLabel: { color: c.ink, letterSpacing: -.8, fontWeight: "700", includeFontPadding: false },
  day: { fontSize: 22, lineHeight: 23 },
  mainDay: { fontSize: 32, lineHeight: 34 },
  month: { color: "#FF416B", fontWeight: "700", includeFontPadding: false, marginTop: -1 },
  item: { minHeight: 84, paddingHorizontal: 14, paddingVertical: 10, gap: 12 },
  separator: { ...settingsStyles.separator, position: "absolute", top: 0, left: 0, right: 0, marginLeft: 86 },
  track: { height: 4, borderRadius: 4, backgroundColor: "#34343D", overflow: "hidden" },
});

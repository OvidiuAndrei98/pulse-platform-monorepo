import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { CalendarDays, ChevronDown, ChevronRight, MicVocal, Pencil, Ticket, Tickets } from "lucide-react-native";
import Svg, { Circle } from "react-native-svg";
import type { EditionRow, EditionSection, EditionSummary } from "@packages/app-core/studio/editionSummary";
import type { DashboardEvent } from "../dashboard/data";
import { EventImage } from "../ui/common";
import { Text } from "../ui/Text";
import { FlowButton, PosterTitle, useFlowText } from "./FlowControls";
import { flowColors as c } from "./flowTheme";

type Props = {
  event: DashboardEvent;
  section: EditionSection;
  summary: EditionSummary;
  edit?: () => void;
};

function SummaryRow({ row, tickets, first }: { row: EditionRow; tickets: boolean; first: boolean }) {
  const [expanded, toggle] = useState(false);
  const Icon = tickets ? Ticket : MicVocal;
  const Arrow = expanded ? ChevronDown : ChevronRight;
  const body = (
    <View style={s.row}>
      <Icon color={c.pink} size={21} strokeWidth={1.8} />
      <View style={[s.rowBody, !first && s.divider, tickets && { minHeight: 100 }]}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.name}>{row.name}</Text>
          {!!row.caption && <Text style={s.caption}>{row.caption}</Text>}
        </View>
        {!!row.value && <Text style={s.value}>{row.value}</Text>}
        {!!row.details && <Arrow color="#898994" size={16} />}
      </View>
    </View>
  );
  return row.details ? (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} aria-expanded={expanded} onPress={() => toggle(!expanded)}>
      {body}
      {expanded && <Text style={[s.note, { marginLeft: 35, paddingBottom: 20 }]}>{row.details}</Text>}
    </Pressable>
  ) : body;
}

export function FlowEditionSummary({ event, section, summary, edit }: Props) {
  const { t } = useFlowText();
  const tickets = section === "tickets";
  const metrics = summary.metrics && (
    <View style={[s.card, s.metrics]}>
      <LinearGradient style={StyleSheet.absoluteFill} colors={["#211B25", "#301C29", "#68172F"]}
        start={{ x: 0, y: 0.6 }} end={{ x: 1, y: 0.4 }} />
      <Svg width={350} height={138} style={{ position: "absolute", right: 0, top: 0 }} pointerEvents="none">
        {Array.from({ length: 10 }, (_, i) =>
          <Circle key={i} cx={324} cy={-17} r={66 + 12 * i} stroke="#F49EBA" strokeOpacity={0.14 - i * 0.01} fill="none" />)}
      </Svg>
      {summary.metrics.map(([label, value]) => (
        <View key={label} style={{ flex: 1, minWidth: 0, gap: 13 }}>
          <Text style={s.label}>{label}</Text>
          <Text style={s.count} adjustsFontSizeToFit numberOfLines={1}>{value}</Text>
        </View>
      ))}
    </View>
  );
  return (
    <View testID={"flow-summary-" + section} style={{ flexGrow: 1 }}>
      {summary.poster && (
        <View style={[s.card, s.cover, { minHeight: section === "overview" ? 228 : 221 }]}>
          <EventImage style={StyleSheet.absoluteFill} uri={event.bannerUrl} fallback="neutral" fadeIn={false} />
          <LinearGradient style={StyleSheet.absoluteFill} colors={["#07070900", "#07070933", "#070709"]}
            locations={[0, 0.45, 1]} />
          <PosterTitle title={event.title} size={49} />
          <Text style={[s.value, { maxWidth: "100%", color: c.ink }]}>{summary.poster}</Text>
        </View>
      )}
      {tickets && metrics}
      {summary.heading && (
        <Text accessibilityRole="header" style={[s.heading, { marginTop: section === "overview" ? 27 : 34 }]}>
          {summary.heading}
        </Text>
      )}
      {section === "overview" && (
        <View style={{ gap: 22, marginTop: 22, marginBottom: 44 }}>
          {!!summary.metadata && <Text style={[s.note, { color: c.ink }]}>{summary.metadata}</Text>}
          {!!summary.description && <Text style={s.note}>{summary.description}</Text>}
        </View>
      )}
      {!tickets && metrics}
      {!!summary.rows?.length && (
        <View style={[s.card, { paddingHorizontal: 15, marginTop: tickets ? 26 : 29 }]}>
          {summary.rows.map((row, i) =>
            <SummaryRow key={row.id ?? i} row={row} tickets={tickets} first={!i} />)}
        </View>
      )}
      {summary.sales && (
        <View style={[s.card, s.row, s.sales]}>
          <CalendarDays color={c.pink} size={21} />
          <View style={{ flex: 1, gap: 8 }}>
            <Text style={s.name}>{t("summary.sales")}</Text>
            <Text style={[s.value, { color: "#D3CAD0", maxWidth: "100%" }]}>{summary.sales}</Text>
          </View>
        </View>
      )}
      {summary.note && <Text style={[s.note, { marginTop: 28 }]}>{summary.note}</Text>}
      {edit && (
        <View style={{ flexGrow: 1, justifyContent: "flex-end", paddingTop: 32 }}>
          <FlowButton id="flow-summary-edit" icon={tickets ? Tickets : Pencil} label={summary.action}
            stacked onPress={edit} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: "#17171C", borderRadius: 18, borderCurve: "continuous",
    borderWidth: 1, borderColor: "#FBFBFC0F", overflow: "hidden" },
  cover: { justifyContent: "flex-end", padding: 15, paddingBottom: 13, gap: 10, borderRadius: 20 },
  metrics: { flexDirection: "row", minHeight: 138, paddingHorizontal: 17, paddingVertical: 30, gap: 12 },
  label: { color: "#EACFD9", fontSize: 12.5, lineHeight: 16, letterSpacing: -.2, fontWeight: "500" },
  count: { color: c.ink, fontWeight: "600", fontSize: 25, lineHeight: 32, letterSpacing: -1 },
  heading: { color: c.ink, fontSize: 19, lineHeight: 24, letterSpacing: -.82, fontWeight: "700" },
  note: { color: "#A8A8B3", fontSize: 13.5, lineHeight: 17, letterSpacing: -.21, fontWeight: "500" },
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  rowBody: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 95, paddingVertical: 14 },
  divider: { borderTopWidth: 1, borderColor: "#FBFBFC17" },
  name: { color: c.ink, fontSize: 15, fontWeight: "600", lineHeight: 19, letterSpacing: -.36 },
  caption: { color: "#A8A8B3", fontSize: 12, lineHeight: 15, fontWeight: "500" },
  value: { color: "#A8A8B3", fontSize: 13, lineHeight: 17, fontWeight: "500", letterSpacing: -.21, maxWidth: "42%" },
  sales: { backgroundColor: "#27151F", minHeight: 132, marginTop: 36, padding: 16, alignItems: "flex-start" },
});

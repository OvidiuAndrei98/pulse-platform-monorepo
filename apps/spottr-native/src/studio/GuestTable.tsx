import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { BadgePercent, ChevronLeft, ChevronRight, Ticket } from "lucide-react-native";
import type { GuestPage } from "@packages/app-core/studio/guestLists";
import { Text } from "../ui/Text";
import { useFlowText } from "./FlowControls";
import { flowColors as c } from "./flowTheme";

export function GuestPager({ page, onChange, name, id, summary }: {
  page: GuestPage; onChange(index: number): void; name: string; id: string; summary?: string;
}) {
  const { t } = useFlowText();
  if (page.pages < 2) return summary ? <Text style={s.note} accessibilityLiveRegion="polite">{summary}</Text> : null;
  return <View style={[s.pager, !!summary && { marginLeft: 0 }]}>
    <Text style={[s.note, !!summary && { marginRight: "auto" }]} accessibilityLiveRegion="polite">{summary ?? `${page.start + 1}–${page.end} / ${page.total}`}</Text>
    {([-1, 1] as const).map(step => {
      const next = page.index + step;
      const disabled = next < 0 || next >= page.pages;
      const Icon = step < 0 ? ChevronLeft : ChevronRight;
      return <Pressable key={step} accessibilityRole="button" disabled={disabled}
        testID={id + (step < 0 ? "-prev" : "-next")} accessibilityState={{ disabled }}
        accessibilityLabel={t(step < 0 ? "mPreviousPage" : "mNextPage") + " · " + name}
        onPress={() => onChange(next)} style={[s.arrow, disabled && { opacity: 0.45 }]}>
        <Icon size={17} color={c.ink} />
      </Pressable>;
    })}
  </View>;
}

export function GuestColumns({ invitations }: { invitations: boolean }) {
  const { t } = useFlowText();
  return <View style={[s.row, s.columns]}>
    <Text style={[s.note, s.title]}>{t(invitations ? "mBatch" : "mId")}</Text>
    <Text style={[s.note, s.value]}>{t(invitations ? "mIssue" : "mDiscount")}</Text>
    <Text style={[s.note, s.value, !invitations && s.uses]}>{t(invitations ? "mUsed" : "mUses")}</Text>
    <Text style={[s.note, s.value, !invitations && s.status]}>{t(invitations ? "mActive" : "mStatus")}</Text>
    <View style={{ width: 16 }} />
  </View>;
}

export function GuestRow({ name, caption, values, color, compact, promo, expanded, toggle, label }: {
  name: string; caption: string; values: [string | number, string | number, string | number];
  color: string; compact: boolean; promo?: boolean; expanded: boolean; toggle(): void; label: string;
}) {
  const { t } = useFlowText();
  const Icon = promo ? BadgePercent : Ticket;
  return <Pressable testID={promo ? "flow-code-row" : "flow-guest-batch"}
    accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={label}
    onPress={toggle} style={({ pressed }) => [s.row, s.entry, compact && { minHeight: 60 }, (expanded || pressed) && s.highlight]}>
    <Icon color={expanded ? c.pink : c.muted} size={17}/>
    <View style={s.title}>
      <Text numberOfLines={1} style={s.name}>{name}</Text>
      {!!caption && <Text numberOfLines={1} style={s.note}>{caption}</Text>}
    </View>
    {!compact && <>
      <Text style={[s.name, s.value]}>{values[0]}</Text>
      <Text style={[s.name, s.value, promo && s.uses]}>{values[1]}</Text>
    </>}
    {promo ? <View style={[s.badge, !compact && s.status]}>
      <View style={[s.dot, { backgroundColor: color }]} />
      <Text style={[s.note, { color }]}>{values[2]}</Text>
    </View> : compact ?
      <View style={{ alignItems: "flex-end" }}>
        <Text style={s.name}>{values[1]} / {values[0]}</Text>
        <Text style={s.note}>{t("mUsed")}</Text>
      </View> :
      <Text style={[s.name, s.value, { color }]}>{values[2]}</Text>}
    <ChevronRight size={16} color={c.muted} style={expanded && { transform: [{rotate: "90deg"}] }}/>
  </Pressable>;
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 9 },
  columns: { minHeight: 38, backgroundColor: "#121215" },
  entry: { minHeight: 54, paddingVertical: 6, borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth },
  highlight: { backgroundColor: "#ffffff08" },
  title: { flex: 1, minWidth: 0, gap: 3 },
  value: { width: 68, textAlign: "right", fontVariant: ["tabular-nums"] },
  name: { fontSize: 15, fontWeight: "600", color: c.ink },
  note: { color: c.muted, fontSize: 13, flexShrink: 1 },
  status: { width: 92 },
  uses: { width: 80 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badge: { flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "flex-end", maxWidth: "38%" },
  pager: { flexDirection: "row", alignItems: "center", gap: 6, marginLeft: "auto" },
  arrow: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "#ffffff0a" },
});

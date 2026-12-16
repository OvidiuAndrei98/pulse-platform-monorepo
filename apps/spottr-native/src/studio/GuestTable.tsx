import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { BadgePercent, ChevronLeft, ChevronRight, Download, Mail, QrCode, Ticket } from "lucide-react-native";
import type { GuestPage } from "@packages/app-core/studio/guestLists";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { settingsStyles } from "../profile/settingsStyles";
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

export function GuestColumns({ invitations, compact, phone }: { invitations: boolean; compact?: boolean; phone: boolean }) {
  const { t } = useFlowText();
  const { copy } = usePreferences("copy");
  if (invitations) return <View style={[s.row, s.columns, phone && s.phoneColumns]}>
    <Text style={[s.note, s.title]}>{t("mBatch")}</Text>
    {!compact && <>
      <Text style={[s.note,s.column]}>{copy("invitations.batchType")}</Text>
      <Text style={[s.note,s.column]}>{copy("invitations.validated")}</Text>
    </>}
    <Text style={[s.note,s.remaining]}>{t("mStatus")}</Text>
    <View style={{ width: 16 }}/>
  </View>;
  if (compact) return null;
  return <View style={[s.row, s.columns, phone && s.phoneColumns]}>
    <Text style={[s.note, s.title]}>{t("mId")}</Text>
    <Text style={[s.note, s.value]}>{t("mDiscount")}</Text>
    <Text style={[s.note, s.value, s.uses]}>{t("mUses")}</Text>
    <Text style={[s.note, s.value, s.status]}>{t("mStatus")}</Text>
    <View style={{ width: 16 }} />
  </View>;
}

export function GuestRow({ name, caption, values, color, compact, promo, expanded, toggle, label, phone }: {
  phone: boolean;
  name: string; caption: string; values: [string | number, string | number, string | number];
  color: string; compact: boolean; promo?: boolean; expanded: boolean; toggle(): void; label: string;
}) {
  const { copy } = usePreferences("copy");
  if (!promo) return (
    <Pressable testID="flow-guest-batch" accessibilityRole="button" accessibilityState={{ expanded }}
      accessibilityLabel={label} onPress={toggle} style={[s.row, s.entry, { minHeight: 65 }]}>
      <View style={[s.title, { flexDirection: "row", alignItems: "center", gap: 10 }]}>
        <View style={phone ? settingsStyles.settingsTile : s.icon}><Mail color={phone ? c.pink : "#ff718e"} size={18}/></View>
        <View style={s.title}>
          <Text numberOfLines={1} style={s.name}>{name}</Text>
          {compact && <Text numberOfLines={1} style={s.note}>{caption} · {copy("invitations.count",{count:Number(values[0])})}</Text>}
        </View>
      </View>
      {!compact && <>
        <Text numberOfLines={1} style={[s.name,s.column]}>{caption}</Text>
        <Text style={[s.name,s.column]}>{values[1]} / {values[0]}</Text>
      </>}
      <View style={s.remaining}>
        <View style={[s.chip, !!values[2] && { backgroundColor:"#0cbf911c" }]}>
          <View style={[s.dot,{backgroundColor:color}]}/>
          <Text style={{color,fontSize:12,fontWeight:"600"}}>{copy("invitations.available",{count:Number(values[2])})}</Text>
        </View>
      </View>
      <ChevronRight size={16} color={c.muted} style={expanded && {transform:[{rotate:"90deg"}]}}/>
    </Pressable>
  );
  return <Pressable testID="flow-code-row"
    accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={label}
    onPress={toggle} style={({ pressed }) => [s.row, s.entry, compact && { minHeight: 60 }, (expanded || pressed) && s.highlight]}>
    {phone ? <View style={settingsStyles.settingsTile}><BadgePercent color={c.pink} size={17}/></View> :
      <BadgePercent color={expanded ? c.pink : c.muted} size={17}/>}
    <View style={s.title}>
      <Text numberOfLines={1} style={s.name}>{name}</Text>
      {!!caption && <Text numberOfLines={1} style={s.note}>{caption}</Text>}
    </View>
    {!compact && <>
      <Text style={[s.name, s.value]}>{values[0]}</Text>
      <Text style={[s.name, s.value, s.uses]}>{values[1]}</Text>
    </>}
    <View style={[s.badge, !compact && s.status]}>
      <View style={[s.dot, { backgroundColor: color }]} />
      <Text style={[s.note, { color }]}>{values[2]}</Text>
    </View>
    <ChevronRight size={16} color={c.muted} style={expanded && { transform: [{rotate: "90deg"}] }}/>
  </Pressable>;
}

export function BatchOverview({ used, total, tier, busy, onExport, onView }: {
  used: number; total: number; tier: string; busy: boolean; onExport?: () => void; onView: () => void;
}) {
  const {copy} = usePreferences("copy");
  return <View style={s.overview}>
    <View style={s.heading}>
      <Text style={[s.name,{fontSize:13}]}>{copy("invitations.progress",{used,count:total})}</Text>
      {onExport && <Pressable accessibilityRole="button" disabled={busy} onPress={onExport} style={s.export}>
        <Text style={[s.name,{fontSize:13,color:"#ff718e"}]}>{copy("invitations.exportBatch")}</Text>
        <Download color="#ff718e" size={16}/>
      </Pressable>}
    </View>
    <View style={s.track}><View style={[s.track,{width:`${100*used/total}%`,backgroundColor:c.green}]}/></View>
    <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
      <Ticket size={17} color={c.muted}/><Text style={s.note}>{tier} · {copy("invitations.singleEntry")}</Text>
    </View>
    <Pressable testID="guest-view-invitations" disabled={busy} accessibilityRole="button" onPress={onView} style={[s.export,s.view]}>
      <QrCode size={17} color={c.ink}/><Text style={[s.name,{fontSize:14}]}>{copy("invitations.viewBatch")}</Text>
    </Pressable>
  </View>;
}

const s = StyleSheet.create({
  icon: { width: 36, height: 36, alignItems:"center", justifyContent:"center", backgroundColor:"#ff31551a", borderRadius:12 },
  column: { flex: 0.65, minWidth: 0 },
  remaining: { width: 86, alignItems:"flex-start" },
  chip: { flexDirection:"row", alignItems:"center", gap:6, paddingVertical:5, paddingHorizontal:10, backgroundColor:"#ffffff10", borderRadius:99 },
  overview: { backgroundColor:"#1d1d23", borderRadius:16, marginHorizontal:12, marginBottom:12, padding:12, gap:10 },
  heading: { flexDirection:"row", alignItems:"center", flexWrap:"wrap", justifyContent:"space-between", columnGap:6 },
  export: { flexDirection:"row", alignItems:"center", gap:6, minHeight:44 },
  view: { backgroundColor:"#29292e", paddingHorizontal:16, borderRadius:24, alignSelf:"flex-start" },
  track: { height:5, borderRadius:4, backgroundColor:"#ffffff1a" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 9 },
  columns: { minHeight: 38, backgroundColor: "#121215" },
  phoneColumns: { backgroundColor: "transparent" },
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

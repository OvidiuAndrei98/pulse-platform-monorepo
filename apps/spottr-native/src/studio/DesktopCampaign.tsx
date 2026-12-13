import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ChevronRight, Eye, MousePointerClick, Percent } from "lucide-react-native";
import type { CampaignReceipt } from "@packages/app-core/dashboard/financialStudio";
import { EventImage } from "../ui/common";
import { Text } from "../ui/Text";
import { d } from "./DesktopLedger";

const indicators = [Eye, MousePointerClick, Percent];
const muted = "#A8A8B3";

function Details({ title, rows, children, small }: {
  title: string; rows: string[][]; children?: React.ReactNode; small: boolean;
}) {
  return <View style={[d.panel, s.panel]}>
    <Text accessibilityRole="header" style={d.heading}>{title}</Text>
    <View style={{ marginTop: small ? 6 : 16 }}>
      {rows.map(([label, value], i) => <View key={label} style={[
        d.line, s.row, i > 0 && s.border, { paddingVertical: small ? 11 : 15 },
        i === rows.length - 1 && { paddingBottom: 2 },
      ]}>
        <Text style={d.cell}>{label}</Text>
        <Text style={d.strong}>{value}</Text>
      </View>)}
    </View>
    {children}
  </View>;
}

export function DesktopCampaign({ data, image, back, children }: {
  data: CampaignReceipt; image?: string | null; back(): void; children: React.ReactNode;
}) {
  const [width, measure] = React.useState(0);
  const small = width <= 710;
  const color = data.status === "active" ? "#50EDCB" :
    data.status === "scheduled" || data.status === "pending_payment" ? "#FFD080" : "#CECED6";
  const compact = width <= 910;
  const art = image ? <View style={[d.panel, s.art, small ? { width: "100%", aspectRatio: 2.85 } : { minHeight: Math.max(200, Math.min(282, width * .18)) }]}>
    <EventImage style={StyleSheet.absoluteFill} uri={image} fallback="neutral" fadeIn={false} />
  </View> : null;
  const results = <View style={[d.panel, s.panel, s.results]}>
    <Text accessibilityRole="header" style={d.heading}>{data.results}</Text>
    {data.pending ? <Text style={[d.cell, { paddingVertical: 20 }]}>{data.pending}</Text> :
      <View style={s.metrics}><View style={{ flexDirection: "row" }}>
        {data.metrics.map(({ label, value, hint }, index) => {
          const Icon = indicators[index];
          return <View key={label} style={[d.float, { paddingRight: 8 }, index > 0 && [s.rule, { paddingLeft: compact ? 12 : Math.min(32, width * .02) }]]}>
            <View style={[d.line, { gap: compact ? 4 : 7, flexWrap: "wrap" }]}>
              {Icon && <Icon size={17} color={muted} />}
              <Text style={[d.cell, compact && { fontSize: 13 }]}>{label}</Text>
            </View>
            <Text style={[s.number, { fontSize: Math.max(26, Math.min(44, width * .03)) }]}>{value}</Text>
            {hint && <Text style={[d.caption, { marginTop: 5 }]}>{hint}</Text>}
          </View>;
        })}
      </View></View>}
  </View>;
  const offer = <Details title={data.caption} rows={data.offer} small={small} />;
  const billing = <Details title={data.billingTitle} rows={data.billing} small={small}>
    <View style={{ gap: 12 }}>{children}</View>
  </Details>;
  return <View testID="studio-campaign-detail" onLayout={e => measure(e.nativeEvent.layout.width)} style={{ gap: small ? 16 : 20 }}>
    <View style={[d.line, { flexWrap: "wrap", rowGap: 6 }]}>
      <Pressable testID="studio-campaign-back" accessibilityRole="button" onPress={back} style={[d.line, { minHeight: 44 }]}>
        <Text style={s.link}>{data.parent}</Text><ChevronRight size={17} color={muted} />
      </Pressable>
      <Text accessibilityRole="header" style={[d.title, small && { fontSize: 26 }]}>{data.title}</Text>
      <View style={[d.line, { gap: 7 }]}>
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
        <Text style={[d.cell, { color }]}>{data.statusLabel}</Text>
      </View>
    </View>
    {small ? <>{art}{results}{offer}{billing}</> : <>
      <View style={s.band}>
        {art && <View style={[s.left, compact && { flex: 40 }]}>{art}</View>}
        <View style={[s.right, compact && { flex: 60 }]}>{results}</View>
      </View>
      <View style={s.band}>
        <View style={[s.left, compact && { flex: 40 }]}>{offer}</View><View style={[s.right, compact && { flex: 60 }]}>{billing}</View>
      </View>
    </>}
  </View>;
}

const s = StyleSheet.create({
  link: { fontSize: 22, letterSpacing: -1, color: muted, fontWeight: "600" },
  band: { flexDirection: "row", gap: 20 },
  left: { flex: 38, minWidth: 0 },
  right: { flex: 62, minWidth: 0 },
  art: { flexGrow: 1, overflow: "hidden" },
  panel: { padding: 20, flexGrow: 1 },
  row: { flexWrap: "wrap", justifyContent: "space-between", rowGap: 4 },
  border: { borderTopWidth: 1, borderTopColor: "#FFFFFF1F" },
  results: { justifyContent: "space-between" },
  metrics: { flexGrow: 1, justifyContent: "center", marginTop: 26, marginBottom: 8 },
  rule: { borderLeftWidth: 1, borderLeftColor: "#FFFFFF1F" },
  number: { color: "#FBFBFC", fontVariant: ["tabular-nums"], letterSpacing: -1.5, fontWeight: "600", marginTop: 10 },
});

import React from "react";
import { StyleSheet, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { Text } from "../ui/Text";
import { flowColors as c } from "./flowTheme";
import { DesktopTableRow } from "./DesktopTableRow";

const proportions = {
  sales: [1.75, .55, 1, 1.1, 1.22],
  invoices: [1.2, 1, 1.3, 1, 1, 1],
  narrowInvoices: [1,.91,.98,.83,.71,.57],
  campaigns: [1.65, 1.2, 1.15, .9],
  payments: [1.55, .82, 1.25, 1.18, .86],
};

type Row = { kind: keyof typeof proportions; cells: readonly React.ReactNode[]; onPress?: () => void; testID?: string; color?: string };

export function LedgerRow({ kind, cells, onPress, testID, color }: Row) {
  const columns = proportions[kind];
  const narrow = kind === "narrowInvoices";
  const content = <>
    {cells.map((value, index) => {
      const end = index === columns.length - 1;
      const right = end || (kind === "sales" && index > 1);
      return <View key={index} style={{ flex: columns[index], minWidth: 0 }}>
        {typeof value === "number" || typeof value === "string" ? <Text style={[
          onPress ? d.cell : d.caption, narrow && { fontSize:13 }, right && { textAlign: "right" },
          !!onPress && kind === "sales" && (end || index === 2) && d.strong,
          end && color ? { color } : undefined,
        ]}>{value}</Text> : value}
      </View>;
    })}
    {onPress ? <ChevronRight color={c.muted} size={14} /> : <View style={{ width: 14 }} />}
  </>;
  const inset = narrow ? 10 : 19;
  const gap = narrow ? 6 : 10;
  return onPress ? <DesktopTableRow testID={testID} inset={inset} onPress={onPress}
    style={{ gap, minHeight: kind === "sales" ? 53 : 66, paddingVertical: 9 }}>{content}</DesktopTableRow> :
    <View style={[d.line, { gap, paddingHorizontal:inset, minHeight:43 }]}>{content}</View>;
}

export function ledgerInset(width: number, safePadding: number) {
  return Math.max(safePadding, Math.min(40, Math.round(width * .025)));
}

export const d = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between", gap: 12, minHeight: 42, marginBottom: 36 },
  title: { color: c.ink, fontWeight:"700", fontSize:30, lineHeight:38, letterSpacing:-1.6 },
  heading: { color: c.ink, fontWeight:"600", fontSize:18, lineHeight:24, letterSpacing:-.75 },
  line: { flexDirection:"row", alignItems:"center", gap:10 },
  strong: { color:c.ink, fontSize:14, fontWeight:"600", letterSpacing:-.35 },
  caption: { color:"#A8A8B3", fontSize:13, fontWeight:"500", letterSpacing:-.29 },
  cell: { color:"#A8A8B3", fontSize:14, fontWeight:"500", letterSpacing:-.35, fontVariant:["tabular-nums"] },
  panel: { borderRadius:17, borderCurve:"continuous", backgroundColor:"#18181D" },
  table: { paddingTop:4, overflow:"hidden" },
  row: { paddingVertical:9, borderTopColor: c.line, borderTopWidth:1 },
  toolbar: { marginTop:26, marginBottom:18, flexDirection:"row", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:10 },
  photo: { width:48, height:34, borderRadius:7, overflow:"hidden" },
  float: { flex:1, minWidth:0 },
  action: { backgroundColor:c.pink, borderRadius:24, paddingHorizontal:24, minHeight:42, justifyContent:"center" },
});

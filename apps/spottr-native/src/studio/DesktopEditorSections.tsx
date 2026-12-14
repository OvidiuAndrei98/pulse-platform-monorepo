import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ChevronRight, type LucideIcon } from "lucide-react-native";
import { Text } from "../ui/Text";
import { flowColors as c } from "./flowTheme";

export type EditorSection = {
  id: string;
  icon: LucideIcon;
  title: string;
  hint?: string;
  value?: string;
  testID?: string;
  onPress?: () => void;
  current?: boolean;
};

type Layout = "menu" | "review" | "navigation";

function Section({ item, layout, paired, disabled }: {
  item: EditorSection; layout: Layout; paired: boolean; disabled?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const { icon: Icon, title, hint, value, onPress, testID, current } = item;
  const card = layout === "menu";
  const nav = layout === "navigation";
  const caption = hint || value;
  const arrow = !nav && onPress && <ChevronRight size={17} color={c.muted} />;
  const content = <>
    <View style={s.icons}>
      <Icon color={c.pink} strokeWidth={1.8} size={nav ? 20 : 22} />
      {card && arrow}
    </View>
    <View style={[s.description, !card && s.grow]}>
      <Text style={nav ? s.label : s.title}>{title}</Text>
      {!!caption && <Text style={nav ? s.summary : s.hint} numberOfLines={nav ? 1 : undefined}>{caption}</Text>}
    </View>
    {!card && arrow}
  </>;
  const style = [card ? s.card : s.row, paired && s.pair, !onPress && s.staticRow];
  if (!onPress) return <View style={style}>{content}</View>;
  return <Pressable accessibilityRole="button" testID={testID} disabled={disabled}
    accessibilityState={{ selected: current, disabled }} aria-pressed={current}
    onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)} onPress={onPress}
    style={({ pressed }) => [style, !disabled && (hovered || pressed) && s.hover, current && s.current]}>
    {content}
  </Pressable>;
}

export function DesktopEditorSections({ rows, layout, compact, disabled }: {
  rows: EditorSection[]; layout: Layout; compact?: boolean; disabled?: boolean;
}) {
  const menu = layout === "menu";
  const pairs = menu || (layout === "navigation" && !!compact);
  return <View testID={menu ? "studio-desktop-sections" : undefined}
    style={[menu ? s.grid : s.panel, pairs && s.wrap]}>
    {rows.map(item => <Section key={item.id} item={item} layout={layout} paired={pairs} disabled={disabled} />)}
  </View>;
}

const s = StyleSheet.create({
  grid: { gap: 14 },
  panel: { padding: 8, gap: 2, borderRadius: 20, backgroundColor: c.panel },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  pair: { flexBasis: "45%", flexGrow: 1, minWidth: 0 },
  card: { backgroundColor: c.panel, minHeight: 154, padding: 20, borderRadius: 16, gap: 22 },
  icons: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, minHeight: 64, borderRadius: 14 },
  staticRow: { borderRadius: 0, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line },
  description: { gap: 5 },
  grow: { flex: 1, minWidth: 0, gap: 3 },
  title: { color: c.ink, fontSize: 17, lineHeight: 21, fontWeight: "600", letterSpacing: -.4 },
  hint: { color: c.muted, fontSize: 14, lineHeight: 19 },
  label: { color: c.ink, fontSize: 15, lineHeight: 19, fontWeight: "600" },
  summary: { color: c.muted, fontSize: 13, lineHeight: 17 },
  hover: { backgroundColor: "#24242B" },
  current: { backgroundColor: "#37121F" },
});

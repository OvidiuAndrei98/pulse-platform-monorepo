import React from "react";
import { View, StyleSheet } from "react-native";
import { ChevronRight, type LucideIcon } from "lucide-react-native";
import { Text } from "../ui/Text";
import { MotionPressable } from "../ui/MotionPressable";
import { brief as b } from "./EventBrief";
import { flowColors as c } from "./flowTheme";

export function AccountGroup({ title, children }: { title?: string; children: React.ReactNode }) {
  return <View style={[b.panel, s.group]}>
    {title && <Text accessibilityRole="header" style={[b.h2, s.title]}>{title}</Text>}
    {children}
  </View>;
}

type RowProps = {
  testID: string;
  icon?: LucideIcon;
  image?: React.ReactNode;
  title: string;
  detail?: string;
  value?: string;
  success?: boolean;
  first?: boolean;
  disabled?: boolean;
  onPress(): void;
};

export function AccountRow({ testID, icon: Icon, image, title, detail, value, success, first, disabled, onPress }: RowProps) {
  return <MotionPressable accessibilityRole="button" testID={testID} disabled={disabled} onPress={onPress}
    style={[b.line, !first && b.border]}>
    {image ?? (Icon && <View style={b.icon}><Icon size={19} color="#ff7394" /></View>)}
    <View style={s.body}>
      <Text style={b.text}>{title}</Text>
      {!!detail && <Text style={b.sub}>{detail}</Text>}
    </View>
    {!!value && <View style={[s.value, success && s.active]}>
      <Text style={[b.sub, success && s.success]}>{value}</Text>
    </View>}
    <ChevronRight size={16} color={c.muted} />
  </MotionPressable>;
}

const s = StyleSheet.create({
  group: { paddingVertical: 5, paddingHorizontal: 16 },
  title: { marginTop: 12, marginBottom: 4 },
  body: { flex: 1, minWidth: 0, gap: 3 },
  value: { maxWidth: "42%" },
  active: { backgroundColor: "#0d352e", borderRadius: 16, paddingHorizontal: 9, paddingVertical: 4 },
  success: { color: "#65dfb9", fontSize: 12, fontWeight: "600" },
});

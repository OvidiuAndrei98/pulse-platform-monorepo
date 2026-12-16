import React from "react";
import { Platform, Pressable, View, StyleSheet, type ViewStyle } from "react-native";
import { ChevronRight, type LucideIcon } from "lucide-react-native";
import { Text } from "../ui/Text";
import { MotionPressable } from "../ui/MotionPressable";
import { ProfileSettingsRow } from "../profile/ProfileSettingsRow";
import { profilePanel, settingsStyles } from "../profile/settingsStyles";
import { brief as b } from "./briefStyles";
import { flowColors as c } from "./flowTheme";

type GroupProps = { title?: string; children: React.ReactNode };

export function AccountGroup({ title, children }: GroupProps) {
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
  valueColor?: string;
  success?: boolean;
  first?: boolean;
  disabled?: boolean;
  tint?: string;
  danger?: boolean;
  hideChevron?: boolean;
  onPress(): void;
};

export const phonePanel = Platform.OS === "web"
  ? { ...profilePanel, cornerShape: "superellipse(1.5)" } as ViewStyle
  : profilePanel;

export function PhoneAccountGroup({ title, action, live, children }: GroupProps & { action?: React.ReactNode; live?: boolean }) {
  return <View>
    {title && <View style={s.phoneHeader}>
      <Text accessibilityRole="header" accessibilityLiveRegion={live ? "polite" : undefined} style={[settingsStyles.section, s.phoneTitle]}>{title}</Text>
      {action}
    </View>}
    <View style={phonePanel}>{children}</View>
  </View>;
}

export function PhoneAccountRow({ testID, icon, image, title, detail, value, success, first, disabled, busy, onPress,
  tint, danger, hideChevron, valueColor }: RowProps & { busy?: boolean }) {
  if (icon) return <ProfileSettingsRow testID={testID} icon={icon} tileColor={tint ?? c.pink}
    tileContent={image} separator={!first} title={title} hint={detail || undefined} value={value || undefined} valueColor={success ? c.green : valueColor}
    disabled={disabled} busy={busy} onPress={onPress} danger={danger} trailing={hideChevron ? false : undefined} />;
  return <Pressable testID={testID} accessibilityRole="button" disabled={disabled || busy} accessibilityState={{ busy }} onPress={onPress}
    style={({ pressed }) => [s.identity, pressed && settingsStyles.settingsPressed]}>
    {image}
    <View style={s.body}>
      <Text style={s.name}>{title}</Text>
      {!!detail && <Text style={s.email}>{detail}</Text>}
    </View>
    <ChevronRight size={16} color={c.muted} />
  </Pressable>;
}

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

export function accountSections(expanded: boolean) {
  return expanded ? { AccountGroup, AccountRow } : { AccountGroup: PhoneAccountGroup, AccountRow: PhoneAccountRow };
}

const s = StyleSheet.create({
  phoneHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  phoneTitle: { marginTop: 6, flexShrink: 1 },
  identity: { flexDirection: "row", alignItems: "center", padding: 18, gap: 14 },
  name: { color: c.ink, fontSize: 18, letterSpacing: -.4, fontWeight: "600" },
  email: { color: c.muted, fontSize: 14, lineHeight: 19 },
  group: { paddingVertical: 5, paddingHorizontal: 16 },
  title: { marginTop: 12, marginBottom: 4 },
  body: { flex: 1, minWidth: 0, gap: 3 },
  value: { maxWidth: "42%" },
  active: { backgroundColor: "#0d352e", borderRadius: 16, paddingHorizontal: 9, paddingVertical: 4 },
  success: { color: "#65dfb9", fontSize: 12, fontWeight: "600" },
});

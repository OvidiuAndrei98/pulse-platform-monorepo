import React, { useEffect } from "react";
import { Pressable as NativePressable, View } from "react-native";
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { ChevronRight, type LucideIcon } from "lucide-react-native";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { PROFILE_DISCLOSURE_MOTION } from "./ProfileDisclosure";
import { settingsStyles as s } from "./settingsStyles";

export function ProfileSettingsRow({
  icon: Icon,
  tileColor,
  tileContent,
  value,
  valueColor,
  title,
  hint,
  onPress,
  trailing,
  disabled,
  busy,
  checked,
  danger,
  expanded,
  separator,
  compact,
  testID,
}: {
  icon: LucideIcon;
  tileColor?: string;
  tileContent?: React.ReactNode;
  value?: string;
  valueColor?: string;
  title: string;
  hint?: string;
  onPress?: () => void;
  trailing?: React.ReactNode;
  disabled?: boolean;
  busy?: boolean;
  checked?: boolean;
  danger?: boolean;
  expanded?: boolean;
  separator?: boolean;
  compact?: boolean;
  testID?: string;
}) {
  const rotation = useSharedValue(0);
  useEffect(() => {
    rotation.value = withTiming(expanded ? 90 : 0, PROFILE_DISCLOSURE_MOTION);
    return () => cancelAnimation(rotation);
  }, [expanded, rotation]);
  const chevronMotion = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.value}deg` }] }));
  const foreground = danger ? "#f87171" : colors.text;
  const rowStyle = [s.row, tileColor && s.settingsRow, compact && s.compactRow];
  const content = (
    <>
      <View style={tileColor ? s.settingsTile : s.rowIcon}>
        {tileContent ?? <Icon size={tileColor ? 20 : 19} color={tileColor ?? (danger || expanded ? foreground : colors.muted)} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text
          style={[tileColor ? s.settingsLabel : s.rowLabel, { color: foreground }]}
        >
          {title}
        </Text>
        {hint && <Text style={s.hint}>{hint}</Text>}
      </View>
      {value && <Text style={[s.settingsValue, valueColor ? { color: valueColor } : undefined]}>{value}</Text>}
      {trailing ?? (checked == null && <Animated.View style={chevronMotion}><ChevronRight size={16} color={expanded ? colors.accent : colors.muted} /></Animated.View>)}
    </>
  );
  return (
    <View>
      {separator && <View style={[s.separator, compact && s.compactSeparator]} />}
      {onPress ? (
        <NativePressable
          testID={testID}
          accessibilityRole={checked == null ? "button" : "switch"}
          accessibilityState={{ disabled: !!disabled || !!busy, busy, ...(checked == null ? {} : { checked }), ...(expanded === undefined ? {} : { expanded }) }}
          aria-expanded={expanded}
          onPress={onPress}
          disabled={disabled || busy}
          style={({ pressed }) => [rowStyle, expanded && s.settingsSelected, pressed && s.settingsPressed, disabled && s.settingsDisabled]}
        >
          {content}
        </NativePressable>
      ) : (
        <View style={rowStyle}>{content}</View>
      )}
    </View>
  );
}

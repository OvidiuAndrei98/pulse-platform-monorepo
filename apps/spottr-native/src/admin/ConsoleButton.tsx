import React from "react";
import { Pressable, StyleSheet } from "react-native";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
export function Button({
  title,
  press,
  active,
  disabled,
  testID,
}: {
  title: string;
  press: () => void;
  active?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={press}
      style={[s.button, active && s.active, disabled && { opacity: 0.55 }]}
    >
      <Text style={s.buttonTitle}>{title}</Text>
    </Pressable>
  );
}
const s = StyleSheet.create({
  buttonTitle: { fontSize: 14, fontWeight: "600", color: colors.text },
  button: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  active: { backgroundColor: colors.action },
});

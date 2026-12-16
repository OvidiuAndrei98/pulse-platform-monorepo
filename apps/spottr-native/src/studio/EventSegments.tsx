import React from "react";
import { StyleSheet, type ViewStyle } from "react-native";
import { GlassSegmentedControl } from "../ui/GlassSegmentedControl";
import { Text } from "../ui/Text";

/** Quick Connect's exact switch, including its tap, drag and spring handling. */
export function EventSegments<T extends string>({ id, value, options, onChange, disabled, material, pressableTaps }: {
  id: string;
  value: T;
  options: { value: T; label: string; testID: string }[];
  onChange(value: T): void;
  disabled?: boolean;
  pressableTaps?: boolean;
  material?: ViewStyle;
}) {
  return <GlassSegmentedControl testID={id} role="tab" indicatorTestID={id + "-indicator"}
    value={value} onChange={onChange} disabled={disabled} style={material} pressableTaps={pressableTaps}
    options={options.map(option => ({ ...option, content: (
      <Text numberOfLines={1} adjustsFontSizeToFit style={s.label}>{option.label}</Text>
    ) }))} />;
}

const s = StyleSheet.create({
  label: { color: "white", fontSize: 12, fontWeight: "600", flexShrink: 1 },
});

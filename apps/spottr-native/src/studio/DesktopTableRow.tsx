import React, { useState } from "react";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { flowColors } from "./flowTheme";

type Props = React.PropsWithChildren<{
  inset: number;
  testID?: string;
  first?: boolean;
  disabled?: boolean;
  onPress(): void;
  style: ViewStyle;
}>;

/** Hit area and pointer feedback extend to the table edges. Columns and rules stay inset. */
export function DesktopTableRow({ inset, style, testID, onPress, children, first, disabled }: Props) {
  const [hovered, setHovered] = useState(false);
  return <Pressable accessibilityRole="button" onPress={onPress} testID={testID} disabled={disabled}
    onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
    style={({ pressed }) => [s.row, style, { paddingHorizontal: inset }, !disabled && (hovered || pressed) && s.highlight]}>
    {!first && <View pointerEvents="none" style={[s.rule, { left: inset, right: inset }]} />}
    {children}
  </Pressable>;
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  rule: { position: "absolute", top: 0, height: 1, backgroundColor: flowColors.line },
  highlight: { backgroundColor: "#24242B" },
});

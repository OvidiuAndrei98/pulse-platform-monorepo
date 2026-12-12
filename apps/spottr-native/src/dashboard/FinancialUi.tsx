import React from "react";
import { View, Pressable, useWindowDimensions, StyleSheet } from "react-native";
import type { Metric } from "@packages/app-core/dashboard/financialStudio";
import { Text } from "../ui/Text";
import { dColors } from "./common";

export function StudioMetrics({ items }: { items: Metric[] }) {
  const { width, fontScale } = useWindowDimensions();
  const wide = width >= 1024 && fontScale < 1.3;
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        columnGap: 12,
        rowGap: 16,
      }}
    >
      {items.map(({ label, value, hint }, index) => (
        <View
          key={label}
          style={[
            fin.panel,
            {
              flexBasis: wide
                ? "22%"
                : fontScale > 1.3 ||
                    width < 350 ||
                    (items.length % 2 === 1 && index === items.length - 1)
                  ? "100%"
                  : "45%",
              flexGrow: 1,
              borderRadius: 16,
              gap: 6,
            },
          ]}
        >
          <Text style={fin.muted}>{label}</Text>
          <Text
            style={[
              fin.heading,
              wide && { fontSize: 28, lineHeight: 34 },
              { fontVariant: ["tabular-nums"] },
            ]}
          >
            {value}
          </Text>
          {hint && <Text style={fin.caption}>{hint}</Text>}
        </View>
      ))}
    </View>
  );
}

export function StudioTabs<T extends string>({
  labels,
  value,
  onChange,
}: {
  labels: Record<T, string>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {(Object.keys(labels) as T[]).map((key) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityState={{ selected: key === value }}
          onPress={() => onChange(key)}
          style={({ pressed }) => [
            fin.tab,
            key === value && fin.selected,
            pressed && { opacity: 0.75 },
          ]}
        >
          <Text style={[fin.muted, key === value && fin.label]}>
            {labels[key]}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export const fin = StyleSheet.create({
  panel: {
    backgroundColor: "#121214",
    borderColor: "#ffffff1a",
    borderWidth: 1,
    padding: 16,
    borderRadius: 20,
  },
  heading: {
    color: dColors.text,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.4,
    fontWeight: "700",
  },
  label: {
    color: dColors.text,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
  },
  muted: { color: dColors.muted, fontSize: 14, lineHeight: 20 },
  caption: { color: dColors.muted, fontSize: 13, lineHeight: 18 },
  tab: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "transparent",
    justifyContent: "center",
  },
  selected: { backgroundColor: "#1c1c1e", borderColor: "#ffffff1a" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
  },
  separated: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#ffffff24",
  },
});

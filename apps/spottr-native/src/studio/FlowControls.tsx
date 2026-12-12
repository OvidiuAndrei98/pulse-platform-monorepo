import React from "react";
import { Pressable, StyleSheet, View, Text as Display, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { House, CalendarDays, CircleUserRound, ChevronLeft, type LucideIcon } from "lucide-react-native";
import { studioFlowTabs, type StudioFlowTab } from "@packages/app-core/studio/flow";
import { usePreferences } from "../usePreferences";
import { Image } from "expo-image";
import { GlassPressable } from "../ui/GlassPressable";
import { GlassPressableFallback } from "../ui/GlassPressableFallback";
import { useReducedTransparencyPreference } from "../ui/useReducedTransparencyPreference";
import { Text } from "../ui/Text";
import { flowColors as c, useFlowLayout } from "./flowTheme";

export function useFlowText() {
  const { copy, language } = usePreferences("copy");
  return {
    language,
    t: (key: string, values?: Record<string, string | number>) => copy("studioFlow." + key, values),
  };
}
export function FlowBrand({ large = false }: { large?: boolean }) {
  const width = large ? 182 : 133;
  return (
    <Image
      source={require("../../assets/spottr-studio-logo.svg")}
      accessibilityLabel="Spottr Studio"
      style={{ width, height: (width * 318) / 1902, flexShrink: 1 }}
      contentFit="contain"
    />
  );
}
export function PosterTitle({ title, size }: { title: string; size: number }) {
  return (
    <Display
      accessibilityRole="header"
      style={{
        fontFamily: "Anton",
        fontSize: size,
        color: c.ink,
        lineHeight: Math.ceil(size * 1.23),
        letterSpacing: -size * 0.022,
        flexShrink: 1,
      }}
    >
      {title.toLocaleUpperCase()}
    </Display>
  );
}
export function FlowButton({
  icon: Icon,
  label,
  light,
  onPress,
  id,
  wide,
}: {
  icon: LucideIcon;
  label: string;
  light?: boolean;
  onPress: () => void;
  id?: string;
  wide?: boolean;
}) {
  const color = light ? "#101014" : "#FFF";
  return (
    <Pressable
      testID={id}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        s.center,
        {
          backgroundColor: light ? "#F6F6F8" : c.pink,
          flex: 1,
          minHeight: wide ? 63 : 53,
          borderRadius: 99,
          paddingHorizontal: 9,
          paddingVertical: 10,
          gap: 8,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <Icon color={color} size={wide ? 22 : 19} strokeWidth={2} />
      <Text
        style={{ fontSize: wide ? 16 : 14, fontWeight: "600", color, textAlign: "center", flexShrink: 1 }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function RoundControl({
  icon: Icon,
  label,
  onPress,
  id,
  style,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  id?: string;
  style?: ViewStyle;
}) {
  const { wide } = useFlowLayout(),
    size = wide ? 48 : 44;
  const Button = useReducedTransparencyPreference() ? GlassPressableFallback : GlassPressable;
  return (
    <Button
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={id}
      onPress={onPress}
      style={[
        s.center,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: "#29252DEE",
          borderWidth: 1,
          borderColor: c.line,
        },
        style,
      ]}
    >
      <Icon size={22} color={c.ink} />
    </Button>
  );
}
export function FlowBack({ onPress }: { onPress: () => void }) {
  const { t } = useFlowText();
  return <RoundControl label={t("goBack")} icon={ChevronLeft} id="flow-back" onPress={onPress} />;
}
const icons = { home: House, events: CalendarDays, studio: CircleUserRound };
export function FlowDock({
  tab,
  select,
  account,
  onAccount,
  switcher,
}: {
  tab: StudioFlowTab;
  select: (tab: StudioFlowTab) => void;
  account: string;
  onAccount: () => void;
  switcher?: React.ReactNode;
}) {
  const { wide, desktop, inset, pad, dockHeight } = useFlowLayout();
  const { t } = useFlowText();
  return (
    <View
      pointerEvents="box-none"
      style={[
        s.center,
        {
          position: "absolute",
          bottom: inset,
          left: pad,
          right: pad,
          justifyContent: wide ? "space-between" : "center",
        },
      ]}
    >
      {wide && (
        <View style={{ flex: 1, alignItems: "flex-start" }}>
          <FlowBrand large />
        </View>
      )}
      <View
        style={[
          s.center,
          {
            backgroundColor: "#202026",
            borderRadius: 99,
            borderWidth: 1,
            borderColor: "#FFFFFF29",
            padding: 4,
            width: wide ? 413 : 316,
            maxWidth: "100%",
            minHeight: dockHeight,
          },
        ]}
      >
        {studioFlowTabs.map((key) => {
          const Icon = icons[key],
            active = tab === key,
            color = active ? "#fff" : "#CCCCD5";
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              testID={"flow-tab-" + key}
              accessibilityState={{ selected: active }}
              onPress={() => select(key)}
              style={({ pressed }) => [
                s.center,
                {
                  flex: 1,
                  flexDirection: wide ? "row" : "column",
                  gap: wide ? 9 : 4,
                  minHeight: dockHeight - 10,
                  borderRadius: 99,
                  overflow: "hidden",
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              {active && (
                <LinearGradient
                  style={StyleSheet.absoluteFill}
                  colors={["#d00c3f", "#850523"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0.9 }}
                />
              )}
              <View>
                <Icon size={wide ? 20 : 22} color={color} strokeWidth={1.9} />
              </View>
              <Text style={{ fontSize: wide ? 16 : 11, fontWeight: "600", color }}>{t(key)}</Text>
            </Pressable>
          );
        })}
      </View>
      {wide && (
        <View style={[s.center, { flex: 1, justifyContent: "flex-end", gap: 16 }]}>
          {desktop && switcher}
          <Pressable
            testID="flow-account"
            accessibilityRole="button"
            accessibilityLabel={t("account")}
            onPress={onAccount}
            style={[s.center, { backgroundColor: "#30272F", borderRadius: 24, width: 48, height: 48 }]}
          >
            <Text style={{ color: c.ink, fontWeight: "600" }}>{account.slice(0, 2)}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center", flexDirection: "row" },
});

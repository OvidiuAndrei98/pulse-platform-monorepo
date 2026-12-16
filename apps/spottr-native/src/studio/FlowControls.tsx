import React from "react";
import { Platform, Pressable, StyleSheet, View, Text as Display, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import Svg, { Path } from "react-native-svg";
import { continuousCornerPath } from "@packages/app-core/navigation/continuousCornerPath";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { House, CalendarDays, CircleUserRound, ChevronLeft, type LucideIcon } from "lucide-react-native";
import { studioFlowTabs, type StudioFlowTab } from "@packages/app-core/studio/flow";
import { usePreferences } from "../usePreferences";
import { GlassPressable } from "../ui/GlassPressable";
import { TabBar } from "../navigation/TabBar";
import { GlassPressableFallback, type GlassPressableProps } from "../ui/GlassPressableFallback";
import { useReducedTransparencyPreference } from "../ui/useReducedTransparencyPreference";
import { Text } from "../ui/Text";
import { pageLayout } from "../ui/pageLayout";
import { flowColors as c } from "./flowTheme";

export function StudioCapsule({ style, ...props }: GlassPressableProps) {
  const Control = useReducedTransparencyPreference() ? GlassPressableFallback : GlassPressable;
  const minimum = StyleSheet.flatten(style)?.minHeight;
  return <Control {...props} glassShape="capsule" style={[style, {
    minHeight: typeof minimum === "number" ? Math.max(44, minimum) : 44,
  }]} />;
}

export function useFlowText() {
  const { copy, language } = usePreferences("copy");
  return {
    language,
    t: (key: string, values?: Record<string, string | number>) => copy("studioFlow." + key, values),
  };
}
export function FlowBrand({ large = false }: { large?: boolean }) {
  return (
    <Image
      source={require("../../assets/spottr-studio-logo.svg")}
      accessibilityLabel="SPOTTR Studio"
      contentFit="contain"
      draggable={false}
      style={{ width: large ? 134 : 132, maxWidth: large ? "100%" : "46%", aspectRatio: 1902 / 318 }}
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
// iOS can draw continuous corners directly. Android uses the same path as the
// tab indicator and measures only the background, leaving the hit target intact.
function AndroidButtonSurface({ fill }: { fill: string }) {
  const [path, setPath] = React.useState("");
  return <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={({ nativeEvent: { layout } }) =>
    setPath(continuousCornerPath(layout.width, layout.height, layout.height / 2))}>
    <Svg width="100%" height="100%"><Path d={path} fill={fill} /></Svg>
  </View>;
}

const continuousButton = {
  borderCurve: "continuous",
  ...(Platform.OS === "web" && { cornerShape: "superellipse(1.25)" }),
} as ViewStyle;

export function FlowButton({
  icon: Icon,
  label,
  light,
  onPress,
  id,
  wide,
  stacked,
  squircle,
  disabled,
  compactStyle,
}: {
  icon: LucideIcon;
  label: string;
  light?: boolean;
  onPress: () => void;
  id?: string;
  wide?: boolean;
  stacked?: boolean;
  squircle?: boolean;
  disabled?: boolean;
  compactStyle?: ViewStyle;
}) {
  const androidShape = squircle && Platform.OS === "android";
  const fill = light ? c.lightButton : c.pink;
  const color = light ? c.onLightButton : "#FFF";
  return (
    <Pressable
      testID={id}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.center,
        {
          backgroundColor: androidShape ? "transparent" : fill,
          flex: stacked || compactStyle ? undefined : 1,
          minHeight: wide ? 63 : 54,
          borderRadius: 9999,
          paddingHorizontal: 9,
          paddingVertical: 10,
          gap: 8,
          opacity: disabled ? 0.55 : pressed ? 0.85 : 1,
        },
        squircle && continuousButton,
        compactStyle,
      ]}
    >
      {androidShape && <AndroidButtonSurface fill={fill} />}
      <Icon color={color} size={wide ? 22 : 19} strokeWidth={2} />
      <Text
        style={{ fontSize: compactStyle ? 14 : wide ? 16 : 15, letterSpacing: -.45, fontWeight: compactStyle ? "600" : "700", color, textAlign: "center", flexShrink: 1 }}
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
  const size = pageLayout.headerHeight;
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
  enabled = true,
}: {
  tab: StudioFlowTab;
  select: (tab: StudioFlowTab) => void;
  enabled?: boolean;
}) {
  const { t } = useFlowText();
  const insets = useSafeAreaInsets();
  return <TabBar
    insets={insets}
    interactionEnabled={enabled}
    state={{ routes: studioFlowTabs.map(name => ({ name, key: name })), index: studioFlowTabs.indexOf(tab) }}
    artwork={studioFlowTabs.map(name => {
      const Icon = icons[name];
      const label = t(name === "studio" ? "account" : name);
      return { testID: "flow-tab-" + name, label, icon:
        <View pointerEvents="none" style={{ alignItems: "center", gap: 2 }}>
          <Icon size={19} color="white"/>
          <Text numberOfLines={1} style={{ color: "white", fontSize: 10, lineHeight: 12, fontWeight: "600" }}>{label}</Text>
        </View> };
    })}
    onSelectTab={name => {
      const target = studioFlowTabs.find(item => item === name);
      if (!enabled || !target) return false;
      select(target);
      return true;
    }}
  />;
}
const s = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center", flexDirection: "row" },
});

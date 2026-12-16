import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, TextInput, type TextInputInstance, type ViewStyle, View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withSpring, type DerivedValue } from "react-native-reanimated";
import type { eventHeaderFrame } from "@packages/app-core/studio/eventHeader";
import { CircleX, Plus, Search } from "lucide-react-native";
import {
  iosSearchCloseSpring, iosSearchOpenSpring, morphPhase, searchDismissSpring, searchMorphGeometry, searchMorphSpring,
} from "../screens/searchMorph";
import { GlassPressable } from "../ui/GlassPressable";
import { GlassInputSurface } from "../ui/GlassInputSurface";
import { useReducedMotionPreference } from "../ui/useReducedMotionPreference";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { flowColors as c } from "./flowTheme";
import { useFlowText } from "./FlowControls";

const ios = Platform.OS === "ios";
const enter = ios ? iosSearchOpenSpring : searchMorphSpring;
const exit = ios ? iosSearchCloseSpring : searchDismissSpring;

type Props = {
  motion?: DerivedValue<ReturnType<typeof eventHeaderFrame>>;
  heading?: string;
  placeholder?: string;
  createLabel?: string;
  createId?: string;
  open: boolean;
  query: string;
  onOpen(): void;
  onClose(): void;
  onChange(query: string): void;
  onCreate(): void;
};

export function EventSearchHeader({ motion, heading, placeholder, createLabel, createId, open, query, onOpen, onClose, onChange, onCreate }: Props) {
  const { t } = useFlowText();
  const { copy } = usePreferences("copy");
  const field = useRef<TextInputInstance>(null);
  const [width, setWidth] = useState(44);
  const reduced = useReducedMotionPreference();
  const progress = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    const target = open ? 1 : 0;
    progress.value = reduced ? target : withSpring(target, open ? enter : exit);
  }, [open, progress, reduced]);
  // The right edge is the same in both states. Keep the existing field and
  // magnifier mounted so reversing the spring also reverses the icon rotation.
  const geometry = useDerivedValue(() => searchMorphGeometry({
    source: { x: width - 44, y: 0, width: 44, height: 44 },
    destination: { x: 0, y: 0, width, height: 44 },
  }, progress.value, Math.min(144, width - 76), { opening: open, interactive: false, reduced, ios }));
  const capsule = useAnimatedStyle(() => ({ width: geometry.value.searchWidth }));
  const title = useAnimatedStyle(() => {
    const frame = motion?.value;
    return frame ? {
      opacity: geometry.value.controls * frame.titleOpacity,
      transform: [{ translateY: frame.titleY }, { scale: frame.titleScale }],
    } : { opacity: geometry.value.controls };
  });
  const button = useAnimatedStyle(() => {
    const frame = motion?.value;
    return frame ? {
      opacity: frame.buttonOpacity,
      transform: [{ translateY: frame.buttonY }, { scale: frame.buttonScale }],
    } : {};
  });
  const text = useAnimatedStyle(() => ({ opacity: geometry.value.text }));
  const icon = useAnimatedStyle(() => ({ transform: [{ translateX: -geometry.value.iconX * .5 }] }));
  const rotation = useAnimatedStyle(() => ({ transform: [{ rotate: `${morphPhase(progress.value) * 45}deg` as const }] }));
  const focus = () => field.current?.focus();

  const action = <GlassPressable testID={open ? "studio-close-search" : createId ?? "flow-create"} style={s.plus}
    accessibilityLabel={open ? copy("common.close") : createLabel ?? t("newEvent")} accessibilityRole="button"
    onPress={open ? onClose : onCreate}>
    <Animated.View style={rotation}><Plus size={21} color={c.ink} /></Animated.View>
  </GlassPressable>;
  return <View style={s.row} pointerEvents="box-none">
    <View style={s.slot} onLayout={e => setWidth(Math.max(44, e.nativeEvent.layout.width))}>
      <Animated.View testID={motion ? "studio-events-title" : undefined} style={[motion && s.origin, title]} aria-hidden={open}>
        <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[s.title, !!heading && s.sectionTitle]}>{heading ?? t("events")}</Text>
      </Animated.View>
      <Animated.View style={[s.surface, capsule, button]} testID="studio-search-bubble">
        <GlassInputSurface style={s.glass}>
          <Animated.View pointerEvents="none" style={[s.icon, icon]}>
            <Search size={20} color={open ? c.muted : c.ink} />
          </Animated.View>
          <Animated.View style={[s.field, { width }, text]} aria-hidden={!open} pointerEvents={open ? "auto" : "none"}>
            <TextInput testID="studio-search" ref={field} value={query} onChangeText={onChange}
              style={[s.input, !!query && { paddingRight: 45 }]} tabIndex={open ? 0 : -1}
              accessibilityLabel={placeholder ?? t("filter.search")} placeholder={placeholder ?? t("filter.search")} placeholderTextColor={c.muted}
              autoCorrect={false} autoCapitalize="none" returnKeyType="search" selectionColor={c.pink}
              onSubmitEditing={() => field.current?.blur()} />
            {!!query && <Pressable testID="studio-clear-search" style={s.clear} accessibilityLabel={copy("search.clearInput")}
              accessibilityRole="button" onPress={() => { onChange(""); focus(); }}>
              <CircleX size={18} color={c.muted} />
            </Pressable>}
          </Animated.View>
          {!open && <Pressable testID="studio-open-search" style={StyleSheet.absoluteFill}
            accessibilityRole="button" accessibilityLabel={placeholder ?? t("filter.search")} onPress={() => { onOpen(); focus(); }} />}
        </GlassInputSurface>
      </Animated.View>
    </View>
    {motion ? <Animated.View style={button}>{action}</Animated.View> : action}
  </View>;
}

const s = StyleSheet.create({
  origin: { transformOrigin: "left center" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  slot: { flex: 1, height: 44, justifyContent: "center" },
  title: { color: c.ink, fontSize: 32, fontWeight: "700", letterSpacing: -1.3, paddingRight: 54 },
  sectionTitle: {fontSize: 19, letterSpacing: -.55},
  // Web focus can scroll a hidden-overflow wrapper and clip the returning icon.
  surface: { position: "absolute", right: 0, height: 44, ...(Platform.OS === "web" && { overflow: "clip" as ViewStyle["overflow"] }) },
  glass: { flex: 1, borderRadius: 22, backgroundColor: "#24242B", boxShadow: "inset 0 0 0 1px #ffffff2b" },
  field: { position: "absolute", height: 44, left: 0, top: 0 },
  input: { height: 44, borderRadius: 22, color: c.ink, fontSize: 17, paddingLeft: 45, paddingRight: 14, paddingVertical: 0, ...(Platform.OS === "web" && { outlineColor: "transparent", outlineWidth: 0 }) },
  icon: { position: "absolute", top: 12, left: 12 },
  clear: { position: "absolute", right: 3, height: 44, width: 44, alignItems: "center", justifyContent: "center" },
  plus: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
    backgroundColor: "#222227", borderColor: "#FFFFFF26", borderWidth: 1 },
});

import React, { useRef, useState } from "react";
import {
  Keyboard, Pressable, ScrollView, StyleSheet, View, useWindowDimensions,
  type TextInputInstance, type ViewInstance,
} from "react-native";
import { Search, SlidersHorizontal, X, type LucideIcon } from "lucide-react-native";
import {
  changeStudioFilter, studioFilterSelection,
  type StudioFilterValues, type StudioFilterGroup,
} from "@packages/app-core/studio/filters";
import { usePreferences } from "../usePreferences";
import { FormInput } from "../ui/FormInput";
import { GlassPressable } from "../ui/GlassPressable";
import { GlassButtonGroup } from "../ui/GlassButtonGroup";
import { GlassInputSurface } from "../ui/GlassInputSurface";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { useReducedTransparencyPreference } from "../ui/useReducedTransparencyPreference";
import { StudioFilterPanel, type StudioFilterPanelProps } from "./StudioFilterPanel";
import { flowColors as c } from "./flowTheme";

type Selection = {
  groups: readonly StudioFilterGroup[];
  values: StudioFilterValues;
  onApply: (next: StudioFilterValues) => void;
};

export function StudioFilterTabs<T extends string>({ options, value, onChange }: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange(next: T): void;
}) {
  return <GlassInputSurface style={s.tabs} accessibilityRole="tablist">
    {options.map(option => {
      const selected = value === option.value;
      return <Pressable key={option.value} testID={"studio-tab-" + option.value} accessibilityRole="tab"
        accessibilityState={{ selected }} aria-selected={selected} onPress={() => onChange(option.value)}
        style={s.tab}>
        <View style={[s.segment, selected && { backgroundColor: "#38383E" }]}>
          <Text style={[s.tabLabel, selected && { color: c.ink }]}>{option.label}</Text>
        </View>
      </Pressable>;
    })}
  </GlassInputSurface>;
}

export const StudioFilterButton = React.forwardRef<ViewInstance, {
  label: string; icon: LucideIcon; size?: number; badge?: number; id?: string; onPress(): void;
}>(function StudioFilterButton({ label, icon: Icon, size = 44, badge = 0, id, onPress }, ref) {
  const Control = useReducedTransparencyPreference() ? MotionPressable : GlassPressable;
  return <View style={{ width: size, height: size }}>
    <Control ref={ref} testID={id} accessibilityRole="button"
      accessibilityLabel={badge ? label + ", " + badge : label} onPress={onPress}
      style={[s.round, { width: size, height: size }, badge > 0 && s.active]}>
      <Icon color={c.ink} size={21} strokeWidth={1.85} />
    </Control>
    {badge > 0 && <View pointerEvents="none" style={s.badge}>
      <Text style={s.badgeText}>{badge}</Text>
    </View>}
  </View>;
});

export function StudioSearch({ placeholder, query, onQueryChange, autoFocus = false, inSheet = false }: {
  placeholder: string;
  query: string;
  onQueryChange(next: string): void;
  autoFocus?: boolean;
  inSheet?: boolean;
}) {
  const { copy } = usePreferences("copy");
  const field = useRef<TextInputInstance>(null);
  const { width, fontScale } = useWindowDimensions();
  const height = Math.max(width < 700 ? 49 : 46, 22 * fontScale + 20);
  return <GlassInputSurface style={[s.search, { minHeight: height }]}>
    <FormInput ref={field} testID="studio-search" variant="bare" inSheet={inSheet} value={query}
      accessibilityLabel={placeholder} placeholder={placeholder} autoFocus={autoFocus}
      autoCapitalize="none" autoCorrect={false} returnKeyType="search" submitBehavior="blurAndSubmit"
      onSubmitEditing={Keyboard.dismiss} onChangeText={onQueryChange}
      style={[s.input, { minHeight: height, paddingRight: query ? 46 : 14 }]} />
    <View pointerEvents="none" style={s.magnifier}><Search color={c.muted} size={19} strokeWidth={1.85} /></View>
    {!!query && <Pressable testID="studio-clear-search" accessibilityRole="button"
      accessibilityLabel={copy("search.clearInput")} style={s.clear}
      onPress={() => { onQueryChange(""); field.current?.focus(); }}>
      <X size={18} color={c.ink} />
    </Pressable>}
  </GlassInputSurface>;
}

export function StudioFilterChips({ values, groups, onApply, resultLabel }: Selection & { resultLabel?: string }) {
  const { copy } = usePreferences("copy");
  const selected = studioFilterSelection(groups, values);
  if (!selected.length) return null;
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}
    keyboardShouldPersistTaps="handled" contentContainerStyle={s.chips}>
    {selected.map(item =>
      <MotionPressable key={item.key} accessibilityRole="button" testID={"studio-remove-" + item.key}
        accessibilityLabel={copy("studioFlow.filter.remove", { label: item.label })}
        style={[s.chip, s.active]} onPress={() => onApply(changeStudioFilter(values, item.key, ""))}>
        <Text style={s.chipText}>{item.label}</Text><X size={16} color={c.ink} />
      </MotionPressable>)}
    {selected.length > 1 && <Pressable accessibilityRole="button" testID="studio-clear-filters"
      style={s.chip} onPress={() => onApply({})}>
      <Text style={[s.chipText, { color: "#FF557B" }]}>{copy("studioFlow.filter.clear")}</Text>
    </Pressable>}
    {resultLabel && <Text accessibilityLiveRegion="polite" style={s.results}>{resultLabel}</Text>}
  </ScrollView>;
}

export function StudioFilters({ query, onQueryChange, placeholder, onOpenSearch, autoFocus, opener, ...panel }:
  Selection & Pick<StudioFilterPanelProps, "title" | "count" | "resultLabel" | "onRetry" | "onPreview" | "onCancelPreview"> & {
    placeholder: string; query: string; onQueryChange(next: string): void;
    onOpenSearch?: () => void; autoFocus?: boolean;
    opener?: React.Ref<() => void>;
  }) {
  const { copy } = usePreferences("copy");
  const anchor = useRef<ViewInstance>(null);
  const [open, setOpen] = useState(false);
  React.useImperativeHandle(opener, () => () => { Keyboard.dismiss(); setOpen(true); }, []);
  const { width } = useWindowDimensions();
  const button = panel.groups.length > 0 && <StudioFilterButton ref={anchor} id="studio-filters"
    label={copy("common.filters")} icon={SlidersHorizontal} size={onOpenSearch ? 44 : width < 700 ? 49 : 46}
    badge={studioFilterSelection(panel.groups, panel.values).length}
    onPress={() => { Keyboard.dismiss(); setOpen(true); }} />;
  return <>
    {onOpenSearch ? <GlassButtonGroup style={{ gap: 6 }} spacing={4}>
      {button}
      <StudioFilterButton id="studio-open-search" label={placeholder} icon={Search} onPress={onOpenSearch} />
    </GlassButtonGroup> : <View style={s.row}>
      <StudioSearch {...{ placeholder, query, onQueryChange, autoFocus }} />
      {button}
    </View>}
    {open && <StudioFilterPanel {...panel} anchor={anchor} onClose={() => {
      setOpen(false);
      requestAnimationFrame(() => anchor.current?.focus());
    }} />}
  </>;
}

const s = StyleSheet.create({
  tabs: { flexDirection: "row", alignItems: "stretch", minHeight: 44, backgroundColor: "#1B1B20",
    borderRadius: 24, paddingHorizontal: 4, boxShadow: "inset 0 0 0 1px #FBFBFC25" },
  tab: { flex: 1, minHeight: 44, paddingVertical: 4 },
  segment: { flex: 1, minHeight: 36, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  tabLabel: { textAlign: "center", fontSize: 13, lineHeight: 17, fontWeight: "600", color: "#A8A8B3", letterSpacing: -.39 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  search: { flex: 1, minWidth: 0, backgroundColor: "#1B1B20", borderRadius: 99, justifyContent: "center" },
  input: { paddingLeft: 44, paddingVertical: 0, borderRadius: 99, color: c.ink,
    fontFamily: "Inter_400Regular", fontSize: 16, letterSpacing: -.35 },
  magnifier: { position: "absolute", left: 15 },
  clear: { position: "absolute", right: 0, width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  round: { borderRadius: 99, alignItems: "center", justifyContent: "center", backgroundColor: "#1B1B20",
    borderColor: "#FBFBFC2E", borderWidth: .75 },
  active: { backgroundColor: "#410B1C", borderColor: "#AB2F50" },
  badge: { position: "absolute", right: -3, top: -3, minWidth: 18, minHeight: 18, paddingHorizontal: 4,
    alignItems: "center", justifyContent: "center", borderRadius: 99, backgroundColor: c.pink },
  badgeText: { color: c.ink, fontSize: 12, fontWeight: "700" },
  chips: { flexDirection: "row", alignItems: "center", flexGrow: 1, gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", minHeight: 44, paddingHorizontal: 14, gap: 6,
    borderRadius: 99, borderWidth: .75, borderColor: "transparent" },
  chipText: { color: c.ink, fontSize: 15, fontWeight: "600", letterSpacing: -.4 },
  results: { color: c.muted, fontSize: 14, marginLeft: "auto", paddingLeft: 8 },
});

import React, { useEffect, useRef, useState } from "react";
import {
  Keyboard, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type ViewInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { drawerDesign } from "@packages/app-core/presentation/drawerDesign";
import { Check, ChevronLeft, ChevronRight, X } from "lucide-react-native";
import {
  changeStudioFilter, normalizeStudioSearch, type StudioFilterGroup, type StudioFilterValues,
} from "@packages/app-core/studio/filters";
import { usePreferences } from "../usePreferences";
import { AppModal } from "../ui/AppModal";
import { AppSheet } from "../ui/AppSheet";
import { AppSheetScrollView } from "../ui/AppSheetScrollView";
import { FormInput } from "../ui/FormInput";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { useReducedMotionPreference } from "../ui/useReducedMotionPreference";
import { StudioFilterDates } from "./StudioFilterDates";
import { useStudioDesktop } from "./useStudioDesktop";
import { flowColors as c } from "./flowTheme";

export type StudioFilterPanelProps = {
  anchor: React.RefObject<ViewInstance | null>;
  title: string;
  groups: readonly StudioFilterGroup[];
  values: StudioFilterValues;
  /** null for server-paginated registries that disclose counts only on Apply. */
  count(values: StudioFilterValues): number | "loading" | "error" | null;
  resultLabel?: (total: number) => string;
  onApply(next: StudioFilterValues): void;
  onRetry?: (draft: StudioFilterValues) => void;
  onPreview?: (draft: StudioFilterValues) => void;
  onCancelPreview?: () => void;
  onClose(): void;
};

export function StudioFilterPanel({ anchor, groups, values, count, title, resultLabel, onApply, onClose, onRetry, onPreview, onCancelPreview }: StudioFilterPanelProps) {
  const { copy } = usePreferences("copy");
  const { width, height, fontScale } = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const reduced = useReducedMotionPreference();
  const [draft, setDraft] = useState(values);
  const [sublist, setSublist] = useState<string>();
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState({ right: 24, top: 88 });
  const cancel = useRef<ViewInstance>(null);
  const [closing, setClosing] = useState(false);
  const applied = useRef(false);
  const wide = width >= 700;
  const desktop = useStudioDesktop();
  const documents = !!onPreview;
  const panelWidth = desktop ? 480 : documents ? 418 : 382;
  useEffect(() => {
    onPreview?.(draft);
    return onCancelPreview;
  }, [draft, onPreview, onCancelPreview]);
  const selected = groups.find(group => group.key === sublist);
  const total = count(draft);
  const disabled = closing || total === "loading" || total === 0 || (total === "error" && !onRetry);
  const action = total === null ? copy("studioFlow.regApply") : total === "loading" ? copy("common.loading") : total === "error" ? copy("common.retry")
    : total === 0 ? copy("studioFlow.filter.noResults") : resultLabel?.(total) ?? copy("studioFlow.filter.show", { count: total });
  const bottom = Math.max(safe.bottom, 8);
  const available = height - safe.top - bottom - 8;
  // Fit three choices on a 320px phone. With larger text, wrap and reserve room for each row.
  const choiceWidth = width < 330 ? 84 * Math.max(1, fontScale) : Math.max(88, 85 * fontScale);
  const columns = Math.max(1, Math.floor((width - 54 + 6) / (choiceWidth + 6)));
  const extraRows = groups.reduce((sum, group) => sum + (group.options.length > 6 ? 0 :
    Math.max(0, Math.ceil(group.options.length / columns) - 1)), 0);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [optionsHeight, setOptionsHeight] = useState(0);
  const [footerHeight, setFooterHeight] = useState(0);
  const measure = !wide && !selected && !documents && draft.period !== "custom";
  // Wrapped option labels (e.g. General Admission) can make a row taller
  // than the initial estimate. The detached footer already owns its space.
  const footerGap = wide || documents ? 17 : 20;
  const measured = headerHeight && optionsHeight && footerHeight
    ? drawerDesign.handleAreaHeight + headerHeight + 19 + optionsHeight + footerGap + footerHeight + 2
    : 0;
  const estimate = (199 + groups.length * 103 + extraRows * 52) * Math.max(1, fontScale);
  const heightTarget = draft.period === "custom" ? available : selected ? height * .78 :
    documents ? 641 * fontScale : Math.min(available, measured || estimate);
  const resetSublist = () => { Keyboard.dismiss(); setSublist(undefined); setQuery(""); };
  const dismiss = () => {
    if (selected) resetSublist();
    else if (wide) onClose();
    else setClosing(true);
  };
  useEffect(() => {
    if (!wide) return;
    anchor.current?.measureInWindow((x, y, w, h) => {
      const top = Math.max(safe.top + 8, Math.min(y + h + 8, height - bottom - (desktop ? 470 : 320)));
      setPosition({ top, right: Math.max(safe.right + 8, Math.min(width - x - w, width - panelWidth - safe.left - 8)) });
    });
  }, [wide, width, height, anchor, safe, bottom, panelWidth, desktop]);
  const visible = selected ? [selected] : groups;
  const Body = wide ? ScrollView : AppSheetScrollView;
  const content = <>
    <View style={s.header} onLayout={measure ? e => setHeaderHeight(e.nativeEvent.layout.height) : undefined}>
      <Pressable ref={cancel} testID="studio-filters-close" accessibilityRole="button"
        accessibilityLabel={copy(selected ? "common.back" : "common.close")} onPress={dismiss} style={s.cancel}>
        {selected ? <ChevronLeft size={20} color={c.ink} /> : <X size={20} color={c.ink} />}
      </Pressable>
      <View style={s.heading}>
        <Text accessibilityRole="header" style={s.title}>{copy("common.filters")}</Text>
        {(selected || !documents) && <Text style={s.subtitle}>{selected?.label ?? title}</Text>}
      </View>
      <Pressable testID="studio-filters-reset" accessibilityRole="button" style={s.reset}
        onPress={() => { setDraft({}); resetSublist(); }}>
        <Text style={s.resetText}>{copy("common.reset")}</Text>
      </Pressable>
    </View>
    {selected && wide && <FormInput value={query} onChangeText={setQuery} autoCorrect={false} testID="studio-options-search"
      accessibilityLabel={selected.label} placeholder={selected.label} returnKeyType="search" style={{marginBottom:12}} />}
    <Body key={selected?.key ?? ""} testID="studio-filter-options" keyboardShouldPersistTaps="handled"
      style={wide ? { flexShrink: 1 } : { flex: 1, minHeight: 0 }}
      onContentSizeChange={measure ? (_, h) => setOptionsHeight(Math.ceil(h)) : undefined}
      {...(!wide && { enableFooterMarginAdjustment: false })}
      showsVerticalScrollIndicator={wide} contentContainerStyle={{ gap: wide ? 24 : documents ? 22 : 28 }}>
      {selected && !wide && <FormInput inSheet value={query} onChangeText={setQuery} autoCorrect={false}
        accessibilityLabel={selected.label} placeholder={selected.label} returnKeyType="search" />}
      {visible.map(group => {
        const current = draft[group.key] ?? "";
        const options = selected ? group.options.filter(option =>
          normalizeStudioSearch(option.label).includes(normalizeStudioSearch(query))) : group.options;
        const single = !selected && options.length > 6;
        return <View style={{ gap: 11 }} key={group.key}>
          {!selected && <Text style={s.label}>{group.label}</Text>}
          {single ? <Pressable accessibilityRole="button" testID={"studio-select-" + group.key} onPress={() => setSublist(group.key)} style={[s.choice, s.field]}>
            <Text style={s.choiceText}>{options.find(option => option.value === current)?.label}</Text>
            <ChevronRight size={18} color={c.ink} />
          </Pressable> : <View style={selected ? { gap: 6 } : s.options}>
            {options.map(option => {
              const checked = option.value === current;
              return <MotionPressable key={option.value} testID={"studio-choice-" + group.key + "-" + (option.value || "all")}
                accessibilityRole="button" accessibilityState={{ selected: checked }} aria-pressed={checked}
                accessibilityLabel={group.label + ", " + option.label}
                style={[s.choice, !selected && (documents || desktop ? { flexGrow: 1, minWidth: 48, paddingHorizontal: 10 } :
                  { flexGrow: 1, flexBasis: 0, minWidth: choiceWidth }),
                  checked && s.checked, wide && selected && s.listRow, wide && selected && checked && s.currentRow]}
                onPress={() => {
                  setDraft(old => changeStudioFilter(old, group.key, option.value));
                  if (selected) resetSublist();
                }}>
                <Text style={[s.choiceText, checked && s.checkedText, wide && selected && {textAlign:"left", color:c.ink}]}>{option.label}</Text>
                {wide && selected && checked && <Check size={17} color={c.pink}/>}
              </MotionPressable>;
            })}
            {!options.length && <Text style={s.subtitle}>{copy("studioFlow.filter.noResults")}</Text>}
          </View>}
          {group.key === "period" && current === "custom" && <StudioFilterDates
            from={draft.from} to={draft.to} onChange={(from, to) => setDraft(old => ({ ...old, from, to }))} />}
        </View>;
      })}
    </Body>
  </>;
  const footer = !selected && <View style={[s.footer, !wide && s.phoneFooter, { marginTop: footerGap }]}
    onLayout={measure ? e => setFooterHeight(e.nativeEvent.layout.height) : undefined}>
      <MotionPressable testID="studio-apply-filters" accessibilityRole="button" disabled={disabled}
        accessibilityState={{ disabled, busy: total === "loading" }}
        onPress={() => {
          if (closing || applied.current) return;
          if (total === "error") return onRetry?.(draft);
          if (total !== null && (typeof total !== "number" || total < 1)) return;
          applied.current = true;
          onApply(draft);
          dismiss();
        }} style={[s.action, disabled && { backgroundColor: "#33343C" }]}>
        <Text accessibilityLiveRegion="polite" style={s.actionText}>{action}</Text>
      </MotionPressable>
    </View>;
  if (wide) return <AppModal open title={copy("common.filters")} onClose={onClose} popover={{
    transparent: desktop, focus: cancel, testID: "studio-filter-popover", outsideID: "studio-filters-outside", onRequestClose: dismiss,
    style: [s.surface, s.popover, desktop && { backgroundColor:"#1D1D23", borderRadius:16, borderColor:"#ffffff1f", paddingHorizontal:24, paddingVertical:20 }, { width: panelWidth }, position, { maxHeight: Math.max(1, height - position.top - bottom) }],
  }}>{content}{footer}</AppModal>;
  return <AppSheet open contentSized label={copy("common.close")} closing={closing}
    onClose={onClose} onRequestClose={dismiss} animateOnMount={!reduced}
    maxSurfaceWidth={Math.max(1, width - 16)} bottomInset={bottom} surfaceStyle={s.phone}
    height={heightTarget / Math.max(1, height)} footer={footer}>
    <View testID="studio-filter-sheet" pointerEvents={closing ? "none" : "auto"} style={[s.sheet, !!selected && { paddingBottom: 35 }]}>
      {content}
    </View>
  </AppSheet>;
}

const s = StyleSheet.create({
  surface: { borderWidth: 1, borderColor: "#FBFBFC24", backgroundColor: "#19191F", borderCurve: "continuous" },
  popover: { position: "absolute", width: 382, paddingHorizontal: 21, paddingVertical: 16, borderRadius: 24, backgroundColor: "#18181E" },
  phone: { borderWidth: 1, borderColor: "#FBFBFC24", borderCurve: "continuous", borderRadius: 36 },
  sheet: { flex: 1, minHeight: 0, paddingHorizontal: 17 },
  phoneFooter: { marginHorizontal: 17, paddingBottom: 34 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 19, minHeight: 44 },
  heading: { flex: 1, gap: 2, alignItems: "center", marginLeft: 26 },
  title: { color: c.ink, fontSize: 19, lineHeight: 24, fontWeight: "700", letterSpacing: -.57 },
  subtitle: { color: "#A8A8B3", fontSize: 12.5, lineHeight: 16, fontWeight: "500", letterSpacing: -.375, textAlign: "center" },
  cancel: { backgroundColor: "#2B2B32", borderColor: "#FBFBFC2E", borderWidth: .75, width: 44, height: 44,
    borderRadius: 22, justifyContent: "center", alignItems: "center" },
  reset: { width: 70, minHeight: 44, justifyContent: "center", alignItems: "flex-end" },
  resetText: { color: "#FF3663", fontWeight: "600", fontSize: 15, lineHeight: 19, letterSpacing: -.345 },
  label: { fontWeight: "600", fontSize: 16, lineHeight: 20, color: c.ink, letterSpacing: -.37 },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  choice: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 23, paddingHorizontal: 6,
    paddingVertical: 6, backgroundColor: "#29292F", borderWidth: .75, borderColor: "#FBFBFC14" },
  field: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 14 },
  listRow: { flexDirection:"row", justifyContent:"space-between", gap:12, borderWidth:0, borderRadius:12, paddingHorizontal:14, backgroundColor:"transparent" },
  currentRow: { backgroundColor:"#ffffff0e" },
  checked: { backgroundColor: "#F5F5F7" },
  choiceText: { color: "#E0E0E6", fontSize: 13.5, lineHeight: 17, fontWeight: "500", letterSpacing: -.405, textAlign: "center", flexShrink: 1 },
  checkedText: { color: "#0D0E11", fontWeight: "600" },
  footer: { paddingTop: 12, borderTopColor: "#FBFBFC17", borderTopWidth: 1 },
  action: { borderRadius: 99, minHeight: 53, justifyContent: "center", alignItems: "center", backgroundColor: c.pink },
  actionText: { color: c.ink, fontSize: 16, lineHeight: 20, letterSpacing: -.4, fontWeight: "600" },
});

import React from "react";
import { Pressable, StyleSheet, View, type TextInputInstance, type ViewInstance, type ViewProps, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronRight, type LucideIcon } from "lucide-react-native";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import { EventImage } from "../ui/common";
import { FormInput } from "../ui/FormInput";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { PosterTitle } from "./FlowControls";
import { flowColors as c } from "./flowTheme";
import { venueTime } from "./editorDraft";

export function useEditorText() {
  const { copy, language } = usePreferences("copy");
  return { language, copy, t: (key: string, values?: Record<string, string | number>) => copy("studioFlow.editor." + key, values) };
}

export function displayDate(value: string, language: string) {
  const day = value.slice(0, 10);
  if (!venueTime(day + "T12:00")) return "";
  return new Date(day + "T12:00:00Z").toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB",
    { weekday: "short", day: "numeric", month: "short", timeZone: DISCOVERY_TIME_ZONE });
}

export function summary(...values: (string | undefined)[]) {
  return values.filter(Boolean).join("   ·   ");
}

export type FocusRequest = { field: string; reveal(view: ViewInstance): void };
export const EditorFocus = React.createContext<FocusRequest | undefined>(undefined);

/** Repeated attempts on the same field get a fresh request. Typing clears it. */
export function EditorTarget({ field, input, ...props }: ViewProps & {
  field: string; input?: React.RefObject<TextInputInstance | null>;
}) {
  const request = React.useContext(EditorFocus);
  const ref = React.useRef<ViewInstance>(null);
  React.useEffect(() => {
    if (request?.field !== field) return;
    const frame = requestAnimationFrame(() => {
      if (ref.current) request.reveal(ref.current);
      input?.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [request, field, input]);
  return <View {...props} ref={ref} collapsable={false} />;
}

export function EditorField({ id, label, value, onChange, error, multiline, numeric, maxLength }: {
  id: string; label: string; value?: string; onChange(value: string): void; error?: string;
  multiline?: number; numeric?: boolean; maxLength?: number;
}) {
  const input = React.useRef<TextInputInstance>(null);
  const field = id === "name" ? "title" : id === "external" ? "externalTicketUrl" : id === "price" ? "priceRon" : id.replace(/^tier-/, "");
  return <EditorTarget field={field} input={input} style={{ gap: 7 }}>
    <Text style={e.label}>{label}</Text>
    <FormInput ref={input} testID={"flow-input-" + id} accessibilityLabel={label} variant="bare" value={value ?? ""}
      onChangeText={onChange} invalid={!!error} keyboardType={numeric ? "number-pad" : "default"}
      multiline={!!multiline} maxLength={maxLength} autoCapitalize={id === "external" ? "none" : "sentences"}
      autoCorrect={id !== "external"} style={[e.control, e.text, multiline ? { minHeight: multiline, textAlignVertical: "top" } : {},
        error ? { borderColor: c.pink } : {}]} />
    {!!error && <Text accessibilityLiveRegion="polite" style={e.error}>{error}</Text>}
  </EditorTarget>;
}

export function EditorCard({ icon: Icon, label, hint, value, onPress, id, flat, style, color = c.ink }: {
  icon: LucideIcon; label: string; hint?: string; value?: string; id?: string;
  onPress?: () => void; flat?: boolean; style?: ViewStyle; color?: string;
}) {
  return <Pressable testID={id} accessibilityRole={onPress ? "button" : "text"} disabled={!onPress} onPress={onPress}
    style={({ pressed }) => [e.line, !flat && e.control, { paddingHorizontal: 15, paddingVertical: 9, minHeight: 72, gap: 14,
      opacity: pressed ? .74 : 1 }, style]}>
    <Icon color={color} size={20} strokeWidth={1.8} />
    <View style={{ flex: 1, gap: 5 }}>
      <Text style={e.strong}>{label}</Text>
      {!!hint && <Text style={e.label}>{hint}</Text>}
    </View>
    {!!value && <Text style={[e.label, { maxWidth: "46%" }]}>{value}</Text>}
    {!!onPress && <ChevronRight color={c.muted} size={16} />}
  </Pressable>;
}

export function EditorAction({ label, onPress, id, icon: Icon, secondary, disabled, small }: {
  label: string; onPress(): void; id: string; icon: LucideIcon; secondary?: boolean; disabled?: boolean; small?: boolean;
}) {
  return <Pressable testID={id} accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled: !!disabled }}
    onPress={onPress} style={({ pressed }) => [e.line, { gap: 8, minHeight: small ? 44 : 55, borderRadius: 40, justifyContent: "center",
      paddingHorizontal: 14, paddingVertical: 8, backgroundColor: secondary ? "#25252B" : c.pink,
      opacity: disabled ? .5 : pressed ? .75 : 1 }]}>
    <Icon size={small ? 17 : 20} color={c.ink} /><Text style={[e.strong, { textAlign: "center", fontSize: small ? 14 : 16 }]}>{label}</Text>
  </Pressable>;
}

export function EditorPoster({ uri, title, caption, size, height, children, onPress, id }: React.PropsWithChildren<{
  uri?: string; title: string; caption: string; size: number; height: number; onPress?: () => void; id?: string;
}>) {
  return <Pressable accessibilityRole={onPress ? "button" : undefined} disabled={!onPress} onPress={onPress} testID={id}
    style={[e.box, { borderRadius: 23, minHeight: height, overflow: "hidden", justifyContent: "space-between", padding: 11 }]}>
    {uri ? <EventImage style={StyleSheet.absoluteFill} uri={uri} fadeIn={false} fallback="neutral" /> : null}
    <LinearGradient style={StyleSheet.absoluteFill} colors={["#09090B11", "#070709D9"]} />
    <View style={[e.line, { gap: 5 }]}>{children}</View>
    <View style={{ gap: size > 45 ? 15 : 6, padding: size > 50 ? 10 : 4 }}>
      <PosterTitle title={title} size={size} />
      {!!caption && <Text style={[e.label, { color: c.ink, fontSize: size > 50 ? 15 : 13 }]}>{caption}</Text>}
    </View>
  </Pressable>;
}

export const e = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  title: { color: c.ink, fontWeight: "700", fontSize: 21, lineHeight: 26, letterSpacing: -.94, flexShrink: 1 },
  section: { color: c.ink, fontWeight: "700", fontSize: 19, lineHeight: 24, letterSpacing: -.75, flexShrink: 1 },
  label: { fontSize: 13.5, lineHeight: 18, color: c.muted, letterSpacing: -.22, flexShrink: 1 },
  error: { fontSize: 13.5, lineHeight: 18, color: "#FF668E", letterSpacing: -.2, flexShrink: 1 },
  text: { fontSize: 16, lineHeight: 21, color: c.ink, letterSpacing: -.34, flexShrink: 1 },
  strong: { fontSize: 15, lineHeight: 19, color: c.ink, fontWeight: "600", letterSpacing: -.4, flexShrink: 1 },
  control: { backgroundColor: "#1C1C20", borderRadius: 15, borderWidth: 1, borderColor: c.line,
    minHeight: 53, paddingVertical: 11, paddingHorizontal: 14, borderCurve: "continuous" },
  box: { backgroundColor: "#18181D", borderWidth: 1, borderColor: c.line, borderRadius: 19, borderCurve: "continuous" },
  chip: { minHeight: 44, paddingHorizontal: 10, paddingVertical: 5, gap: 6, backgroundColor: "#111116D9",
    borderWidth: 1, borderColor: c.line, borderRadius: 24, flexDirection: "row", alignItems: "center", flexShrink: 1 },
  link: { fontSize: 14, color: "#FF3363", fontWeight: "600", flexShrink: 1 },
});

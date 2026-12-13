import React from "react";
import { Platform, Pressable, StyleSheet, View, type TextInputInstance, type ViewInstance, type ViewProps, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronRight, type LucideIcon } from "lucide-react-native";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import { EventImage } from "../ui/common";
import { FormInput } from "../ui/FormInput";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { PosterTitle } from "./FlowControls";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { e } from "./editorStyles";
import { venueTime } from "./editorDraft";
export { e };

export function useEditorText() {
  const { copy, language } = usePreferences("copy");
  return { language, copy, t: (key: string, values?: Record<string, string | number>) => copy("studioFlow.editor." + key, values) };
}

export function displayDate(value: string, language: string, weekday = true) {
  const day = value.slice(0, 10);
  if (!venueTime(day + "T12:00")) return "";
  return new Date(day + "T12:00:00Z").toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB",
    { weekday: weekday ? "short" : undefined, day: "numeric", month: "short", timeZone: DISCOVERY_TIME_ZONE }).replace(/^([^,\d]+) (\d)/, "$1, $2");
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
      multiline={!!multiline} scrollEnabled={multiline && Platform.OS !== "web" ? false : undefined}
      maxLength={maxLength} autoCapitalize={id === "external" ? "none" : "sentences"}
      autoCorrect={id !== "external"} style={[e.control, e.text, multiline ? { minHeight: multiline, fontSize: 15, lineHeight: 19, textAlignVertical: "top" } : {},
        error ? { borderColor: c.pink } : {}]} />
    {!!error && <Text accessibilityLiveRegion="polite" style={e.error}>{error}</Text>}
  </EditorTarget>;
}

export function EditorCard({ icon: Icon, label, hint, value, onPress, id, flat, style, color = c.ink }: {
  icon: LucideIcon; label: string; hint?: string; value?: string; id?: string;
  onPress?: () => void; flat?: boolean; style?: ViewStyle; color?: string;
}) {
  const { wide } = useFlowLayout();
  return <Pressable testID={id} accessibilityRole={onPress ? "button" : "text"} disabled={!onPress} onPress={onPress}
    style={({ pressed }) => [e.line, !flat && e.option, { paddingHorizontal: 15, paddingVertical: 8, minHeight: 72, gap: 14,
      opacity: pressed ? .74 : 1 }, style]}>
    <Icon color={color} size={21} strokeWidth={1.8} />
    <View style={{ flex: 1, gap: flat ? 4 : 7 }}>
      <Text style={[e.strong, wide && { fontSize: flat ? 17 : 16, lineHeight: flat ? 22 : 20 }]}>{label}</Text>
      {!!hint && <Text style={[e.label, { fontSize: wide ? 14 : 12.5, lineHeight: wide ? 18 : 16 }]}>{hint}</Text>}
    </View>
    {!!value && <Text style={[e.label, { maxWidth: "46%", fontSize: wide ? 15 : flat ? 13 : 14, color: flat ? c.muted : c.ink }]}>{value}</Text>}
    {!!onPress && <ChevronRight color="#898994" size={16} />}
    {flat && <View style={{ position: "absolute", bottom: -1, height: 1, left: 51, right: 0, backgroundColor: c.line }} />}
  </Pressable>;
}

export function EditorAction({ label, onPress, id, icon: Icon, secondary, disabled, small }: {
  label: string; onPress(): void; id: string; icon: LucideIcon; secondary?: boolean; disabled?: boolean; small?: boolean;
}) {
  return <Pressable testID={id} accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled: !!disabled }}
    onPress={onPress} style={({ pressed }) => [e.line, { gap: 8, minHeight: small ? 47 : 55, borderRadius: 40, justifyContent: "center",
      paddingHorizontal: 14, paddingVertical: 8, backgroundColor: secondary ? "#24242B" : c.pink, borderWidth: secondary ? 1 : 0, borderColor: c.line,
      opacity: disabled ? .5 : pressed ? .75 : 1 }]}>
    <Icon size={small ? 17 : 20} color={c.ink} /><Text style={[e.strong, { textAlign: "center", fontSize: small ? 14 : 16 }]}>{label}</Text>
  </Pressable>;
}

export function EditorPoster({ uri, title, caption, size, height, children, onPress, id, cover }: React.PropsWithChildren<{
  uri?: string; title: string; caption: string; size: number; height: number; onPress?: () => void; id?: string;
  cover?: React.ReactNode;
}>) {
  const Container = onPress ? Pressable : View;
  return <Container accessibilityRole={onPress ? "button" : undefined} onPress={onPress} testID={id}
    style={[e.box, { borderRadius: 23, minHeight: height, overflow: "hidden", justifyContent: "space-between", padding: 11 }]}>
    {uri ? <EventImage style={StyleSheet.absoluteFill} uri={uri} fadeIn={false} fallback="neutral" /> : null}
    <LinearGradient style={StyleSheet.absoluteFill} colors={["#09090B19", "#07070929", "#070709EF"]} locations={[0, .35, 1]} />
    <View style={[e.line, { gap: 5, minHeight: cover ? 44 : 0 }]}>{children}</View>
    <View style={{ gap: size > 50 ? 18 : size > 40 ? 13 : 6, padding: size > 50 ? 10 : 4, paddingBottom: size > 50 ? 10 : 2 }}>
      {size < 26 ? <Text style={[e.title, { fontSize: size, lineHeight: size * 1.25 }]}>{title}</Text> : <PosterTitle title={title} size={size} />}
      {!!caption && <Text style={[e.label, { color: c.ink, fontSize: size > 50 ? 15 : size > 40 ? 13 : 12 }]}>{caption}</Text>}
    </View>
    {cover}
  </Container>;
}

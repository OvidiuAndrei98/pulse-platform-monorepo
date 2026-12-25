import React, { useState } from "react";
import { Image, ScrollView, Platform, type ViewInstance, Keyboard, Pressable, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { Check, ChevronDown, type LucideIcon } from "lucide-react-native";
import { openStudioChoice, type StudioOption } from "@packages/browser-core/studio/choice";
import { useStudioDesktop } from "./useStudioDesktop";
import { usePreferences } from "../usePreferences";
import { AppModal } from "../ui/AppModal";
import { Text } from "../ui/Text";
import { EventImage } from "../ui/common";
import { flowColors as c } from "./flowTheme";
import { e } from "./editorStyles";
import { StudioSearch } from "./StudioFilters";

type Props = {
  testID?: string;
  label: string;
  hideLabel?: boolean;
  value: string;
  placeholder: string;
  icon?: LucideIcon;
  options: readonly StudioOption[];
  eventPicker?: boolean;
  onChange(value: string): void;
  disabled?: boolean;
  error?: string;
  triggerStyle?: StyleProp<ViewStyle>;
};

const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function StudioPickerTrigger({
  anchor, image, eventPicker, testID, label, value, placeholder, open, onPress, disabled, error, icon: Icon, triggerStyle,
}: Omit<Props, "onChange" | "options" | "hideLabel"> & { image?: string; anchor?: React.RefObject<ViewInstance | null>; open: boolean; onPress(): void }) {
  const title = value || placeholder;
  return <>
    <Pressable ref={anchor} testID={testID} accessibilityRole="button" accessibilityLabel={label}
      accessibilityValue={{ text: title }} accessibilityState={{ expanded: open, disabled: !!disabled }}
      disabled={disabled} onPress={() => { Keyboard.dismiss(); onPress(); }}
      style={({ pressed }) => [e.control, s.trigger, triggerStyle, error ? s.error : null, { opacity: disabled ? .5 : pressed ? .76 : 1 }]}>
      {eventPicker && value ? <EventImage uri={image?.trim()} fadeIn={false} style={s.cover} /> :
        image && <Image source={{ uri: image }} style={s.cover} />}
      {Icon && <Icon size={18} color={c.muted} />}
      <Text numberOfLines={eventPicker ? 1 : undefined} style={[s.value, !value && s.placeholder]}>{title}</Text>
      <ChevronDown size={17} color={c.muted} />
    </Pressable>
    {!!error && <Text accessibilityLiveRegion="polite" style={[s.label, { color: "#FF668E" }]}>{error}</Text>}
  </>;
}

export function StudioPicker({
  testID, label, eventPicker, hideLabel, value, placeholder, options, onChange,
  disabled, error, icon: Icon, triggerStyle,
}: Props) {
  const { copy, language } = usePreferences("copy");
  const { width, height } = useWindowDimensions();
  const [open, show] = useState(false);
  const wide = useStudioDesktop();
  const anchor = React.useRef<ViewInstance>(null);
  const focus = React.useRef<ViewInstance>(null);
  const [position, place] = useState<ViewStyle>();
  const onSelect = React.useRef(onChange);
  React.useLayoutEffect(() => { onSelect.current = onChange; });
  const keys = wide && open && Platform.OS === "web" ? JSON.stringify(options) : "";
  const empty = copy("common.noOptions");
  const searchLabel = copy("common.searchOptions");
  React.useLayoutEffect(() => {
    if (!wide || !anchor.current) return;
    if (disabled || !options.length) { show(false); return; }
    if (Platform.OS === "web") {
      const field = anchor.current as unknown as HTMLElement;
      field.setAttribute("aria-haspopup", "listbox");
      if (open) return openStudioChoice(field, {
        label, value, options: JSON.parse(keys), eventPicker, empty, search: searchLabel,
        testId: testID && testID + "-options", change: next => onSelect.current(next), dismiss: () => show(false),
      });
      const expand = (e: KeyboardEvent) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); show(true); }
      };
      field.addEventListener("keydown", expand);
      return () => field.removeEventListener("keydown", expand);
    }
    if (open) anchor.current.measureInWindow((x, y, w, h) => {
      const size = Math.min(width - 24, eventPicker || options.length > 7 ? 324 : w);
      const above = y - 20, below = height - y - h - 20;
      const up = below < 340 && above > below;
      place({ width: size, left: Math.max(12, Math.min(x, width - size - 12)), maxHeight: Math.min(396, up ? above : below),
        ...(up ? { bottom: height - y + 8 } : { top: y + h + 8 }) });
    });
  }, [wide, disabled, open, width, height, eventPicker, empty, label, keys, options.length, searchLabel, testID, value]);
  const [query, search] = useState("");
  const choice = options.find(option => option.value === value);
  const filter = fold(query);
  const visible = filter ? options.filter(option => fold(option.label + " " + (option.subtitle ?? "")).includes(filter)) : options;
  const close = () => { show(false); search(""); };
  return <View style={{ gap: 7 }}>
    {!hideLabel && <Text style={s.label}>{label}</Text>}
    <StudioPickerTrigger anchor={anchor} eventPicker={eventPicker} image={eventPicker ? choice?.image : undefined} testID={testID} label={label} value={choice?.label ?? ""} placeholder={placeholder}
      icon={Icon} triggerStyle={[wide && { minHeight: 42, borderRadius: eventPicker ? 24 : 13, paddingVertical: 5 }, triggerStyle]} disabled={disabled || (wide && !options.length)} open={open} onPress={() => show(true)} error={error} />
    {wide && open && Platform.OS !== "web" && position && <AppModal open onClose={close} title={label} popover={{
      focus, transparent: true, style: [s.popover, position],
    }}>
      {(eventPicker || options.length > 7) && <StudioSearch query={query} onQueryChange={search} placeholder={searchLabel} />}
      <ScrollView keyboardShouldPersistTaps="handled">
        {!visible.length && <Text style={s.label}>{empty}</Text>}
        {visible.map((row, i) => <Pressable key={row.value} ref={i === 0 ? focus : undefined}
          accessibilityRole="radio" accessibilityState={{checked: row.value === value}}
          style={[s.option, eventPicker && {minHeight: 62}, row.value === value && {backgroundColor:"#ffffff0d"}]}
          onPress={() => { close(); if (row.value !== value) onChange(row.value); }}>
          {eventPicker ? <EventImage uri={row.image?.trim()} fadeIn={false} style={s.thumbnail} /> :
            row.image && <Image source={{uri:row.image}} style={s.thumbnail}/>}
          <View style={{flex:1}}><Text style={{color:c.ink,fontSize:14}}>{row.label}</Text>
            {row.subtitle && <Text style={s.label}>{row.subtitle}</Text>}</View>
          {value === row.value && <Check color={c.pink} size={18}/>}
        </Pressable>)}
      </ScrollView>
    </AppModal>}
    {!wide && open && <AppModal presentation="sheet" title={label} open onClose={close}>
      <View testID={testID && testID + "-options"} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {(eventPicker || options.length > 8) && <StudioSearch query={query} onQueryChange={search}
          placeholder={eventPicker ? (language==="ro"?"Caută evenimente":"Search events") : copy("common.searchOptions")} inSheet={width < 700} />}
        {!visible.length && <Text style={[s.label, { paddingVertical: 20 }]}>{copy("common.noOptions")}</Text>}
        {visible.map(option => {
          const selected = option.value === value;
          return <Pressable key={option.value} testID={testID && testID + "-option-" + option.value}
            accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: !!disabled }}
            disabled={disabled} style={({ pressed }) => [s.row, pressed && { opacity: .7 }]}
            onPress={() => {
              Keyboard.dismiss();
              close();
              if (!selected) onChange(option.value);
            }}>
            {eventPicker ? <>
              <EventImage uri={option.image?.trim()} fadeIn={false} style={s.thumbnail} />
              <View style={{flex:1}}>
                <Text style={[s.eventTitle, selected && {fontWeight:"600"}]}>{option.label}</Text>
                {option.subtitle && <Text style={s.label}>{option.subtitle}</Text>}
              </View>
            </> : <Text style={[s.value, selected && { color: c.ink, fontWeight: "600" }]}>{option.label}</Text>}
            {selected && <Check size={19} color={c.pink} />}
          </Pressable>;
        })}
      </View>
    </AppModal>}
  </View>;
}

const s = StyleSheet.create({
  popover: { position:"absolute", backgroundColor:"#1d1d23", borderRadius:16, padding:6, borderWidth:1, borderColor:"#ffffff1f" },
  option: { minHeight:42, paddingHorizontal:10, flexDirection:"row", gap:10, alignItems:"center", borderRadius:11 },
  trigger: { flexDirection: "row", alignItems: "center", gap: 10 },
  cover: { width: 30, height: 28, borderRadius: 8 },
  eventTitle: {fontSize:16, color:c.ink, lineHeight:21},
  thumbnail: { width: 50, height: 40, borderRadius: 9 },
  label: { fontSize: 13, lineHeight: 17, color: c.muted },
  value: { flex: 1, color: c.ink, fontSize: 16, lineHeight: 21, letterSpacing: -.34 },
  placeholder: { color: c.muted },
  error: { borderColor: c.pink },
  row: { minHeight: 53, paddingVertical: 12, flexDirection: "row", alignItems: "center",
    gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
});

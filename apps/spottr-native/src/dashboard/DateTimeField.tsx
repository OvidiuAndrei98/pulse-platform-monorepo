import { AccentPressable } from '../ui/AccentPressable';
import type { ViewInstance } from 'react-native';
import { FormInput as TextInput } from '../ui/FormInput';
﻿import React, { useEffect, useRef, useState } from "react";
import {
  Modal,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  type ViewStyle,
} from "react-native";
import {
  CalendarDays,
  Clock,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { formatToDatetimeLocal } from "@packages/app-core/events/dateTimeValues";
import { dColors } from "./common";
import { e } from "../studio/editorStyles";
import { NativeDateTimePicker, useNativeDateTimePicker } from './NativeDateTimePicker';
import { GlassSurface, supportsLiquidGlass } from '../ui/GlassSurface';
import { GlassButtonGroup } from '../ui/GlassButtonGroup';
import { withPickerDate, withPickerTime } from './datePickerParts';
import { EventDatePopover, supportsEventDatePopover } from './EventDatePopover';

const webPopover = Platform.OS === "web" && typeof HTMLElement !== "undefined" &&
  "showPopover" in HTMLElement.prototype;

function usePopover() {
  const [open, setOpen] = useState(false),
    root = useRef<ViewInstance>(null),
    trigger = useRef<ViewInstance>(null);
  const [anchor, setAnchor] = useState({ x: 20, y: 100 });
  useEffect(() => {
    if (!open || !webPopover) return;
    const outside = (event: MouseEvent) => {
      if (
        !(root.current as unknown as HTMLElement)?.contains(
          event.target as Node,
        )
      )
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // RN Web dismisses the enclosing drawer on keyup. Keep both halves of
      // this keystroke inside the picker, then restore focus to its field.
      if (event.type === "keyup") {
        setOpen(false);
        (trigger.current as unknown as HTMLElement | null)?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("keyup", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("keyup", escape, true);
    };
  }, [open]);
  const toggle = () => {
    if (!webPopover) root.current?.measureInWindow((x, y, _w, h) =>
      setAnchor({ x, y: y + h + 8 }),
    );
    setOpen(!open);
  };
  return { open, setOpen, root, trigger, anchor, toggle };
}

// Keep the panel inside its owning modal for focus and outside clicks, but
// paint it in the browser's top layer, outside transformed/scrolling views.
function WebPickerPanel({ children, trigger, style, desktop, timeOnly, bottom, setOpen }: React.PropsWithChildren<{
  trigger: React.RefObject<ViewInstance | null>;
  style: ViewStyle;
  desktop: boolean;
  timeOnly: boolean;
  bottom: number;
  setOpen: (open: boolean) => void;
}>) {
  const ref = useRef<ViewInstance>(null);
  React.useLayoutEffect(() => {
    const panel = ref.current as unknown as HTMLElement;
    const field = trigger.current as unknown as HTMLElement;
    if (!panel || !field) return;
    panel.popover = "manual";
    panel.showPopover();
    const position = () => {
      const rect = field.getBoundingClientRect();
      if (!rect.width || rect.bottom < 0 || rect.top > innerHeight) return setOpen(false);
      if (!desktop) return;
      const above = rect.top - 20;
      const below = innerHeight - rect.bottom - 20;
      const up = above > below && below < panel.scrollHeight + 2;
      const left = Math.max(12, Math.min(rect.left, innerWidth - panel.offsetWidth - 12));
      Object.assign(panel.style, {
        left: left + "px",
        top: up ? "auto" : rect.bottom + 8 + "px",
        bottom: up ? innerHeight - rect.top + 8 + "px" : "auto",
        maxHeight: Math.max(100, up ? above : below) + "px",
      });
    };
    const scroll = (event: Event) => {
      if (!panel.contains(event.target as Node)) position();
    };
    position();
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", position);
    return () => {
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", position);
      if (panel.matches(":popover-open")) panel.hidePopover();
      panel.style.removeProperty("max-height");
      panel.style.removeProperty("left");
      panel.style.removeProperty("top");
      panel.style.removeProperty("bottom");
    };
  }, [desktop, trigger, setOpen]);
  return <View ref={ref} style={[style, {
    position: "fixed", margin: 0, top: "auto", bottom: "auto", right: "auto", left: "auto",
  } as unknown as ViewStyle, desktop ? { width: timeOnly ? 256 : 296 } : {
    left: 20, right: 20, bottom: 104 + bottom,
  }]}>{children}</View>;
}

function Popover({
  children,
  label,
  open,
  setOpen,
  anchor,
  trigger,
  timeOnly = false,
  native = false,
  dateOnly = false,
}: React.PropsWithChildren<{
  label: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  anchor: { x: number; y: number };
  trigger: React.RefObject<ViewInstance | null>;
  timeOnly?: boolean;
  native?: boolean;
  dateOnly?: boolean;
}>) {
  const { copy } = usePreferences('copy');
  const { width, height } = useWindowDimensions(),
    insets = useSafeAreaInsets(),
    desktop = width >= 768;
  const measuredHeight = timeOnly ? 150 : 410;
  if (!open) return null;
  const onClose = () => setOpen(false);
  const panelStyle: ViewStyle = {
    borderRadius: native ? 24 : 16,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: colors.profilePanel,
    overflow: "hidden",
    boxShadow: "0 20px 46px rgba(0,0,0,0.5)",
    // On wide web the available space depends on the field. A viewport-only
    // maxHeight would overwrite its measured limit on each resize.
    maxHeight: webPopover && desktop ? undefined : Math.max(100, height - insets.top - (desktop ? 32 : 128)),
  };
  const nativeHeight = timeOnly ? 308 : dateOnly ? 328 : 380;
  const content = native ? <View testID={timeOnly ? 'editor-time-popover' : 'editor-date-popover'} accessibilityLabel={label}
    style={{height:nativeHeight,borderRadius:24,overflow:'hidden'}}>{children}</View> : (
    <ScrollView
      testID={timeOnly ? "editor-time-popover" : "editor-date-popover"}
      accessibilityLabel={label}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: native ? 4 : timeOnly ? 16 : 12 }}
    >
      {children}
    </ScrollView>
  );
  if (webPopover)
    return <WebPickerPanel trigger={trigger} style={panelStyle} desktop={desktop}
      timeOnly={timeOnly} bottom={insets.bottom} setOpen={setOpen}>{content}</WebPickerPanel>;
  if (native) return <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
    <View style={{flex:1}}>
      <Pressable accessibilityRole="button" accessibilityLabel={copy('common.close')} onPress={onClose} style={{position:'absolute',top:0,left:0,right:0,bottom:0}}/>
      <GlassSurface testID="editor-native-picker-surface" interactive={false} style={[panelStyle,{
        position:'absolute',width:Math.min(440,width-40),height:nativeHeight,
        left:desktop?Math.max(20,Math.min(anchor.x,width-Math.min(440,width-40)-20)):20,bottom:104+insets.bottom,
        ...(supportsLiquidGlass ? {borderWidth:0} : {}),
      }]}>{content}</GlassSurface>
    </View>
  </Modal>;
  return (
    <Modal
      transparent
      visible
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable
        accessibilityLabel={label}
        onPress={onClose}
        style={{ flex: 1 }}
      >
        <View
          onStartShouldSetResponder={() => true}
          style={[
            panelStyle,
            { position: "absolute" },
            desktop
              ? {
                  width: timeOnly ? 256 : 296,
                  left: Math.max(
                    20,
                    Math.min(anchor.x, width - (timeOnly ? 276 : 316)),
                  ),
                  top: Math.max(
                    insets.top + 8,
                    Math.min(anchor.y, height - measuredHeight - 16),
                  ),
                }
              : { left: 20, right: 20, bottom: 104 + insets.bottom },
          ]}
        >
          {content}
        </View>
      </Pressable>
    </Modal>
  );
}

function TimeStepper({
  value,
  max,
  onChange,
  step = 1,
}: {
  value: number;
  max: number;
  onChange: (value: number) => void;
  step?: number;
}) {
  const { copy } = usePreferences(),
    [draft, setDraft] = useState(String(value).padStart(2, "0"));
  useEffect(() => setDraft(String(value).padStart(2, "0")), [value]);
  const commit = () => {
    if (!draft) {
      setDraft(String(value).padStart(2, "0"));
      return;
    }
    const next = Math.min(max, Math.max(0, +draft));
    onChange(next);
    setDraft(String(next).padStart(2, "0"));
  };
  return (
    <View
      style={{
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        height: 36,
        padding: 4,
        borderRadius: 99,
        borderWidth: 1,
        borderColor: "#ffffff14",
        backgroundColor: "#ffffff08",
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copy("datePicker.decrease")}
        onPress={() => onChange((value - step + max + 1) % (max + 1))}
        style={{
          width: 28,
          height: 28,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Minus size={12} color={dColors.muted} />
      </Pressable>
      <TextInput variant="bare"
        accessibilityLabel={copy("datePicker.enterValue")}
        keyboardType="number-pad"
        selectTextOnFocus
        value={draft}
        onChangeText={(v) => setDraft(v.replace(/\D/g, "").slice(0, 2))}
        onBlur={commit}
        onSubmitEditing={commit}
        style={{
          width: 32,
          color: dColors.text,
          textAlign: "center",
          fontSize: 14,
          fontWeight: "600",
          padding: 0,
          ...Platform.select({ web: { outlineWidth: 0 }, default: {} }),
        }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copy("datePicker.increase")}
        onPress={() => onChange((value + step) % (max + 1))}
        style={{
          width: 28,
          height: 28,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Plus size={12} color={dColors.muted} />
      </Pressable>
    </View>
  );
}

/** Preserve local values and Spottr fields; native system pickers on phones. */
export function DateTimeField({
  label,
  value,
  onChange,
  disabled = false,
  error,
  placeholder,
  variant = "event",
  dateOnly = false,
  triggerContent, triggerStyle, triggerHeight, hideLabel = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
  placeholder?: string;
  variant?: "event" | "scanner";
  dateOnly?: boolean;
  triggerContent?: React.ReactNode;
  triggerStyle?: import('react-native').StyleProp<ViewStyle>;
  triggerHeight?: number;
  hideLabel?: boolean;
}) {
  const { copy, language } = usePreferences(),
    pop = usePopover();
  const native = useNativeDateTimePicker(disabled);
  const nativeInline = native.available && Platform.OS === 'ios';
  const pickerWidth = Math.min(440, useWindowDimensions().width - 40);
  const parsed = new Date(dateOnly && value ? value+'T12:00:00' : value),
    selected = Number.isFinite(parsed.getTime()) ? parsed : new Date();
  const [month, setMonth] = useState(
    () => new Date(selected.getFullYear(), selected.getMonth(), 1),
  );
  const locale = language === "ro" ? "ro-RO" : "en-GB";
  const start = new Date(month.getFullYear(), month.getMonth(), 1),
    offset = (start.getDay() + 6) % 7;
  const cells =
    Math.ceil(
      (offset +
        new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) /
        7,
    ) * 7;
  const emit = (date: Date) =>
    onChange(formatToDatetimeLocal(date.toISOString()).slice(0,dateOnly?10:16));
  const time = (hours: number, minutes: number) => {
    const date = new Date(selected);
    date.setHours(hours, minutes, 0, 0);
    emit(date);
  };
  const close = () => pop.setOpen(false);
  const gateField = Platform.OS === "web" && variant === "scanner";
  return (
    <View ref={pop.root} style={{ gap: 6, zIndex: pop.open ? 50 : 0 }}>
      {!hideLabel&&<View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "space-between",
          gap: 4,
        }}
      >
        <Text
          style={[
            e.text,
            variant === "scanner"
              ? { fontSize: 12, fontWeight: "600" }
              : { fontWeight: "500" },
          ]}
        >
          {label}
        </Text>
        {error && <Text style={e.error}>{error}</Text>}
      </View>}
      <EventDatePopover label={label} locale={locale} value={selected} dateOnly={dateOnly}
        isPresented={pop.open && !disabled} onIsPresentedChange={pop.setOpen} onValueChange={emit}
        triggerHeight={triggerHeight ?? (variant === 'scanner' ? 44 : 42)}
        labels={{day:copy('datePicker.day'),month:copy('datePicker.month'),year:copy('datePicker.year'),
          hours:copy('datePicker.hoursLabel'),minutes:copy('datePicker.minutesLabel'),now:copy('datePicker.now'),done:copy('datePicker.done')}}>
      <Pressable
        ref={pop.trigger}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: pop.open, disabled }}
        aria-expanded={pop.open}
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          if (native.openAndroid(selected, dateOnly ? 'date' : 'datetime', emit, pop.toggle)) return;
          setMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
          pop.toggle();
        }}
        style={[{
          minHeight: variant === "scanner" ? 44 : 42,
          borderRadius: variant === "scanner" ? 8 : 99,
          borderWidth: 1,
          borderColor: variant === "scanner" ? "#ffffff26" : "#ffffff0f",
          backgroundColor: variant === "scanner" ? "#ffffff0d" : "#ffffff05",
          paddingHorizontal: gateField ? 10 : variant === "scanner" ? 12 : 16,
          paddingVertical: 10,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          opacity: disabled ? 0.5 : 1,
        },triggerStyle]}
      >
        {triggerContent??<><CalendarDays size={16} color={colors.accent} />
        <Text
          numberOfLines={gateField ? 2 : 1}
          style={[
            e.text,
            gateField && { fontSize: 14, lineHeight: 20 },
            { flex: 1, color: value ? dColors.text : colors.muted },
          ]}
        >
          {value
            ? new Intl.DateTimeFormat(locale, {
                dateStyle: "medium",
                timeStyle: dateOnly ? undefined : "short",
              }).format(selected)
            : (placeholder ?? copy("datePicker.placeholder"))}
        </Text>
        {!dateOnly && <Clock size={16} color={dColors.muted} />}</>}
      </Pressable>
      </EventDatePopover>
      <Popover
        native={nativeInline}
        dateOnly={dateOnly}
        label={label}
        open={pop.open && !supportsEventDatePopover}
        setOpen={pop.setOpen}
        anchor={pop.anchor}
        trigger={pop.trigger}
      >
        {nativeInline ? <>
          <Text numberOfLines={1} style={{color:colors.text,fontSize:14,lineHeight:20,fontWeight:'600',paddingHorizontal:16,paddingTop:16}}>{label}</Text>
          <NativeDateTimePicker testID="editor-native-date-picker" accessibilityLabel={label}
            value={selected} mode="date" display="spinner" locale={locale} themeVariant="dark"
            textColor={colors.text} accentColor={colors.accent} onValueChange={(_event, date) => emit(withPickerDate(selected,date))} style={{height:216,width:pickerWidth}}/>
          {!dateOnly && <View style={{height:52,paddingHorizontal:16,flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
            <Text style={{color:colors.muted,fontSize:14,fontWeight:'500'}}>{copy('datePicker.time')}</Text>
            <NativeDateTimePicker testID="editor-native-date-time" accessibilityLabel={copy('datePicker.time')} value={selected}
              mode="time" display="compact" themeVariant="dark" accentColor={colors.accent}
              onValueChange={(_event,date)=>emit(withPickerTime(selected,date))} style={{width:120,height:44}}/>
          </View>}
        </> : <>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 8,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy("datePicker.previousMonth")}
            onPress={() =>
              setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
            }
            style={{
              width: 32,
              height: 32,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <ChevronLeft size={16} color={dColors.muted} />
          </Pressable>
          <Text
            style={[e.text, { fontWeight: "600", textTransform: "capitalize" }]}
          >
            {new Intl.DateTimeFormat(locale, {
              month: "long",
              year: "numeric",
            }).format(month)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy("datePicker.nextMonth")}
            onPress={() =>
              setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
            }
            style={{
              width: 32,
              height: 32,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <ChevronRight size={16} color={dColors.muted} />
          </Pressable>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {Array.from({ length: 7 }, (_, i) => (
            <Text
              key={"w" + i}
              style={{
                width: "14.2857%",
                paddingBottom: 2,
                textAlign: "center",
                textTransform: "uppercase",
                color: dColors.muted,
                fontWeight: "600",
                fontSize: 9,
              }}
            >
              {new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
                new Date(2024, 0, i + 1),
              )}
            </Text>
          ))}
          {Array.from({ length: cells }, (_, i) => {
            const day = new Date(
                month.getFullYear(),
                month.getMonth(),
                i - offset + 1,
              ),
              active = day.toDateString() === selected.toDateString(),
              today = day.toDateString() === new Date().toDateString();
            return (
              <View key={i} style={{ width: "14.2857%", padding: 2 }}>
                <AccentPressable fallback={Pressable}
                  accessibilityRole="button"
                  accessibilityLabel={String(day.getDate())}
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    day.setHours(
                      selected.getHours(),
                      selected.getMinutes(),
                      0,
                      0,
                    );
                    emit(day);
                  }}
                  style={{
                    height: 32,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 12,
                    backgroundColor: active ? colors.accent : "transparent",
                    borderWidth: today && !active ? 1 : 0,
                    borderColor: "#ff004480",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      color: active
                        ? "white"
                        : day.getMonth() === month.getMonth()
                          ? dColors.text
                          : "#9ca89e59",
                      fontWeight: active ? "600" : "400",
                    }}
                  >
                    {day.getDate()}
                  </Text>
                </AccentPressable>
              </View>
            );
          })}
        </View>
        {!dateOnly && <View
          style={{
            marginTop: 12,
            borderTopWidth: 1,
            borderTopColor: "#ffffff1a",
            paddingTop: 12,
          }}
        >
          <Text
            style={{
              fontSize: 10,
              fontWeight: "600",
              color: dColors.muted,
              textTransform: "uppercase",
              letterSpacing: 0.5,
              marginBottom: 6,
            }}
          >
            {copy("datePicker.time")}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <TimeStepper
              value={selected.getHours()}
              max={23}
              onChange={(hour) => time(hour, selected.getMinutes())}
            />
            <Text style={e.text}>:</Text>
            <TimeStepper
              value={selected.getMinutes()}
              max={59}
              onChange={(minute) => time(selected.getHours(), minute)}
            />
          </View>
        </View>}
        </>}
        <GlassButtonGroup spacing={8}
          style={{
            marginTop: 12,
            flexDirection: "row",
            justifyContent: "flex-end",
            gap: 8,
            ...(nativeInline ? {marginTop:0,padding:16,gap:8} : {}),
          }}
        >
          <AccentPressable fallback={Pressable} glassColor={nativeInline ? 'rgba(0,0,0,0.12)' : undefined}
            accessibilityRole="button"
            onPress={() => emit(new Date())}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 99,
              ...(nativeInline ? {flex:1,height:44,paddingVertical:0,alignItems:'center',justifyContent:'center',backgroundColor:'#ffffff0a',borderWidth:1,borderColor:'#ffffff14'} as const : {}),
            }}
          >
            <Text
              style={{ color: nativeInline ? colors.text : colors.accent, fontSize: nativeInline ? 14 : 12, fontWeight: "500" }}
            >
              {copy("datePicker.now")}
            </Text>
          </AccentPressable>
          <AccentPressable fallback={Pressable}
            testID="editor-date-done"
            accessibilityRole="button"
            onPress={close}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 99,
              backgroundColor: colors.accent,
              ...(nativeInline ? {flex:1,height:44,paddingVertical:0,alignItems:'center',justifyContent:'center'} as const : {}),
            }}
          >
            <Text style={{ color: "white", fontSize: nativeInline ? 14 : 12, fontWeight: "600" }}>
              {copy("datePicker.done")}
            </Text>
          </AccentPressable>
        </GlassButtonGroup>
      </Popover>
    </View>
  );
}

export function EditorTimeField({
  value,
  onChange,
  compact,
  triggerContent,
  triggerStyle,
  accessibilityLabel,
  disabled,
}: {
  value: string;
  onChange: (time: string) => void;
  compact?: boolean;
  triggerContent?: React.ReactNode;
  triggerStyle?: import("react-native").StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  disabled?: boolean;
}) {
  const { copy } = usePreferences(),
    pop = usePopover();
  const native = useNativeDateTimePicker(disabled);
  const nativeInline = native.available && Platform.OS === 'ios';
  const pickerWidth = Math.min(440, useWindowDimensions().width - 40);
  const [hour = 20, minute = 0] = /^\d{2}:\d{2}$/.test(value)
    ? value.split(":").map(Number)
    : [20, 0];
  const emit = (h: number, m: number) =>
    onChange(String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0"));
  return (
    <View ref={pop.root} style={{ zIndex: pop.open ? 50 : 0 }}>
      <Pressable
        ref={pop.trigger}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? copy("lineup.time")}
        aria-expanded={pop.open}
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          const date = new Date(); date.setHours(hour, minute, 0, 0);
          if (!native.openAndroid(date, 'time', next => emit(next.getHours(), next.getMinutes()), pop.toggle)) pop.toggle();
        }}
        style={[
          e.control,
          { flexDirection: "row", alignItems: "center", gap: 8 },
          compact && {
            minHeight: 32,
            height: 32,
            borderRadius: 6,
            paddingVertical: 4,
            paddingHorizontal: 8,
            width: 112,
          },
          triggerStyle,
        ]}
      >
        {triggerContent ?? <><Clock size={compact ? 14 : 16} color={colors.accent} />
        <Text
          style={{
            flex: 1,
            color: value ? dColors.text : dColors.muted,
            fontSize: compact ? 12 : 14,
          }}
        >
          {value || "--:--"}
        </Text></>}
      </Pressable>
      <Popover
        timeOnly
        native={nativeInline}
        label={copy("datePicker.time")}
        open={pop.open}
        setOpen={pop.setOpen}
        anchor={pop.anchor}
        trigger={pop.trigger}
      >
        <Text
          style={{
            color: dColors.muted,
            fontSize: 10,
            fontWeight: "600",
            textTransform: "uppercase",
            marginBottom: 12,
            ...(nativeInline ? {paddingHorizontal:16,paddingTop:16,marginBottom:0,lineHeight:16} : {}),
          }}
        >
          {copy("datePicker.time")}
        </Text>
        {nativeInline ? <NativeDateTimePicker testID="editor-native-time-picker" accessibilityLabel={copy('datePicker.time')}
          value={new Date(2000,0,1,hour,minute)} mode="time" display="spinner" themeVariant="dark" locale="en-GB"
          textColor={colors.text} accentColor={colors.accent} onValueChange={(_event, date) => emit(date.getHours(), date.getMinutes())} style={{height:216,width:pickerWidth}}/> : <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <TimeStepper
            value={hour}
            max={23}
            onChange={(h) => emit(h, minute)}
          />
          <Text style={e.text}>:</Text>
          <TimeStepper
            value={minute}
            max={59}
            step={5}
            onChange={(m) => emit(hour, m)}
          />
        </View>}
        <AccentPressable fallback={Pressable}
          accessibilityRole="button"
          onPress={() => pop.setOpen(false)}
          style={{
            marginTop: 16,
            height: 36,
            borderRadius: 99,
            backgroundColor: colors.accent,
            alignItems: "center",
            justifyContent: "center",
            ...(nativeInline ? {height:44,margin:16,marginTop:0} : {}),
          }}
        >
          <Text style={{ color: "white", fontWeight: "600", fontSize: 12 }}>
            {copy("datePicker.done")}
          </Text>
        </AccentPressable>
      </Popover>
    </View>
  );
}

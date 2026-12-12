import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { calendarCells, productToday, selectCalendarDay, validCalendarDay } from "@packages/app-core/events/discoveryFilters";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { flowColors as c } from "./flowTheme";

/** Unlike the public discovery calendar, financial history must allow past dates. */
export function StudioFilterDates({ from = "", to = "", onChange }: {
  from?: string; to?: string; onChange(from: string, to: string): void;
}) {
  const { copy, language } = usePreferences("copy");
  const locale = language === "ro" ? "ro-RO" : "en-GB";
  const [month, setMonth] = useState((from || productToday()).slice(0, 7) + "-01");
  const format = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Date(day + "T12:00:00Z").toLocaleDateString(locale, { ...options, timeZone: "UTC" });
  const move = (offset: number) => {
    const date = new Date(month + "T12:00:00Z");
    date.setUTCMonth(date.getUTCMonth() + offset);
    const day = date.toISOString().slice(0, 10);
    if (validCalendarDay(day)) setMonth(day);
  };
  const days = calendarCells(month);
  return <View style={{ gap: 6 }}>
    <Text style={{ color: c.muted }}>{copy(from && !to ? "filters.chooseRangeEnd" : "filters.rangeHint")}</Text>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <Pressable onPress={() => move(-1)} accessibilityRole="button" accessibilityLabel={copy("filters.previousMonth")} style={{ padding: 12 }}>
        <ChevronLeft size={20} color={c.ink} />
      </Pressable>
      <Text accessibilityLiveRegion="polite" style={{ color: c.ink }}>{format(month, { month: "long", year: "numeric" })}</Text>
      <Pressable onPress={() => move(1)} accessibilityRole="button" accessibilityLabel={copy("filters.nextMonth")} style={{ padding: 12 }}>
        <ChevronRight size={20} color={c.ink} />
      </Pressable>
    </View>
    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
      {days.slice(0, 7).map(day => <Text key={"weekday" + day} style={{ width: "14.28%", color: c.muted, textAlign: "center" }}>
        {format(day, { weekday: "narrow" })}
      </Text>)}
      {days.map(day => {
        const selected = day === from || day === to || (!!from && day > from && day < to);
        return <Pressable key={day} testID={"studio-date-" + day} accessibilityRole="button" disabled={!validCalendarDay(day)}
          accessibilityState={{ selected }} accessibilityLabel={format(day, { dateStyle: "long" })}
          style={{ width: "14.28%", minHeight: 44, alignItems: "center", justifyContent: "center",
            borderRadius: 16, backgroundColor: selected ? "#63132B" : "transparent" }}
          onPress={() => {
            const next = selectCalendarDay(from, to, day, true);
            onChange(next.dateFrom, next.dateTo);
          }}>
          <Text style={{ color: selected || day.slice(0, 7) === month.slice(0, 7) ? c.ink : c.muted }}>{Number(day.slice(-2))}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

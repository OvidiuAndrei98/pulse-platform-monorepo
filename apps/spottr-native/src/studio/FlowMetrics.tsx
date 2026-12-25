import React, { useState } from "react";
import {
  Platform,
  useWindowDimensions,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { studioSegments, type StudioOperations } from "@packages/app-core/studio/operations";
import { scanReportChart, scanReportPeriod, scanReportTicks, type ScanReportQuery } from "@packages/app-core/studio/scanReport";
import { Text } from "../ui/Text";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { useStudioDesktop } from "./useStudioDesktop";
import { useFlowText } from "./FlowControls";

// The box, not the gradient, clips the same continuous corners on both renderers.
const smooth = {
  borderCurve: "continuous",
  overflow: "hidden",
  ...(Platform.OS === "web" ? { cornerShape: "superellipse(1.5)" } : {}),
} as ViewStyle;
function useSegments(count: number, preferredGap: number) {
  const { scale } = useWindowDimensions();
  const [width, measure] = useState(0);
  const layout = studioSegments(width, count, preferredGap, scale);
  const onLayout = (event: LayoutChangeEvent) => measure(event.nativeEvent.layout.width);
  return { onLayout, gap: layout?.gap ?? preferredGap, bar: layout ? { width: layout.size } : { flex: 1 } };
}
export function PlaceMeter({
  count,
  filled,
  held = filled,
  large = false,
  overview = false,
}: {
  count: number;
  filled: number;
  held?: number;
  large?: boolean;
  overview?: boolean;
}) {
  const { gap, onLayout, bar } = useSegments(count, overview ? 3 : large ? 4 : 2);
  return (
    <View
      testID="flow-places"
      onLayout={onLayout}
      style={{ flexDirection: "row", justifyContent: "center", gap }}
    >
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={[
            smooth,
            bar,
            {
              minWidth: 0,
              height: overview ? 26 : large ? 31 : 23,
              borderRadius: large ? 3.5 : 1.8,
              backgroundColor: i < filled ? "#F3F3F8" : i < held ? "#ffbf64" : "#383841",
            },
          ]}
        />
      ))}
    </View>
  );
}
export function formatAmount(n: number | null | undefined, lang: string) {
  return n == null ? "—" : n.toLocaleString(lang === "ro" ? "ro-RO" : "en-GB", { maximumFractionDigits: 2 });
}
export function FlowChart({
  data,
  report,
  large = false,
  expanded = false,
  overview = false,
}: {
  data: StudioOperations;
  report?: ScanReportQuery;
  large?: boolean;
  expanded?: boolean;
  overview?: boolean;
}) {
  const { t } = useFlowText();
  const [chosen, setChosen] = useState<number>();
  const { total, peak, last, bars } = scanReportChart(data, report);
  const step = bars[1]!.at - bars[0]!.at;
  const axis = expanded ? 15 + String(peak).length * 7 : 0;
  const { wide, desktop, width } = useFlowLayout();
  const studio = useStudioDesktop();
  const barHeight = overview && studio ? (large ? 116 : 52) : overview ? (wide ? 73 : 27) : expanded ? (desktop ? 175 : wide ? 137 : 64) : large ? 48 : 38;
  const { gap, onLayout, bar } = useSegments(bars.length, overview ? (desktop ? 15 : wide ? 9 : 5) : expanded ? (wide ? 9 : 6) : width < 360 ? 4 : 6);
  const clock = (ts: number) =>
    new Date(ts).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Bucharest",
    });
  const picked = bars.find((b) => b.at === chosen);
  const marker = bars.findIndex((b) => b.count === peak);
  const quiet = overview && large && peak === 0;
  return (
    <View pointerEvents="box-none" style={{ gap: large ? 6 : 2 }}>
      {large && !expanded && !overview && (
        <View pointerEvents="none">
          <Text style={s.note}>{t("rate")}</Text>
        </View>
      )}
      {!overview && <View pointerEvents="none" style={[s.row, { gap: 7, flexWrap: "wrap" }]}>
        <Text style={[s.main, { fontSize: expanded ? 38 : large ? 42 : 28 }]}>{total}</Text>
        <Text style={[s.note, expanded && { flexShrink: 1 }]}>
          {picked ? clock(picked.at) + " · " + picked.count :
            report ? scanReportPeriod(t, report, total) : t(large ? "period" : "span")}
        </Text>
      </View>}
      <View
        testID="flow-minutes"
        onLayout={onLayout}
        pointerEvents="box-none"
        style={{
          flexDirection: "row",
          justifyContent: "center",
          gap,
          height: barHeight + (expanded ? 18 : large ? 24 : 16),
          marginLeft: axis,
          alignItems: "flex-end",
        }}
      >
        {quiet && [33, 66].map(level => (
          <View key={level} pointerEvents="none" aria-hidden style={[s.tick, { bottom: `${level}%`, opacity: .5 }]}/>
        ))}
        {expanded && scanReportTicks(peak).map(tick => (
          <View key={tick} pointerEvents="none" aria-hidden
            style={[s.tick, { bottom: barHeight * tick / Math.max(peak, 1) }]}>
            <Text style={[s.axisLabel, { right: "100%", width: axis }]}>{tick}</Text>
          </View>
        ))}
        {bars.map(({ count, at }, i) => {
          const isLast = i === bars.length - 1,
            selected = chosen === at;
          const fill = count === 0 ? 2 : Math.max(4, (barHeight * count) / Math.max(1, peak));

          return (
            <Pressable
              key={at}
              accessibilityRole="button"
              accessibilityLabel={clock(at) + ", " + count}
              onFocus={() => setChosen(at)}
              onBlur={() => setChosen(undefined)}
              onHoverIn={() => setChosen(at)}
              onHoverOut={() => setChosen(undefined)}
              onPress={(e) => {
                e.stopPropagation();
                setChosen(at);
              }}
              hitSlop={{ left: gap / 2, right: gap / 2 }}
              style={{
                height: "100%",
                minWidth: 0,
                overflow: "visible",
                ...bar,
                justifyContent: "flex-end",
                alignItems: "center",
              }}
            >
              {!quiet && ((i === marker && peak > 0) || isLast) && (
                <Text
                  numberOfLines={1}
                  testID="flow-scan-count"
                  style={{
                    position: "absolute",
                    bottom:
                      fill + (!large && i === marker && marker === 13 && peak - last < peak * 0.3 ? 10 : 0),
                    left: "50%",
                    marginLeft: -18,
                    width: 36,
                    maxWidth: 36,
                    textAlign: "center",
                    fontSize: large || overview ? 12 : 10,
                    fontWeight: "700",
                    color: (overview || expanded) && !isLast ? c.ink : c.pink,
                    marginBottom: 2,
                  }}
                >
                  {isLast ? last : peak}
                </Text>
              )}
              <View
                testID="flow-minute-bar"
                style={[
                  smooth,
                  {
                    height: fill,
                    width: "100%",
                    borderRadius: expanded ? 6 : large || overview ? 4 : 1.7,
                    opacity: count || (quiet && isLast) ? 1 : 0.35,
                  },
                ]}
              >
                <LinearGradient
                  style={StyleSheet.absoluteFill}
                  colors={report && expanded && !wide
                    ? selected || i === marker ? ["#ff6084", c.pink] : ["#cc2454", "#bc1b47"]
                    : selected || isLast ? ["#FF6084", c.pink] : ["#FAFAFC", "#89909F"]}
                />
              </View>
            </Pressable>
          );
        })}
      </View>
      <View pointerEvents="none" style={[s.row, { marginTop: 5, marginLeft: axis, justifyContent: "space-between" }]}>
        {overview && picked && <Text style={[s.note,{ position: "absolute", textAlign: "center", width: "100%" }]}>{clock(picked.at)} · {picked.count}</Text>}
        {((large && !overview) || (studio && overview && !picked) ? [0, 5, 10, 15] : [0, 15]).map((n) => (
          <Text key={n} style={[s.note, { fontSize: large ? 12 : 11 }]}>
            {clock(bars[0]!.at + n * step)}
          </Text>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  tick: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: c.line },
  axisLabel: { position: "absolute", top: -7, color: c.muted, fontSize: 12, lineHeight: 15, textAlign: "center", paddingRight: 7 },
  main: { fontSize: 28, fontWeight: "600", letterSpacing: -0.9, color: c.ink },
  note: { fontSize: 13, color: c.muted },
});

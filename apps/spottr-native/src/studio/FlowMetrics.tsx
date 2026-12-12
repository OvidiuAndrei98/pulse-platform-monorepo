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
import { Share2, ChevronRight, UsersRound, Ticket } from "lucide-react-native";
import Svg, { Circle } from "react-native-svg";
import { studioSegments, studioScanChart, type StudioOperations } from "@packages/app-core/studio/operations";
import { Text } from "../ui/Text";
import { flowColors as c, useFlowLayout } from "./flowTheme";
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
}: {
  count: number;
  filled: number;
  held?: number;
  large?: boolean;
}) {
  const { gap, onLayout, bar } = useSegments(count, large ? 4 : 2);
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
              height: large ? 31 : 23,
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
  large = false,
  expanded = false,
}: {
  data: StudioOperations;
  large?: boolean;
  expanded?: boolean;
}) {
  const { t } = useFlowText();
  const [chosen, setChosen] = useState<number>();
  const { total, peak, last, bars } = studioScanChart(data);
  const { wide, desktop, width } = useFlowLayout();
  const barHeight = expanded ? (desktop ? 175 : wide ? 137 : 72) : large ? 48 : 38;
  // At 390 pt the graph is 143 pt wide: 15 bars of ~4 pt, with 14 equal 6 pt gaps.
  const { gap, onLayout, bar } = useSegments(bars.length, expanded ? (wide ? 9 : 6) : width < 360 ? 4 : 6);
  const clock = (ts: number) =>
    new Date(ts).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Bucharest",
    });
  const picked = bars.find((b) => b.at === chosen);
  const marker = bars.findIndex((b) => b.count === peak);
  return (
    <View pointerEvents="box-none" style={{ gap: large ? 6 : 2 }}>
      {large && !expanded && (
        <View pointerEvents="none">
          <Text style={s.note}>{t("rate")}</Text>
        </View>
      )}
      <View pointerEvents="none" style={[s.row, { gap: 7, flexWrap: "wrap" }]}>
        <Text style={[s.main, { fontSize: large ? 42 : 28 }]}>{total}</Text>
        <Text style={s.note}>
          {picked ? clock(picked.at) + " · " + picked.count : t(large ? "period" : "span")}
        </Text>
      </View>
      <View
        testID="flow-minutes"
        onLayout={onLayout}
        pointerEvents="box-none"
        style={{
          flexDirection: "row",
          justifyContent: "center",
          gap,
          height: barHeight + (large ? 24 : 16),
          alignItems: "flex-end",
        }}
      >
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
              {((i === marker && peak > 0) || isLast) && (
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
                    fontSize: large ? 12 : 10,
                    fontWeight: "700",
                    color: c.pink,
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
                    borderRadius: expanded ? 6 : large ? 4 : 1.7,
                    opacity: count ? 1 : 0.35,
                  },
                ]}
              >
                <LinearGradient
                  style={StyleSheet.absoluteFill}
                  colors={selected || isLast ? ["#FF6084", c.pink] : ["#FAFAFC", "#89909F"]}
                />
              </View>
            </Pressable>
          );
        })}
      </View>
      <View pointerEvents="none" style={[s.row, { marginTop: 5, justifyContent: "space-between" }]}>
        {(large ? [0, 5, 10, 15] : [0, 15]).map((n) => (
          <Text key={n} style={[s.note, { fontSize: large ? 12 : 11 }]}>
            {clock(Date.parse(data.asOf) - (15 - n) * 60000)}
          </Text>
        ))}
      </View>
    </View>
  );
}

export function FlowMetrics({
  data,
  open,
  external = false,
}: {
  external?: boolean;
  data?: StudioOperations;
  open: (page: "scans" | "wardrobe" | "social") => void;
}) {
  const { wide, pad, width, desktop, height } = useFlowLayout(),
    { t, language } = useFlowText();
  const w = data?.cloakroom,
    social = data?.social;
  const used = w ? w.occupied + w.reserved : 0;
  const free = w ? Math.max(0, w.capacity - used) : undefined;
  const steps = Math.max(1, Math.min(w?.capacity || 22, 22));
  const rows = wide ? "row" : "column",
    gap = wide ? (desktop ? 30 : 20) : 12;
  const minHeight = wide ? Math.max(300, Math.min(356, height * (desktop ? 0.34 : 0.39))) : 177;
  const phone = width < 350;
  const metric = (page: "scans" | "wardrobe", children: React.ReactNode) => (
    <View
      style={[
        s.card,
        {
          flex: 1,
          minHeight,
          padding: wide ? 23 : phone ? 9 : 12,
          gap: wide ? 20 : 8,
          backgroundColor: wide ? "#121215" : c.panel,
        },
      ]}
    >
      <Pressable
        testID={"flow-" + page}
        accessibilityRole="button"
        accessibilityLabel={t(page)}
        onPress={() => open(page)}
        style={({ pressed }) => [StyleSheet.absoluteFill, pressed && { backgroundColor: "#ffffff10" }]}
      />
      <View
        pointerEvents="none"
        style={[s.row, { gap: 4, flexWrap: "wrap", justifyContent: "space-between" }]}
      >
        <Text style={[s.title, { fontSize: wide ? 20 : phone ? 14 : 15 }]}>{t(page)}</Text>
        {wide && data && (
          <View style={[s.row, { gap: 4 }]}>
            <UsersRound color={c.muted} size={15} />
            <Text style={s.note}>
              {page === "scans" ? data.scans.staff : data.cloakroom.staff} {t("staff")}
            </Text>
          </View>
        )}
      </View>
      <View
        pointerEvents={page === "scans" ? "box-none" : "none"}
        style={{ flex: 1, justifyContent: "space-between" }}
      >
        {children}
      </View>
    </View>
  );
  return (
    <View style={{ gap, flexDirection: rows, marginHorizontal: wide ? 0 : pad }}>
      <View
        style={{
          flexDirection: "row",
          gap,
          ...(wide
            ? { width: external ? (width - pad * 2 - gap) / 2 : ((width - pad * 2 - gap * 2) / 3) * 2 + gap }
            : {}),
        }}
      >
        {!external &&
          metric(
            "scans",
            data ? (
              <>
                <FlowChart data={data} large={wide} />
                {wide && data.scans.latest && (
                  <View
                    pointerEvents="none"
                    style={[s.row, { gap: 10, paddingTop: 12, borderTopWidth: 1, borderColor: c.line }]}
                  >
                    <Ticket size={18} color={c.muted} />
                    <Text style={[s.note, { flex: 1 }]} numberOfLines={1}>
                      {data.scans.latest.ticketType}
                    </Text>
                    <Text style={s.note}>
                      {new Date(data.scans.latest.at).toLocaleTimeString("en-GB", {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "Europe/Bucharest",
                      })}
                    </Text>
                  </View>
                )}
              </>
            ) : (
              <Text style={s.main}>—</Text>
            ),
          )}
        {metric(
          "wardrobe",
          <>
            {wide && w && (
              <Text style={s.note}>
                {w.zones} {t(w.zones === 1 ? "zone" : "zones")}
              </Text>
            )}
            <View style={[s.row, { gap: 5, flexWrap: "wrap" }]}>
              <Text style={[s.main, { fontSize: wide ? 42 : 28 }]}>{w?.occupied ?? "—"}</Text>
              <Text style={[s.note, { fontSize: wide ? 16 : 12 }]}>
                {w ? "/ " + w.capacity + " " + t("used") : ""}
              </Text>
            </View>
            <PlaceMeter
              large={wide}
              count={steps}
              held={w && w.capacity > 0 ? Math.round((steps * used) / w.capacity) : 0}
              filled={w && w.capacity > 0 ? Math.round((steps * w.occupied) / w.capacity) : 0}
            />
            {w && (
              <View
                style={[
                  s.row,
                  { flexWrap: "wrap", justifyContent: "space-between", gap: 4, paddingBottom: wide ? 8 : 12 },
                ]}
              >
                <Text style={[s.note, { color: c.green, fontSize: wide ? 15 : 12 }]}>
                  {free} {t(wide ? "available" : "free")}
                </Text>
                <Text style={[s.note, { fontSize: wide ? 15 : 12 }]}>
                  {w.storedItems} {t("items")}
                </Text>
              </View>
            )}
          </>,
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        testID="flow-social"
        onPress={() => open("social")}
        style={({ pressed }) => [
          s.card,
          {
            minHeight: wide ? minHeight : 84,
            paddingHorizontal: wide ? 24 : 16,
            paddingVertical: wide ? 24 : 12,
            gap: 8,
            backgroundColor: pressed ? "#492032" : "#21191E",
          },
          wide && { flex: 1 },
        ]}
      >
        <LinearGradient
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          start={{ x: 0, y: 0.75 }}
          end={{ x: 1, y: 0.3 }}
          colors={["#221C21", "#311D28", "#542235"]}
        />
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%">
            {Array.from({ length: 13 }, (_, i) => (
              <Circle
                key={i}
                cx="93%"
                cy="-18%"
                r={(wide ? 106 : 53) + i * (wide ? 15 : 11)}
                stroke={"rgba(255,117,166," + (0.23 - i * 0.013) + ")"}
                fill="none"
              />
            ))}
          </Svg>
        </View>
        <View style={[s.row, { gap: 10 }]}>
          <Share2 size={wide ? 20 : 17} color="#FF567F" />
          <Text style={[s.title, { flex: 1, fontSize: wide ? 20 : 16 }]}>{t("social")}</Text>
          {!wide && <ChevronRight color={c.ink} size={16} />}
        </View>
        <View
          style={{
            flexDirection: wide ? "column" : "row",
            gap: wide ? 12 : 8,
            alignItems: wide ? "flex-start" : "center",
            flexWrap: "wrap",
            paddingBottom: wide ? 12 : 0,
          }}
        >
          <Text style={[s.title, { fontSize: wide ? 19 : 18 }]}>
            <Text style={[s.main, { fontSize: wide ? 44 : 19 }]}>{social?.attributedTickets ?? "—"}</Text>{" "}
            {t("tickets")}
          </Text>
          {!wide && <Text style={s.note}> · </Text>}
          <Text style={[s.title, { fontSize: wide ? 23 : 18 }]}>
            {social?.attributedRevenueBani == null
              ? "—"
              : formatAmount(social.attributedRevenueBani / 100, language) + " RON"}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  card: {
    minWidth: 0,
    borderRadius: 23,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: c.line,
    overflow: "hidden",
    justifyContent: "space-between",
  },
  main: { fontSize: 28, fontWeight: "600", letterSpacing: -0.9, color: c.ink },
  note: { fontSize: 13, color: c.muted },
  title: { fontSize: 16, fontWeight: "600", letterSpacing: -0.45, color: c.ink },
});

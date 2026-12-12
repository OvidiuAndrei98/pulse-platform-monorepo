import React from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import type { StudioOperatorStation } from "@packages/app-core/studio/operators";
import { Text } from "../ui/Text";
import { EventImage } from "../ui/common";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { PosterTitle, useFlowText } from "./FlowControls";
type Station = Pick<StudioOperatorStation, "id" | "title" | "bannerUrl" | "startTime" | "locationName">;
export function StationCover({ event }: { event: Station }) {
  const { wide, desktop } = useFlowLayout(),
    { language } = useFlowText();
  const date = event.startTime && new Date(event.startTime);
  return (
    <View
      style={[
        {
          backgroundColor: c.panel,
          borderRadius: 26,
          borderCurve: "continuous",
          overflow: "hidden",
          justifyContent: "flex-end",
        },
        { minHeight: wide ? 310 : 216 },
        wide && { flex: 1 },
      ]}
    >
      <EventImage style={StyleSheet.absoluteFill} fadeIn={false} uri={event.bannerUrl} />
      <LinearGradient
        style={[{ flexGrow: 1, justifyContent: "flex-end", padding: wide ? 25 : 16, gap: 12 }]}
        colors={["#0000", "#070709ef"]}
      >
        <PosterTitle title={event.title} size={wide ? (desktop ? 72 : 62) : 42} />
        <Text numberOfLines={2} style={{ color: c.ink, fontWeight: "500", fontSize: 16 }}>
          {[
            event.locationName,
            date &&
              Number.isFinite(date.getTime()) &&
              date.toLocaleString(language === "ro" ? "ro-RO" : "en-GB", {
                timeZone: "Europe/Bucharest",
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              }),
          ]
            .filter(Boolean)
            .join("   ·   ")}
        </Text>
      </LinearGradient>
    </View>
  );
}

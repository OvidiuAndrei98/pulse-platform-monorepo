import React from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Plus } from "lucide-react-native";
import { ActionButton } from "../ui/ActionButton";
import { FormInput } from "../ui/FormInput";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { EventImage, Feedback, Loading } from "../ui/common";
import { formatDate } from "../data/events";
import { Action, dColors as colors } from "./common";
import type { DashboardEvent } from "./data";
import { DashboardTitle } from "./DashboardOverview";
import {
  dashboardEventFilters, dashboardEventStatus, studioEventMetrics, isPastDashboardEvent,
  filterDashboardEvents,
  type DashboardEventFilter,
} from "@packages/app-core/events/dashboardEvents";
import { useEventClock } from "../data/useEventClock";
import { selectDashboardEvent } from "@packages/app-core/events/dashboardFeatured";

function EventCover({ uri, children }: React.PropsWithChildren<{ uri?: string }>) {
  const [failed, setFailed] = React.useState<string>();
  const poster = uri && uri !== failed ? uri : undefined;
  return <View style={poster ? styles.cover : undefined}>
    {poster && <EventImage uri={poster} style={StyleSheet.absoluteFill} fallback="neutral" onError={() => setFailed(poster)} />}
    {children}
  </View>;
}

export function DashboardEvents({
  limit,
  events,
  loading,
  error,
  retry,
  onEvent,
  onNew,
  filter,
  onFilterChange,
  q,
  setQ,
}: {
  limit?: number;
  events: DashboardEvent[];
  loading: boolean;
  error: boolean;
  retry(): void;
  onEvent(id: string): void;
  onNew(): void;
  filter: DashboardEventFilter;
  onFilterChange(filter: DashboardEventFilter): void;
  q: string;
  setQ(search: string): void;
}) {
  const { copy, language } = usePreferences();
  const { width, fontScale } = useWindowDimensions();
  const filterWidth = (width - 40) / fontScale;
  const small = width < 640;
  const columns = width >= 1280 ? 3 : small ? 1 : 2;
  const now = useEventClock(selectDashboardEvent(events, Date.now()));
  const filtered = React.useMemo(() => filterDashboardEvents(events, filter, q, now), [events, filter, q, now]);
  // Limit only rendered rows, after search and grouping. A past event must
  // never move ahead of an upcoming one as more cells become visible.
  const current = filtered.filter(event => !isPastDashboardEvent(event, now));
  const previous = filtered.filter(event => isPastDashboardEvent(event, now));
  return (
    <>
      <View style={{ flexDirection: small ? "column" : "row", justifyContent: "space-between", gap: 12 }}>
        <DashboardTitle title={copy("organizerEvents.title")}
          subtitle={loading || error ? undefined : copy("organizerEvents.total", {
            total: events.length, published: events.filter(e => e.status === "published").length,
          })} />
        {width < 1024 && <Action title={copy("organizerEvents.newEvent")} icon={Plus} onPress={onNew} style={{minHeight:48}} textStyle={{fontWeight:"700"}}/>}
      </View>
      <View style={{ gap: 10 }}>
        <Text style={styles.strong}>{copy("dashboardNav.searchEvent")}</Text>
        <FormInput accessibilityLabel={copy("dashboardNav.searchEvent")} value={q} onChangeText={setQ}
          placeholder={copy("organizerEvents.searchPlaceholder")} style={styles.input} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 4 }}>
          {dashboardEventFilters.map(value => <ActionButton key={value} testID={`dashboard-filter-${value}`}
            tone={filter === value ? "secondary" : "ghost"} aria-pressed={filter === value} accessibilityState={{ selected: filter === value }}
            style={{ width:filterWidth >= 630 ? undefined : filterWidth >= 315 ? "33.33%" : filterWidth >= 215 ? "50%" : "100%", paddingHorizontal: 6, minHeight:44 }} onPress={() => onFilterChange(value)}>
            <Text style={[styles.strong, {textAlign:"center"}, filter !== value && {opacity:0.72,fontWeight:"500"}]}>{copy(`organizerEvents.${value}`)}</Text>
          </ActionButton>)}
        </View>
      </View>
      {loading ? <Loading /> : error ? <Feedback title={copy("organizerEvents.loadFailed")} retry={retry} />
        : !filtered.length ? <View style={{ gap: 12, alignItems: "center" }}>
          <Text style={styles.muted}>{copy(events.length ? "organizerEvents.noMatch" : "dashboard.noEvents")}</Text>
          {!!events.length && <ActionButton tone="ghost" title={copy("common.reset")} onPress={() => {setQ(""); onFilterChange("all");}} />}
        </View> : [false, true].map(past => {
          const rows = past ? previous.slice(0, limit === undefined ? undefined : Math.max(0, limit - current.length))
            : current.slice(0, limit);
          if (!rows.length) return null;
          return <View key={String(past)} style={{ gap: 16 }}>
            <Text accessibilityRole="header" style={styles.heading}>{copy(past ? "dashboardNav.pastEvents" : "dashboardNav.currentEvents")}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
              {rows.map(event => {
                const { sold, capacity } = studioEventMetrics(event);
                const status = dashboardEventStatus(event, now);
                return <Pressable key={event.id} testID={`dashboard-event-${event.id}`} accessibilityRole="button"
                  onPress={() => onEvent(event.id)} style={[styles.card, { width: columns === 3 ? "32%" : columns === 2 ? "48.5%" : "100%" }]}>
                  <EventCover uri={event.bannerUrl}>
                    <Text style={[styles.badge, status === "dashboard.liveEvent" && { color: colors.accent }]}>{copy(status)}</Text>
                  </EventCover>
                  <View style={{ padding: 16, gap: 5, flexGrow: 1 }}>
                    <Text style={styles.name}>{event.title}</Text>
                    <Text style={styles.muted}>{formatDate(event.startTime, language, true)}</Text>
                    <Text style={styles.muted}>{event.locationName}</Text>
                    {event.status === "scheduled" && event.publishAt && <Text style={styles.muted}>
                      {copy("organizerEvents.publishesAt", {date: formatDate(event.publishAt, language, true)})}
                    </Text>}
                    <View style={[styles.footer,filterWidth < 230 && {flexDirection:"column",alignItems:"stretch"}]}>
                      <View style={{ flex: 1 }}>
                        {sold !== undefined && <Text style={styles.strong}>{sold}{capacity !== undefined ? " / " + capacity : ""}</Text>}
                        <Text style={styles.muted}>{event.externalTicketUrl ? copy("dashboardNav.externalTickets") : sold === undefined ? "—" : copy("dashboard.ticketsSold")}</Text>
                      </View>
                      <Text style={styles.open}>{copy("dashboardNav.openEvent")}</Text>
                    </View>
                  </View>
                </Pressable>;
              })}
            </View>
          </View>;
        })}
    </>
  );
}

const styles = StyleSheet.create({
  cover: { aspectRatio: 2.03, width: "100%", backgroundColor: colors.profilePanel },
  heading: { color: colors.text, fontSize: 20, lineHeight:26, fontWeight: "700" },
  name: { color: colors.text, fontSize: 18, lineHeight:24, fontWeight: "700" },
  strong: { color: colors.text, fontSize: 14, lineHeight:20, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  input: { backgroundColor: "#151517", paddingHorizontal: 16, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.line, color: colors.text },
  card: { backgroundColor: colors.surface, borderRadius: 20, borderCurve: "continuous", overflow: "hidden" },
  badge: { alignSelf: "flex-start", margin: 12, borderRadius: 18, overflow: "hidden", backgroundColor: "#000", paddingHorizontal: 10, paddingVertical: 7, color: colors.text, fontSize: 13, fontWeight: "600" },
  footer: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 10, marginTop: "auto" },
  open: { color: colors.text, fontSize: 14, lineHeight:20, textAlign:"center", fontWeight: "700", backgroundColor: colors.profilePanel, borderRadius: 28, overflow: "hidden", paddingHorizontal: 20, paddingVertical: 11, borderWidth: 1, borderColor: colors.line },
});

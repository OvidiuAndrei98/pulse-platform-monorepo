import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { ChevronRight, Link2, ScanLine, Search, Shirt, UserPlus } from "lucide-react-native";
import { desktopCopy, teamPeople, type Assignment, type TeamFilter } from "@packages/app-core/studio/desktopEvent";
import { Text } from "../ui/Text";
import { AppSideMenu } from "../ui/AppModal";
import type { DashboardEvent } from "../dashboard/data";
import { StudioPicker } from "./StudioPicker";
import { useFlowText } from "./FlowControls";
import { flowColors as c, useFlowLayout, studioScrollProps } from "./flowTheme";
import { useRailLock } from "./StudioRail";

type Props = {
  event: DashboardEvent;
  events: readonly DashboardEvent[];
  selectEvent(id: string): void;
  rows: Assignment[];
  unavailable: { entry: boolean; desk: boolean };
  add?: () => void;
  gate?: () => void;
  busy: boolean;
  revoke: (member: Assignment) => void;
  feedback: React.ReactNode;
  children?: React.ReactNode;
};

export function DesktopTeam({
  event,
  events,
  selectEvent,
  rows,
  add,
  gate,
  busy,
  revoke,
  feedback,
  unavailable,
  children,
}: Props) {
  const { t, language } = useFlowText();
  const { pad, width, inset, top } = useFlowLayout();
  const ui = desktopCopy(language === "ro");
  const [query, search] = useState("");
  const [filter, role] = useState<TeamFilter>("all");
  const [person, inspect] = useState<string>();
  const people = teamPeople(rows, filter, query);
  const current = people.find((row) => row.id === person);
  const options = events
    .filter(
      (row) =>
        row.organizerId === event.organizerId &&
        (row.id === event.id ||
          (["published", "scheduled"].includes(row.status) && Date.parse(row.endTime) > Date.now())),
    )
    .map((row) => ({
      value: row.id,
      label: row.title,
      subtitle: [
        row.locationName,
        new Date(row.startTime).toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB", {
          month: "short",
          day: "numeric",
        }),
      ]
        .filter(Boolean)
        .join(" · "),
      image: row.bannerUrl || undefined,
    }));
  const labels = { all: ui.roles, entry: t("scans"), desk: t("wardrobe"), both: ui.both };
  const roles: TeamFilter[] = event.externalTicketUrl ? ["all", "desk"] : ["all", "entry", "desk", "both"];
  const station = (row: Assignment) =>
    t(row.role === "entry" ? "gateCamera" : row.supervisor ? "deskLead" : "deskRole");
  const close = () => inspect(undefined);
  useRailLock(busy);
  const avatar = (row: { id: string; name: string }, stacked = false) => (
    <View key={row.id} style={[s.avatar, stacked && { marginLeft: -6 }]}>
      <Text style={[s.strong, { fontSize: 11 }]}>{row.name.slice(0, 2).toUpperCase()}</Text>
    </View>
  );
  return (
    <ScrollView
      {...studioScrollProps}
      testID="flow-team"
      contentContainerStyle={{
        paddingHorizontal: width >= 1200 ? Math.round(0.025 * width) : pad,
        paddingTop: Math.max(24, top - 10),
        paddingBottom: inset + 6,
        gap: 20,
      }}
    >
      <View style={[s.row, { flexWrap: "wrap" }]}>
        <View style={[s.row, { gap: 24, marginRight: "auto" }]}>
          <Text accessibilityRole="header" style={s.title}>
            {ui.team}
          </Text>
          {options.length > 1 ? (
            <View style={{ width: 200 }}>
              <StudioPicker
                eventPicker
                hideLabel
                label={ui.events}
                placeholder={ui.events}
                value={event.id}
                options={options}
                testID="team-event-picker"
                disabled={busy}
                onChange={(id) => {
                  if (id !== event.id) selectEvent(id);
                }}
                triggerStyle={{ borderRadius: 24, minHeight: 42, paddingHorizontal: 12 }}
              />
            </View>
          ) : (
            <Text style={s.strong}>{event.title}</Text>
          )}
        </View>
        {gate && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            testID="flow-team-gate"
            onPress={gate}
            style={s.button}
          >
            <Link2 size={16} color={c.ink} />
            <Text style={s.strong}>{ui.gate}</Text>
          </Pressable>
        )}
        {add && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            testID="flow-team-addTeammate"
            onPress={add}
            style={[s.button, { backgroundColor: c.pink }]}
          >
            <UserPlus size={16} color={c.ink} />
            <Text style={s.strong}>{t("addTeammate")}</Text>
          </Pressable>
        )}
      </View>
      <View style={[s.row, { columnGap: 24, flexWrap: "wrap", borderBottomColor: c.line, borderBottomWidth: 1 }]}>
        {roles.map((key) => (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: filter === key }}
            key={key}
            style={[s.tab, filter === key && { borderBottomColor: c.pink }]}
            onPress={() => role(key)}
          >
            <Text style={filter === key ? s.strong : s.note}>{labels[key]}</Text>
          </Pressable>
        ))}
        <View style={[s.button, { marginLeft: "auto", marginBottom: 10, borderWidth: 1, borderColor: c.line }]}>
          <Search size={16} color={c.muted} />
          <TextInput
            value={query}
            onChangeText={search}
            style={{ width: 210, color: c.ink, fontSize: 14 }}
            autoCorrect={false}
            autoComplete="off"
            accessibilityLabel={ui.teamSearch}
            placeholder={ui.teamSearch}
            placeholderTextColor={c.muted}
          />
        </View>
      </View>
      {feedback}
      <View style={[s.row, { gap: 20, flexWrap: "wrap" }]}>
        {(["entry", "desk"] as const).map((key) => {
          if (event.externalTicketUrl && key === "entry") return null;
          const assigned = rows.filter((row) => row.role === key);
          const Icon = key === "entry" ? ScanLine : Shirt;
          return (
            <View style={[s.panel, { flex: 1, minWidth: 226, gap: 17 }]} key={key}>
              <View style={s.row}>
                <Icon size={18} color={c.pink} />
                <Text style={[s.strong, { flex: 1, fontSize: 18 }]}>{labels[key]}</Text>
                <View style={{ flexDirection: "row" }}>{assigned.slice(0, 3).map((row) => avatar(row, true))}</View>
              </View>
              {unavailable[key] ? (
                <Text style={s.note}>{ui.noDetails}</Text>
              ) : (
                <View style={s.row}>
                  <Text style={[s.note, { flex: 1 }]}>
                    {[...new Set(assigned.map(station))].join(" · ") || t("unassigned")}
                  </Text>
                  <Text style={s.note}>
                    {ui.assigned} · {assigned.length}
                  </Text>
                </View>
              )}
            </View>
          );
        })}
      </View>
      <View style={s.panel}>
        <View style={[s.row, { paddingBottom: 12 }]}>
          <Text style={[s.note, { flex: 1.4 }]}>{ui.teammate}</Text>
          <Text style={[s.note, { flex: 1 }]}>{ui.role}</Text>
          <Text style={[s.note, { flex: 1 }]}>{ui.station}</Text>
          <Text style={s.end}>{ui.status}</Text>
        </View>
        {people.map((row) => (
          <Pressable
            accessibilityRole="button"
            key={row.id}
            testID="team-member"
            disabled={busy}
            onPress={() => inspect(row.id)}
            style={[s.row, s.record]}
          >
            <View style={[s.row, { flex: 1.4 }]}>
              {avatar(row)}
              <Text style={[s.strong, { flex: 1 }]}>{row.name}</Text>
            </View>
            <Text style={[s.note, { flex: 1 }]}>
              {row.assignments.map((item) => labels[item.role]).join(" + ")}
            </Text>
            <Text style={[s.note, { flex: 1 }]}>{row.assignments.map(station).join(" + ")}</Text>
            <View style={[s.row, { width: 70, justifyContent: "flex-end" }]}>
              <Text accessibilityLabel={ui.noStatus} style={s.note}>
                —
              </Text>
              <ChevronRight size={14} color={c.muted} />
            </View>
          </Pressable>
        ))}
        {!people.length && !feedback && <Text style={s.note}>{ui.noResults}</Text>}
      </View>
      {current && (
        <AppSideMenu open title={current.name} onClose={close}>
          {current.assignments.map((item) => (
            <View key={item.role} style={[s.row, s.record]}>
              <View style={{ flex: 1 }}>
                <Text style={s.strong}>{labels[item.role]}</Text>
                <Text style={s.note}>{station(item)}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                style={s.button}
                onPress={() => {
                  close();
                  revoke(item);
                }}
              >
                <Text style={s.strong}>{t("memberRemove")}</Text>
              </Pressable>
            </View>
          ))}
        </AppSideMenu>
      )}
      {children}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 18,
    minHeight: 42,
    backgroundColor: "#19191E",
    borderRadius: 24,
  },
  record: { minHeight: 63, paddingVertical: 9, borderTopColor: c.line, borderTopWidth: 1 },
  title: { fontSize: 30, fontWeight: "700", lineHeight: 38, letterSpacing: -1.35, color: c.ink },
  note: { fontSize: 14, fontWeight: "500", letterSpacing: -0.35, color: "#aaaab6" },
  strong: { fontSize: 14, fontWeight: "600", letterSpacing: -0.28, color: c.ink },
  avatar: {
    height: 32,
    width: 32,
    borderRadius: 16,
    backgroundColor: "#30303A",
    alignItems: "center",
    justifyContent: "center",
  },
  panel: { minWidth: 0, padding: 20, borderRadius: 17, borderCurve: "continuous", backgroundColor: "#17171C" },
  tab: { minHeight: 52, borderBottomWidth: 3, borderBottomColor: "transparent", justifyContent: "center" },
  end: { width: 70, textAlign: "right", fontSize: 14, color: c.muted },
});

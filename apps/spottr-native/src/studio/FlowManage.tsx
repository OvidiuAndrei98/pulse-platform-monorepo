import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { usePreventRemove } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  BadgePercent,
  ChevronRight,
  CloudDownload,
  House,
  ImagePlus,
  Megaphone,
  MicVocal,
  Pencil,
  ScanLine,
  Settings2,
  Shirt,
  Ticket,
  TicketPlus,
  UsersRound,
  type LucideIcon,
} from "lucide-react-native";
import type { components } from "@packages/api-client/schema";
import { dashboardEventCapabilities, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { eventPath, type DashboardEvent } from "../dashboard/data";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { FormScrollView } from "../ui/KeyboardForms";
import { Text } from "../ui/Text";
import { Feedback } from "../ui/common";
import { FlowBack, useFlowText } from "./FlowControls";
import { StationCover } from "./StationCover";
import { Meter } from "./FlowHome";
import { formatAmount } from "./FlowMetrics";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { GuestList } from "./GuestList";
import { FlowUpdates, FlowCancellation } from "./FlowPublishing";

type Child = "mTickets" | "mPromo" | "mUpdates" | "mOps" | "mCancel";
type Target =
  "finance" | "event" | "edit" | "promotions" | "scanner" | "wardrobe" | "team" | "scans" | "offline";
type Props = {
  event: DashboardEvent;
  active: boolean;
  exit: () => void;
  open: (page: Target, step?: "details" | "tickets" | "lineup") => void;
};
export type Cancellation = components["schemas"]["EventCancellationRequestResponse"];
export type ManagementPart = {
  event: DashboardEvent;
  readOnly: boolean;
  busy: (b: boolean) => void;
  exit: () => void;
};
type Row = [string, LucideIcon, () => void, string?];
export function FlowManage({ event, active, exit, open }: Props) {
  const { t, language } = useFlowText();
  const { top, wide, pad, inset } = useFlowLayout();
  const { user } = useAuth("account");
  const owner = user?.id === event.organizerId && !!user && ["admin", "organizer"].includes(user.role);
  const [child, go] = useState<Child>(),
    [busy, lock] = useState(false);
  const back = useStudioBack(true, () => {
    if (!busy) {
      if (child) go(undefined);
      else exit();
    }
  });
  usePreventRemove(busy, () => {});
  const path = eventPath(event.id) + "/cancellation-request";
  const cancel = useQuery({
    queryKey: ["dashboard", user?.id, path],
    enabled: active && owner && event.status !== "draft",
    retry: false,
    queryFn: async ({ signal }) => (await accountApi<Cancellation | null>(path, { signal })) ?? null,
  });
  const caps = dashboardEventCapabilities(event, Date.now());
  const ongoing = !!cancel.data && ["pending", "refunding", "failed"].includes(cancel.data.status);
  const readOnly = !caps.editable || ongoing;
  const showRequest = !!cancel.data || (!readOnly && ["published", "scheduled"].includes(event.status));
  const stats = studioEventMetrics(event),
    external = !!event.externalTicketUrl;
  const group = (rows: Row[], activeKey?: string) => (
    <View style={s.card}>
      {rows.map(([key, Icon, run, value], i) => (
        <Pressable
          key={key}
          testID={"flow-manage-" + key}
          disabled={busy || key === activeKey}
          accessibilityRole="button"
          onPress={run}
          style={({ pressed }) => [
            s.row,
            {
              minHeight: wide ? 60 : 58,
              paddingHorizontal: 16,
              backgroundColor: key === activeKey ? "#461729" : pressed ? "#ffffff12" : c.panel,
            },
          ]}
        >
          <Icon color={c.pink} size={19} />
          <View style={[s.row, { flex: 1, paddingVertical: 12, alignSelf: "stretch" }, i > 0 && s.line]}>
            <Text style={[s.text, { flex: 1 }]}>{t(key)}</Text>
            {!!value && <Text style={s.note}>{value}</Text>}
            <ChevronRight size={17} color={c.muted} />
          </View>
        </Pressable>
      ))}
    </View>
  );
  const ops: Row[] = [
    ["edition.team", UsersRound, () => open("team")],
    ["wardrobe", Shirt, () => open("wardrobe")],
  ];
  if (!external) {
    if (caps.live) ops.unshift(["scan", ScanLine, () => open("scanner")]);
    if (!readOnly) ops.push(["offline", CloudDownload, () => open("offline")]);
    ops.push(["scans", ScanLine, () => open("scans")]);
  }
  const details: Row[] = readOnly
    ? [["edition.overview", House, () => open("event")]]
    : [
        ["mEdit", Pencil, () => open("edit", "details")],
        ["mLineup", MicVocal, () => open("edit", "lineup"), String(event.lineup?.length ?? 0)],
        [
          "mTypes",
          Ticket,
          () => open("edit", "tickets"),
          !external ? String(event.ticketTypes?.length ?? 0) : undefined,
        ],
      ];
  const guests: Row[] = [];
  if (!external)
    guests.push(["mTickets", TicketPlus, () => go("mTickets")], ["mPromo", BadgePercent, () => go("mPromo")]);
  if (!readOnly) guests.push(["mNewPromo", Megaphone, () => open("promotions")]);
  guests.push(["mUpdates", ImagePlus, () => go("mUpdates")]);
  const left: Row[] = [
    ["edition.overview", House, () => open("event")],
    ["manageEvent", Settings2, () => go(undefined)],
  ];
  if (!readOnly)
    left.push(["mEdit", Pencil, () => open("edit")], ["mNewPromo", Megaphone, () => open("promotions")]);
  const menu = (
    <>
      <View style={{ gap: 10 }}>
        <View style={s.row}>
          <Text style={[s.section, { flex: 1 }]}>{t("mEvent")}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => open("event")}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={[s.text, { color: c.pink, fontSize: 14 }]}>{t("mDetails")}</Text>
          </Pressable>
        </View>
        {group(details)}
      </View>
      <View style={{ gap: 18 }}>
        <Text style={s.section}>{t("mGuests")}</Text>
        {group(guests)}
      </View>
      {group([["mOps", Settings2, () => go("mOps")]])}
      {cancel.isError ? (
        <Feedback title={t("loadError")} retry={() => void cancel.refetch()} />
      ) : (
        showRequest &&
        cancel.isSuccess && (
          <Pressable
            testID="flow-manage-mCancel"
            accessibilityRole="button"
            onPress={() => go("mCancel")}
            style={[
              s.row,
              {
                backgroundColor: "#31161F",
                borderRadius: 38,
                padding: 14,
                minHeight: 52,
                justifyContent: "center",
              },
            ]}
          >
            <AlertCircle size={18} color={c.ink} />
            <Text style={s.text}>{t(cancel.data ? "mRequest" : "mCancel")}</Text>
          </Pressable>
        )
      )}
    </>
  );
  const part = {
    event,
    readOnly,
    busy: lock,
    exit: () => {
      if (!busy) go(undefined);
    },
  };
  const inside =
    child === "mTickets" || child === "mPromo" ? (
      <GuestList key={child} {...part} invitations={child === "mTickets"} />
    ) : child === "mUpdates" ? (
      <FlowUpdates {...part} />
    ) : child === "mCancel" ? (
      <FlowCancellation
        {...part}
        finance={() => open("finance")}
        request={cancel.data}
        refresh={() => void cancel.refetch()}
      />
    ) : (
      <>
        <View style={s.row}>
          <FlowBack onPress={back.back} />
          <View style={{ flex: 1, gap: 5 }}>
            <Text accessibilityRole="header" style={s.title}>
              {t(child ?? "manageEvent")}
            </Text>
            <Text style={s.note}>{event.title}</Text>
          </View>
        </View>
        {child === "mOps" ? group(ops) : menu}
      </>
    );
  return (
    <StudioBackBoundary enabled {...back}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        {!owner ? (
          <View style={{ padding: pad, paddingTop: top }}>
            <FlowBack onPress={exit} />
            <Text style={s.note}>{t("edition.denied")}</Text>
          </View>
        ) : (
          <FormScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            key={child ?? "index"}
            contentContainerStyle={{
              flexGrow: 1,
              paddingHorizontal: pad,
              paddingTop: top,
              paddingBottom: inset,
              flexDirection: wide ? "row" : "column",
              gap: 24,
            }}
          >
            {wide && (
              <View style={{ flex: 1, gap: 18 }}>
                <StationCover event={event} />
                <View style={[s.card, { padding: 18, gap: 18 }]}>
                  {!external && (
                    <>
                      <View style={[s.row, { justifyContent: "space-between" }]}>
                        {(
                          [
                            [
                              "sold",
                              formatAmount(stats.sold, language) +
                                (stats.capacity ? " / " + stats.capacity : ""),
                            ],
                            [
                              "revenue",
                              formatAmount(stats.revenue, language) + (stats.revenue != null ? " RON" : ""),
                            ],
                            ["admitted", formatAmount(stats.scanned, language)],
                          ] as const
                        ).map(([k, v]) => (
                          <View key={k} style={{ gap: 6, flexShrink: 1 }}>
                            <Text style={s.note}>{t(k)}</Text>
                            <Text style={s.section}>{v}</Text>
                          </View>
                        ))}
                      </View>
                      <Meter max={stats.capacity} value={stats.sold} />
                    </>
                  )}
                  {group(left, child ? undefined : "manageEvent")}
                </View>
              </View>
            )}
            <View
              testID="flow-management"
              style={
                wide
                  ? { flex: 1.04, padding: 24, borderRadius: 28, backgroundColor: "#101014", gap: 22 }
                  : { flexGrow: 1, gap: 22 }
              }
            >
              {inside}
            </View>
          </FormScrollView>
        )}
      </View>
    </StudioBackBoundary>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  card: { borderRadius: 21, borderCurve: "continuous", backgroundColor: c.panel, overflow: "hidden" },
  line: { borderTopWidth: 1, borderColor: c.line },
  text: { color: c.ink, fontWeight: "600", fontSize: 15, flexShrink: 1 },
  note: { fontSize: 14, color: c.muted, flexShrink: 1 },
  section: { color: c.ink, fontSize: 19, letterSpacing: -0.6, fontWeight: "700" },
  title: { fontSize: 24, color: c.ink, fontWeight: "700", letterSpacing: -0.8 },
});

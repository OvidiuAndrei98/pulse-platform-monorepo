import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useFonts } from "expo-font";
import { CalendarDays, MapPin, ScanLine, Shirt } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "@react-navigation/native";
import { stationSchedule, studioOperatorStations, type StudioOperatorStation } from "@packages/app-core/studio/operators";
import type { components } from "@packages/api-client/schema";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { useEventClock } from "../data/useEventClock";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { useDashboardPolling } from "../dashboard/useDashboardPolling";
import { scannerApi, offlineScanner } from "../scanner/runtime";
import { isConnectivityError } from "../scanner/data";
import { Loading, Feedback, EventImage } from "../ui/common";
import { Text } from "../ui/Text";
import { studioPageHeading, studioScrollProps, flowColors as c, useFlowLayout } from "./flowTheme";
import { FlowBack, useFlowText } from "./FlowControls";
import { FlowScanner } from "./FlowScanner";
import { StudioStack, type StudioScene } from "./StudioStack";
import { FlowOffline } from "./FlowOffline";
import { FlowDesk } from "./FlowDesk";

type Destination = { id: string; page: "scanner" | "desk" | "offline" };
type StaffProps = { exit: () => void; initialEventId?: string };

export function FlowStaff(props: StaffProps) {
  const [automatic, auto] = useState(true);
  return <StudioStack render={({ detail, pop, push }) => {
    if (detail?.id && detail.page === "offline") return <FlowOffline id={detail.id} exit={pop} />;
    if (detail?.id && detail.page === "scanner") return (
      <FlowScanner id={detail.id} exit={pop} offlineAccess={() => push({ page: "offline", id: detail.id })} />
    );
    if (detail?.id && detail.page === "wardrobe") return <FlowDesk id={detail.id} exit={pop} staff />;
    return <Stations {...props} automatic={automatic} push={next => { auto(false); push(next); }} />;
  }} />;
}

function Stations({ exit, initialEventId, push, automatic }: StaffProps & Pick<StudioScene, "push"> & { automatic: boolean }) {
  const { user, controller } = useAuth("account"),
    token = controller.getToken();
  const focused = useIsFocused(),
    { t } = useFlowText(),
    { top, inset, pad, width, wide } = useFlowLayout();
  useFonts({ Anton: require("../../assets/Anton-Regular.ttf") });
  const query = useQuery({
    queryKey: ["studio-stations", user?.id, user?.role],
    retry: false,
    networkMode: "always",
    enabled: focused && !!token,
    queryFn: async ({ signal }) => {
      const [entry, desk] = await Promise.allSettled([
        scannerApi.events(token!, signal).then(scan => ({ scan, offline: false })).catch(async error => {
          if (!isConnectivityError(error) || signal.aborted) throw error;
          const scan = await offlineScanner.events(user!.id);
          if (!scan.length) throw error;
          return { scan, offline: true };
        }),
        accountApi<components["schemas"]["WardrobeEvent"][]>("/wardrobe/events", { signal }),
      ]);
      if (entry.status === "rejected" && desk.status === "rejected") throw entry.reason;
      return {
        scan: entry.status === "fulfilled" ? entry.value.scan : [],
        desk: desk.status === "fulfilled" ? desk.value ?? [] : [],
        offline: entry.status === "fulfilled" && entry.value.offline,
        partial: entry.status === "rejected" || desk.status === "rejected",
      };
    },
  });
  useDashboardPolling(query.refetch, focused, 30000);
  const now = useEventClock();
  const data = !query.isError ? query.data : undefined;
  const stations = data ? studioOperatorStations(data.scan, data.desk, now) : [];
  const single = initialEventId
    ? stations.find((e) => e.id === initialEventId)
    : stations.length === 1
      ? stations[0]
      : undefined;
  const direct = automatic && single && single.scan !== single.desk && !query.isFetching && !data?.offline && !data?.partial;
  const select = (value: Destination) => {
    push({ page: value.page === "desk" ? "wardrobe" : value.page, id: value.id });
  };
  useEffect(() => {
    if (direct && focused && single) select({ id: single.id, page: single.scan ? "scanner" : "desk" });
  }, [direct, single?.id, single?.scan, focused]);
  const back = useStudioBack(true, exit);
  const columns = wide && width >= 860 && stations.length > 1;
  const frame = { paddingHorizontal: pad, width: "100%", maxWidth: columns ? 1024 : 600, alignSelf: "center" } as const;
  return (
    <StudioBackBoundary enabled {...back}>
      <View testID="flow-shift" style={{ flex: 1, backgroundColor: c.bg, paddingTop: top }}>
        <View style={[studioPageHeading, frame]}>
          <FlowBack onPress={back.back} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text accessibilityRole="header" style={s.title}>{t("shift")}</Text>
            <Text style={s.note}>{t(stations.length === 1 && single?.scan && single.desk ? "stations" : "myEvents")}</Text>
          </View>
          <View style={s.avatar}>
            {user?.avatarUrl ? <EventImage uri={user.avatarUrl} fallback="neutral" style={StyleSheet.absoluteFill} />
              : <Text style={s.actionText}>{user?.username?.slice(0, 2)}</Text>}
          </View>
        </View>
        {query.isPending || direct ? (
          <Loading />
        ) : query.isError || (data?.partial && !stations.length) ? (
          <Feedback title={t("loadError")} retry={() => void query.refetch()} />
        ) : !stations.length ? (
          <View testID="flow-no-stations" style={{ paddingHorizontal: pad, paddingBottom: pad, gap: 12 }}>
            <Text style={s.title}>{t("noShift")}</Text>
            <Feedback title={t("contactOwner")} retry={() => void query.refetch()} />
          </View>
        ) : (
          <ScrollView {...studioScrollProps} contentContainerStyle={[frame, { paddingBottom: inset + 14, gap: 16 }]}>
            {data?.offline ? <Text style={s.note}>{t("offlineShift")}</Text>
              : data?.partial && <Feedback compact title={t("shiftPartial")} retry={() => void query.refetch()} />}
            <View style={columns ? s.columns : { gap: 16 }}>
              {stations.map(event => (
                <StationCard key={event.id} event={event} now={now} column={columns} select={select} />
              ))}
            </View>
          </ScrollView>
        )}
      </View>
    </StudioBackBoundary>
  );
}
function StationCard({ event, now, column, select }: {
  event: StudioOperatorStation;
  now: number;
  column: boolean;
  select: (destination: Destination) => void;
}) {
  const { t, language } = useFlowText();
  const { narrow } = useFlowLayout();
  const { date, live } = stationSchedule(event, language, now);
  return (
    <View testID="shift-station" style={[s.card, column && { width: "49%", padding: 20 }, narrow && { padding: 14 }]}>
      <View style={[s.row, { gap: narrow ? 10 : 14 }]}>
        <EventImage uri={event.bannerUrl} style={[s.cover, narrow && { width: 60, height: 72 }]} />
        <View style={{ flex: 1, gap: 4 }}>
          <View style={[s.row, { marginBottom: 2 }]}>
            <Text accessibilityRole="header" style={s.event}>{event.title}</Text>
            {live && <View style={s.live}>
              <View style={s.dot} /><Text style={s.liveText}>{t("liveShort")}</Text>
            </View>}
          </View>
          {!!date && <View style={s.row}>
            <CalendarDays size={14} color={c.muted} /><Text style={s.note}>{date}</Text>
          </View>}
          {!!event.locationName && <View style={s.row}>
            <MapPin size={14} color={c.muted} /><Text style={s.note}>{event.locationName}</Text>
          </View>}
        </View>
      </View>
      <View style={{ flexDirection: narrow ? "column" : "row", gap: 8, marginTop: "auto" }}>
        {(["scanner", "desk"] as const).map(page => {
          const scan = page === "scanner";
          if (!(scan ? event.scan : event.desk)) return null;
          const Icon = scan ? ScanLine : Shirt;
          const label = t(scan ? "scan" : "wardrobe");
          return (
            <Pressable key={page} testID={"flow-shift-" + page + "-" + event.id}
              accessibilityRole="button" accessibilityLabel={label + " · " + event.title}
              onPress={() => select({ page, id: event.id })}
              style={({ pressed }) => [s.action, !narrow && { flex: scan ? 1.18 : 1 },
                !scan && event.scan && { backgroundColor: "#2b2b31" }, pressed && { opacity: 0.8 }]}>
              <Icon color="#fff" size={18} />
              <Text style={s.actionText}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 7 },
  columns: { flexDirection: "row", flexWrap: "wrap", columnGap: "2%", rowGap: 16 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#222226", overflow: "hidden", alignItems: "center", justifyContent: "center" },
  title: { fontSize: 26, fontWeight: "700", color: c.ink, letterSpacing: -0.6 },
  note: { color: c.muted, fontSize: 14, flexShrink: 1 },
  card: { backgroundColor: c.panel, borderRadius: 24, borderCurve: "continuous", borderWidth: 1, borderColor: c.line, padding: 16, gap: 18 },
  cover: { width: 76, height: 82, borderRadius: 14 },
  event: { color: c.ink, fontWeight: "700", fontSize: 19, letterSpacing: -0.5, flex: 1 },
  live: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 4, paddingHorizontal: 8, backgroundColor: "#63e6b414", borderRadius: 20 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.green },
  liveText: { color: c.green, fontWeight: "600", fontSize: 12 },
  action: { flexDirection: "row", gap: 8, minHeight: 46, backgroundColor: c.pink, borderRadius: 24, alignItems: "center", justifyContent: "center", paddingHorizontal: 10, paddingVertical: 9 },
  actionText: { fontSize: 14, fontWeight: "600", color: "#fff", flexShrink: 1, textAlign: "center" },
});

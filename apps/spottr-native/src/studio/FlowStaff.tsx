import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { StationCover } from "./StationCover";
import { useFonts } from "expo-font";
import { ChevronRight, ScanLine, Shirt } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "@react-navigation/native";
import { studioOperatorStations } from "@packages/app-core/studio/operators";
import type { components } from "@packages/api-client/schema";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { useEventClock } from "../data/useEventClock";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { useDashboardPolling } from "../dashboard/useDashboardPolling";
import { scannerApi, offlineScanner } from "../scanner/runtime";
import { isConnectivityError } from "../scanner/data";
import { Loading, Feedback } from "../ui/common";
import { Text } from "../ui/Text";
import { studioPageHeading, flowColors as c, useFlowLayout } from "./flowTheme";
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
    { top, inset, pad, wide } = useFlowLayout();
  useFonts({ Anton: require("../../assets/Anton-Regular.ttf") });
  const query = useQuery({
    queryKey: ["studio-stations", user?.id, user?.role],
    retry: false,
    networkMode: "always",
    enabled: focused && !!token,
    queryFn: async ({ signal }) => {
      try {
        const [scan, desk] = await Promise.all([
          scannerApi.events(token!, signal),
          accountApi<components["schemas"]["WardrobeEvent"][]>("/wardrobe/events", { signal }),
        ]);
        return { scan, desk: desk ?? [], offline: false };
      } catch (error) {
        if (!isConnectivityError(error) || signal.aborted) throw error;
        const scan = await offlineScanner.events(user!.id);
        if (!scan.length) throw error;
        return { scan, desk: [], offline: true };
      }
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
  const direct = automatic && single && single.scan !== single.desk && !query.isFetching && !data?.offline;
  const select = (value: Destination) => {
    push({ page: value.page === "desk" ? "wardrobe" : value.page, id: value.id });
  };
  useEffect(() => {
    if (direct && focused && single) select({ id: single.id, page: single.scan ? "scanner" : "desk" });
  }, [direct, single?.id, single?.scan, focused]);
  const back = useStudioBack(true, exit);
  return (
    <StudioBackBoundary enabled {...back}>
      <View testID="flow-shift" style={{ flex: 1, backgroundColor: c.bg, paddingTop: top }}>
        <View style={[studioPageHeading, { paddingHorizontal: pad }]}>
          <FlowBack onPress={back.back} />
          <Text accessibilityRole="header" style={s.title}>
            {t("shift")}
          </Text>
        </View>
        {query.isPending || direct ? (
          <Loading />
        ) : query.isError ? (
          <Feedback title={t("loadError")} retry={() => void query.refetch()} />
        ) : !stations.length ? (
          <View testID="flow-no-stations" style={{ paddingHorizontal: pad, paddingBottom: pad, gap: 12 }}>
            <Text style={s.title}>{t("noShift")}</Text>
            <Feedback title={t("contactOwner")} retry={() => void query.refetch()} />
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={{
              flexGrow: 1,
              paddingHorizontal: pad,
              paddingBottom: inset + 14,
              gap: 24,
            }}
          >
            {data?.offline && <Text style={s.note}>{t("offlineShift")}</Text>}
            {stations.map((event) => (
              <View key={event.id} style={{ flexDirection: wide ? "row" : "column", gap: 25, flexGrow: 1 }}>
                <View style={{ flex: wide ? 1 : undefined, gap: 22 }}>
                  <StationCover event={event} />
                  {wide && (
                    <View style={[s.card, { minHeight: 162, gap: 12 }]}>
                      <Text style={s.title}>{user?.username}</Text>
                      <Text style={s.note}>
                        {t(
                          event.scan && event.desk ? "stationOptions" : event.desk ? "wardrobe" : "entryRole",
                        )}
                      </Text>
                    </View>
                  )}
                </View>
                <View style={[{ gap: 20 }, wide && [s.card, { flex: 1, padding: 28 }]]}>
                  {wide && <Text style={s.title}>{event.title}</Text>}
                  <Text style={{ fontWeight: "600", color: c.ink, fontSize: 21 }}>{t("stations")}</Text>
                  {(["scanner", "desk"] as const).map((page) => {
                    const scan = page === "scanner",
                      Icon = scan ? ScanLine : Shirt;
                    if (!(scan ? event.scan : event.desk)) return null;
                    return (
                      <Pressable
                        key={page}
                        testID={"flow-shift-" + page + "-" + event.id}
                        accessibilityRole="button"
                        onPress={() => select({ page, id: event.id })}
                        style={[
                          s.row,
                          s.card,
                          { minHeight: 95, backgroundColor: scan ? "#30131F" : "#202025" },
                        ]}
                      >
                        <View
                          style={{
                            backgroundColor: scan ? c.pink : "#F6F6F8",
                            padding: 12,
                            borderRadius: 16,
                          }}
                        >
                          <Icon color={scan ? c.ink : c.bg} size={23} />
                        </View>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={s.text}>{t(scan ? "entryRole" : "wardrobe")}</Text>
                          <Text style={s.note}>{scan ? t("scan") : t("drop") + " · " + t("pickup")}</Text>
                        </View>
                        <ChevronRight color={c.muted} size={20} />
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}
          </ScrollView>
        )}
      </View>
    </StudioBackBoundary>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  poster: { backgroundColor: c.panel, borderRadius: 26, borderCurve: "continuous", overflow: "hidden" },
  card: { backgroundColor: c.panel, borderRadius: 23, borderCurve: "continuous", padding: 18 },
  text: { color: c.ink, fontWeight: "600", fontSize: 16 },
  note: { color: c.muted, fontSize: 14 },
  title: { fontSize: 26, fontWeight: "700", color: c.ink, letterSpacing: -0.6 },
});

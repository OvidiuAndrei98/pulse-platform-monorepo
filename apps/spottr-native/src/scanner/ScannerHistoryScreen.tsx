import { phonePanel } from "../studio/phonePanel";
import { GlassPressable } from "../ui/GlassPressable";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import {
  changeHistoryScope, studioFilterSelection, studioHistoryCriteria, studioCheckInGroups,
} from "@packages/app-core/studio/filters";
import { TicketRegistry } from "./TicketRegistry";
import { FlowRoster } from "../studio/FlowRoster";
import { StudioFilterButton } from "../studio/StudioFilters";
import { StudioFilterPanel } from "../studio/StudioFilterPanel";
import { ActionIcon } from "../ui/ActionIcon";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, AppState, FlatList, StyleSheet, useWindowDimensions, View, type ViewInstance } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { usePageInsets } from '../ui/usePageInsets';
import { FormInput } from "../ui/FormInput";
import { hasCameraReturn, requestCameraReturn } from "./scannerCameraReturn";
import { Check, History, RefreshCw, ScanLine, Search, SlidersHorizontal, WifiOff } from "lucide-react-native";
import { useAuth } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import type { RootParamList } from "../navigation/types";
import { formatDate } from "../data/events";
import { ApiError } from "../data/http";
import { Feedback, IconButton, Loading, webListScrollProps } from "../ui/common";
import { MotionPressable as Pressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { scannerApi } from "./runtime";
import { isConnectivityError, scannerTotalsKey, uuid, type HistoryScan } from "./data";
import { watchScannerConnection } from "./connection";

function ScanRow({ scan, journal }: { scan: HistoryScan; journal?:boolean }) {
  const { copy, language } = usePreferences();
  const actor = scan.scannedBy;
  const [expanded, setExpanded] = useState(false);
  return (
    <Pressable
      testID={"scan-history-row-" + scan.ticketId}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      style={s.row}
      onPress={() => setExpanded(!expanded)}
    >
      <View style={s.check}>
        <Check size={18} color="#78d8ba" />
      </View>
      <View style={{ flex: 1, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: "#ffffff16" }}>
        <View style={[s.row, { minHeight: 67, paddingVertical: 8 }]}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.ticketType}>{scan.ticketType}{journal && " · "+scan.ticketId.slice(-6).toUpperCase()}</Text>
            <Text style={s.muted}>
              {copy("validation.historyScannedBy", {
                name: actor.name.trim() || copy("validation.historyUnknownScanner"),
              })}
            </Text>
          </View>
          <Text style={[s.muted, { color: colors.text }]}>
            {new Date(scan.validatedAt).toLocaleTimeString(language, { ...(journal&&{timeZone:"Europe/Bucharest",hour12:false}),hour: "2-digit", minute: "2-digit" })}
          </Text>
        </View>
        {expanded && (
          <View style={{ gap: 4, paddingBottom: 12 }}>
            <Text style={s.muted}>
              {formatDate(scan.validatedAt, language, true)}
              {actor.kind === "access" && " · " + copy("validation.historyTemporaryAccess")}
            </Text>
            <Text selectable style={s.ticketId}>
              {copy("validation.ticketId", { id: scan.ticketId })}
            </Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

export function ScannerHistoryScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootParamList, "ScannerHistory">) {
  const { eventId, eventTitle, startTime } = route.params;
  const { width } = useWindowDimensions();
  const journal = !!route.params.studio && !route.params.fromCamera && route.params.initialSection === "history" && width < 760;
  const [query, setQuery] = useState("");
  const { user, controller } = useAuth("account"),
    { copy, language } = usePreferences();
  const labels = scannerLabels(language === "ro");
  const [section, setSection] = useState<"history" | "tickets">(route.params.initialSection === "tickets" ? "tickets" : "history");
  const client = useQueryClient();
  const [rosterTotals, setRosterTotals] = useState<typeof route.params.totals | null>();
  const totals = rosterTotals === null ? undefined :
    rosterTotals ?? client.getQueryData<typeof route.params.totals>(scannerTotalsKey(user?.id, eventId)) ?? route.params.totals;
  const token = controller.getToken(),
    page = usePageInsets(),
    focused = useIsFocused();
  const [criteria, setCriteria] = useState(() => studioHistoryCriteria({}));
  const { scope, values, range } = criteria;
  const [filterOpen, setFilterOpen] = useState(false);
  const anchor = React.useRef<ViewInstance>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  useEffect(() => {
    const app = AppState.addEventListener("change", state => setForeground(state === "active"));
    return () => app.remove();
  }, []);
  const active = focused && foreground;
  useEffect(() => { if (active) return watchScannerConnection(setConnected); }, [active]);
  const history = useInfiniteQuery({
    queryKey: ["scanner-history", user?.id, eventId, scope, range],
    enabled: !!user && !!token && uuid.test(eventId) && active && section === "history" && connected !== false,
    refetchOnWindowFocus: false,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => scannerApi.historyPage(eventId, token!, scope, pageParam, signal, range),
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
    staleTime: 0,
  });
  // Do not show stale private data after the server revokes event access.
  const forbidden = history.error instanceof ApiError && [401, 403].includes(history.error.status);
  const missingHistory = history.error instanceof ApiError && history.error.status === 404;
  useEffect(() => {
    if (!forbidden && rosterTotals !== null) return;
    void client.resetQueries({ queryKey: scannerTotalsKey(user?.id, eventId), exact: true });
    client.removeQueries({ queryKey: ["scanner-history", user?.id, eventId], type: "inactive" });
  }, [client, user?.id, eventId, forbidden, rosterTotals]);
  const offline = connected === false || isConnectivityError(history.error);
  const pages = forbidden || missingHistory ? undefined : history.data?.pages;
  const groups = studioCheckInGroups(language, pages?.[0]);
  const filterTitle = pages?.[0]?.archived
    ? (language === "ro" ? "Istoric intrări" : "Past entry log")
    : (language === "ro" ? "Intrări" : "Check-ins");
  const selection = studioFilterSelection(groups, values);
  const filterSummary = selection.filter(option => option.key !== "scope").map(option => option.label).join(" · ");
  const scans = useMemo(() => {
    const seen = new Set<string>();
    return (pages ?? [])
      .flatMap((page) => page.scans)
      .filter((scan) => {
        if (seen.has(scan.ticketId)) return false;
        seen.add(scan.ticketId);
        return true;
      });
  }, [pages]);
  const total = pages?.[0]?.totalScans;
  const eventDate =
    startTime && Number.isFinite(Date.parse(startTime))
      ? new Date(startTime).toLocaleDateString(journal ? language==="ro" ? "ro-RO" : "en-GB" : language, { ...(journal&&{timeZone:"Europe/Bucharest"}),day:"numeric",month:"short"})
      : "";
  const loadMore = () => {
    if (history.hasNextPage && !history.isFetching && !history.isError && !offline && !forbidden)
      void history.fetchNextPage();
  };
  const back = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.replace("Scanner", { eventId });
  };
  const retry = () => {
    void history.refetch();
  };
  if(route.params.studio && section === "tickets" && user && token && uuid.test(eventId)) {
    return <FlowRoster key={user.id + ":" + eventId} userId={user.id} token={token} eventId={eventId}
      active={active && connected !== false} title={eventTitle} exit={back}
      startTime={startTime} locationName={route.params.locationName} bannerUrl={route.params.bannerUrl}
      history={() => setSection("history")} scan={route.params.fromCamera ? back : undefined} onTotals={setRosterTotals}/>;
  }
  return (
    <View testID="scanner-history-screen" style={[s.screen, { paddingTop: page.top }]}>
      <View style={s.body}>
        <View style={[s.header, { paddingHorizontal: page.gutter }]}>
          <View style={s.row}>
            <GlassPressable
              fallback={Pressable}
              testID="scanner-history-back"
              accessibilityRole="button"
              accessibilityLabel={copy("common.back")}
              onPress={back}
              style={s.back}
            >
              <ActionIcon name="back" size={20} color={colors.text} />
            </GlassPressable>
            <View style={{ flex: 1, gap: 2 }}>
              <Text accessibilityRole="header" style={s.heading}>
                {journal ? (language==="ro" ? "Istoric intrări" : "Entry history") : labels.entries}
              </Text>
              <Text style={s.event} numberOfLines={1}>
                {eventTitle || copy("validation.scansForEvent")}
                {eventDate && "  ·  " + eventDate}
              </Text>
            </View>
            {!!user && !forbidden && hasCameraReturn(eventId) && (
              <GlassPressable
                fallback={Pressable}
                testID="scanner-history-camera"
                accessibilityRole="button"
                accessibilityLabel={labels.scan}
                style={s.back}
                onPress={() => {
                  requestCameraReturn(eventId);
                  back();
                }}
              >
                <ScanLine size={20} color="white" />
              </GlassPressable>
            )}
          </View>
          {!!user && !forbidden && !journal && (
            <>
              <View testID="scanner-entries-switch" style={s.switch}>
                {(["history", "tickets"] as const).map((value) => {
                  const label = value === "history" ? labels.scanned : labels.all;
                  const count =
                    value === "history"
                      ? scope === "all" && !filterSummary && section === "history"
                        ? (total ?? totals?.totalScanned)
                        : totals?.totalScanned
                      : totals?.totalTickets;
                  return (
                    <Pressable
                      key={value}
                      testID={"scanner-entries-" + value}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: section === value }}
                      style={[s.tab, section === value && s.currentTab]}
                      onPress={() => {
                        setSection(value);
                        setQuery("");
                      }}
                    >
                      <Text style={[s.tabLabel, section === value && { color: "white" }]}>{label}</Text>
                      {count != null && (
                        <Text style={[s.muted, section === value && { color: colors.accent }]}>{count}</Text>
                      )}
                    </Pressable>
                  );
                })}
              </View>
              <View style={s.search}>
                <Search size={18} color={colors.accent} />
                <FormInput
                  testID="scanner-roster-query"
                  variant="bare"
                  value={query}
                  onChangeText={(value) => {
                    setQuery(value);
                    setSection("tickets");
                  }}
                  editable={connected !== false}
                  placeholder={labels.search}
                  accessibilityLabel={labels.search}
                  placeholderTextColor={colors.muted}
                  maxLength={64}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  spellCheck={false}
                  style={{ minWidth: 0, flex: 1, minHeight: 48, color: "white", fontSize: 16 }}
                />
              </View>
            </>
          )}
        </View>
        {!user || !token || forbidden ? (
          <Feedback title={copy("scanner.sessionUnavailable")} />
        ) : !uuid.test(eventId) ? (
          <Feedback title={copy("feedback.loadFailed")} />
        ) : section === "tickets" ? (
          <TicketRegistry
            key={user.id + eventId}
            eventId={eventId}
            query={query}
            token={token}
            active={active && connected !== false}
            userId={user.id}
            onTotals={setRosterTotals}
          />
        ) : (
          <>
            <View style={s.summary}>
              <Text style={[s.ticketType, { fontSize: 18 }]}>
                {language === "ro" ? "Ultimele intrări" : "Latest entries"}
              </Text>
              <Text style={s.muted}>{filterSummary || groups.at(-1)?.label}</Text>
            </View>
            <View
              style={[s.row, { paddingHorizontal: 20, flexWrap: "wrap", gap: 8 }]}
              testID="scanner-history-switch"
            >
              {(["all", "mine"] as const).map((value) => (
                <Pressable
                  key={value}
                  testID={"scanner-history-tab-" + value}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: value === scope }}
                  onPress={() => setCriteria(changeHistoryScope(criteria, value))}
                  style={[s.row, { gap: 5, minHeight: 44 },journal && {flexGrow:1,justifyContent:"center",paddingHorizontal:6,borderRadius:24,backgroundColor:value===scope?"#303035":"#1d1d1f"}]}
                >
                  <Text style={[s.muted, scope === value && { color: "white", fontWeight: "600" }]}>
                    {copy(value === "all" ? "validation.historyAll" : "validation.historyMine")}
                  </Text>
                  {value === scope && (
                    <Text testID="scanner-history-total" style={s.muted}>
                      {total ?? "–"}
                    </Text>
                  )}
                </Pressable>
              ))}
              <View style={{ marginLeft: "auto", flexDirection: "row" }}>
                <StudioFilterButton ref={anchor} id="scanner-history-filters" icon={SlidersHorizontal}
                  label={copy("common.filters")} badge={selection.length} onPress={() => setFilterOpen(true)} />
                <IconButton
                  label={copy("validation.historyRefresh")}
                  onPress={() => range.until ? setCriteria(studioHistoryCriteria(values)) : retry()}
                  disabled={connected === false || history.isFetching}
                >
                  {history.isFetching && !history.isFetchingNextPage ? (
                    <ActivityIndicator size="small" color={colors.accent} />
                  ) : (
                    <RefreshCw size={16} color={colors.muted} />
                  )}
                </IconButton>
              </View>
            </View>
            {filterOpen && <StudioFilterPanel anchor={anchor} title={filterTitle}
              groups={groups} values={values} count={() => null}
              onApply={draft => setCriteria(studioHistoryCriteria(draft))}
              onClose={() => {
                setFilterOpen(false);
                requestAnimationFrame(() => anchor.current?.focus());
              }} />}
            {offline && (
              <View testID="scanner-history-offline" style={s.offline}>
                <WifiOff size={15} color={colors.muted} />
                <Text style={[s.muted, { flex: 1 }]}>
                  {copy(pages ? "validation.historyOfflineCached" : "validation.historyOffline")}
                </Text>
              </View>
            )}
            <FlatList<HistoryScan>
              key={JSON.stringify([scope, range])}
              testID="scanner-history-list"
              data={scans}
              keyExtractor={(scan) => scan.ticketId}
              renderItem={({ item }) => <ScanRow scan={item} journal={journal} />}
              style={journal ? [phonePanel,{marginHorizontal:20,flexGrow:0,flexShrink:1}] : {flex:1}}
              contentContainerStyle={{
                paddingHorizontal: journal?16:20,
                paddingBottom: Math.max(24, page.bottom + 16),
              }}
              showsVerticalScrollIndicator={false}
              initialNumToRender={12}
              onEndReached={loadMore}
              onEndReachedThreshold={0.5}
              {...webListScrollProps(loadMore)}
              ListEmptyComponent={
                history.isPending && !offline ? (
                  <Loading />
                ) : history.isError && !offline ? (
                  <Feedback
                    title={copy(forbidden ? "scanner.sessionUnavailable" : "feedback.loadFailed")}
                    retry={retry}
                  />
                ) : offline ? undefined : (
                  <View style={s.empty}>
                    <View style={s.emptyIcon}>
                      <History size={25} color={colors.accent} />
                    </View>
                    <Text style={s.emptyTitle}>{filterSummary ? copy("studioFlow.filter.noResults")
                      : copy(scope === "all" ? "validation.noTeamScansYet" : "validation.noScansYet")}</Text>
                    <Text style={[s.muted, { textAlign: "center" }]}>
                      {copy(filterSummary ? "validation.historySyncedOnly" : scope === "all" ? "validation.historyEmptyAll" : "validation.historyEmptyMine")}
                    </Text>
                  </View>
                )
              }
              ListFooterComponent={
                history.isFetchingNextPage ? (
                  <Loading />
                ) : scans.length ? (
                  <>
                    {history.isError && !offline && (
                      <Feedback
                        compact
                        title={copy("feedback.loadFailed")}
                        retry={() => {
                          if (history.isFetchNextPageError) void history.fetchNextPage();
                          else retry();
                        }}
                      />
                    )}
                    <Text style={s.footnote}>{copy("validation.historySyncedOnly")}</Text>
                  </>
                ) : undefined
              }
            />
          </>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  body: { flex: 1, width: "100%", maxWidth: 680, alignSelf: "center" },
  header: { paddingHorizontal: 20, paddingBottom: 16, gap: 12 },
  switch: {
    marginTop: 8,
    flexDirection: "row",
    backgroundColor: "#101012",
    borderWidth: 1,
    borderColor: "#ffffff1a",
    padding: 3,
    borderRadius: 26,
  },
  tab: {
    flex: 1,
    minHeight: 44,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "transparent",
  },
  currentTab: { backgroundColor: colors.profilePanel, borderColor: "#ffffff1a" },
  search: {
    backgroundColor: "#121214",
    paddingHorizontal: 16,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#101012",
    borderColor: "#ffffff1a",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { fontSize: 26, fontWeight: "700", letterSpacing: -0.8, color: colors.text },
  event: { fontSize: 13, lineHeight: 20, color: colors.muted },
  tabLabel: { fontSize: 14, fontWeight: "700", flexShrink: 1, textAlign: "center", color: colors.muted },
  summary: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  check: {
    height: 40,
    width: 40,
    borderRadius: 20,
    backgroundColor: "#101012",
    alignItems: "center",
    justifyContent: "center",
  },
  ticketType: { color: colors.text, fontSize: 16, fontWeight: "700", lineHeight: 20 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 18 },
  ticketId: { color: "#797982", fontSize: 10, lineHeight: 15 },
  offline: { flexDirection: "row", gap: 8, marginHorizontal: 20, paddingBottom: 16, alignItems: "center" },
  empty: { alignItems: "center", paddingVertical: 48, paddingHorizontal: 20, gap: 12 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#ff004414",
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { fontSize: 16, fontWeight: "600", color: colors.text, textAlign: "center" },
  footnote: {
    color: "#797982",
    fontSize: 11,
    lineHeight: 17,
    textAlign: "center",
    paddingHorizontal: 12,
    paddingVertical: 20,
  },
});

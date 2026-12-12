import { useReducedMotionPreference } from "../ui/useReducedMotionPreference";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Animated, Easing, Keyboard, Platform, Pressable, StyleSheet, View } from "react-native";
import { FlowPurchases } from "./FlowPurchases";
import { FlowProfile } from "./FlowProfile";
import { FlowInvoicing } from "./FlowInvoicing";
import { FlowPromotions } from "./FlowPromotions";
import { FlowFinance } from "./FlowFinance";
import { FlowDocuments } from "./FlowDocuments";
import { FlowManage } from "./FlowManage";
import { FlowEditor } from "./FlowEditor";
import { FlowTeam } from "./FlowTeam";
import { FlowDesk } from "./FlowDesk";
import { FlowOffline } from "./FlowOffline";
import { FlowReports } from "./FlowReports";
import { FlowEdition } from "./FlowEdition";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { studioHome, type StudioFlowTab } from "@packages/app-core/studio/flow";
import { useOperations, accessLost } from "./useOperations";
import { FlowHub } from "./FlowHub";
import { useAuth } from "../auth/AuthProvider";
import { dashboardApi } from "../dashboard/common";
import { useDashboardPolling } from "../dashboard/useDashboardPolling";
import { useEventClock } from "../data/useEventClock";
import { offlinePackageStatus } from "../scanner/preparation";
import { offlineScanner } from "../scanner/runtime";
import { Text } from "../ui/Text";
import { Loading } from "../ui/common";
import { AppModal } from "../ui/AppModal";
import { FlowScanner } from "./FlowScanner";
import { FlowEvents } from "./FlowEvents";
import { FlowDock, useFlowText } from "./FlowControls";
import { FlowHome, EditionPicker, type FlowTarget } from "./FlowHome";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { DashboardScreen } from "../dashboard/DashboardScreen";
import type { StudioPage } from "../dashboard/studioNavigation";

type FlowProps = { initialEventId?: string; initialFilter?: string; close: () => void; admin?: () => void };
type Destination = StudioPage | "stripe" | "documents" | "manage" | "scans" | "social" | "offline" | "team";
type Detail = {
  page: Destination;
  template?: boolean;
  initialStep?: "details" | "tickets" | "lineup";
  id?: string;
  collection?: "buyer" | "commission" | "promotion";
  parent?: Detail;
};

export function StudioFlow({ initialEventId, initialFilter, close, admin }: FlowProps) {
  const { user } = useAuth("account");
  const { t } = useFlowText();
  const [loaded, fontError] = useFonts({ Anton: require("../../assets/Anton-Regular.ttf") });
  const focused = useIsFocused();
  const [tab, setTab] = useState<StudioFlowTab>("home");
  const [catalogFilter, setCatalogFilter] = useState(initialFilter);
  const [picked, pick] = useState(initialEventId);
  const [picker, showPicker] = useState(false);
  const [detail, setDetail] = useState<Detail>();
  const [keyboard, setKeyboard] = useState(false);
  const active = focused && !detail;
  const { wide, width } = useFlowLayout();
  const reduced = useReducedMotionPreference();
  const last = useRef<Detail | undefined>(undefined);
  const offset = useRef(new Animated.Value(0)).current;
  const [hubVisited, rememberHub] = useState(false);
  useEffect(() => {
    if (tab === "studio") rememberHub(true);
  }, [tab]);
  useLayoutEffect(() => {
    const previous = last.current;
    last.current = detail;
    if (wide || reduced || previous === detail) {
      offset.setValue(0);
      return;
    }
    const back = previous !== undefined && previous.parent === detail;
    offset.setValue(back ? -Math.min(width * 0.24, 104) : width);
    const transition = Animated.timing(offset, {
      toValue: 0,
      duration: back ? 220 : 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    });
    transition.start();
    return () => transition.stop();
  }, [detail, reduced, wide, width, offset]);
  const navigation = useNavigation<any>();
  const statsActive = active && (tab === "home" || (tab === "studio" && wide));
  const push = (page: Destination, id?: string) => setDetail((parent) => ({ page, id, parent }));
  const pop = () => setDetail((current) => current?.parent);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboard(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const events = useQuery({
    queryKey: ["dashboard", user?.id, "/dashboard/events"],
    enabled: active,
    retry: (attempt, error) => !accessLost(error) && attempt < 1,
    queryFn: ({ signal }) => dashboardApi.events(signal),
  });
  const visible = accessLost(events.error) ? undefined : events.data;
  const list = visible ?? [];
  const current = Date.now();
  const boundary = list.reduce((next, e) => {
    const start = Date.parse(e.startTime),
      end = Date.parse(e.endTime);
    return Math.min(next, start > current ? start : Infinity, end > current ? end : Infinity);
  }, Infinity);
  const now = useEventClock(undefined, boundary);
  const { featured, live, mode, drafts } = studioHome(list, picked, now);
  const id = featured?.id;
  const isLive = mode === "live";
  const selected = detail?.id ? list.find((item) => item.id === detail.id) : undefined;
  const prepareFor = detail?.page === "event" ? selected : featured;
  useDashboardPolling(events.refetch, active, 60000);
  const ops = useOperations(id, statsActive && (isLive || mode === "upcoming"), isLive);
  const prepared = useQuery({
    queryKey: ["studio-offline-ready", user?.id, prepareFor?.id],
    enabled:
      ((statsActive && mode === "upcoming") || (focused && detail?.page === "event")) &&
      !!prepareFor?.id &&
      !prepareFor?.externalTicketUrl,
    queryFn: async () => {
      const state = await offlineScanner.state(user!.id, prepareFor!.id);
      return offlinePackageStatus(state, Date.now()) === "ready";
    },
  });
  const back = useStudioBack(!detail, () => {
    if (picker) showPicker(false);
    else if (tab !== "home") setTab("home");
  });
  const open = (page: FlowTarget) => {
    if (page === "history") {
      setCatalogFilter("completed");
      return setTab("events");
    }
    setDetail({ page, id: page === "new" ? undefined : id });
  };
  const switcher = <EditionPicker count={live.length} show={() => showPicker(true)} />;
  const account = user?.username || t("account");
  const retry = () => void events.refetch();
  const detailDock = !keyboard && (
    <FlowDock
      tab={tab}
      select={(next) => {
        setTab(next);
        setDetail(undefined);
      }}
      account={account}
      onAccount={() => push("profile")}
    />
  );
  if (!loaded && !fontError) return <Loading />;
  return (
    <StudioBackBoundary studioRoot enabled={!detail} {...back}>
      <Animated.View
        style={{ flex: 1, backgroundColor: c.bg, transform: [{ translateX: offset }] }}
        testID="studio-flow"
      >
        <View style={{ flex: 1, display: detail ? "none" : "flex" }}>
          {(tab === "studio" || hubVisited) && (
            <View style={{ flex: 1, display: tab === "studio" ? "flex" : "none" }}>
              <FlowHub
                account={account}
                mode={mode}
                event={featured}
                live={live}
                draftCount={drafts.length}
                data={ops.data}
                prepared={prepared.data}
                open={(page) => push(page, page === "edit" || page === "event" ? id : undefined)}
                close={close}
                admin={admin}
                onEvents={() => setTab("events")}
                onEvent={(id) => push("event", id)}
                onPrepare={open}
              />
            </View>
          )}
          {tab !== "studio" && events.isPending ? (
            <Loading />
          ) : tab !== "studio" && events.isError && !visible ? (
            <Pressable onPress={retry} accessibilityRole="button" testID="flow-retry" style={s.center}>
              <Text style={s.ink}>
                {t("loadError")} · {t("retry")}
              </Text>
            </Pressable>
          ) : (
            <View style={{ flex: 1, display: tab === "home" ? "flex" : "none" }}>
              <FlowHome
                event={featured}
                mode={mode}
                data={ops.data}
                retry={() => void ops.refetch()}
                error={ops.isError}
                open={open}
                prepared={prepared.data}
                history={list.length > 0}
                switcher={switcher}
              />
            </View>
          )}
          {visible && (
            <View style={{ flex: 1, display: tab === "events" ? "flex" : "none" }}>
              <FlowEvents
                key={catalogFilter}
                events={list}
                now={now}
                active={active && tab === "events"}
                initialFilter={catalogFilter}
                onCreate={() => setDetail({ page: "new" })}
                onEvent={(id) => setDetail({ page: "event", id })}
                onEditDraft={(id) => setDetail({ page: "edit", id })}
                onUnclaimed={(id) => setDetail({ page: "wardrobe", id })}
              />
            </View>
          )}
          {!keyboard && (
            <FlowDock
              tab={tab}
              select={setTab}
              account={account}
              onAccount={() => setDetail({ page: "profile" })}
              switcher={
                tab === "home" && live.length > 1 ? (
                  <EditionPicker plain count={live.length} show={() => showPicker(true)} />
                ) : null
              }
            />
          )}
        </View>
        {picker && (
          <AppModal open onClose={() => showPicker(false)} title={t("choose")}>
            {live.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected: item.id === id }}
                testID={"flow-event-" + item.id}
                onPress={() => {
                  pick(item.id);
                  showPicker(false);
                }}
                style={{ minHeight: 50, justifyContent: "center", gap: 4 }}
              >
                <Text style={[s.ink, item.id === id && { color: c.pink }]}>{item.title}</Text>
                <Text style={{ color: c.muted }}>
                  {item.locationName} ·{" "}
                  {new Date(item.startTime).toLocaleTimeString("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "Europe/Bucharest",
                  })}
                </Text>
              </Pressable>
            ))}
          </AppModal>
        )}
        {detail?.page === "event" && selected ? (
          <FlowEdition
            key={selected.id}
            event={selected}
            active={focused}
            prepared={prepared.data}
            dock={detailDock}
            exit={pop}
            open={(page) => push(page === "event" ? "manage" : page, selected.id)}
            onTemplate={() =>
              setDetail((parent) => ({ page: "new", id: selected.id, template: true, parent }))
            }
            onCloakroomTeam={() => push("team", selected.id)}
            onUnclaimed={() => push("wardrobe", selected.id)}
            onLive={() => {
              pick(selected.id);
              setTab("home");
              setDetail(undefined);
            }}
            onTickets={() =>
              navigation.navigate("ScannerHistory", {
                studio: true,
                eventId: selected.id,
                eventTitle: selected.title,
                startTime: selected.startTime,
                locationName: selected.locationName,
                bannerUrl: selected.bannerUrl,
                initialSection: "tickets",
              })
            }
          />
        ) : (detail?.page === "social" || detail?.page === "scans") && selected ? (
          <FlowReports
            key={selected.id}
            page={detail.page}
            event={selected}
            dock={detailDock}
            exit={pop}
            open={(page) => push(page, selected.id)}
          />
        ) : (detail?.page === "new" && !detail.id) ||
          ((detail?.page === "edit" || detail?.template) && selected) ? (
          <FlowEditor
            key={detail.page + detail.id}
            event={selected}
            events={list}
            active={focused}
            template={detail.template}
            initialStep={detail.initialStep}
            exit={pop}
            open={(page) =>
              page === "event" && detail.parent?.page === "manage"
                ? pop()
                : push(page === "event" ? "manage" : page, detail.id)
            }
            onSaved={(savedId) => {
              pick(savedId);
              setDetail((parent) => (parent?.page === "edit" ? parent.parent : undefined));
              void events.refetch();
            }}
          />
        ) : detail?.page === "manage" && selected ? (
          <FlowManage
            key={selected.id}
            event={selected}
            active={focused}
            exit={pop}
            open={(page, initialStep) =>
              page === detail.parent?.page
                ? pop()
                : setDetail((parent) => ({ page, id: selected.id, initialStep, parent }))
            }
          />
        ) : detail?.page === "team" && selected ? (
          <FlowTeam
            key={selected.id}
            event={selected}
            active={focused}
            exit={pop}
            dock={detailDock}
            open={(page) => (page === detail.parent?.page ? pop() : push(page, selected.id))}
          />
        ) : detail?.page === "purchases" ? (
          <FlowPurchases
            exit={pop}
            dock={detailDock}
            active={focused}
            open={(page) => (page === detail.parent?.page ? pop() : push(page))}
            onOverview={() => {
              setTab("studio");
              setDetail(undefined);
            }}
          />
        ) : detail?.page === "profile" ? (
          <FlowProfile
            account={account}
            exit={pop}
            close={close}
            admin={admin}
            dock={detailDock}
            active={focused}
            open={(page) => (page === detail.parent?.page ? pop() : push(page))}
            overview={() => {
              setTab("studio");
              setDetail(undefined);
            }}
          />
        ) : detail?.page === "invoicing" ? (
          <FlowInvoicing
            exit={pop}
            dock={detailDock}
            active={focused}
            onDocuments={(collection) => setDetail((parent) => ({ page: "documents", collection, parent }))}
            open={(page) => (page === detail.parent?.page ? pop() : push(page))}
            onOverview={() => {
              setTab("studio");
              setDetail(undefined);
            }}
          />
        ) : detail?.page === "promotions" ? (
          <FlowPromotions
            exit={pop}
            dock={detailDock}
            active={focused}
            events={list}
            eventId={detail.id}
            open={(page) => (page === detail.parent?.page ? pop() : push(page))}
            onOverview={() => {
              setTab("studio");
              setDetail(undefined);
            }}
          />
        ) : detail?.page === "finance" ? (
          <FlowFinance
            exit={pop}
            dock={detailDock}
            active={focused}
            events={list}
            eventId={detail.id}
            initialPage={detail.parent?.page === "manage" ? "refunds" : undefined}
            open={(page) => (page === detail.parent?.page ? pop() : push(page))}
            onOverview={() => {
              setTab("studio");
              setDetail(undefined);
            }}
            onDocuments={(collection) => setDetail((parent) => ({ page: "documents", collection, parent }))}
            onStripe={() => push("stripe")}
          />
        ) : detail?.page === "documents" ? (
          <FlowDocuments
            collection={detail.collection}
            exit={pop}
            dock={detailDock}
            active={focused}
            events={list}
            open={(page) => (page === detail.parent?.page ? pop() : push(page))}
            onOverview={() => {
              setTab("studio");
              setDetail(undefined);
            }}
          />
        ) : detail?.page === "wardrobe" && detail.id ? (
          <FlowDesk
            key={detail.id}
            id={detail.id}
            exit={pop}
            dock={detailDock}
            team={() => push("team", detail.id)}
          />
        ) : detail?.page === "offline" && detail.id ? (
          <FlowOffline key={detail.id} id={detail.id} exit={pop} />
        ) : detail?.page === "scanner" && detail.id ? (
          <FlowScanner id={detail.id} exit={pop} offlineAccess={() => push("offline", detail.id)} />
        ) : (
          detail &&
          (detail.page === "social" ||
          detail.page === "scans" ||
          detail.page === "event" ||
          detail.page === "manage" ||
          detail.page === "team" ||
          detail.page === "edit" ||
          detail.page === "new" ? (
            <Pressable style={s.center} onPress={pop} accessibilityRole="button">
              <Text style={s.ink}>
                {t("edition.denied")} · {t("goBack")}
              </Text>
            </Pressable>
          ) : (
            <DashboardScreen
              key={detail.page + detail.id}
              initialSection={
                detail.page === "stripe" ? "finance" : detail.page === "offline" ? "scanner" : detail.page
              }
              onDocuments={(collection) => setDetail((parent) => ({ page: "documents", collection, parent }))}
              initialEventId={detail.id}
              initialEventFilter={initialFilter}
              onClose={close}
              onExitModule={pop}
              onOrders={() => push("purchases")}
              onTickets={() => push("purchases")}
              onProfileSettings={() => push("profile")}
              onPublicProfile={close}
              onScanner={() => push("scanner", detail.id)}
            />
          ))
        )}
      </Animated.View>
    </StudioBackBoundary>
  );
}
const s = StyleSheet.create({
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  ink: { color: c.ink, fontSize: 16, fontWeight: "600" },
});

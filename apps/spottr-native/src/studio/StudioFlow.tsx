import { MobileEventContext } from "./MobileEventNav";
import React, { useEffect, useState } from "react";
import { Keyboard, Platform, Pressable, StyleSheet, View } from "react-native";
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
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { editionPage, studioWorkspace, workspaceOptions, type WorkspacePage } from "@packages/app-core/studio/workspace";
import { studioEdition, studioHome } from "@packages/app-core/studio/flow";
import { invoiceCollection } from "@packages/app-core/studio/documents";
import { useOperations, accessLost } from "./useOperations";
import { useAuth } from "../auth/AuthProvider";
import { dashboardApi } from "../dashboard/common";
import { useDashboardPolling } from "../dashboard/useDashboardPolling";
import { useEventClock } from "../data/useEventClock";
import { offlinePackageStatus } from "../scanner/preparation";
import { offlineScanner } from "../scanner/runtime";
import { Text } from "../ui/Text";
import { EventImage, Loading } from "../ui/common";
import { AppModal } from "../ui/AppModal";
import { FlowScanner } from "./FlowScanner";
import { FlowEvents } from "./FlowEvents";
import { useFlowText } from "./FlowControls";
import { GateSelector } from "./GateSelector";
import { FlowDock, type StudioMobileTab } from "./FlowDock";
import { StudioTabPane } from "./StudioTabPane";
import { FlowHome, EditionPicker, type FlowTarget } from "./FlowHome";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { StudioBackBoundary, useStudioAction, useStudioBack } from "../dashboard/StudioBack";
import { useStudioDesktop } from "./useStudioDesktop";
import { SettingsBackHost } from "./SettingsBack";
import { StudioStack, type Detail, type StudioScene } from "./StudioStack";
import { RailLock, StudioRail, type RailTarget } from "./StudioRail";
import { StudioPicker } from "./StudioPicker";
import { StudioService } from "./StudioService";
import type { StudioSection } from "./studioEntry";

type FlowProps = {
  initialSection?: StudioSection;
  campaignId?: string;
  returning?: boolean;
  initialEventId?: string;
  initialFilter?: string;
  close: () => void;
  admin?: () => void;
};
type Destination = Detail["page"];

function entry(section: FlowProps["initialSection"], id?: string): { tab: StudioMobileTab; detail?: Detail } {
  if (!section || section === "overview") return { tab: "home" };
  if (section === "profile") return { tab: "studio" };
  if (section === "events" || section === "studio") return { tab: section };
  if (section === "template") return { tab: "events", detail: { page: "new", id, template: true } };
  if (section === "method") return id ? { tab: "events", detail: { page: "social", id, method: true } } : { tab: "events" };
  if (!id && section === "scanner") return { tab:"scan" };
  if (!id && [ "offline", "wardrobe", "team", "event", "manage", "edit", "social", "scans"].includes(section))
    return { tab: "events" };
  const eventPage = section === "event" || section === "edit" || section === "new";
  return { tab: eventPage ? "events" : "studio", detail: { page: section, id: section === "new" ? undefined : id } };
}

export function StudioFlow(props: FlowProps) {
  const desktop = useStudioDesktop();
  const [start] = useState(() => {
    const route = entry(props.initialSection, props.initialEventId);
    if (Platform.OS === "web" && route.detail && (desktop || ["event", "manage", "team", "finance", "edit"].includes(route.detail.page))) {
      const params = new URLSearchParams(window.location.search);
      route.detail.section = params.get(route.detail.page === "finance" ? "view" : "section") || undefined;
      if (!desktop && (route.detail.page==="event" || route.detail.page==="manage")) {
        const section = params.get("view") || route.detail.section;
        if (section==="social" || section==="method") {
          route.detail = {page:"social",id:route.detail.id,method:section==="method"};
        } else route.detail.section=section;
      }
      if (route.detail.page === "promotions" && !props.campaignId) {
        route.detail.receipt = params.get("receipt") || undefined;
      }
      if (route.detail.page === "documents" || (route.detail.page === "finance" && route.detail.section === "invoices")) {
        route.detail.collection = invoiceCollection(params.get("collection"));
      }
      const step = params.get("step");
      if (route.detail.page === "edit" && (step === "lineup" || step === "tickets" || step === "details" || step === "date")) {
        route.detail.initialStep = step;
      }
    }
    return route;
  });
  const [tab, selectTab] = useState<StudioMobileTab>(start.tab);
  const [hubVisited, rememberHub] = useState(start.tab === "studio");
  const setTab = React.useCallback((next: StudioMobileTab) => {
    if (next === "studio") rememberHub(true);
    selectTab(next);
  }, []);
  const [scanVisited, visitScan] = useState(start.tab === "scan");
  useEffect(() => { if (tab === "scan") visitScan(true); }, [tab]);
  const [picked, pick] = useState(props.initialEventId);
  const [loaded, fontError] = useFonts({ Anton: require("../../assets/Anton-Regular.ttf") });
  if (!loaded && !fontError) return <Loading />;
  return (
    <SettingsBackHost>
      <StudioStack initial={start.detail} tab={tab} selectTab={setTab} render={scene => (
        <StudioPane {...props} {...scene} tab={tab} hubVisited={hubVisited} scanVisited={scanVisited} setTab={scene.selectTab ?? setTab} picked={picked} pick={pick} />
      )} />
    </SettingsBackHost>
  );
}

type PaneProps = FlowProps & StudioScene & {
  tab: StudioMobileTab;
  hubVisited: boolean;
  scanVisited: boolean;
  setTab(tab: StudioMobileTab): void;
  picked?: string;
  pick(id: string): void;
};

function StudioPane({
  initialFilter, close, admin, detail, hidden, push: show, section, pop, root, replace, tab, hubVisited, scanVisited, setTab, picked, pick, campaignId, returning,
}: PaneProps) {
  const { user } = useAuth("account");
  const { t, language } = useFlowText();
  const focused = useIsFocused() && !hidden;
  const [catalogFilter, setCatalogFilter] = useState(initialFilter);
  const [picker, showPicker] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const active = focused && !detail;
  const { wide } = useFlowLayout();
  const [locked, lock] = useState(false);
  const desktop = useStudioDesktop();
  const railVisible = desktop || (wide && !["scanner", "offline", "new", "edit"].includes(detail?.page ?? ""));
  const navigation = useNavigation<any>();
  const statsActive = active && tab === "home";
  const push = (page: Destination, id?: string) => show({ page, id });
  useEffect(() => {
    // The iOS keyboard overlays the dock. Keep it mounted during dismissal.
    if (Platform.OS === "ios") return;
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboard(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const needsEvents = detail && ["event", "wardrobe", "manage", "team", "scans", "social", "edit", "new", "promotions", "finance", "documents"].includes(detail.page);
  const events = useQuery({
    queryKey: ["dashboard", user?.id, "/dashboard/events"],
    enabled: active || (focused && (railVisible || !!needsEvents)),
    staleTime: 30000,
    retry: (attempt, error) => !accessLost(error) && attempt < 1,
    queryFn: ({ signal }) => dashboardApi.events(signal),
  });
  const visible = accessLost(events.error) ? undefined : events.data;
  const list = React.useMemo(() => visible ?? [], [visible]);
  const deadlines = React.useMemo(() => list.flatMap(event => [
    Date.parse(event.startTime), Date.parse(event.endTime),
  ]), [list]);
  const current = Date.now();
  const boundary = deadlines.reduce((next, time) => time > current && time < next ? time : next, Infinity);
  const now = useEventClock(undefined, boundary);
  const { featured, live, mode, upcoming } = React.useMemo(() => studioHome(list, picked, now), [list, picked, now]);
  const id = featured?.id;
  const isLive = mode === "live";
  const selected = detail?.id ? list.find((item) => item.id === detail.id) : undefined;
  const routed = detail && ["event", "manage", "team", "scans", "wardrobe", "edit", "scanner", "offline", "social"].includes(detail.page) ? detail.id : undefined;
  const owned = React.useMemo(() => visible?.filter(event => event.organizerId === user?.id) ?? [], [visible, user?.id]);
  const workspace = React.useMemo(() => studioWorkspace(owned, routed, picked, featured, now),
    [owned, routed, picked, featured, now]);
  const options = React.useMemo(() => workspaceOptions(owned, language,desktop?undefined:now), [owned, language, desktop, now]);
  const activeEvent = workspace.current?.id;
  const mobileEdition = !wide && workspace.current && workspace.current.id === routed
    ? studioEdition(workspace.current, now) : undefined;
  useEffect(() => {
    if (focused && routed && activeEvent === routed && picked !== routed) pick(routed);
  }, [focused, routed, activeEvent, pick, picked]);
  const history = (initialSection: "tickets" | "history") => {
    if (!selected || !navigation.isFocused()) return;
    navigation.navigate("ScannerHistory", {
      studio: true, eventId: selected.id, eventTitle: selected.title,
      startTime: selected.startTime, locationName: selected.locationName,
      bannerUrl: selected.bannerUrl, initialSection,
    });
  };
  const prepareFor = detail?.page === "event" ? selected : featured;
  useDashboardPolling(events.refetch, active, 60000);
  const ops = useOperations(id, statsActive && (isLive || mode === "upcoming"), isLive);
  const prepared = useQuery({
    queryKey: ["studio-offline-ready", user?.id, prepareFor?.id],
    staleTime: detail?.page === "event" && !desktop ? 0 : undefined,
    enabled:
      ((statsActive && mode === "upcoming") || (focused && detail?.page === "event")) &&
      !!prepareFor?.id &&
      !prepareFor?.externalTicketUrl,
    queryFn: async () => {
      const state = await offlineScanner.state(user!.id, prepareFor!.id);
      return {
        ready: offlinePackageStatus(state, Date.now()) === "ready",
        pending: (state.scans ?? []).filter(scan => scan.status === "pending").length,
      };
    },
  });
  const back = useStudioBack(!detail, () => {
    if (picker) showPicker(false);
    else if (tab !== "home") setTab("home");
  });
  const open = useStudioAction((page: FlowTarget) => {
    if (page === "history") {
      setCatalogFilter("completed");
      return setTab("events");
    }
    if (page === "event" && isLive && !wide) return show({ page, id, fromFeatured: true });
    push(page, page === "new" ? undefined : id);
  });
  const showEvents = useStudioAction(() => setTab("events"));
  const showEvent = useStudioAction((id: string) => push("event", id));
  const createEvent = useStudioAction(() => show({ page: "new" }));
  const editDraft = useStudioAction((id: string) => push("edit", id));
  const showUnclaimed = useStudioAction((id: string) => push("wardrobe", id));
  const showDocuments = useStudioAction(() => show(desktop ? { page: "finance", section: "invoices" } : { page: "documents" }));
  const openAccountPage = useStudioAction((page: Destination) => push(page, page === "team" ? id : undefined));
  const retryOperations = useStudioAction(() => void ops.refetch());
  const mobileSwitcher = React.useMemo(() =>
    <EditionPicker count={live.length} show={() => showPicker(true)} />, [live.length]);
  const switcher = desktop && live.length > 1 ?
    <View style={{width:220}}><StudioPicker eventPicker hideLabel testID="flow-picker" label={t("choose")} placeholder={t("choose")}
      value={id ?? ""} onChange={pick} options={live.map(item => ({ label:item.title, value:item.id,
        image:item.bannerUrl ?? undefined, subtitle:[item.locationName || item.city,t("live")].filter(Boolean).join(" · ") }))}/></View> :
    desktop ? null : mobileSwitcher;
  const account = user?.username || t("account");
  const retry = () => void events.refetch();
  const page = detail?.page;
  const phoneInvoices = !desktop && detail?.page === "finance" && detail.section === "invoices";
  const railTab: RailTarget = !page ? tab === "scan" ? "scans" : tab :
    page === "invoicing" ? "invoicing" :
    desktop && page === "purchases" ? "finance" :
    desktop && (page === "scanner" || page === "offline") ? "scans" :
    desktop && (page === "new" || page === "edit") ? "events" :
    page === "stripe" || page === "stripe-info" || detail.parent?.page === "stripe-info" || detail.parent?.page === "stripe" ||
      (detail.parent?.page === "finance" && page === "purchases") ? "finance" :
    page === "documents" ? (detail.parent?.page === "promotions" ? "promotions" : "finance") :
    page === "promotions" || page === "finance" || page === "team" || page === "wardrobe" || page === "scans" ? page :
    page === "event" || page === "manage" || page === "social" ? editionPage(detail.section) : "studio";
  function openWorkspace(target: WorkspacePage, eventId = activeEvent) {
    if (!eventId || (target === railTab && detail?.id === eventId && page !== "scanner" && page !== "offline" && !detail?.section)) return;
    if (target === "summary" || target === "tickets" || target === "guests") {
      section({ page: "event", id: eventId, section: target });
    } else section({ page: target, id: eventId });
  }
  return (
    <StudioBackBoundary studioRoot enabled={!detail} {...back}>
      <View style={{ flex: 1, backgroundColor: c.bg }} testID={detail ? "studio-detail" : "studio-flow"}>
        <View style={{ flex: 1, flexDirection: "row" }}>
          {railVisible && <StudioRail tab={railTab} locked={locked || !focused} account={account}
            select={target => { setTab(target); if (detail && !replace) root(); }}
            eventId={activeEvent} pages={workspace.pages} options={options}
            changeEvent={next => {
              const target = workspace.destination(next, railTab);
              if (target) openWorkspace(target, next);
            }}
            open={target => {
              if (target === "promotions" || target === "finance" || target === "invoicing") {
                if (page !== target) section({ page: target });
              } else openWorkspace(target);
            }} />}
          <RailLock.Provider value={lock}>
          <MobileEventContext.Provider value={routed && mobileEdition ? {
            id: routed, state: mobileEdition, pages: workspace.pages, options, editable: mobileEdition.editable, draft: mobileEdition.draft,
            open(target, next) {
              if (!focused || locked) return;
              if (target === "history") {
                if (next === routed && workspace.pages.includes("scans")) history("history");
                return;
              }
              if (target === "edit") {
                if (next === routed && mobileEdition.editable) show({ page: "edit", id: next });
                return;
              }
              if (target === "entries") {
                if (next !== routed && list.some(item => item.id === next)) show({page:"event",id:next,section:"entries"});
                return;
              }
              const page = workspace.destination(next, target);
              if (!page) return;
              if (page === "summary") show({page:"event", id:next});
              else if (page === "tickets" || page === "guests") show({page:"event",id:next,section:page});
              else show({page, id:next});
            },
          } : null}>
          <View style={{ flex: 1, minWidth: 0 }}>
          {!detail && <>
          {hubVisited && (
            <StudioTabPane visible={tab === "studio"} active={active}>
              <FlowProfile
                documents={showDocuments}
                account={account}
                tools={!!id && (isLive || mode === "upcoming") && !featured?.externalTicketUrl}
                open={openAccountPage}
                close={close}
                admin={admin}
              />
            </StudioTabPane>
          )}
          {tab !== "studio" && tab !== "scan" && events.isPending ? (
            <Loading />
          ) : tab !== "studio" && tab !== "scan" && events.isError && !visible ? (
            <Pressable onPress={retry} accessibilityRole="button" testID="flow-retry" style={s.center}>
              <Text style={s.ink}>
                {t("loadError")} · {t("retry")}
              </Text>
            </Pressable>
          ) : (
            <StudioTabPane visible={tab === "home"} active={active}>
              <FlowHome
                event={featured}
                upcoming={upcoming}
                onEvents={showEvents}
                onEvent={showEvent}
                mode={mode}
                data={ops.data}
                retry={retryOperations}
                error={ops.isError}
                open={open}
                prepared={prepared.data?.ready}
                history={list.length > 0}
                switcher={switcher}
              />
            </StudioTabPane>
          )}
          {visible && (
            <StudioTabPane visible={tab === "events"} active={active}>
              <FlowEvents
                key={catalogFilter}
                events={list}
                now={now}
                initialFilter={catalogFilter}
                onCreate={createEvent}
                onEvent={showEvent}
                onEditDraft={editDraft}
                onUnclaimed={showUnclaimed}
              />
            </StudioTabPane>
          )}
          {(tab==="scan" || scanVisited) && <StudioTabPane visible={tab==="scan"} active={active}>
            <GateSelector active={active && tab==="scan"} archive={owned}
              open={(id,offline)=>show({page:offline?"offline":"scanner",id})}
              history={showEvents}/>
          </StudioTabPane>}
          {!wide && !keyboard && <FlowDock enabled={focused && !picker} tab={tab} select={setTab} />}
          </>}
        {picker && (
          <AppModal presentation="sheet" open onClose={() => showPicker(false)} title={t("choose")}>
            {workspaceOptions(live, language, now).map(({value, label, subtitle, image}) => (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: value === id }}
                testID={"flow-event-" + value}
                onPress={() => {
                  pick(value);
                  showPicker(false);
                }}
                style={{ minHeight: 62, flexDirection: "row", alignItems: "center", gap: 12 }}
              >
                <EventImage uri={image} style={{width:50, height:40, borderRadius:9}} fadeIn={false} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[s.ink, value === id && { color: c.pink }]}>{label}</Text>
                  <Text style={{ color: c.muted }}>{subtitle}</Text>
                </View>
              </Pressable>
            ))}
          </AppModal>
        )}
        {needsEvents && !visible ? (
          events.isPending ? <Loading /> : (
            <View style={s.center}>
              <Pressable onPress={retry} accessibilityRole="button">
                <Text style={s.ink}>{t("loadError")} · {t("retry")}</Text>
              </Pressable>
              <Pressable onPress={pop} accessibilityRole="button" style={{ padding: 16 }}>
                <Text style={s.ink}>{t("goBack")}</Text>
              </Pressable>
            </View>
          )
        ) : selected && detail && (detail.page === "event" || detail.page === "manage" || (desktop && detail.page === "social" && !detail.method)) ? (
          <FlowManage
            key={selected.id} event={selected} active={focused} exit={pop} workspace prepared={prepared.data?.ready} pendingScans={prepared.data?.pending}
            onHistory={() => history("history")}
            visit={value => show({page:"event", id:selected.id,section:value})}
            initialSection={detail.page === "social" ? "social" : detail.section}
            list={() => { setTab("events"); if (!replace) root(); }}
            onSection={replace ? (value,remember) => replace({ ...detail, page: "event", section: value },remember) : undefined}
            onTemplate={() => show({ page: "new", id: selected.id, template: true })}
            open={(page, initialStep, section) => show({ page, id: selected.id, initialStep, section })}
          />
        ) : (detail?.page === "social" || detail?.page === "scans") && selected ? (
          <FlowReports
            key={selected.id}
            page={detail.page}
            list={() => { setTab("events"); if (!replace) root(); }}
            links={() => show({page:"team",id:selected.id,section:"temporary"})}
            initialMethod={detail.method}
            history={target=>target==='tickets'&&!desktop ? show({page:'event',id:selected.id,section:'find'}) : history(target)}
            event={selected}
            dock={null}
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
            fromPreparation={detail.section === "preparation"}
            exit={pop}
            open={(page) =>
              page === "event" && detail.parent?.page === "manage"
                ? pop()
                : push(page === "event" ? "manage" : page, detail.id)
            }
            onSaved={(savedId) => {
              pick(savedId);
              if (detail.page === "edit") pop();
              else root();
              void events.refetch();
            }}
          />
        ) : detail?.page === "team" && selected ? (
          <FlowTeam
            initialSection={detail.section}
            list={() => { setTab("events"); if (!replace) root(); }}
            key={selected.id}
            event={selected}
            active={focused}
            exit={pop}
            dock={null}
            open={(page) => (page === detail.parent?.page ? pop() : push(page, selected.id))}
          />
        ) : detail?.page === "purchases" ? (
          <FlowPurchases
            exit={pop}
            dock={null}
            active={focused}
          />
        ) : detail?.page === "invoicing" ? (
          <FlowInvoicing
            exit={pop}
            dock={null}
            active={focused}
            onDocuments={collection => show({ page: "finance", section: "invoices", collection })}
            open={(page) => {
              if (page === "profile") { setTab("studio"); if (!replace) root(); }
              else if (page === detail.parent?.page) pop();
              else push(page);
            }}
          />
        ) : detail?.page === "promotions" ? (
          <FlowPromotions
            key={detail.receipt ?? "campaigns"}
            receiptId={detail.receipt}
            onReceipt={replace ? receipt => show({ page: "promotions", receipt }) : undefined}
            returnCampaignId={detail.parent ? undefined : campaignId}
            exit={detail.receipt && !detail.parent && replace ? () => replace({ page: "promotions" }) : pop}
            dock={null}
            active={focused}
            events={list}
            eventId={detail.id}
          />
        ) : detail?.page === "documents" || phoneInvoices ? (
          <FlowDocuments
            collection={detail.collection}
            openCollection={collection => show({ page: "documents", collection })}
            exit={pop}
            dock={null}
            active={focused}
            events={list}
            open={(page) => {
              if (page === "profile") { setTab("studio"); if (!replace) root(); }
              else if (page === detail.parent?.page) pop();
              else push(page);
            }}
          />
        ) : detail?.page === "finance" ? (
          <FlowFinance
            initialSection={detail.section}
            initialCollection={detail.collection}
            onSection={replace ? (section, collection) => replace({ ...detail, section, collection }) : undefined}
            onService={page => push(page)}
            exit={pop}
            dock={null}
            active={focused}
            events={list}
            eventId={detail.id}
            initialPage={detail.parent?.page === "manage" ? "refunds" : undefined}
            openPage={section => show({ page: "finance", section })}
            onDocuments={(collection) => show({ page: "documents", collection })}
            onAccount={(page) => detail.parent?.page === page ? pop() : push(page)}
            onStripe={() => push("stripe")}
          />
        ) : detail?.page === "wardrobe" && detail.id ? (
          <FlowDesk
            key={detail.id}
            id={detail.id}
            initialSetup={detail.section === "setup"}
            exit={pop}
            dock={null}
            team={() => push("team", detail.id)}
          />
        ) : detail?.page === "offline" && detail.id ? (
          <FlowOffline key={detail.id} id={detail.id} exit={pop} />
        ) : detail?.page === "scanner" && detail.id ? (
          <FlowScanner id={detail.id} exit={pop} offlineAccess={() => push("offline", detail.id)} />
        ) : (
          detail &&
          (detail.page === "wardrobe" ||
          detail.page === "offline" ||
          detail.page === "scanner" ||
          detail.page === "social" ||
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
            <StudioService
              page={detail.page}
              returning={returning && !detail.parent}
              active={focused}
              exit={pop}
              home={close}
              open={page => page === detail.parent?.page ? pop() : push(page)}
            />
          ))
        )}
          </View>
          </MobileEventContext.Provider>
          </RailLock.Provider>
        </View>
      </View>
    </StudioBackBoundary>
  );
}
const s = StyleSheet.create({
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  ink: { color: c.ink, fontSize: 16, fontWeight: "600" },
});

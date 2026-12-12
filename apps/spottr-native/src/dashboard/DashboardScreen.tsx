import type { ScrollViewInstance } from 'react-native';
import { FormScrollView } from "../ui/KeyboardForms";
import React, { useMemo, useReducer, useRef, useState } from "react";
import { Platform, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { StackActions, useNavigation, usePreventRemove } from '@react-navigation/native';
import { useNavbarScroll } from "../navigation/useNavbarScroll";
import { useDashboardPolling } from './useDashboardPolling';
import { overviewInterval } from "@packages/app-core/dashboard/polling";
import { ORGANIZER_CONTENT_WIDTH, ORGANIZER_DESKTOP_MIN_WIDTH } from "@packages/app-core/navigation/organizerWorkspace";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { ApiError } from "../data/http";
import { useEventClock } from "../data/useEventClock";
import { usePreferences } from "../usePreferences";
import { Feedback, Loading } from "../ui/common";
import { AppModal } from "../ui/AppModal";
import { ActionButton } from "../ui/ActionButton";
import { Text } from "../ui/Text";
import { Action, dashboardApi, dColors as colors } from "./common";
import type { DashboardEvent, OrganizerProfile } from "./data";
import {
  DashboardHeader,
  DashboardSidebar,
  StudioHub,
  StudioDock,
  type DashboardSection,
} from "./DashboardNavigation";
import { StudioBackBoundary, useStudioAction, useStudioBack } from "./StudioBack";
import { StudioScenes } from "./StudioScenes";
import { isStudioTab, studioPath, studioReducer, type StudioPage } from "./studioNavigation";
import { DashboardOverview } from "./DashboardOverview";
import { DashboardEvents } from "./DashboardEvents";
import { DashboardProfile, DashboardPurchases } from "./DashboardAccount";
import { Company } from "./DashboardCompany";
import { EventEditor } from "./EventEditor";
import { DashboardEventSummary } from "./DashboardEventSummary";
import { Finance, Invoicing } from "./Finance";
import { Promotions } from "./Promotions";
import {
  OrganizerAgreement,
  OrganizerStripeInformation,
} from "./OrganizerDocuments";
import { ScannerScreen as Scanner } from "../scanner/ScannerScreen";
import { WardrobeScreen as Wardrobe } from "../wardrobe/WardrobeScreen";
import { StripeAccountPanel } from "./StripeAccountPanel";
import {
  dashboardEventCapabilities,
  parseDashboardEventFilter,
  type DashboardEventFilter,
} from "@packages/app-core/events/dashboardEvents";

const ScannerScreen = React.memo(Scanner);
const WardrobeScreen = React.memo(Wardrobe);

export type DashboardScreenProps = {
  onDocuments?(collection?: "buyer" | "commission" | "promotion"): void;
  onExitModule?(): void;
  onClose(): void;
  onSignIn?(): void;
  onExitEditorLink?(): void;
  onScanner(): void;
  onTickets(): void;
  onOrders(): void;
  onProfileSettings(): void;
  onPublicProfile(): void;
  standaloneScanner?: boolean;
  initialSection?: DashboardSection | "scanner";
  initialEventId?: string;
  initialEventFilter?: string;
  organizerReturn?: "connect" | "promotion";
  campaignId?: string;
  returnStatus?: "complete" | "refresh" | "cancelled";
};
export function DashboardScreen(props: DashboardScreenProps) {
  const navigation = useNavigation();
  const auth = useAuth('account'),
    { copy } = usePreferences('copy'),
    safe = useSafeAreaInsets(),
    { width } = useWindowDimensions();
  const organizer =
    auth.user?.role === "organizer" || auth.user?.role === "admin";
  const desktop = width >= ORGANIZER_DESKTOP_MIN_WIDTH;
  const [editorDirty, setEditorDirty] = useState(false);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [exitAction, setExitAction] = useState<(() => void)>();
  const askToLeave = (action: () => void) => {
    if (workspaceBusy) return;
    if (editorDirty) setExitAction(() => action);
    else action();
  };
  usePreventRemove(editorDirty || workspaceBusy, ({ data }) => {
    askToLeave(() => navigation.dispatch(data.action));
  });
  const openAdmin = useStudioAction(() => askToLeave(() => navigation.dispatch(StackActions.popTo("Admin"))));
  const onAdmin = auth.user?.role === "admin" ? openAdmin : undefined;
  const [path, dispatch] = useReducer(studioReducer, undefined, () => studioPath(
    props.organizerReturn === "promotion"
      ? "promotions"
      : props.organizerReturn === "connect"
        ? "finance"
        : (props.initialSection ?? (organizer ? "overview" : "scanner")),
    desktop,
  ));
  const section = path[path.length - 1]!;
  const parent = path[path.length - 2];
  const setSection = (page: StudioPage) => dispatch({ type: "push", page });
  const [eventId, setEventId] = useState(props.initialEventId ?? ""),
    [template, setTemplate] = useState<DashboardEvent>();
  const [operationEvent, setOperationEvent] = useState(
    section === "scanner" || section === "wardrobe" || section === "promotions" ? props.initialEventId : undefined,
  );
  const [operationSelected, setOperationSelected] = useState(false);
  const [creatingPromotion, setCreatingPromotion] = useState(false);
  const offsets = useRef(new Map<string, number>());
  const restored = useRef<ScrollViewInstance | null>(null);
  const [eventFilter, setEventFilter] = useState<DashboardEventFilter>(() =>
    parseDashboardEventFilter(props.initialEventFilter),
  );
  const [eventSearch, setEventSearch] = useState("");
  const [selectedLiveId, setSelectedLiveId] = useState<string>();
  const scroll = useRef<ScrollViewInstance>(null);
  const eventList = useRef<ScrollViewInstance>(null);
  const [eventLimit, setEventLimit] = useState(8);
  const events = useQuery({
    queryKey: ["dashboard", auth.user?.id, "/dashboard/events"],
    enabled: organizer,
    queryFn: ({ signal }) => dashboardApi.events(signal),
  });
  // An unchanged query response need not trigger a render as doors approach.
  const now = useEventClock();
  useDashboardPolling(events.refetch, organizer && section === "overview",
    overviewInterval(events.data ?? [], now));
  const profile = useQuery({
    queryKey: [
      "dashboard",
      auth.user?.id,
      "/dashboard/organizer/profile/" + auth.user?.id,
    ],
    enabled: organizer,
    queryFn: async ({ signal }) => {
      try {
        return await accountApi<OrganizerProfile>(
          "/dashboard/organizer/profile/" + auth.user?.id,
          { signal },
        );
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });
  const selected = useQuery({
    queryKey: ["dashboard", auth.user?.id, `/dashboard/events/${eventId}`],
    enabled: organizer && (section === "edit" || section === "event") && !!eventId,
    queryFn: ({ signal }) => dashboardApi.event(eventId, signal),
  });
  const navigateTo = (value: string, root = false) => {
    if (value === "public") {
      props.onClose();
      return;
    }
    if (value === "logout") {
      props.onClose();
      void auth.controller.logout();
      return;
    }
    if (!organizer && value === "profile") {
      props.onProfileSettings();
      return;
    }
    setTemplate(undefined);
    setOperationSelected(false);
    setCreatingPromotion(false);
    setOperationEvent(undefined);
    if (value === "events") {
      offsets.current.delete("events");
      eventList.current?.scrollTo({ y: 0, animated: false });
      setEventFilter("all");
      setEventSearch("");
    }
    const page = value as StudioPage;
    if (root) dispatch({ type: "root", page, desktop });
    else setSection(page);
  };
  const go = useStudioAction((value: string, root: boolean = false) => {
    if (workspaceBusy) return false;
    if (value === section) {
      // A quick A → B → A can arrive before B commits. Queue A as well.
      if (root) dispatch({ type: "root", page: section, desktop });
      (section === "events" ? eventList : scroll).current?.scrollTo({ y: 0, animated: true });
    } else askToLeave(() => navigateTo(value, root));
    return !editorDirty;
  });
  const selectTab = useStudioAction((value: string) => go(value, true));
  const finishEdit = () => {
    setEditorDirty(false);
    if (props.onExitModule) return props.onExitModule();
    // Drop a direct editor URL so reopening the page cannot replay the form.
    if (props.onExitEditorLink) props.onExitEditorLink();
    else navigateTo("events", true);
  };
  const openEvent = useStudioAction((id: string) => {
    offsets.current.delete("event" + id);
    setEventId(id);
    setSection("event");
  });
  const openOperation = (value: "scanner" | "wardrobe" | "promotions") => {
    setOperationEvent(eventId);
    setCreatingPromotion(value === "promotions");
    setSection(value);
  };
  const openTemplate = useStudioAction((value: DashboardEvent) => {
    setTemplate(value);
    setSection("new");
  });
  const publicDocument = section === "agreement" || section === "stripe-info";
  const current = publicDocument || organizer ? section : "scanner";
  const studio = organizer && !props.standaloneScanner;
  const pop = useStudioAction(() => askToLeave(() => {
    if (props.onExitModule && section === props.initialSection) return props.onExitModule();
    if (!studio) return props.onClose();
    if (!parent && !operationEvent) return;
    if (section === "edit" || section === "new") {
      setEditorDirty(false);
      if (props.onExitEditorLink && parent === "events") return props.onExitEditorLink();
    }
    setOperationSelected(false);
    setOperationEvent(undefined);
    setCreatingPromotion(false);
    dispatch({ type: "back" });
  }));
  const backState = useStudioBack(studio, pop);
  const { back } = backState;
  const operating = current === "scanner" || current === "wardrobe" || current === "promotions";
  const dock = organizer && !desktop && !publicDocument && !(operating && operationSelected)
    && !["new", "edit", "event"].includes(current);
  const navbarScroll = useNavbarScroll(dock);
  // Switching tabs changes only their positions. Keep the heavy render trees
  // stable until their data changes, with navigation bound to the latest state.
  const hub = useMemo(() => <StudioHub section="studio" onNavigate={go} onAdmin={onAdmin} onBack={back} />,
    [go, onAdmin, back]);
  const overview = useMemo(() => (
    <DashboardOverview
      selectedLiveId={selectedLiveId}
      onSelectLive={setSelectedLiveId}
      onTemplate={openTemplate}
      events={events.data ?? []}
      loading={events.isPending}
      error={events.isError && !events.data}
      onRetry={() => {
        void events.refetch();
        void profile.refetch();
      }}
      onEvent={openEvent}
      onNew={() => go("new")}
      onPromotions={() => {
        setOperationEvent(undefined);
        setCreatingPromotion(true);
        setSection("promotions");
      }}
      onOperation={(value, id) => {
        setOperationEvent(id);
        setSection(value);
      }}
      onCompany={() => go("company")}
      onProfile={() => go("profile")}
      onEvents={(filter) => {
        offsets.current.delete("events");
        setEventFilter(filter);
        setEventSearch("");
        setSection("events");
      }}
    />
  ), [events.data, events.isPending, events.isError, events.refetch, profile.refetch, go, openEvent, openTemplate, selectedLiveId]);
  const eventCards = useMemo(() => (
    <DashboardEvents
      limit={Platform.OS === "ios" ? eventLimit : undefined}
      filter={eventFilter}
      onFilterChange={setEventFilter}
      q={eventSearch}
      setQ={setEventSearch}
      events={events.data ?? []}
      loading={events.isPending}
      error={events.isError && !events.data}
      retry={() => void events.refetch()}
      onEvent={openEvent}
      onNew={() => go("new")}
    />
  ), [eventFilter, eventSearch, eventLimit, events.data, events.isPending, events.isError, events.refetch, go, openEvent]);
  if (!auth.ready || (!auth.user && !publicDocument))
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Loading />
      </View>
    );
  const renderPage = (actualSection: StudioPage, visible = true) => {
    const documentPage = actualSection === "agreement" || actualSection === "stripe-info";
    const screenKey = actualSection === "edit" || actualSection === "event" ? actualSection + eventId : actualSection;
    const showHeader = !documentPage && !["overview","studio","events","event","edit","new","scanner","wardrobe"].includes(actualSection);
    return (
      <View style={{ flex: 1, minWidth: 0 }}>
        {showHeader && (!desktop || !!props.onExitModule || (operating && parent === "event")) && (
          <DashboardHeader
            onAdmin={onAdmin}
            section={actualSection}
            creatingPromotion={actualSection === "promotions" && operationSelected}
            canGoBack={!studio || !!parent || !!props.onExitModule || (visible && operationSelected)}
            onNavigate={go}
            onBack={back}
            validator={!organizer}
          />
        )}
        {actualSection === "scanner" ? (
          <ScannerScreen key={operationEvent} embedded visible={visible} eventId={operationEvent} onExit={pop}
            archive={organizer ? events.data : undefined}
            onProfile={organizer ? undefined : () => go("profile")}
            onWorkspaceBusyChange={visible ? setWorkspaceBusy : undefined}
            onEventSelectedChange={visible ? setOperationSelected : undefined} />
        ) : actualSection === "wardrobe" ? (
          <WardrobeScreen key={operationEvent} embedded visible={visible} onExit={pop} initialEventId={operationEvent}
            archive={organizer ? events.data : undefined}
            onWorkspaceBusyChange={visible ? setWorkspaceBusy : undefined}
            onEventSelectedChange={visible ? setOperationSelected : undefined} />
        ) : actualSection === "new" ? (
          <EventEditor
            key={template?.id ?? "new"}
            template={template}
            onSaved={finishEdit}
            onDeleted={finishEdit}
            onBack={back}
            onDirtyChange={setEditorDirty}
          />
        ) : (
          <FormScrollView
            ref={actualSection === "events" ? eventList : visible ? scroll : undefined}
            testID="dashboard-content"
            key={screenKey}
            onContentSizeChange={() => {
              if (!visible) return;
              const ref = actualSection === "events" ? eventList : scroll;
              const view = ref.current;
              if (!view || restored.current === view) return;
              if ((actualSection === "overview" || actualSection === "events") && !events.data) return;
              if (actualSection === "event" && !selected.data) return;
              restored.current = view;
              const y = offsets.current.get(screenKey);
              if (y) requestAnimationFrame(() => { if (view === ref.current) view.scrollTo({ y, animated: false }); });
            }}
            {...navbarScroll}
            onScroll={event => {
              if (!visible) return;
              navbarScroll.onScroll(event);
              if (actualSection === "events" && Platform.OS === "ios" && eventLimit < (events.data?.length ?? 0)) {
                const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
                if (contentSize.height - contentOffset.y < layoutMeasurement.height * 2.5) {
                  setEventLimit(eventLimit + 8);
                }
              }
              offsets.current.set(screenKey, event.nativeEvent.contentOffset.y);
            }}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingBottom: safe.bottom + (dock ? 108 : 32),
            }}
          >
            <View
              testID="dashboard-page"
              style={{
                width: "100%",
                maxWidth:
                  actualSection === "edit" ||
                  documentPage
                    ? 768
                    : actualSection === "company"
                      ? 672
                      : ORGANIZER_CONTENT_WIDTH,
                alignSelf: "center",
                paddingHorizontal:
                  width >= 640 ? (actualSection === "agreement" ? 28 : 32) : 20,
                paddingTop:
                  actualSection === "agreement" ? (width >= 640 ? 64 : 48) : desktop ? 32 : 16,
                gap: actualSection === "overview" ? 16 : 20,
              }}
            >
              {actualSection === "studio" ? hub : actualSection === "overview" ? overview
                : actualSection === "events" ? eventCards : actualSection === "edit" || actualSection === "event" ? (
                !eventId ? (
                  <>
                    <Feedback title={copy("dashboardNav.missingEvent")} />
                    <Action title={copy("dashboardNav.backToEvents")} secondary onPress={() => setSection("events")} />
                  </>
                ) : selected.isPending ? (
                  <Loading />
                ) : selected.isError || !selected.data ? (
                  <>
                  <Feedback
                    title={copy("eventForm.loadFailed")}
                    retry={() => void selected.refetch()}
                  />
                  <Action secondary title={copy("common.back")} onPress={back} />
                  </>
                ) : actualSection === "event" ? (
                  <DashboardEventSummary
                    event={selected.data}
                    onBack={back}
                    fromDashboard={parent === "overview"}
                    onEdit={() => setSection("edit")}
                    onTemplate={() => openTemplate(selected.data)}
                    onScanner={() => openOperation("scanner")}
                    onWardrobe={() => openOperation("wardrobe")}
                    onPromote={() => openOperation("promotions")}
                  />
                ) : (
                  <EventEditor
                    key={selected.data.id}
                    event={selected.data}
                    onSaved={finishEdit}
                    onDeleted={finishEdit}
                    onBack={back}
                    onDirtyChange={setEditorDirty}
                    onNavigate={() =>
                      scroll.current?.scrollTo({ y: 0, animated: true })
                    }
                    onUseAsTemplate={dashboardEventCapabilities(selected.data, Date.now()).canUseTemplate
                      ? () => openTemplate(selected.data) : undefined}
                  />
                )
              ) : actualSection === "finance" ? (
                <>
                  <Finance onDocuments={props.onDocuments} />
                  <StripeAccountPanel
                    profile={profile.data ?? undefined}
                    loading={profile.isPending}
                    error={profile.isError && profile.data === undefined}
                    onRetry={() => void profile.refetch()}
                    onCompany={() => go("company")}
                    onAgreement={() => go("agreement")}
                    onStripeInfo={() => go("stripe-info")}
                    returning={props.organizerReturn === "connect"}
                  />
                </>
              ) : actualSection === "invoicing" ? (
                <Invoicing onDocuments={props.onDocuments} />
              ) : actualSection === "promotions" ? (
                <Promotions
                  key={auth.user?.id}
                  events={events.data ?? []}
                  initialEventId={operationEvent}
                  initialCreate={creatingPromotion}
                  onExitCreate={creatingPromotion ? pop : undefined}
                  onEditingChange={setOperationSelected}
                  profile={profile.data ?? undefined}
                  profileLoading={profile.isPending}
                  profileError={profile.isError}
                  onRetryProfile={() => void profile.refetch()}
                  returnCampaignId={
                    props.organizerReturn === "promotion"
                      ? props.campaignId
                      : undefined
                  }
                />
              ) : actualSection === "company" ? (
                <Company
                  profile={profile.data ?? undefined}
                  loading={profile.isPending}
                  error={profile.isError}
                  onRetry={() => void profile.refetch()}
                  onAgreement={() => go("agreement")}
                />
              ) : actualSection === "agreement" ? (
                <OrganizerAgreement
                  signedIn={!!auth.user}
                  onSignIn={props.onSignIn}
                  profile={profile.data ?? undefined}
                  loading={organizer && profile.isPending}
                  error={organizer && profile.isError}
                  onRetry={() => void profile.refetch()}
                  onCompany={() =>
                    auth.user ? go("company") : props.onSignIn?.()
                  }
                  onAccepted={() => go("finance")}
                  onHome={props.onClose}
                />
              ) : actualSection === "stripe-info" ? (
                <OrganizerStripeInformation
                  onHome={props.onClose}
                  onAgreement={() => go("agreement")}
                />
              ) : actualSection === "profile" ? (
                <DashboardProfile
                  profile={profile.data ?? undefined}
                  loading={profile.isPending}
                  error={profile.isError}
                  retry={() => void profile.refetch()}
                  onCompany={() => go("company")}
                />
              ) : (
                <DashboardPurchases />
              )}
            </View>
          </FormScrollView>
        )}
      </View>
    );
  };
  return (
    <StudioBackBoundary enabled={studio} {...backState}>
    <View collapsable={false}
      testID="organizer-dashboard"
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        paddingTop: safe.top,
        flexDirection: desktop ? "row" : "column",
      }}
    >
      {desktop && !publicDocument && !props.onExitModule && (
        <DashboardSidebar
          onAdmin={onAdmin}
          section={current}
          onNavigate={selectTab}
          onBack={back}
          validator={!organizer}
        />
      )}
      {Platform.OS === "ios" && studio && !desktop && !parent && isStudioTab(current) && !operationEvent
        ? <StudioScenes key={auth.user?.id} active={current} width={width}>{renderPage}</StudioScenes>
        : renderPage(current)}
      {dock && !props.onExitModule && <StudioDock section={current} onNavigate={selectTab} />}
      <AppModal open={!!exitAction} title={copy("dashboardNav.unsavedTitle")} onClose={() => setExitAction(undefined)}
        footer={<>
          <ActionButton tone="secondary" title={copy("dashboardNav.keepEditing")} onPress={() => setExitAction(undefined)} />
          <ActionButton tone="danger" title={copy("dashboardNav.discardChanges")} onPress={() => {
            setExitAction(undefined);
            setEditorDirty(false);
            exitAction?.();
          }} />
        </>}>
        <Text style={{ color: colors.muted }}>{copy("dashboardNav.unsavedHint")}</Text>
      </AppModal>
    </View>
    </StudioBackBoundary>
  );
}

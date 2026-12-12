import type { ScrollViewInstance } from 'react-native';
import { FormScrollView } from "../ui/KeyboardForms";
import React, { useRef, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { StackActions, useNavigation, usePreventRemove } from '@react-navigation/native';
import { useNavbarScroll } from "../navigation/useNavbarScroll";
import { useDashboardPolling } from './useDashboardPolling';
import { ORGANIZER_CONTENT_WIDTH, ORGANIZER_DESKTOP_MIN_WIDTH } from "@packages/app-core/navigation/organizerWorkspace";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { ApiError } from "../data/http";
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
import { ScannerScreen } from "../scanner/ScannerScreen";
import { WardrobeScreen } from "../wardrobe/WardrobeScreen";
import { StripeAccountPanel } from "./StripeAccountPanel";
import {
  dashboardEventCapabilities,
  parseDashboardEventFilter,
  type DashboardEventFilter,
} from "@packages/app-core/events/dashboardEvents";

export type DashboardScreenProps = {
  onClose(): void;
  onSignIn?(): void;
  onExitEditorLink?(): void;
  onScanner(): void;
  onTickets(): void;
  onOrders(): void;
  onProfileSettings(): void;
  onPublicProfile(): void;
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
  const onAdmin = auth.user?.role === 'admin'
    ? () => askToLeave(() => navigation.dispatch(StackActions.popTo('Admin'))) : undefined;
  const [section, setSection] = useState<DashboardSection | "scanner">(
    props.organizerReturn === "promotion"
      ? "promotions"
      : props.organizerReturn === "connect"
        ? "finance"
        : (props.initialSection ?? (organizer ? "overview" : "scanner")),
  );
  const [eventId, setEventId] = useState(props.initialEventId ?? ""),
    [template, setTemplate] = useState<DashboardEvent>();
  const [operationEvent, setOperationEvent] = useState(props.initialEventId);
  const [operationSelected, setOperationSelected] = useState(false);
  const [creatingPromotion, setCreatingPromotion] = useState(false);
  const origin = useRef<"overview" | "events">("events");
  const operationOrigin = useRef<"overview" | "event" | "studio">("overview");
  const offsets = useRef(new Map<string, number>());
  const restored = useRef<ScrollViewInstance | null>(null);
  const [eventFilter, setEventFilter] = useState<DashboardEventFilter>(() =>
    parseDashboardEventFilter(props.initialEventFilter),
  );
  const [eventSearch, setEventSearch] = useState("");
  const scroll = useRef<ScrollViewInstance>(null);
  const events = useQuery({
    queryKey: ["dashboard", auth.user?.id, "/dashboard/events"],
    enabled: organizer,
    queryFn: ({ signal }) => dashboardApi.events(signal),
  });
  useDashboardPolling(events.refetch, organizer && section === 'overview', 15_000);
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
  const navigateTo = (value: string) => {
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
    operationOrigin.current = value === "promotions" ? "studio" : "overview";
    if (value === "scanner" || value === "wardrobe" || value === "promotions") setOperationEvent(undefined);
    if (value === "events") {
      offsets.current.delete("events");
      setEventFilter("all");
      setEventSearch("");
    }
    setSection(value as DashboardSection | "scanner");
  };
  const go = (value: string) => {
    if (value === section) {
      scroll.current?.scrollTo({ y: 0, animated: true });
    } else askToLeave(() => navigateTo(value));
  };
  const finishEdit = () => {
    setEditorDirty(false);
    // Drop a direct editor URL so reopening the page cannot replay the form.
    if (props.onExitEditorLink) props.onExitEditorLink();
    else navigateTo("events");
  };
  const openEvent = (id: string) => {
    offsets.current.delete("event" + id);
    origin.current = section === "overview" ? "overview" : "events";
    setEventId(id);
    setSection("event");
  };
  const openOperation = (value: "scanner" | "wardrobe" | "promotions") => {
    operationOrigin.current = "event";
    setOperationEvent(eventId);
    setCreatingPromotion(value === "promotions");
    setSection(value);
  };
  const openTemplate = (value: DashboardEvent) => {
    setTemplate(value);
    setSection("new");
  };
  const publicDocument = section === "agreement" || section === "stripe-info";
  const actualSection = publicDocument
    ? section
    : organizer
      ? section
      : "scanner";
  const documentPage =
    actualSection === "agreement" || actualSection === "stripe-info";
  const back = () => askToLeave(() => {
    if (actualSection === "event") setSection(origin.current);
    else if (actualSection === "scanner" || actualSection === "wardrobe" || actualSection === "promotions") {
      if (!organizer) return props.onClose();
      setOperationSelected(false);
      setSection(operationOrigin.current);
    } else if (actualSection === "edit" || actualSection === "new") {
      setEditorDirty(false);
      if (props.onExitEditorLink) props.onExitEditorLink();
      else setSection("events");
    }
    else if (!organizer || actualSection === "overview") props.onClose();
    else if (actualSection === "company") navigateTo("profile");
    else if (["finance", "invoicing", "profile", "purchases"].includes(actualSection)) navigateTo(desktop ? "overview" : "studio");
    else navigateTo("overview");
  });
  const operating = actualSection === "scanner" || actualSection === "wardrobe" || actualSection === "promotions";
  const dock = organizer && !desktop && !documentPage && !(operating && operationSelected)
    && !["new", "edit", "event"].includes(actualSection);
  const navbarScroll = useNavbarScroll(dock);
  if (!auth.ready || (!auth.user && !publicDocument))
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Loading />
      </View>
    );
  const screenKey = actualSection === "edit" || actualSection === "event" ? actualSection + eventId : actualSection;
  const showHeader = !documentPage && !["overview","studio","events","event","edit","new","scanner"].includes(actualSection);
  const navProps = { section: actualSection, onNavigate: go, onAdmin, onBack: back, validator: !organizer };
  return (
    <View
      testID="organizer-dashboard"
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        paddingTop: safe.top,
        flexDirection: desktop ? "row" : "column",
      }}
    >
      {desktop && !documentPage && (
        <DashboardSidebar
          onAdmin={onAdmin}
          section={actualSection}
          onNavigate={go}
          onBack={back}
          validator={!organizer}
        />
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        {showHeader && (!desktop || (operating && operationOrigin.current === "event")) && (
          <DashboardHeader
            onAdmin={onAdmin}
            section={actualSection}
            onNavigate={go}
            onBack={back}
            validator={!organizer}
          />
        )}
        {actualSection === "scanner" ? (
          <ScannerScreen embedded eventId={operationEvent} onExit={back}
            archive={organizer ? events.data : undefined}
            onProfile={organizer ? undefined : () => go("profile")}
            onWorkspaceBusyChange={setWorkspaceBusy} onEventSelectedChange={setOperationSelected} />
        ) : actualSection === "wardrobe" ? (
          <WardrobeScreen embedded initialEventId={operationEvent} onWorkspaceBusyChange={setWorkspaceBusy} onEventSelectedChange={setOperationSelected} />
        ) : (
          <FormScrollView
            ref={scroll}
            testID="dashboard-content"
            key={screenKey}
            onContentSizeChange={() => {
              const view = scroll.current;
              if (!view || restored.current === view) return;
              if ((actualSection === "overview" || actualSection === "events") && !events.data) return;
              if (actualSection === "event" && !selected.data) return;
              restored.current = view;
              const y = offsets.current.get(screenKey);
              if (y) requestAnimationFrame(() => { if (view === scroll.current) view.scrollTo({ y, animated: false }); });
            }}
            {...navbarScroll}
            onScroll={event => {
              navbarScroll.onScroll(event);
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
                  actualSection === "new" ||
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
              {actualSection === "studio" ? <StudioHub {...navProps} /> : actualSection === "overview" ? (
                <DashboardOverview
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
                    operationOrigin.current = "overview";
                    setSection("promotions");
                  }}
                  onOperation={(value, id) => {
                    operationOrigin.current = "overview";
                    setOperationEvent(id);
                    setSection(value);
                  }}
                  onCompany={() => go("company")}
                  onProfile={() => go("profile")}
                  onEvents={(filter) => {
                    setEventFilter(filter);
                    setEventSearch("");
                    setSection("events");
                  }}
                />
              ) : actualSection === "events" ? (
                <DashboardEvents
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
              ) : actualSection === "new" ? (
                <EventEditor
                  key={template?.id ?? "new"}
                  template={template}
                  onSaved={finishEdit}
                  onDeleted={finishEdit}
                  onBack={back}
                  onDirtyChange={setEditorDirty}
                  onNavigate={() =>
                    scroll.current?.scrollTo({ y: 0, animated: true })
                  }
                />
              ) : actualSection === "edit" || actualSection === "event" ? (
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
                    fromDashboard={origin.current === "overview"}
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
                  <Finance />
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
                <Invoicing />
              ) : actualSection === "promotions" ? (
                <Promotions
                  key={auth.user?.id}
                  events={events.data ?? []}
                  initialEventId={operationEvent}
                  initialCreate={creatingPromotion}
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
      {dock && <StudioDock {...navProps} />}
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
  );
}

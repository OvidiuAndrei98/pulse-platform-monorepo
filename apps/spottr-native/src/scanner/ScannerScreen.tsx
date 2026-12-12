import { ScannerAdmissionPanel } from "./presentation/ScannerAdmissionPanel";
import { ORGANIZER_DESKTOP_MIN_WIDTH } from "@packages/app-core/navigation/organizerWorkspace";
import { scannerLabels, type GateEvent } from "@packages/app-core/tickets/scanner";
import { useEffect, useMemo } from "react";
import { usePullRefresh } from "../ui/usePullRefresh";
import { ActionIcon } from '../ui/ActionIcon';
import { useScannerController } from "./useScannerController";

import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { ChevronRight, Ticket, User, WifiOff } from "lucide-react-native";

import { Button, Feedback, IconButton, EventImage } from "../ui/common";
import { Text } from "../ui/Text";
import { Action, dColors as colors } from "../dashboard/common";
import { Company } from "../dashboard/DashboardCompany";
import { OrganizerAgreement } from "../dashboard/OrganizerDocuments";

import { formatDate } from "../data/events";

import { s } from "./ScannerPanel";
import { AccountScannerManagement } from "./ScannerManagement";
import { ScannerEventList } from "./ScannerEventList";
import { withEventPosters } from "../dashboard/OperationEventPicker";
import { useStudioBackStep } from "../dashboard/StudioBack";


export function ScannerScreen(props: Parameters<typeof useScannerController>[0] & {
  onExit?: () => void;
  archive?: readonly GateEvent[];
  onProfile?: () => void;
  onEventSelectedChange?: (selected: boolean) => void;
  onWorkspaceBusyChange?: (busy: boolean) => void;
}) {
  const model = useScannerController(props);
  const {
    agreementOpen,
    busy,
    canManage,
    copy,
    embedded,
    event: assigned,
    events,
    insets,
    language,
    navigation,
    notice,
    offline,
    offlineState,
    organizer,
    profile,
    rememberEvent,
    ro,
    setAgreementOpen,
    setSelected,
    setTab,
    tab,
    authenticated,
    visibleTab,
    width,
    work,
  } = model;
  const items = useMemo(() => withEventPosters(events.data?.events ?? [], props.archive), [events.data?.events, props.archive]);
  const event = items.find(row => row.id === assigned?.id);
  const { onWorkspaceBusyChange, onEventSelectedChange } = props;
  const pullRefresh = usePullRefresh(() => events.refetch({ cancelRefetch: false }));
  const desktop = width >= ORGANIZER_DESKTOP_MIN_WIDTH;
  const labels = scannerLabels(ro);
  const closeSelection = () => { setTab("scan"); setSelected(""); rememberEvent(); };
  const exit = () => {
    if (busy || work) return;
    if (agreementOpen) setAgreementOpen(false);
    else if (visibleTab !== "scan") setTab("scan");
    else if (model.result || model.error) model.clearResult();
    else if (event && (!props.eventId || event.id !== props.eventId)) closeSelection();
    else if (props.onExit) props.onExit();
    else if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate("Tabs", { screen:"Profile" });
  };
  useStudioBackStep(props.visible !== false ? exit : undefined);
  useEffect(() => { onEventSelectedChange?.(!!event); }, [event, onEventSelectedChange]);
  useEffect(() => () => { onEventSelectedChange?.(false); }, [onEventSelectedChange]);
  useEffect(() => { onWorkspaceBusyChange?.(busy); }, [busy, onWorkspaceBusyChange]);
  useEffect(() => () => { onWorkspaceBusyChange?.(false); }, [onWorkspaceBusyChange]);

  if (!authenticated)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          paddingTop: insets.top + 32,
        }}
      >
        <Feedback title={copy("scanner.sessionUnavailable")} />
        <Button
          title={ro ? "Conectează-te" : "Sign in"}
          onPress={() => navigation.navigate("Auth", { returnScanner: true })}
        />
      </View>
    );

  const pending =
      offlineState?.scans.filter((scan) => scan.status === "pending").length ??
      0,
    conflicts =
      offlineState?.scans.filter((scan) => scan.status === "conflict") ?? [];

  const needsCompany =
    organizer &&
    !offline &&
    profile.isSuccess &&
    profile.data?.verificationStatus !== "approved";

  const company = (
    <Company
      profile={profile.data ?? undefined}
      loading={profile.isLoading}
      error={profile.isError && !offline}
      onRetry={() => {
        void profile.refetch();
      }}
      onAgreement={() => setAgreementOpen(true)}
    />
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            {...pullRefresh}
            tintColor={colors.accent}
          />
        }
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: embedded ? (desktop ? 28 : 16) : insets.top + 20,
          paddingHorizontal: width >= 640 ? 32 : 20,
          paddingBottom: insets.bottom + (embedded && !event ? 104 : 32),
          maxWidth: needsCompany || visibleTab !== "scan" ? 768 : 1200,
          width: "100%",
          alignSelf: "center",
        }}
      >
        {!agreementOpen && <View style={[s.row,{gap:12,marginBottom:event ? 16 : 8}]}>
          {(!!event || !embedded || !!props.onProfile || needsCompany || !!props.eventId) &&
            <IconButton label={copy("common.back")} onPress={exit} disabled={busy || work}>
              <ActionIcon name="back" color="white" size={22} />
            </IconButton>}
          <Text accessibilityRole="header" style={{fontWeight:"700",color:colors.text,flex:1,fontSize:desktop ? 32 : 28,lineHeight:desktop ? 38 : 34}}>
            {!event ? copy("validation.title") : visibleTab === "links" ? labels.quick : visibleTab === "team" ? labels.team : offline ? labels.offlineTitle : labels.validate}
          </Text>
          {!event && props.onProfile && <IconButton label={copy("dashboardNav.profile")} onPress={props.onProfile}><User size={20} color="white"/></IconButton>}
          {desktop && event && <Action title={copy("dashboardNav.events")} secondary onPress={closeSelection} disabled={busy || work}/>}
        </View>}
        {agreementOpen ? (
          <View style={{ gap: 20 }}>
            <IconButton
              label={copy("common.back")}
              onPress={() => setAgreementOpen(false)}
            >
              <ActionIcon name="back" color="white" size={22} />
            </IconButton>
            <OrganizerAgreement
              profile={profile.data ?? undefined}
              onCompany={() => setAgreementOpen(false)}
              onHome={() => setAgreementOpen(false)}
            />
          </View>
        ) : needsCompany ? (
          company
        ) : (
          <View testID="scanner-page" style={{ flexGrow:1, gap:16 }}>
            {events.isError && !events.data ? (
              <Feedback
                title={copy("validation.eventsLoadFailed")}
                retry={() => {
                  void events.refetch();
                }}
              />
            ) : null}
            {!event ? <ScannerEventList archive={props.archive} active={model.focused && model.foreground}
              onHistory={item => navigation.navigate('ScannerHistory', {eventId:item.id,eventTitle:item.title,startTime:item.startTime})}
              events={items} loading={events.isPending} failed={events.isError} offline={offline}
              onRefresh={() => { void events.refetch({cancelRefetch:false}); }} onSelect={id => { setTab("scan"); setSelected(id); rememberEvent(id); }} /> : <>
            <Pressable accessibilityRole="button" accessibilityLabel={copy("validation.changeEvent")+" · "+event.title}
              disabled={busy || work} onPress={closeSelection}
              style={[s.row,{gap:10,minHeight:68,padding:10,borderRadius:18,backgroundColor:"#131315",borderWidth:1,borderColor:"#ffffff1a"},desktop && {borderWidth:0,padding:0,backgroundColor:"transparent"}]}>
              {event.bannerUrl ? <EventImage uri={event.bannerUrl} style={{width:44,height:44,borderRadius:12}}/> : <View style={{width:44,height:44,borderRadius:12,alignItems:"center",justifyContent:"center",backgroundColor:"#ffffff0a"}}>
                <Ticket color={colors.accent} size={20}/>
              </View>}
              <View style={{flex:1}}>
                <Text numberOfLines={1} style={s.heading}>{event.title}</Text>
                <Text numberOfLines={1} style={s.tiny}>{formatDate(event.startTime, language, false)} · {event.locationName}</Text>
              </View>
              {offline && <WifiOff size={16} color="#fde68a"/>}
              <Text testID="scanner-connection" style={[s.tiny,{color:offline?"#fde68a":colors.accent}]}>
                {offline ? copy("validation.offline") : Date.parse(event.startTime)<=Date.now() && Date.parse(event.endTime)>Date.now() ? (ro?"Live acum":"Live now") : copy("validation.online")}
              </Text>
              <ChevronRight size={18} color={colors.muted}/>
            </Pressable>
            <View nativeID="scanner-panel" style={{gap:24,flexGrow:1}}>
            {canManage && tab !== "scan" ? (
              <>
                {event?.canManage && (
                  <AccountScannerManagement
                    key={event.id}
                    event={event}
                    section={tab}
                  />
                )}
              </>
            ) : (
              <ScannerAdmissionPanel model={model} conflicts={conflicts} pending={pending}/>
            )}
            </View>
            {!!notice && (
              <Text
                accessibilityLiveRegion="polite"
                style={[s.muted, { color: colors.accent }]}
              >
                {notice}
              </Text>
            )}
            </>}
            {events.isError && !!events.data && (
              <Feedback compact title={copy("validation.eventsLoadFailed")}
                retry={() => { void events.refetch(); }} />
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

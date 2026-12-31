import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { EventBrief, Trail, brief as b } from "./EventBrief";
import { VenueStatus } from "./VenueStatus";
import { SummaryPane } from "./SummaryPane";
import { MobileEventNav } from "./MobileEventNav";
import { EventOrders } from "./EventOrders";
import { useStudioAction } from "../dashboard/StudioBack";
import { summaryModel, type SummaryTarget } from "@packages/app-core/studio/summary";
import { useStudioCancellation } from "./useStudioCancellation";
import { usePreventRemove } from "@react-navigation/native";
import {
  AlertCircle,
  ChevronRight,
  CloudDownload,
  Copy,
  Ellipsis,
  FileText,
  Megaphone,
  MicVocal,
  ScanLine,
  Share2,
  Shirt,
  Ticket,
  UsersRound,
  type LucideIcon,
} from "lucide-react-native";
import { desktopCopy, availableSections, type EventSection } from "@packages/app-core/studio/desktopEvent";
import { dashboardEventStatus } from "@packages/app-core/events/dashboardEvents";
import { AppModal, AppSideMenu } from "../ui/AppModal";
import { Feedback, Loading } from "../ui/common";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { useRailLock } from "./StudioRail";
import type { EditionProps } from "./FlowEdition";
import { editionSummary } from "@packages/app-core/studio/editionSummary";
import { FlowEditionSummary } from "./FlowEditionSummary";
import { formatAmount } from "./FlowMetrics";
import { useFlowText } from "./FlowControls";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";
import { GuestList } from "./GuestList";
import { FlowCancellation, FlowUpdates } from "./FlowPublishing";
import { DesktopTickets } from "./DesktopTickets";

export function DesktopEvent({ event, state, now, data, retry, refreshOperations, prepared, workspace, exit, active = true }: EditionProps) {
  const { initialSection, onSection, list, open, onTemplate } = workspace;
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const { width, height, top, pad, inset, wide } = useFlowLayout();
  const ui = desktopCopy(language === "ro");
  const tabs = availableSections(state);
  const [selected, update] = useState(initialSection);
  // React can reconnect effects after a tool closes. Only a new route should override a local tab.
  const routeSection = React.useRef(initialSection);
  useEffect(() => {
    if (routeSection.current !== initialSection) {
      routeSection.current = initialSection;
      update(initialSection);
    }
  }, [initialSection]);
  const section = tabs.find((key) => key === selected) ?? "summary";
  const [dialog, show] = useState<"more" | "cancel" | "method" | "details">();
  const [guests, switchGuests] = useState<"invites" | "codes">("invites");
  const [startInvite, setStartInvite] = useState(false);
  const [busy, lock] = useState(false);
  usePreventRemove(busy, () => {});
  useRailLock(busy);
  const { request, blocked, rechecking } = useStudioCancellation(event.id, state.draft, active);
  const readOnly = !state.editable || blocked;
  const checking = !wide && state.editable && rechecking;
  const promotable = state.prepare && state.promote && !readOnly;
  const cancel = !!request.data || (!readOnly && ["published", "scheduled"].includes(event.status));
  const fromSwitch = React.useRef(false);
  const select = (key: EventSection, keepHeader = false, createInvite = false) => {
    if (key === section || busy) return;
    setStartInvite(key === "guests" && createInvite && !readOnly);
    fromSwitch.current = keepHeader;
    update(key);
    onSection?.(key);
  };
  const n = (value?: number | null) => formatAmount(value, language);
  const model = React.useMemo(() => summaryModel(event, now, language, data, prepared),
    [event, now, language, data, prepared]);
  const words=model.copy;
  const { scanned,eligible } = {scanned:data?.scans.totalScanned,eligible:data?.scans.totalTickets};
  const status = state.live
    ? ui.live
    : state.prepare && event.status === "published"
      ? t("filter.upcoming")
      : copy(dashboardEventStatus(event, now));
  const line = (Icon: LucideIcon, title: string, action: () => void, meta?: string, color?: string) => (
    <Pressable accessibilityRole="button" disabled={busy} onPress={action} style={s.line}>
      <Icon color={c.pink} size={18} />
      <Text style={[s.strong, { flex: 1 }]}>{title}</Text>
      {meta != null && <Text style={[s.note, color ? { color } : undefined]}>{meta}</Text>}
      <ChevronRight color={c.muted} size={14} />
    </Pressable>
  );
  const action = (Icon: LucideIcon, title: string, run: () => void, tone: "pink" | "white" | "muted" = "pink") => (
    <Pressable
      accessibilityRole="button"
      onPress={run}
      disabled={busy}
      style={[s.button, { backgroundColor: tone === "pink" ? c.pink : tone === "white" ? c.ink : "#25252B" }]}
    >
      <Icon color={tone === "white" ? c.bg : c.ink} size={17} />
      <Text style={[s.strong, { color: tone === "white" ? c.bg : c.ink }]}>{title}</Text>
    </Pressable>
  );
  const part = { event, readOnly, busy: lock, exit: () => show(undefined), embedded: true };
  const first = width >= 992 ? { width: "38%" as const } : undefined;
  const go = useStudioAction((to: SummaryTarget) => {
    if (busy || (readOnly && (to === "edit" || to === "promotions"))) return;
    if (to === "editDetails" || to === "editTickets") {
      if (!readOnly) open("edit", to === "editDetails" ? "details" : "tickets", "preparation");
      return;
    }
    if (to === "addMember") {
      if (!readOnly) open("team", undefined, "add-member");
      return;
    }
    if (to==="duplicate") return onTemplate?.();
    if (to==="details") return show("details");
    if (to==="links") return open("team",undefined,"temporary");
    if (to==="tickets" || to==="guests") return select(to);
    open(to);
  });
  const pageTitle=section==="guests"?words.guests:section==="tickets"?words.tickets:section==="summary"?words.summary:ui[section];
  const invites = useStudioAction((create: boolean) => {
    if (create && readOnly) return;
    switchGuests("invites");
    select("guests", false, create);
  });
  const editLabel = t("mEdit");
  const failed = !!retry;
  const summary = React.useMemo(() => <EventBrief event={event} model={model} data={data} go={go}
    status={status} readOnly={readOnly && !checking} checking={checking} editLabel={editLabel} pending={workspace.pendingScans}
    history={workspace.onHistory} failed={failed} invites={invites}
    more={<Pressable accessibilityRole="button" accessibilityLabel={ui.more} onPress={() => show("more")} disabled={busy}
      style={[b.pill,{width:44,minHeight:44,paddingHorizontal:0,backgroundColor:"#101014aa",borderColor:"#ffffff30",borderWidth:1}]}>
      <Ellipsis size={18} color="white"/>
    </Pressable>}/>,
    [event, model, data, go, status, readOnly, checking, editLabel, workspace.pendingScans, workspace.onHistory, failed, invites, ui.more, busy]);
  const ref=React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const previousSection = React.useRef(section);
  useEffect(() => {
    // Reconnecting a covered screen's effects is not a section change.
    if (previousSection.current === section) return;
    previousSection.current = section;
    if (!fromSwitch.current) ref.current?.scrollTo({ y: 0, animated: false });
    fromSwitch.current = false;
  }, [section]);
  return (
    <ScrollView {...studioScrollProps} ref={ref} keyboardShouldPersistTaps="handled" testID="flow-management"
      contentContainerStyle={{paddingHorizontal:pad,paddingTop:top,paddingBottom:wide?inset+6:inset+12}}>
      <MobileEventNav page={section === "summary" || section === "tickets" || section === "guests" ? section : "more"}
        onBack={exit} onSection={key => select(key, true)} disabled={busy} readOnly={readOnly}/>
      <View style={{gap:wide?20:16}} testID={section==="summary"?(state.archive?"flow-edition-archive":"flow-edition"):undefined}>
        <Trail model={model} event={event.title} title={pageTitle} list={list}/>
        {request.isError && <Feedback title={t("loadError")} retry={()=>void request.refetch()}/>}
        {wide ? section === "summary" && summary :
          <SummaryPane visible={section === "summary"}>{summary}</SummaryPane>}
        {section === "summary" && retry && <Feedback title={t("loadError")} retry={retry}/>}
        {section!=="summary" && section!=="guests" && section!=="tickets" && <View style={b.split}><View style={{flex:1}}>
          <Text accessibilityRole="header" style={[b.title,!wide&&{fontSize:24}]}>{pageTitle}</Text>
          <Text style={b.sub}>{event.title} · {model.stamp}</Text></View>
          <Pressable accessibilityRole="button" onPress={()=>select("summary")}><Text style={b.link}>{words.summary}</Text></Pressable>
        </View>}
        {section==="tickets" && <EventOrders key={event.id} event={event} active={active} data={data} stamp={model.stamp}
          top={() => ref.current?.scrollTo({ y: 0 })} invites={() => select("guests")}
          edit={readOnly ? undefined : () => open("edit", "tickets")} refresh={() => { refreshOperations?.(); void request.refetch(); }}>
          <View style={{height:Math.max(450,height-210)}}>
            <DesktopTickets event={event} active={active} editTypes={readOnly ? undefined : () => open("edit","tickets")}/>
          </View>
        </EventOrders>}
        {section==="guests"&&<GuestList key={guests} {...part} invitations={guests==="invites"} startInvite={startInvite} workspaceTabs={counts =>
          <View style={b.tabs}>{(["invites","codes"] as const).map(value=>
            <Pressable key={value} disabled={busy} testID={"studio-tab-"+value} accessibilityRole="tab" accessibilityState={{selected:guests===value}}
              style={[b.tab,{flexDirection:"row",alignItems:"center",gap:6},guests===value&&{borderBottomColor:c.pink}]} onPress={()=>{setStartInvite(false);switchGuests(value);}}>
              <Text style={guests===value?b.text:b.sub}>{t(value==="invites"?"quickInvites":"discountCodes")}</Text>
              {counts[value] != null && <View style={{backgroundColor:guests===value?"#ff315530":"#ffffff12",paddingHorizontal:5,borderRadius:12,minWidth:20,height:20,alignItems:"center",justifyContent:"center"}}>
                <Text style={{fontSize:12,color:guests===value?"#ff93a8":c.muted}}>{counts[value]}</Text>
              </View>}</Pressable>)}</View>}/>}
      </View>
      {section === "updates" && (
        <View style={{ gap: 14 }}>
          <FlowUpdates {...part} />
        </View>
      )}
      {section === "lineup" && (
        <>
          <View style={[s.row, { marginBottom: 22 }]}>
            <Text style={[s.heading, { flex: 1 }]}>{ui.runningOrder}</Text>
            {!readOnly && action(MicVocal, ui.editLineup, () => open("edit", "lineup"))}
          </View>
          <View style={[s.panel, { minHeight: 0, paddingVertical: 6, gap: 0 }]}>
            {event.lineup?.length ? (
              event.lineup.map((artist, i) => (
                <View key={artist.id ?? i} style={[s.row, { minHeight: 82 }, i > 0 && s.tier]}>
                  <MicVocal size={18} color={c.pink} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={s.strong}>{artist.name}</Text>
                    {!!artist.stage && <Text style={s.note}>{artist.stage}</Text>}
                  </View>
                  <Text style={s.strong}>{artist.performanceTime}</Text>
                </View>
              ))
            ) : (
              <Text style={[s.note, { padding: 18 }]}>{ui.noLineup}</Text>
            )}
          </View>
        </>
      )}
      {section === "social" &&
        (!data ? (
          retry ? (
            <Feedback title={t("loadError")} retry={retry} />
          ) : (
            <Loading />
          )
        ) : (
          <>
            <View style={[s.columns, { marginBottom: 20 }]}>
              {(
                [
                  ["shares", "shareHelp"],
                  ["groups", "groupHelp"],
                  ["confirmations", "goingHelp"],
                ] as const
              ).map(([field, hint]) => (
                <View key={field} style={[s.panel, { flex: 1, minHeight: 118, gap: 6 }]}>
                  <Text style={s.note}>{t(field)}</Text>
                  <Text style={s.amount}>{n(data.social[field])}</Text>
                  <Text style={s.note}>{t(hint)}</Text>
                </View>
              ))}
            </View>
            <View style={[s.columns, !first && s.stacked]}>
              <View style={[s.panel, { flex: 1 }]}>
                <Text style={s.heading}>{t("sales")}</Text>
                <Text style={s.amount}>
                  {data.social.attributedRevenueBani == null
                    ? "—"
                    : n(data.social.attributedRevenueBani / 100) + " RON"}
                </Text>
                {data.social.attributedTickets != null && (
                  <>
                    <Text style={s.strong}>
                      {n(data.social.attributedTickets)} {t("socialAmount", { n: data.totalTicketsSold })}
                    </Text>
                    {!!data.totalTicketsSold && (
                      <Meter value={data.social.attributedTickets} total={data.totalTicketsSold} />
                    )}
                  </>
                )}
                {data.social.attributedRevenueBani != null && <Text style={s.note}>{ui.included}</Text>}
              </View>
              <View style={[s.panel, first]}>
                <Text style={s.heading}>{ui.attribution}</Text>
                <Text style={s.strong}>{t("attributionHelp")}</Text>
                <Text style={s.note}>{t("aggregatedHelp")}</Text>
                {line(Share2, t("method"), () => show("method"))}
              </View>
            </View>
          </>
        ))}
      {dialog === "details" && (
        <AppModal open title={event.title} onClose={() => show(undefined)}>
          <VenueStatus event={event} edit={readOnly ? undefined : () => { show(undefined); open("edit", "date"); }} />
          <FlowEditionSummary event={event} section="overview"
            summary={editionSummary(event, "overview", language, t, now)}
            edit={readOnly ? undefined : () => { show(undefined); open("edit", "details"); }} />
        </AppModal>
      )}
      {dialog === "more" && (
        <AppModal open title={ui.more} onClose={() => show(undefined)}>
          {line(FileText,t("mDetails"),()=>show("details"))}
          {promotable && line(Megaphone,t("edition.promote"),()=>{show(undefined);open("promotions");})}
          {tabs.filter(key=>["lineup","updates","social"].includes(key)).map(key=>
            <View key={key}>{line(key==="lineup"?MicVocal:Share2,ui[key],()=>{show(undefined);select(key);})}</View> )}

          {state.live &&
            state.internal &&
            line(CloudDownload, t("offline"), () => {
              show(undefined);
              open("offline");
            })}
          {state.canUseTemplate &&
            onTemplate &&
            line(Copy, t("edition.template"), () => {
              show(undefined);
              onTemplate();
            })}
          {cancel && line(AlertCircle, t(request.data ? "mRequest" : "mCancel"), () => show("cancel"))}
        </AppModal>
      )}
      {dialog === "method" && (
        <AppModal open title={t("method")} onClose={() => show(undefined)}>
          <Text style={s.strong}>{t("attributionHelp")}</Text>
          <Text style={s.note}>{t("attributionExample")}</Text>
          <Text style={s.note}>{t("aggregatedHelp")}</Text>
        </AppModal>
      )}
      {dialog === "cancel" && (
        <AppSideMenu
          open
          title={t(request.data ? "mRequest" : "mCancel")}
          onClose={() => {
            if (!busy) show(undefined);
          }}
        >
          <View style={{ gap: 18 }}>
            <FlowCancellation
              {...part}
              finance={() => open("finance")}
              request={request.data}
              refresh={() => void request.refetch()}
            />
          </View>
        </AppSideMenu>
      )}
    </ScrollView>
  );
}

function Meter({ value, total }: { value: number; total: number }) {
  return (
    <View style={{ height: 6, backgroundColor: "#373740", borderRadius: 4 }}>
      <View
        style={{
          height: 6,
          backgroundColor: c.pink,
          borderRadius: 4,
          width: (Math.max(0, Math.min(100, (value / total) * 100)) + "%") as `${number}%`,
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { fontSize: 30, fontWeight: "700", lineHeight: 38, letterSpacing: -1.35, color: c.ink },
  note: { fontSize: 14, fontWeight: "500", letterSpacing: -0.35, color: "#aaaab6" },
  heading: { fontSize: 18, fontWeight: "700", color: c.ink, letterSpacing: -0.7 },
  amount: { fontSize: 33, fontWeight: "700", letterSpacing: -1.42, color: c.ink },
  strong: { fontSize: 14, fontWeight: "600", letterSpacing: -0.28, color: c.ink },
  button: {
    minHeight: 44,
    backgroundColor: "#19191E",
    paddingHorizontal: 19,
    borderRadius: 24,
    borderCurve: "continuous",
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  columns: { flexDirection: "row", gap: 20 },
  stacked: { flexDirection: "column" },
  stat: { flexGrow: 1, flexBasis: 185, gap: 6, backgroundColor: "#17171C", padding: 18, borderRadius: 17, borderCurve: "continuous" },
  line: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 54,
    borderTopWidth: 1,
    borderTopColor: c.line,
    gap: 14,
  },
  panel: {
    minWidth: 0,
    gap: 14,
    minHeight: 160,
    padding: 21,
    borderRadius: 17,
    borderCurve: "continuous",
    backgroundColor: "#17171C",
  },
  poster: {
    minHeight: 184, flexBasis: "100%", padding: 24, justifyContent: "flex-end",
    backgroundColor: c.panel,
    borderRadius: 17,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  nav: {
    flexDirection: "row",
    gap: 24,
    rowGap: 0,
    flexWrap: "wrap",
    borderBottomColor: c.line,
    borderBottomWidth: 1,
    marginTop: 10,
    marginBottom: 25,
  },
  tier: { borderTopColor: c.line, borderTopWidth: 1, paddingVertical: 10 },
  tab: { minHeight: 47, borderBottomWidth: 3, borderBottomColor: "transparent", justifyContent: "center" },
});

import React, { useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Path } from "react-native-svg";
import { phoneCopy, shortReference } from "@packages/app-core/studio/phoneEvent";
import { CloudDownload, CheckCircle, ChevronRight, FileText, Link2, Mail, Megaphone, Search, Ticket, UsersRound, Wallet } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useSummaryFocus } from "./SummaryPane";
import { hangerPath, latestAdmissions, liveSummary, mobileSummary, type SummaryPhase, type LiveModel, type liveTeam, revenueCurves } from "@packages/app-core/studio/liveSummary";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import type { SummaryTarget } from "@packages/app-core/studio/summary";
import { useAuth } from "../auth/AuthProvider";
import { scannerApi } from "../scanner/runtime";
import { Feedback, Loading } from "../ui/common";
import { MotionPressable as Button } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { phonePanel } from "./AccountSections";
import { GlassSegmentedControl } from "../ui/GlassSegmentedControl";
import { EntryBars, useEntryChart } from "./EntryBars";
import { brief as b } from "./briefStyles";

const mint = "#63e5c4", pink = "#ff577c", muted = "#b5b5c1";
type Props = {
  model: LiveModel;
  phase: SummaryPhase;
  pending?: number;
  renderChecklist(items: ReturnType<typeof mobileSummary>["review"]): React.ReactNode;
  data: StudioOperations;
  readOnly: boolean;
  checking: boolean;
  go(to: SummaryTarget): void;
  history(): void;
  invites(create: boolean): void;
  team(openTeam:(()=>void)|undefined, action?:string): React.ReactNode;
  prepared?: boolean;
};

function Header({ title, action, open, icon, id, disabled }: {
  title: string; action: string; open(): void; icon?: React.ReactNode; id: string; disabled?: boolean;
}) {
  return <View style={s.split}>
    <View style={[b.row, s.flex]}>{icon}<Text accessibilityRole="header" style={[b.h2, s.fit]}>{title}</Text></View>
    <Button testID={id} accessibilityRole="button" disabled={disabled} onPress={open} style={s.action}>
      <Text style={s.link}>{action}</Text>
    </Button>
  </View>;
}

function Latest({ model, data, history }: Pick<Props, "model" | "data" | "history">) {
  const { controller, user } = useAuth("account");
  const token = controller.getToken();
  const focused = useSummaryFocus();
  const { scans, eventId } = data;
  const { copy } = model;
  const recent = useQuery({
    queryKey: ["studio-live-admissions", user?.id, user?.role, eventId, scans.totalScanned, scans.latest?.at],
    enabled: focused && !!token && scans.totalScanned > 0, retry: false, gcTime: 0, staleTime: 15000,
    queryFn: async ({ signal }) => {
      const result = await scannerApi.historyPage(eventId, token!, "all", undefined, signal);
      return latestAdmissions(result.scans, ({ query, limit, ...filters }) =>
        scannerApi.registry(eventId, token!, query, undefined, signal, limit, filters));
    },
  });
  return <View style={[phonePanel, s.card]}>
    <Header title={copy.latest} action={phoneCopy(copy.ro).all} open={history} id="live-history"/>
    {recent.isError ? <Feedback title={copy.error} retry={() => void recent.refetch()}/> :
      recent.isLoading ? <Loading/> : !recent.data?.length ? <Text style={b.sub}>{copy.empty}</Text> :
      recent.data.map(({ id, ticket, name, initials, time, colors }, index) =>
        <Button key={id} accessibilityRole="button" testID={"event-entry-" + index} onPress={history} style={s.entry}>
          {index > 0 && <View style={s.separator}/>}
          <View style={[s.person, { backgroundColor: colors.backgroundColor }]}>
            {initials ? <Text style={[b.text, { color: colors.color }]}>{initials}</Text> : <Ticket size={18} color={colors.color}/>}
          </View>
          <View style={s.flex}>
            <Text style={s.label}>{name || ticket}</Text>
            <Text style={b.sub}>{name && ticket + " · "}{shortReference(id, recent.data?.map(row => row.id))}</Text>
          </View>
          <CheckCircle color={mint} size={17}/><Text style={b.sub}>{time}</Text>
        </Button>)}
  </View>;
}

export function LiveTeamRows({ model, people, links, avatars, openLinks, openTeam, teamAction }: ReturnType<typeof liveTeam> & {
  model: LiveModel; openLinks(): void; openTeam?():void; teamAction?:string;
}) {
  return <>
    <Button accessibilityRole="button" disabled={!openTeam} onPress={openTeam} testID="live-team" style={[s.split, { minHeight: 58,gap:12 }]}>
      <View style={s.avatars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {!avatars.length && <UsersRound color={muted} size={22}/>}
        {avatars.map(({ color, backgroundColor, initials, online }, i) =>
          <View key={i} style={[s.person, {width:34,height:34,borderRadius:17}, { backgroundColor, opacity: online === false ? .45 : 1, marginLeft: i ? -5 : 0 }]}>
            <Text style={[b.text, { color }]}>{initials}</Text>
            {online && <View style={s.online}/>}
          </View>)}
      </View>
      <View style={s.flex}><Text style={s.label}>{phoneCopy(model.copy.ro).team}</Text>
        <Text style={b.sub}>{teamAction || people}</Text></View><ChevronRight size={16} color={muted}/>
    </Button>
    {model.state.internal && <Button testID="event-team-links" accessibilityRole="button" style={[s.split, s.linkRow]} onPress={openLinks}>
      <View style={s.linkIcon}><Link2 size={20} color={pink}/></View>
      <View style={s.flex}><Text style={s.label}>{phoneCopy(model.copy.ro).links}</Text><Text style={b.sub}>{model.copy.scanOnly}</Text></View>
      <Text style={b.sub}>{links}</Text><ChevronRight size={16} color={muted}/>
    </Button>}
  </>;
}

function LiveEntries({ model, data, go }: Pick<Props, "model" | "data" | "go">) {
  const [hour, setHour] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const { copy } = model;
  const { frame, plot, select } = useEntryChart(data, hour, copy.ro);
  const live = liveSummary(model, data, frame);
  const [entries] = model.metrics;
  const compact = width < 365;
  const range = hour ? "hour" : "quarter";
  return (
    <View style={[phonePanel, s.card, s.chart]}>
      <View style={[s.split, s.wrap, s.chartHeader]}>
        <View style={b.row}><View style={s.dot}/><Text style={s.label}>{entries.label}</Text>
          {frame.available && <Text style={s.tick} testID="entry-scale">{plot.scale}</Text>}
        </View>
        {frame.available && <GlassSegmentedControl<"quarter" | "hour"> compact testID="admission-range"
          indicatorTestID="admission-range-indicator" role="tab" value={range}
          onChange={value => { select(undefined); setHour(value === "hour"); }}
          style={{ width: Math.min(196, 114 * Math.max(1, fontScale)), marginLeft: "auto", marginRight: -7 }}
          options={[
            { value: "quarter", label: "15 min", testID: "admission-quarter" },
            { value: "hour", label: copy.hour, testID: "admission-hour" },
          ]}/>}
      </View>
      <View style={[s.split, s.wrap]}>
        <Text style={s.total}>{entries.value} <Text style={s.unit}>{entries.unit}</Text></Text>
        {frame.available && <Text testID="entry-detail" style={[b.sub, s.fit, (frame.count > 0 || !!plot.detail) && s.mint]}>
          {plot.detail ?? live.interval}
        </Text>}
      </View>
      <View style={{ minHeight: 82 }}>
        <EntryBars frame={frame} plot={plot} compact={compact} select={select}/>
        <View style={[s.split, s.wrap, { marginTop: 6 }]}>
          {frame.times.map((time, i) => <Text style={s.tick} key={i}>{time}</Text>)}
        </View>
        {!frame.count && !plot.detail && <View pointerEvents="none" style={{position:"absolute",left:0,right:0,top:2,height:54,justifyContent:"center"}}>
          <Text style={[b.sub,{textAlign:"center",fontSize:12}]}>{live.waiting ?? live.quiet}</Text></View>}
      </View>
      <View style={[s.split,s.wrap,{borderTopWidth:StyleSheet.hairlineWidth,borderColor:"#ffffff22",marginTop:8}]}>
        <Text style={b.sub}>{live.admission}</Text>
        <Button testID="live-statistics" accessibilityRole="button" style={{minHeight:48,justifyContent:"center"}} onPress={()=>go("scans")}><Text style={s.link}>{phoneCopy(copy.ro).statistics}</Text></Button>
      </View>
    </View>
  );
}

const hanger = <Svg width={22} height={22} viewBox="0 0 24 24"><Path d={hangerPath} stroke="white" fill="none" strokeWidth={1.6}/></Svg>;

export function MobileEventSummary({ phase, pending, renderChecklist, model, data, go, invites, readOnly, checking, team, history, prepared }: Props) {
  const { copy, state } = model;
  const [expanded, setExpanded] = useState(false);
  const cards = mobileSummary(model, data, phase, readOnly, pending);
  const { width, fontScale } = useWindowDimensions();
  const ready = cards.review.filter(item=>item.done).length;
  const [, sales, revenue] = model.metrics;
  const stacked = width / fontScale < 300;
  const compact = width < 365;
  const split = stacked || sales.value.length + sales.unit.length > 12 || revenue.value.length > 7;
  return <View style={s.stack} testID={phase + "-overview"}>
    {phase === "live" && <LiveEntries model={model} data={data} go={go}/>}
    {cards.showAttendance && <View style={[phonePanel, s.card]} testID="event-attendance">
      <Header title={cards.attendance} action={copy.past} open={history} id="event-history"/>
      <Text style={s.total}>{cards.attendanceValue} <Text style={s.unit}>{cards.entries}</Text></Text>
      {cards.notice && <Text style={[b.sub, { marginTop: 6 }]}>{cards.notice}</Text>}
    </View>}
    {state.internal && <>
      <View style={[{ gap: 8 }, !split && { flexDirection: "row" }]}>
        <View style={[phonePanel, s.metric, compact && s.compact, !split && s.flex]}>
          <View style={b.row}><Ticket size={16} color={muted}/><Text style={[s.caption, s.fit]}>{sales.label}</Text></View>
          <Text style={[s.value, compact && s.small]}>{sales.value} {cards.progress != null && <Text style={s.denom}>{sales.unit}</Text>}</Text>
          {cards.progress != null && <View style={b.row}>
            <View style={[b.track, s.flex, { height: 7 }]}>
              <View style={[s.bar, { width: `${100 * cards.progress}%` }]}/>
            </View>
            <Text style={s.tick}>{cards.percent}</Text>
          </View>}
        </View>
        <View style={[phonePanel, s.metric, compact && s.compact, !split && s.flex]}>
          <LinearGradient style={StyleSheet.absoluteFill} start={{ x: .3, y: 0 }} end={{ x: 1, y: 1 }} colors={["#ff005000", "#a000342e", "#c000404d"]}/>
          <Svg width={100} height={112} viewBox="0 0 100 110" style={s.curves} pointerEvents="none">
            {revenueCurves.map(d => <Path key={d} d={d} stroke="#ff2059" strokeOpacity={.36} strokeWidth={.65} fill="none"/>)}
          </Svg>
          <View style={b.row}><Wallet size={16} color={muted}/><Text style={[s.caption, s.fit]}>{revenue.label}</Text></View>
          <Text style={[s.value, compact && s.small]}>{revenue.value} <Text style={s.denom}>{revenue.unit}</Text></Text>
          <Text style={s.tick}>{cards.fees}</Text>
        </View>
      </View>
      <View style={[phonePanel, s.invites]}>
        <Button testID="event-action-guests" accessibilityRole="button" style={[s.split, s.flex, s.wrap, s.touch]} onPress={() => invites(false)}>
          <View style={b.row}><Mail size={17} color="white"/><Text style={b.text}>{copy.invites}</Text></View>
          <View style={b.row}><Text style={b.sub}>{cards.invites}</Text>{!cards.canInvite && <ChevronRight size={16} color={muted}/>}</View>
        </Button>
        {cards.canInvite && <Button testID="live-invite-new" accessibilityRole="button" accessibilityLabel={copy.invite}
          disabled={checking} onPress={() => invites(true)} style={s.action}><Text style={s.link}>{cards.create}</Text></Button>}
      </View>
    </>}
    {phase === "live" && <Latest model={model} data={data} history={history}/>}
    {cards.review.length > 0 && <View style={phonePanel}>
      <Button accessibilityRole="button" testID="event-review" accessibilityState={{ expanded }}
        onPress={() => setExpanded(value => !value)} style={s.card}>
        <View style={[s.split, { minHeight: 44 }]}>
          <Text style={[b.h2, s.fit]}>{model.checklist}</Text>
          <Text style={s.link}>{expanded ? cards.collapse : cards.reviewAction}</Text>
        </View>
        <Text style={b.sub}>{cards.ready}</Text>
        <View style={s.places}>
          {cards.review.map(({ to }, index) => <View key={to} style={[s.place, { height: 6 }, index < ready && { backgroundColor: mint }]}/>)}
        </View>
      </Button>
      {expanded && renderChecklist(cards.review)}
    </View>}
    {!cards.completed && <>
      {cards.upcoming && <View style={[phonePanel,s.card]}>
        <Header title={copy.wardrobe} action={cards.configured ? cards.places : cards.setup} id="event-action-wardrobe" open={() => go("wardrobe")} icon={hanger}/>
      </View>}
      <View style={[phonePanel, s.card]}>
        {team(checking && cards.teamTarget==="addMember" ? undefined : ()=>go(cards.teamTarget),cards.teamTarget==="addMember" ? cards.teamAction : undefined)}
      </View>
    </>}
    {state.internal && (phase === "live" || cards.upcoming || !!pending) &&
      <Button accessibilityRole="button" style={[phonePanel,s.order]} testID="live-offline" onPress={()=>go("offline")}>
        <CloudDownload size={22} color={pink}/><View style={s.flex}><Text style={s.label}>{phoneCopy(copy.ro).offline}</Text>
          <Text style={b.sub}>{pending ? phoneCopy(copy.ro).pending + " · " + pending : prepared == null ? "—" : prepared ? phoneCopy(copy.ro).ready : phoneCopy(copy.ro).prepare}</Text></View><ChevronRight color={muted} size={17}/>
      </Button>}
    {cards.rows.map(({ to, label, note }) => {
      const Icon = to === "promotions" ? Megaphone : to === "details" ? FileText : cards.completed ? Ticket : Search;
      return <Button key={to} accessibilityRole="button" testID={"event-action-" + to}
        disabled={checking && to === "promotions"} onPress={() => go(to)} style={[phonePanel, s.order]}>
        {to === "wardrobe" ? hanger : <Icon size={22} color={pink}/>}
        <Text style={[s.label, s.flex]}>{label}</Text>
        {note != null && <Text style={[b.sub, data.cloakroom.storedItems > 0 && s.link]}>{note}</Text>}
        <ChevronRight color={muted} size={17}/>
      </Button>;
    })}
  </View>;
}

const s = StyleSheet.create({
  stack: { gap: 12 },
  flex: { flex: 1, minWidth: 0 },
  fit: { flexShrink: 1 },
  wrap: { flexWrap: "wrap" },
  card: { paddingHorizontal: 15, paddingTop: 5, paddingBottom: 15 },
  chart: { paddingTop: 3, paddingBottom: 0 },
  chartHeader: { minHeight: 44, alignContent: "center" },
  split: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 7 },
  action: { minHeight: 44, minWidth: 44, alignItems: "flex-end", justifyContent: "center", flexShrink: 1 },
  link: { fontWeight: "600", fontSize: 14, color: pink },
  label: { fontWeight: "600", fontSize: 15, letterSpacing: -.35, color: "white" },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: mint },
  mint: { color: mint, fontWeight: "600" },
  total: { color: "white", fontWeight: "700", fontSize: 36, letterSpacing: -1.3 },
  unit: { fontSize: 18, fontWeight: "400", color: muted, letterSpacing: -.3 },
  tick: { fontSize: 11, color: "#c5c5ce" },
  bar: { height: "100%", borderRadius: 6, backgroundColor: pink },
  metric: { minHeight: 112, padding: 14, gap: 7, justifyContent: "space-between" },
  compact: { paddingHorizontal: 10 },
  caption: { fontSize: 13, color: "#fafafa" },
  value: { fontWeight: "700", fontSize: 28, color: "#fff", letterSpacing: -.9 },
  small: { fontSize: 23 },
  denom: { fontSize: 15, color: muted, fontWeight: "400", letterSpacing: -.25 },
  curves: { position: "absolute", bottom: 0, right: 0 },
  invites: { flexDirection: "row", alignItems: "center", gap: 13, paddingHorizontal: 15 },
  touch: { minHeight: 46, paddingVertical: 6, alignContent: "center", rowGap: 2 },
  separator: { position:"absolute", top:0, left:49, right:0, height:StyleSheet.hairlineWidth, backgroundColor:"#ffffff18" },
  linkRow: { marginTop: 8, paddingTop:12, borderTopWidth:StyleSheet.hairlineWidth, borderTopColor:"#ffffff18" },
  entry: { flexDirection: "row", alignItems: "center", minHeight: 57, gap: 9, paddingVertical: 5 },
  person: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  places: { flexDirection: "row", gap: 3, marginTop: 14, marginBottom: 5 },
  place: { height: 14, borderRadius: 4, flex: 1, backgroundColor: "#414148" },
  avatars: { flexDirection: "row", alignItems: "center" },
  online: { position: "absolute", width: 12, height: 12, borderRadius: 6, bottom: 0, right: 0, borderColor: "#1c1c1e", borderWidth: 2, backgroundColor: mint },
  linkIcon: { padding: 6, borderRadius: 10, backgroundColor: "#141417" },
  order: { minHeight: 50, flexDirection: "row", alignItems: "center", paddingHorizontal: 16, gap: 14, paddingVertical: 8 },
});

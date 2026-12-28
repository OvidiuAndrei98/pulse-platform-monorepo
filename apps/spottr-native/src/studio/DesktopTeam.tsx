import React, { useEffect, useRef, useState } from "react";
import { useWindowDimensions, Keyboard, Pressable, ScrollView, StyleSheet, View, type ViewInstance } from "react-native";
import { ChevronRight, Link2, Plus, ScanLine, Shirt, SlidersHorizontal } from "lucide-react-native";
import { desktopCopy, directoryFilters, directoryPresence, teamAvatar, teamDirectory, teamInitials, type Assignment } from "@packages/app-core/studio/desktopEvent";
import { gateState, gateTime, type GateEntry } from "@packages/app-core/studio/gateAccess";
import type { StudioFilterValues } from "@packages/app-core/studio/filters";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import type { DashboardEvent } from "../dashboard/data";
import { StudioSearch } from "./StudioFilters";
import { StudioFilterPanel } from "./StudioFilterPanel";
import { MobileEventNav } from "./MobileEventNav";
import { DesktopTableRow } from "./DesktopTableRow";
import { GuestPager } from "./GuestTable";
import { useFlowText } from "./FlowControls";
import { flowColors as c, useFlowLayout, studioScrollProps } from "./flowTheme";
import { useRailLock } from "./StudioRail";

import { gateLabel, linkGroup, phoneCopy, phoneLinks, teamStatus } from "@packages/app-core/studio/phoneEvent";
import { FlowBack } from "./FlowControls";
import { phonePanel } from "./AccountSections";
type Props = {
  back():void;
  event: DashboardEvent;
  list(): void;
  overview(): void;
  rows: Assignment[];
  history: boolean;
  showHistory(open: boolean): void;
  links?: readonly GateEntry[];
  linkFeedback: React.ReactNode;
  onRevoke(item: GateEntry): void;
  editable: boolean;
  add?: () => void;
  gate?: () => void;
  busy: boolean;
  inspect(id: string): void;
  feedback: React.ReactNode;
  children?: React.ReactNode;
};

export function DesktopTeam({ back,event, list, overview, rows: members, history, showHistory, links, gate, add, busy, inspect,
  feedback, children, editable, onRevoke, linkFeedback }: Props) {
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const { pad, inset, top, width, wide } = useFlowLayout();
  const compact = width < 1040;
  const {fontScale:fontScale}=useWindowDimensions();
  const stackAction=!wide && width / fontScale < 360;
  const edge = compact ? 12 : 18;
  const ro = language === "ro";
  const ui = desktopCopy(ro);
  const anchor = useRef<ViewInstance>(null);
  const [filtering, filter] = useState(false);
  useRailLock(busy);
  const [query, search] = useState("");
  const [filters, setFilters] = useState<StudioFilterValues>({});
  const [index, setIndex] = useState(0);
  const [now, setNow] = useState(Date.now);
  const status=teamStatus(members??[],links,now);
  const showLinks = history && !!gate;
  useEffect(() => {
    if (!showLinks) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [showLinks]);
  const groups = directoryFilters(showLinks, ro, t("wardrobe"));
  const caption = groups[0].options.find(option => option.value && option.value === filters.access)?.label;
  const page = teamDirectory(members ?? [], wide ? links ?? [] : phoneLinks(links ?? [],now), showLinks, query, filters.access ?? "", index, now);
  const count = new Set(members?.map(person => person.id)).size;
  const name = showLinks && !wide ? phoneCopy(ro).links : t(showLinks ? "linksTab" : "membersTab");
  const placeholder = showLinks ? ui.linkSearch : ui.teamSearch;
  const date = new Date(event.startTime).toLocaleDateString(ro ? "ro-RO" : "en-GB", {
    timeZone: "Europe/Bucharest", day: "numeric", month: "short",
  });
  const action = showLinks ? editable && gate : add;
  const columns = showLinks ? [ui.entrance, ui.permission, ui.interval, ui.status] :
    [ui.teammate, ui.role, ui.teamEvent, ui.status];
  function switchTab(next: boolean) {
    if (showLinks === next) return;
    setNow(Date.now());
    setIndex(0);
    setFilters({});
    search("");
    showHistory(next);
  }
  function apply(next: StudioFilterValues) {
    setFilters(next);
    setIndex(0);
  }
  const layout = [s.person, s.access, s.event, compact ? s.smallStatus : s.status];
  const gap = compact ? 8 : 14;
  const tail = showLinks ? (compact ? 82 : 114) : 16;
  const tab = (isLinks: boolean, value?: number) => {
    const current = isLinks === showLinks;
    return <Pressable accessibilityRole="tab" testID={isLinks ? "team-links-tab" : "team-members-tab"}
      accessibilityState={{selected: current}} style={[s.tab,!wide && {flexDirection:"column",gap:3,flex:1,minHeight:60,justifyContent:"center"}, current && {borderBottomColor: c.pink}]}
      onPress={() => switchTab(isLinks)}>
      <Text style={current ? s.strong : s.note}>{!wide && isLinks ? phoneCopy(ro).links : t(isLinks ? "linksTab" : "membersTab")}</Text>
      {value !== undefined && <Text style={[s.count, current && s.current]}>{wide?value:isLinks?status.links:status.members}</Text>}
    </Pressable>;
  };
  return <ScrollView {...studioScrollProps} testID="flow-team"
    contentContainerStyle={{paddingHorizontal: pad, paddingTop: top, paddingBottom: inset + (wide ? 6 : 110)}}>
    <MobileEventNav page="team" disabled={busy}/>
    {wide && <View style={[s.row, s.trail]}>
      <Pressable accessibilityRole="link" disabled={busy} onPress={list} hitSlop={6}><Text style={s.small}>{ui.events}</Text></Pressable>
      <ChevronRight size={13} color={c.muted} />
      <Pressable accessibilityRole="link" disabled={busy} onPress={overview} hitSlop={6} style={{flexShrink:1}}>
        <Text numberOfLines={1} style={s.small}>{event.title}</Text>
      </Pressable>
      <ChevronRight size={13} color={c.muted} />
      <Text style={[s.strong,{fontSize:13}]}>{t("railAccess")}</Text>
    </View>}
    <View style={[s.row,stackAction && {flexWrap:"wrap"}]}>
      {!wide && <FlowBack onPress={back}/>}
      <View style={{flex:1, gap:5}}>
        <Text accessibilityRole="header" style={[s.title,!wide && {fontSize:22, lineHeight:26}]}>{t("railAccess")}</Text>
        <Text style={s.small}>{event.title} · {date}</Text>
      </View>
      {action && <Pressable accessibilityRole="button" disabled={busy} testID={showLinks ? "flow-team-gate" : "flow-team-addTeammate"}
        onPress={action} style={[s.button, {backgroundColor:"#d9003a"}, !wide && {width:stackAction?"100%":138,paddingHorizontal:9,borderRadius:9999,borderCurve:"continuous"}]}>
        <Plus size={18} color="white" /><Text style={[s.strong,!wide && {flexShrink:1,textAlign:"center"}]}>{showLinks ? ui.newLink : ui.addMember}</Text>
      </Pressable>}
    </View>
    <View style={[s.row, s.tabs]}>{tab(false, feedback ? undefined : count)}{gate && tab(true, links?.length)}</View>
    {feedback}
    <View style={[s.row, {marginBottom:16}]}>
      <View style={{flex:1}}>
        <StudioSearch query={query} placeholder={placeholder} onQueryChange={next => { search(next); setIndex(0); }}/>
      </View>
      {!event.externalTicketUrl && <Pressable ref={anchor} accessibilityRole="button" testID="team-filter"
        accessibilityState={{expanded:filtering}} style={[s.button,!wide && {maxWidth:"38%",paddingHorizontal:10}]} onPress={() => { Keyboard.dismiss(); filter(true); }}>
        <SlidersHorizontal size={17} color={c.ink} /><Text style={[s.strong,{flexShrink:1}]} numberOfLines={1}>{caption ?? copy("common.filters")}</Text>
      </Pressable>}
    </View>
    {filtering && <StudioFilterPanel anchor={anchor} groups={groups} title={name} values={filters} onApply={apply}
      count={draft => teamDirectory(members, links ?? [], showLinks, query, draft.access ?? "", 0, now).total}
      onClose={() => { filter(false); requestAnimationFrame(() => anchor.current?.focus()); }} />}
    {showLinks && !links ? linkFeedback : <>
      <View style={wide?s.panel:phonePanel} testID={showLinks ? "gate-history" : "team-directory"}>
        {wide && <View style={[s.row, {gap, minHeight:43, paddingHorizontal:edge}]}>
          {columns.map((column, i) => (wide || i === 0 || i === 3) && <Text style={[s.column,layout[i]]} key={column}>{column}</Text>)}
          <View style={{width:tail}}/>
        </View>}
        {page.items.map((row,i) => {
          if ("assignments" in row) {
            const avatar = teamAvatar(row.id);
            const presence = directoryPresence(row.assignments);
            return <DesktopTableRow inset={edge} key={row.id} testID="team-member" disabled={busy}
              onPress={() => inspect(row.id)} style={{...s.line, gap}}>
              <View style={[s.person, s.row, {gap:compact ? 6 : 10}]}>
                {<View style={[s.avatar, {backgroundColor:avatar.backgroundColor}, wide && compact && {width:30,height:30}]}>
                  <Text style={[s.strong,{fontSize:12,color:avatar.color}]}>{teamInitials(row.name)}</Text>
                </View>}
                <View style={{flex:1,gap:3}}>
                  <Text style={s.strong}>{row.name}</Text>
                  {!wide && <Text style={s.small}>{row.assignments.map(item => item.supervisor ? t("deskLead") :
                    item.role === "desk" ? t("wardrobe") : ui.scanAccess).join(" · ")}</Text>}
                </View>
              </View>
              {wide && <><View style={[s.access, s.row, {flexWrap:"wrap",gap:6}]}>
                {row.assignments.map(item => {
                  const Icon = item.role === "desk" ? Shirt : ScanLine;
                  return <View style={[s.badge,compact && {paddingHorizontal:5}]} key={item.role}>
                    <Icon size={14} color="#ff96ad" />
                    <Text style={[s.ink,{flexShrink:1,fontSize:compact?12:13}]}>{item.supervisor ? t("deskLead") :
                      item.role === "desk" ? t("wardrobe") : ui.scanAccess}</Text>
                  </View>;
                })}
              </View>
              <Text style={[s.event, s.ink]}>{event.title}</Text></>}
              <View style={layout[3]}><Status label={t(presence.label)} state={presence.state} /></View>
              <ChevronRight size={16} color={c.muted} />
            </DesktopTableRow>;
          }
          const state = gateState(row, now);
            const group=linkGroup(row,now);
            const previous=page.items[i-1];
            const heading=!wide && (!previous || "assignments" in previous || linkGroup(previous,now)!==group);
          if(!wide) return <View key={row.id} style={{paddingHorizontal:16}}>
            {heading && <Text style={[s.strong,{paddingTop:16}]}>{phoneCopy(ro)[group]}</Text>}
            <View style={{paddingVertical:12,gap:6,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:c.line}}>
              <View style={[s.row,{flexWrap:"wrap"}]}>
                <Link2 size={16} color="#ff96ad"/>
                <Text style={[s.strong,{flexGrow:1,flexShrink:1}]}>{gateLabel(row,links)}</Text>
                <Status label={t(state)} state={state}/>
              </View>
              <View style={[s.row,{flexWrap:"wrap"}]}>
                <Text style={[s.small,{flexGrow:1,flexShrink:1}]}>{gateTime(language,row.startsAt,row.endsAt,true)}</Text>
                {(state==="gateActive" || state==="gateScheduled") &&
                  <Pressable accessibilityRole="button" disabled={busy} testID="flow-access" style={s.revoke}
                    accessibilityLabel={t("memberRevoke")+" · "+gateLabel(row,links)} onPress={()=>onRevoke(row)}>
                    <Text style={[s.small,{color:"#ff96ad"}]}>{t("memberRevoke")}</Text>
                  </Pressable>}
              </View>
            </View>
          </View>;
          return <View key={row.id} style={[s.row, s.line, {gap, paddingHorizontal:edge, borderTopColor:c.line, borderTopWidth:1}]}>
            <View style={[s.person,s.row]}><Link2 size={16} color="#ff96ad"/><View style={{flex:1}}><Text style={s.strong}>{wide?row.label:gateLabel(row,links)}</Text>
              {!wide && <Text style={s.small}>{gateTime(language, row.startsAt, row.endsAt,true)}</Text>}</View></View>
            {wide && <><View style={s.access}><View style={s.badge}>
              <ScanLine size={14} color="#ff96ad" /><Text style={[s.ink,{flexShrink:1,fontSize:13}]}>{ui.scanAccess}</Text>
            </View></View>
            <Text style={[s.event,s.ink]}>{gateTime(language, row.startsAt, row.endsAt,true)}</Text></>}
            <View style={layout[3]}><Status label={t(state)} state={state} /></View>
            <View style={{width:tail}}>
              {(state === "gateActive" || state === "gateScheduled") &&
                <Pressable accessibilityRole="button" disabled={busy} testID="flow-access" style={s.revoke}
                  accessibilityLabel={t("memberRevoke") + " · " + (wide?row.label:gateLabel(row,links))} onPress={() => onRevoke(row)}>
                  <Text style={[s.small,{color:"#ff96ad"}]}>{t("memberRevoke")}</Text>
                </Pressable>}
            </View>
          </View>;
        })}
        {!page.total && !feedback && <Text style={[s.note,{padding:20}]}>{ui.noResults}</Text>}
      </View>
      {page.total > 0 && (wide || page.start>0 || page.end<page.total) && <View style={{marginTop:16}}>
        <GuestPager id={showLinks ? "team-links" : "team-members"} name={name} page={page} onChange={setIndex}
          summary={`${page.start + 1}–${page.end} ${ui.of} ${page.total}`} />
      </View>}
    </>}
    {children}
  </ScrollView>;
}

function Status({state, label}: {state: ReturnType<typeof gateState> | ReturnType<typeof directoryPresence>["state"]; label: string}) {
  const [backgroundColor,color] = state === "gateActive" || state === "active" ? ["#0e302b","#65e0ba"] :
    state === "gateScheduled" ? ["#372b18","#ffca80"] : ["#282830","#c1c1cf"];
  return <View style={[s.pill,{backgroundColor}]}>
    <View style={{width:6,height:6,borderRadius:3,backgroundColor:color}}/>
    <Text accessibilityLabel={label} style={[s.strong,{fontSize:12,color,flexShrink:1}]}>{state === "unknown" ? "—" : label}</Text>
  </View>;
}

const s = StyleSheet.create({
  row: { flexDirection:"row", alignItems:"center", gap:10 },
  trail: { minHeight:36, marginBottom:20 },
  title: { fontSize:30, fontWeight:"700", lineHeight:36, letterSpacing:-1.35, color:c.ink },
  small: { fontSize:13, fontWeight:"500", color:c.muted, letterSpacing:-.3 },
  note: { fontSize:14, fontWeight:"500", color:c.muted, letterSpacing:-.35 },
  strong: { fontSize:14, fontWeight:"600", color:c.ink, letterSpacing:-.28 },
  ink: { fontSize:14, color:c.ink, letterSpacing:-.3 },
  button: { flexDirection:"row", alignItems:"center", justifyContent:"center", gap:8, paddingHorizontal:18,
    minHeight:44, backgroundColor:"#25252b", borderRadius:24 },
  tabs: { gap:24, flexWrap:"wrap", marginTop:15, marginBottom:16, borderBottomWidth:1, borderBottomColor:c.line },
  tab: { flexDirection:"row", alignItems:"center", gap:6, minHeight:47, borderBottomWidth:2, borderBottomColor:"transparent" },
  count: { fontSize:12, lineHeight:20, minWidth:20, textAlign:"center", color:c.muted,
    backgroundColor:"#28282f", paddingHorizontal:6, borderRadius:12, overflow:"hidden" },
  current: { backgroundColor:"#441725", color:"#ff9aaf" },
  panel: { borderWidth:1, borderColor:"#2b2b32", borderRadius:18, backgroundColor:"#141418", overflow:"hidden" },
  line: { minHeight:65, paddingVertical:10 },
  column: { fontSize:12, color:c.muted },
  person: { flex:1.18, minWidth:0 },
  access: { flex:1, minWidth:0 },
  event: { flex:.7, minWidth:0 },
  status: { flex:.39, minWidth:88 },
  smallStatus: { width:68 },
  avatar: { width:36,height:36,borderRadius:18,alignItems:"center",justifyContent:"center" },
  badge: { flexDirection:"row",alignItems:"center",gap:6,paddingVertical:4,paddingHorizontal:8,borderRadius:8,
    backgroundColor:"#222228",borderColor:"#333339",borderWidth:1, maxWidth:"100%",alignSelf:"flex-start" },
  pill: { flexDirection:"row", alignItems:"center", gap:6, paddingHorizontal:8, minHeight:24,
    borderRadius:14, alignSelf:"flex-start", maxWidth:"100%" },
  revoke: { minHeight:44, justifyContent:"center", alignItems:"flex-end" },
});

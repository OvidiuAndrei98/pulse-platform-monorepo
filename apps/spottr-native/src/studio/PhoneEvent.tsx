import React, { useState } from "react";
import { View, StyleSheet, ScrollView, Keyboard } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { AlertCircle, Copy, Megaphone, Share2, Star } from "lucide-react-native";
import { phoneCopy, phonePage, phoneTab, runningOrder, type PhonePage } from "@packages/app-core/studio/phoneEvent";
import { useStudioBackStep } from "../dashboard/StudioBack";
import { useAuth } from "../auth/AuthProvider";
import { MotionPressable as Button } from "../ui/MotionPressable";
import { EventImage } from "../ui/common";
import { PhoneAccountGroup as Group, PhoneAccountRow as Row, phonePanel } from "./AccountSections";
import { FlowRoster } from "./FlowRoster";
import { FlowBack } from "./FlowControls";
import { EventBrief, brief as b } from "./EventBrief";
import { VenueStatus } from "./VenueStatus";
import { StudioTabPane } from "./StudioTabPane";
import { MobileEventNav } from "./MobileEventNav";
import { EventOrders } from "./EventOrders";
import { useStudioAction } from "../dashboard/StudioBack";
import { summaryModel, type SummaryTarget } from "@packages/app-core/studio/summary";
import { useStudioCancellation } from "./useStudioCancellation";
import { usePreventRemove } from "@react-navigation/native";
import { desktopCopy, availableSections, teamInitials } from "@packages/app-core/studio/desktopEvent";
import { dashboardEventStatus } from "@packages/app-core/events/dashboardEvents";
import { Feedback, Loading } from "../ui/common";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { useRailLock } from "./StudioRail";
import type { EditionProps } from "./FlowEdition";
import { editionSummary } from "@packages/app-core/studio/editionSummary";
import { formatAmount } from "./FlowMetrics";
import { useFlowText } from "./FlowControls";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";
import { GuestList } from "./GuestList";
import { FlowCancellation, FlowUpdates } from "./FlowPublishing";
import { DesktopTickets } from "./DesktopTickets";
const ignoreTotals = () => {};

export function PhoneEvent({event,state,now,data,retry,refreshOperations,prepared,workspace,exit,active=true}:EditionProps) {
  const { user, controller } = useAuth("account");
  const { t,language } = useFlowText();
  const { copy } = usePreferences("copy");
  const { top,pad,inset,height } = useFlowLayout();
  const { open, onTemplate, initialSection } = workspace;
  const [nativeSection, select] = useState(initialSection);
  const selected = workspace.onSection ? initialSection : nativeSection;
  const [expanded, expand] = useState(false);
  const page = phonePage(state,selected);
  const tab = phoneTab(page);
  const ui = desktopCopy(language==="ro");
  const title = phoneCopy(language==="ro");
  const ref = React.useRef<React.ElementRef<typeof ScrollView>>(null);
  const salesRef = React.useRef<React.ElementRef<typeof ScrollView>>(null);
  const [salesOpened, keepSales] = useState(tab==="tickets");
  const [entriesOpened, keepEntries] = useState(tab==="entries");
  const sections = availableSections(state);
  const [busy, lock] = useState(false);
  usePreventRemove(busy, () => {});
  useRailLock(busy);
  const { request, blocked, rechecking } = useStudioCancellation(event.id, state.draft, active);
  const readOnly = !state.editable || blocked;
  const checking = state.editable && rechecking;
  const promotable = state.prepare && state.promote && !readOnly;
  const cancel = !!request.data || (!readOnly && ["published", "scheduled"].includes(event.status));
  const part = {event, readOnly, busy:lock, exit};
  const model = summaryModel(event,now,language,data,prepared && !workspace.pendingScans);
  const status = state.live ? ui.live : state.prepare && event.status==="published" ? t("filter.upcoming") : copy(dashboardEventStatus(event,now));
  const shortcut = page==="orders" || page==="checked" || page==="find";
  const switchTab = (next:PhonePage, remember=false) => {
    if (busy || next===page) return;
    Keyboard.dismiss();
    if (phoneTab(next)==="entries") keepEntries(true);
    if (phoneTab(next)==="tickets") keepSales(true);
    if (workspace.onSection) workspace.onSection(next,remember);
    else select(next);
  };
  const leaveShortcut = () => {
    Keyboard.dismiss();
    if (workspace.onSection || initialSection===page) exit();
    else switchTab("summary");
  };
  useStudioBackStep(shortcut && active && !workspace.onSection && page!==initialSection ? leaveShortcut : undefined);
  const visit = useStudioAction((key:PhonePage) => {
    if (busy) return;
    if (key==="social" || key==="method") return open("social");
    if (phoneTab(key)) return switchTab(key,true);
    workspace.visit?.(key);
  });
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
    if (to==="details") return visit("details");
    if (to==="links") return open("team",undefined,"temporary");
    if (to==="tickets" || to==="guests") return visit(to==="tickets" ? "orders" : "guests");
    open(to);
  });
  const info = editionSummary(event,"overview",language,t,now);
  const artists = runningOrder(event.lineup ?? [],event.startTime);
  const editTypes = readOnly ? undefined : () => open("edit","tickets");
  const token = controller.getToken();
  const action = (label:string,run:()=>void,id?:string) => <Button accessibilityRole="button" disabled={busy}
    testID={id} onPress={run} style={[b.pill,{backgroundColor:"#101014cc",paddingHorizontal:12,borderColor:"#ffffff30",borderWidth:1,minHeight:44}]}>
    <Text style={[b.text,{fontSize:13}]}>{label}</Text></Button>;
  const details = page==="details" || page==="lineup" || page==="social" || page==="method" || (page==="cancellation" && !cancel && !request.isPending);
  return <View style={{flex:1,paddingTop:top}}>
    {tab && <MobileEventNav page={tab==="entries"?"summary":tab} horizontal={pad} phonePage={tab} disabled={busy} onBack={shortcut?leaveShortcut:exit}
      onTab={value=>{if(value!==tab) switchTab(value);}}/>}
    <View style={{flex:1}}>
      {(entriesOpened || tab==="entries") && (state.canInspectTickets || state.canPrepare) && state.internal && user && token && workspace.onHistory &&
        <StudioTabPane visible={tab==="entries"} active={active}>
          <FlowRoster inline initial={page==="find" || page==="checked" ? page : undefined} active={active && tab==="entries"} userId={user.id} token={token}
            eventId={event.id} title={event.title} history={workspace.onHistory} scan={state.canScan ? ()=>go("scanner") : undefined}
            exit={exit} onTotals={ignoreTotals}/>
        </StudioTabPane>}
      {(salesOpened || tab==="tickets") && state.showSales && <StudioTabPane visible={tab==="tickets"} active={active}>
        <ScrollView {...studioScrollProps} ref={salesRef} keyboardShouldPersistTaps="handled" scrollsToTop={tab==="tickets"}
          contentContainerStyle={{paddingHorizontal:pad,paddingBottom:inset+14,gap:16}}>
          <EventOrders event={event} active={active && tab==="tickets"} phone={visit} focusSearch={page==="orders"}
            data={data} stamp={model.stamp} top={()=>salesRef.current?.scrollTo({y:0})} invites={()=>visit("guests")}
            edit={editTypes} refresh={()=>{refreshOperations?.();void request.refetch();}}>
            <View style={{height:Math.max(440,height-200)}}><DesktopTickets event={event} active={active && tab==="tickets"} editTypes={editTypes}/></View>
          </EventOrders>
        </ScrollView>
      </StudioTabPane>}
      <StudioTabPane visible={!tab || tab==="summary"} active={active}>
      <ScrollView {...studioScrollProps} ref={ref} keyboardShouldPersistTaps="handled" testID="flow-management"
        scrollsToTop={!tab || tab==="summary"} contentContainerStyle={{paddingHorizontal:pad,paddingBottom:inset+14,gap:16,flexGrow:1}}>
      {request.isError && <Feedback title={t("loadError")} retry={()=>void request.refetch()}/>}
      {!!tab && <View testID={state.archive?"flow-edition-archive":"flow-edition"} style={{gap:16}}>
        <EventBrief event={event} model={model} data={data} go={go} status={status} readOnly={readOnly && !checking}
          checking={checking} editLabel={t("mEdit")} prepared={prepared && !workspace.pendingScans} pending={workspace.pendingScans}
          history={()=>visit("checked")} failed={!!retry} discounts={()=>visit("codes")} invites={create=>visit(create?"new-invite":"guests")}
          more={sections.includes("updates") && action(title.updates,()=>visit("updates"),"event-tab-updates")}/>
        {retry && <Feedback title={t("loadError")} retry={retry}/>}
      </View>}
      {page==="types" && <><View style={b.row}><FlowBack onPress={exit}/><Text style={b.h2}>{title.tickets}</Text></View>
        <EventOrders types phone={visit} event={event} active={active} data={data} stamp={model.stamp} edit={editTypes} invites={()=>visit("guests")} refresh={()=>refreshOperations?.()} top={()=>ref.current?.scrollTo({y:0})}>
          <View style={{height:Math.max(440,height-150)}}><DesktopTickets event={event} active={active} editTypes={editTypes}/></View>
        </EventOrders></>}
      {["guests","new-invite","codes"].includes(page) && (!state.draft && request.isPending ? <Loading/> :
        <GuestList key={page} {...part} invitations={page!=="codes"} startInvite={page==="new-invite" && (!readOnly || checking)}/>)}
      {page==="updates" && <FlowUpdates {...part}/>}
      {page==="cancellation" && (request.isPending ? <Loading/> : cancel &&
        <FlowCancellation {...part} finance={()=>open("finance")} request={request.data} refresh={()=>void request.refetch()}/>)}
      {details && <>
        <View style={b.row}><FlowBack onPress={exit}/><View style={{flex:1}}>
          <Text style={b.h2}>{title.details}</Text><Text style={b.sub}>{model.stamp}</Text></View>
          {!readOnly && action(model.copy.edit,()=>go("edit"))}</View>
        <View style={[phonePanel,{minHeight:184,padding:16,justifyContent:"space-between",overflow:"hidden"}]}>
          <EventImage style={StyleSheet.absoluteFill} uri={event.bannerUrl ?? undefined}/>
          <LinearGradient style={StyleSheet.absoluteFill} colors={["#05050750","#050507f0"]}/>
          <View style={[b.badge,{alignSelf:"flex-start"},state.live&&{backgroundColor:"#0d352e"}]}><Text style={[b.text,state.live&&{color:"#65dfb9"}]}>{state.live?"●  Live":status}</Text></View>
          <View><Text style={b.title}>{event.title}</Text><Text style={b.text}>{model.venue}</Text></View>
        </View>
        <VenueStatus event={event} edit={readOnly ? undefined : () => open("edit", "date")} />
        {!!info.metadata && <Text style={b.sub}>{info.metadata}</Text>}
        {!!info.description && <Text style={{color:c.ink,fontSize:15,lineHeight:22}}>{info.description}</Text>}
        {(artists.length>0 || !readOnly) && <View style={{gap:8}}>
          <View style={b.split}><Text style={b.h2}>{title.lineup}</Text>
            {!readOnly && <Button testID="studio-edit-lineup" accessibilityRole="button" onPress={()=>open("edit","lineup")} style={s.link}>
              <Text style={b.link}>{ui.editLineup}</Text></Button>}</View>
          <View style={artists.length<=3 ? s.portraits : phonePanel}>
            {artists.slice(0,expanded?undefined:5).map((a,i)=>{
              const portrait=artists.length<=3;
              return <View key={a.id ?? i} style={portrait ? [s.portrait,artists.length===1 && {minHeight:184}] : [b.line,i>0&&b.border,{paddingHorizontal:16}]}>
                {a.imageUrl ? <EventImage uri={a.imageUrl} style={portrait?StyleSheet.absoluteFill:s.image}/> : <View accessible={false} style={[portrait?StyleSheet.absoluteFill:s.image,{backgroundColor:"#2a2930",alignItems:"center",justifyContent:"center",paddingBottom:portrait?38:0}]}>
                  <Text style={[b.text,{fontSize:portrait?30:15,fontWeight:"700"}]}>{teamInitials(a.name)}</Text>
                </View>}
                {portrait && <LinearGradient style={StyleSheet.absoluteFill} colors={["transparent","#07070af5"]}/>}
                <View style={!portrait && {flex:1}}><Text style={b.text}>{a.name} {a.isHeadliner && <Star size={14} color="#ffca64"/>}</Text>
                  <Text style={[b.sub,{color:"#dedee6"}]}>{[a.performanceTime,a.stage].filter(Boolean).join(" · ")}</Text></View>
              </View>;
            })}
          </View>
          {artists.length>5 && !expanded && action(title.more,()=>expand(true))}
          {artists.some(a=>a.performanceTime) && <Text style={b.sub}>{title.local}</Text>}
        </View>}
        <Group>
          <View style={[b.split,{padding:16}]}>{info.metrics?.map(([label,value],i)=><View key={label} style={{flexShrink:1}}>
            <Text style={b.sub}>{label}</Text><Text style={[b.title,{fontSize:23}]}>{i===2 && data ? formatAmount(data.scans.totalScanned,language):value}</Text></View>)}</View>
          {sections.includes("social") && <Row testID="event-tab-social" icon={Share2} title={title.social} onPress={()=>visit("social")}/>}
        </Group>
        {(promotable || state.canUseTemplate) && <Group>
          {promotable && <Row first testID="studio-promote" icon={Megaphone} title={t("promote")} onPress={()=>open("promotions")}/>}
          {state.canUseTemplate && <Row first={!promotable} testID="studio-template" icon={Copy} title={t("template")} onPress={()=>go("duplicate")}/>}
        </Group>}
        {cancel && <Group><Row first danger testID="studio-mCancel" icon={AlertCircle} title={t(request.data?"mRequest":"mCancel")} onPress={()=>visit("cancellation")}/></Group>}
      </>}
      </ScrollView>
      </StudioTabPane>
    </View>
  </View>;
}

const s=StyleSheet.create({
  portraits:{flexDirection:"row",gap:8},
  portrait:{flex:1,minHeight:138,padding:10,borderRadius:20,borderCurve:"continuous",overflow:"hidden",justifyContent:"flex-end"},
  image:{width:44,height:44,borderRadius:14},
  link:{minHeight:44,justifyContent:"center"},
});

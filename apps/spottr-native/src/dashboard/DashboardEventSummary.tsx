import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { ArrowLeft, Pencil, ScanLine, Shirt } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { usePreferences } from "../usePreferences";
import { useEventClock } from "../data/useEventClock";
import { formatDate } from "../data/events";
import { Text } from "../ui/Text";
import { EventImage } from "../ui/common";
import { ActionButton } from "../ui/ActionButton";
import { colors } from "../ui/theme";
import {
  dashboardEventCapabilities, dashboardEventStatus, studioEventMetrics, dashboardEventSummarySections, type DashboardEventSummarySection,
} from "@packages/app-core/events/dashboardEvents";
import { Action } from "./common";
import type { DashboardEvent } from "./data";
import { EventManagement } from "./EventManagement";

const sectionKeys = {
  overview: "dashboardNav.summaryOverview", lineup: "dashboardNav.summaryLineup",
  tickets: "dashboardNav.summaryTickets", admin: "dashboardNav.summaryAdmin",
};

export function DashboardEventSummary({ event, fromDashboard, onBack, onEdit, onTemplate, onScanner, onWardrobe, onPromote }: {
  fromDashboard?: boolean;
  event: DashboardEvent; onBack(): void; onEdit(): void; onTemplate(): void;
  onScanner(): void; onWardrobe(): void; onPromote(): void;
}) {
  const { copy, language } = usePreferences();
  const [section, setSection] = useState<DashboardEventSummarySection>("overview");
  const now = useEventClock(event);
  const state = dashboardEventCapabilities(event, now);
  const counts = studioEventMetrics(event);
  const metrics = [
    ["dashboard.ticketsSold", counts.sold, counts.capacity !== undefined ? "/ " + counts.capacity : ""],
    ["organizerEvents.revenue", counts.revenue, "RON"],
    ["dashboard.ticketsScanned", counts.scanned, ""],
  ] as const;
  const status = dashboardEventStatus(event, now);
  const money = new Intl.NumberFormat(language, { style: "currency", currency: "RON" });
  return (
    <View testID="dashboard-event-summary" style={styles.body}>
      <View style={[styles.actions, {justifyContent:"space-between"}]}>
        <ActionButton tone="secondary" accessibilityLabel={copy(fromDashboard ? "dashboardNav.backToDashboard" : "dashboardNav.backToEvents")}
          style={{width:44,paddingHorizontal:0}} onPress={onBack} icon={<ArrowLeft size={18} />} />
        {state.editable && <ActionButton testID="dashboard-event-edit" tone="secondary" onPress={onEdit} icon={<Pencil size={16}/>}
          title={copy(event.status === "draft" ? "dashboardNav.continueEditing" : "eventForm.editEvent")} />}
      </View>
      <View style={styles.hero}>
        {event.bannerUrl && <EventImage uri={event.bannerUrl} style={StyleSheet.absoluteFill} />}
        <LinearGradient start={{x:0,y:0.6}} end={{x:1,y:0}} colors={["#000000ef", "#000000a6", "#00000033"]} style={StyleSheet.absoluteFill} />
        <Text style={{ color: state.live ? colors.accent : colors.text, fontSize: 13, alignSelf:"flex-start", backgroundColor:"#000a", borderRadius:16, overflow:"hidden", paddingHorizontal:10, paddingVertical:6, marginBottom:14 }}>{copy(status)}</Text>
        <Text accessibilityRole="header" style={styles.title}>{event.title}</Text>
        <Text style={styles.metadata}>{[formatDate(event.startTime, language, true), formatDate(event.endTime, language, true)].filter(Boolean).join(" – ")}</Text>
        <Text style={styles.metadata}>{[event.locationName, event.city].filter(Boolean).join(" · ")}</Text>
        <Text style={styles.metadata}>{[event.category, event.vibe].filter(Boolean).join(" · ")}</Text>
        {event.status === "scheduled" && event.publishAt && (
          <Text style={styles.metadata}>{copy("organizerEvents.publishesAt", { date: formatDate(event.publishAt, language, true) })}</Text>
        )}
      </View>
      {(state.canUseTemplate || state.live || state.past || state.editable && event.status === "published") && <View style={styles.actions}>
        {state.canUseTemplate && <Action title={copy("eventForm.useAsTemplate")} onPress={onTemplate} />}
        {state.live && !event.externalTicketUrl && <ActionButton style={styles.operation} icon={<ScanLine size={17}/>} title={copy("dashboardNav.ticketValidation")} onPress={onScanner} />}
        {(state.live || state.past) && <ActionButton style={styles.operation} icon={<Shirt size={17}/>} title={copy("dashboardNav.wardrobe")} tone="secondary" onPress={onWardrobe} />}
        {state.editable && !state.live && event.status === "published" &&
          <Action title={copy("dashboardNav.newPromotion")} secondary onPress={onPromote} />}
      </View>}
      {metrics.some(([,value]) => value !== undefined) && <View style={styles.actions}>
        {metrics.map(([key,value,unit]) => value === undefined ? null : <View key={key} style={styles.metric}>
          <Text style={styles.secondary}>{copy(key)}</Text>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight:"700", fontVariant: ["tabular-nums"] }}>{value.toLocaleString(language)}</Text>
          {!!unit && <Text style={styles.secondary}>{unit}</Text>}
        </View>)}
      </View>}
      <View style={[styles.actions,{gap:2}]}>
        {dashboardEventSummarySections.map(item => <ActionButton key={item} tone={section === item ? "secondary" : "ghost"}
          style={{paddingHorizontal:8}} accessibilityState={{ selected: section === item }}
          onPress={() => setSection(item)}><Text style={{fontWeight:"600",fontSize:13,color:section===item?colors.text:colors.muted}}>{copy(sectionKeys[item])}</Text></ActionButton>)}
      </View>
      <View style={{ gap: 12 }}>
        <Text accessibilityRole="header" style={styles.heading}>{copy(section==="overview" || section==="tickets" ? "dashboardNav.ticketStock" : sectionKeys[section])}</Text>
        {(section === "overview" || section === "tickets") && (event.externalTicketUrl
          ? <Text style={styles.secondary}>{copy("dashboardNav.externalTickets")}</Text>
          : event.ticketTypes.length ? <View style={styles.stock}>{event.ticketTypes.map(ticket => (
            <View key={ticket.id} style={styles.row}>
              <View style={{flex:1,gap:4}}>
                <Text style={{color:colors.text,fontWeight:"600"}}>{ticket.name}</Text>
                {ticket.ticketsSold != null && <Text style={styles.secondary}>{ticket.ticketsSold} / {ticket.capacity} · {copy("dashboardNav.remaining", {count:Math.max(0,ticket.capacity-ticket.ticketsSold)})}</Text>}
                {section==="tickets" && <Text style={styles.secondary}>{[ticket.startSales,ticket.endSales].filter(Boolean).map(date=>formatDate(date,language,true)).join(" – ")}</Text>}
              </View>
              <Text style={{color:colors.text,fontWeight:"600"}}>{money.format(ticket.priceRon)}</Text>
            </View>
          ))}</View> : <Text style={styles.secondary}>{copy("dashboardNav.noTicketTypes")}</Text>)}
        {section === "overview" && <>
          {!!event.description && <><Text accessibilityRole="header" style={styles.heading}>{copy("dashboardNav.eventDetails")}</Text>
            <Text style={styles.description}>{event.description}</Text></>}
          <Text style={styles.secondary}>{[
            counts.attendance !== undefined && copy("organizerEvents.going",{count:counts.attendance}),
            counts.interested !== undefined && copy("organizerEvents.interested",{count:counts.interested}),
            counts.estimate && copy("organizerEvents.estimate",counts.estimate),
          ].filter(Boolean).join(" · ")}</Text>
        </>}
        {section === "lineup" && (event.lineup.length ? event.lineup.map(artist => (
          <View key={artist.id} style={styles.row}><Text style={styles.description}>{artist.name}</Text></View>
        )) : <Text style={styles.secondary}>{copy("dashboardNav.noLineup")}</Text>)}
        {section === "admin" && <EventManagement event={event} readOnly={!state.editable} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: 16 },
  hero: { gap: 4, minHeight: 204, overflow: "hidden", borderRadius: 24, borderCurve: "continuous",
    padding: 20, backgroundColor: colors.surface, justifyContent: "flex-end" },
  title: { color: colors.text, fontSize: 28, lineHeight: 33, fontWeight: "700" },
  metadata: { color: "#e1e1e5", fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  operation: { flexGrow:1, flexBasis:130, paddingHorizontal:8 },
  metric: { flex:1, minWidth:96, gap:5, backgroundColor:colors.surface, borderRadius:16, borderWidth:1, borderColor:colors.line,padding:12 },
  stock: { borderWidth:1,borderColor:colors.line,borderRadius:20,backgroundColor:colors.surface,paddingHorizontal:14,overflow:"hidden" },
  heading: { color: colors.text, fontSize: 20, lineHeight: 26, fontWeight: "600" },
  secondary: { color: colors.muted, fontSize: 13, lineHeight: 20 },
  description: { color: colors.text, fontSize: 16, lineHeight: 24 },
  row: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap",
    gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.line },
});

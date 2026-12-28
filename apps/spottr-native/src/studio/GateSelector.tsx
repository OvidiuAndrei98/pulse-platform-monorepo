import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { CloudDownload, History, ScanLine, RefreshCw, ShieldAlert } from "lucide-react-native";
import { scannerGroups, scannerLabels } from "@packages/app-core/tickets/scanner";
import { gateTime } from "@packages/app-core/studio/gateAccess";
import type { DashboardEvent } from "../dashboard/data";
import { useEventClock } from "../data/useEventClock";
import { ApiError } from "../data/http";
import { useScannerController } from "../scanner/useScannerController";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { EventImage, Feedback, Loading } from "../ui/common";
import { StudioSearch } from "./StudioFilters";
import { useFlowText } from "./FlowControls";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";

type Props={active:boolean;archive:DashboardEvent[];open(id:string,offline?:boolean):void;history():void};
export function GateSelector({active,archive,open,history}:Props) {
  const {events,offline,reconnect}=useScannerController({visible:active,embedded:true});
  const { t,language }=useFlowText();
  const ro=language==="ro", labels=scannerLabels(ro);
  const {top,pad,bottom}=useFlowLayout();
  const [query,search]=useState("");
  const assigned=events.data?.events.filter(event=>event.status==="published") ?? [];
  const deadlines=assigned.flatMap(event=>[event.accessStartsAt??event.startTime,event.accessEndsAt??event.endTime]).map(Date.parse);
  const next=deadlines.filter(time=>time>Date.now());
  const now=useEventClock(undefined,next.length ? Math.min(...next) : undefined);
  const {live,upcoming,previous}=scannerGroups(assigned,[],query,language,now);
  const pending=previous.filter(event=>events.data?.pending?.includes(event.id));
  const denied=events.error instanceof ApiError && [401,403].includes(events.error.status);
  const empty=!live.length&&!upcoming.length&&!pending.length;
  const section=(title:string,rows:typeof previous,mode:"live"|"soon"|"sync")=>!!rows.length && <View style={{gap:6}}>
    <Text style={s.heading}>{title}</Text>
    {rows.map(event=><View key={event.id} style={s.row}>
      <Pressable testID={"gate-event-"+event.id} accessibilityRole="button"
        onPress={()=>open(event.id,mode==="sync")} style={[s.row,{flex:1}]}>
        <EventImage uri={event.bannerUrl} fadeIn={false} style={s.image}/>
        <View style={{flex:1,gap:5}}>
          <Text style={s.name}>{event.title}</Text>
          {!!event.locationName && <Text style={s.meta}>{event.locationName}</Text>}
          <Text style={[s.meta,{fontWeight:"600",color:mode==="live"?colors.success:mode==="sync"?colors.warning:c.ink}]}>
            {mode==="sync" ? t("pending") : (ro?"Porți · ":"Doors · ")+gateTime(language,event.accessStartsAt??event.startTime,undefined,true)}
          </Text>
        </View>
      </Pressable>
      <Pressable testID={"gate-offline-"+event.id} accessibilityRole="button" accessibilityLabel={t("offline")+" · "+event.title}
        onPress={()=>open(event.id,true)} style={s.round}><CloudDownload size={20} color={c.ink}/></Pressable>
    </View>)}
  </View>;
  return <ScrollView {...studioScrollProps} keyboardShouldPersistTaps="handled" testID="gate-selector"
    contentContainerStyle={{paddingHorizontal:pad,paddingTop:top,paddingBottom:bottom,gap:22,width:"100%",maxWidth:820,alignSelf:"center"}}>
    <View style={s.row}>
      <Text accessibilityRole="header" style={s.title}>{t("scanTab")}</Text>
      <Pressable style={s.round} accessibilityRole="button" accessibilityLabel={t("retry")} onPress={()=>void reconnect()}>
        <RefreshCw size={18} color={c.ink}/>
      </Pressable>
    </View>
    <StudioSearch query={query} onQueryChange={search} placeholder={labels.searchEvent} testID="gate-selector-search"/>
    {events.isPending ? <Loading/> : events.isError ? <Feedback title={denied?t("edition.denied"):t("loadError")}
      retry={denied ? history : ()=>void reconnect()}/> : <>
      {offline && <Text style={[s.meta,{color:colors.warning}]}>{t("offlineShift")}</Text>}
      {section(ro?"Acces deschis":"Doors open",live,"live")}
      {section(ro?"În curând":"Coming up",upcoming,"soon")}
      {section(ro?"De sincronizat":"Pending sync",pending,"sync")}
      {empty && <View style={{alignItems:"center",paddingVertical:28,gap:16}}>
        {!query && archive.length ? <ShieldAlert size={30} color={c.muted}/> : <ScanLine size={30} color={c.muted}/>}
        <Text style={s.name}>{query ? t("filter.noResults") : offline ? (ro?"Nicio listă salvată":"No saved lists") :
          archive.some(event=>event.status==="published" && Date.parse(event.endTime)>now) ? t("edition.denied") :
          ro?"Nicio seară disponibilă":"No events available"}</Text>
        <Pressable accessibilityRole="button" style={s.button}
          onPress={query ? ()=>search("") : offline ? ()=>void reconnect() : history}>
          <Text style={s.action}>{query ? ro?"Șterge căutarea":"Clear search" : offline ? labels.reconnect : t("events")}</Text>
        </Pressable>
      </View>}
    </>}
    {archive.length>0 && !empty && <Pressable accessibilityRole="button" style={s.row} onPress={history}>
      <History size={19} color={c.muted}/><Text style={s.action}>{t("archive")}</Text>
    </Pressable>}
  </ScrollView>;
}
const s=StyleSheet.create({
  row:{flexDirection:"row",alignItems:"center",gap:12,minHeight:48,paddingVertical:6},
  title:{flex:1,color:c.ink,fontSize:28,fontWeight:"700",letterSpacing:-.8},
  heading:{fontSize:18,fontWeight:"600",color:c.ink,lineHeight:24},
  name:{fontSize:16,fontWeight:"600",color:c.ink,lineHeight:21},
  meta:{fontSize:13,lineHeight:17,color:c.muted},
  image:{height:74,width:64,borderRadius:12,borderCurve:"continuous"},
  round:{width:44,height:44,borderRadius:22,alignItems:"center",justifyContent:"center",backgroundColor:c.panel},
  button:{paddingHorizontal:18,minHeight:48,borderRadius:24,justifyContent:"center",backgroundColor:c.panel},
  action:{fontSize:15,fontWeight:"600",color:c.ink},
});

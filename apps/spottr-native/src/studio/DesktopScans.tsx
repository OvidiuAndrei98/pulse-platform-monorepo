import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { StudioSearch } from "./StudioFilters";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useIsFocused } from "@react-navigation/native";
import { CloudDownload, RefreshCw, ScanLine, Ticket, UsersRound, X } from "lucide-react-native";
import { studioHistoryCriteria, studioCheckInGroups } from "@packages/app-core/studio/filters";
import { matchEntries, scanTime, studioScanChart, type EntryRow, type StudioOperations } from "@packages/app-core/studio/operations";
import { scannerApi } from "../scanner/runtime";
import { useAuth } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { AppModal } from "../ui/AppModal";
import { Loading, Feedback } from "../ui/common";
import { Text } from "../ui/Text";
import { FlowChart } from "./FlowMetrics";
import { StudioPicker } from "./StudioPicker";
import { FlowButton, useFlowText } from "./FlowControls";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";
import { DesktopTickets } from "./DesktopTickets";

type Pane = "history" | "tickets";
type EventInfo = {id:string; title:string};
type Report = {
  eventPicker?: React.ReactNode;
  data: StudioOperations;
  canScan:boolean;
  offline:boolean;
  open(page:"scanner"|"team"|"offline"):void;
};
type Props = {event: EventInfo} & (
  {lookup:true; pane:Pane; change(next:Pane):void; close():void}
  | ({lookup?:false} & Report)
);

export function DesktopScans(props:Props) {
  const {event} = props;
  const {t,language}=useFlowText();
  const ro=language==="ro";
  const {width, pad, top, bottom} = useFlowLayout();
  const [view,setView] = useState<Pane | "live">("live");
  const pane = props.lookup ? props.pane : view;
  const focused = useIsFocused();
  function tab(key:Pane | "live", name:string) {
    return <Pressable key={key} testID={"flow-report-" + key} accessibilityRole="button" accessibilityState={{selected:pane===key}}
      onPress={()=>{if (props.lookup) {if (key!=="live") props.change(key);} else setView(key);}}
      style={[s.tab, pane===key && {borderBottomColor:c.pink}, key==="tickets" && !props.lookup && {marginLeft:"auto"}]}>
      <Text style={[s.note, pane===key && s.text, key==="tickets" && !props.lookup && s.link]}>{name}</Text>
    </Pressable>;
  }
  return <View style={{flex:1,paddingHorizontal: pad,paddingTop: top,paddingBottom:bottom,gap:24}}
    testID={props.lookup?"studio-admission-lookup":"flow-report-scans"}>
    <View style={[s.row,{flexWrap:"wrap"}]}>
      <Text accessibilityRole="header" style={[s.heading,{fontSize:width<1010?26:31}]}>{t(props.lookup?"scan":"scans")}</Text>
      {!props.lookup && props.eventPicker ? props.eventPicker : <Text numberOfLines={1} style={[s.note, s.link,{marginRight:"auto",marginLeft:width>1000?20:0,maxWidth:"33%"}]}>•  {event.title}</Text>}
      {props.lookup ? <Pressable accessibilityRole="button" testID="studio-lookup-close" accessibilityLabel={t("goBack")} onPress={props.close}
        style={[s.pill,{width:44,paddingHorizontal:0}]}><X size={20} color={c.ink}/></Pressable> : <View style={s.row}>
        {props.offline && <Pressable testID="flow-report-offline" accessibilityRole="button" onPress={()=>props.open("offline")} style={s.pill}>
          <CloudDownload size={17} color={c.ink}/><Text style={s.text}>{t("offline")}</Text>
        </Pressable>}
        {props.canScan && <FlowButton squircle id="flow-report-scan" label={t("scan")} icon={ScanLine} compactStyle={{minHeight:42,paddingHorizontal:21}} onPress={()=>props.open("scanner")}/>}
      </View>}
    </View>
    <View style={[s.row,{gap:28,borderBottomWidth:1,borderColor:c.line}]}>
      {props.lookup ? tab("tickets",t("find")) : tab("live",ro?"Activitate live":"Live activity")}
      {tab("history",ro?"Istoric intrări":"Entry history")}
      {!props.lookup && tab("tickets",t("find"))}
    </View>
    {pane==="tickets" ? <DesktopTickets event={{id:event.id}} active={focused}/> :
      <ScrollView {...studioScrollProps} testID="flow-report-body" keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:20,flexGrow:1,paddingBottom:0}}>
        {pane==="history" ? <EntryLog id={event.id}/> :
          !props.lookup && <Activity {...props} history={()=>setView("history")}/>}
      </ScrollView>}
  </View>;
}

function Activity({event,data,open,canScan,history}:Report & {event:EventInfo;history():void}) {
  const {t, language} = useFlowText();
  const {width} = useFlowLayout();
  const {controller,user}=useAuth("account"), token=controller.getToken();
  const {scans} = data;
  const focused=useIsFocused();
  const recent = useQuery({
    queryKey:["studio-last-scans",user?.id,event.id,scans.totalScanned],
    queryFn:({signal})=>scannerApi.historyPage(event.id,token!,"all",undefined,signal),
    enabled:focused && !!token && !!scans.totalScanned,
    retry:false,
    staleTime:15000,
    gcTime:15000,
  });
  const chart=studioScanChart(data);
  const stack=width<1010;
  return <>
    <View style={{flexDirection:stack?"column":"row",gap:20}}>
      <View style={[s.card,{gap:5},!stack && {flex:1.67}]}>
        <View style={[s.row,{justifyContent:"space-between"}]}>
          <Text style={s.heading}>{t("rate")}</Text>
          {canScan && <Pressable testID="flow-scan-team" accessibilityRole="button" style={s.row} onPress={()=>open("team")}>
            <UsersRound size={16} color={c.muted}/><Text style={s.note}>{scans.staff} {t(scans.staff === 1 ? "staffSingle" : "staff")}</Text>
          </Pressable>}
        </View>
        <Text style={s.note}><Text style={s.count}>{chart.total} </Text>{t("period")}</Text>
        <FlowChart data={data} overview large/>
      </View>
      <View style={[s.card,!stack && {flex:1}]}>
        <Text style={s.heading}>{t("gateTotals")}</Text>
        <Text style={s.note}><Text style={s.count}>{scans.totalScanned} </Text>/ {scans.totalTickets}</Text>
        <View style={{height:6,borderRadius:4,overflow:"hidden",backgroundColor:"#393940"}}>
          <View style={{height:6,borderRadius:4,backgroundColor:c.ink,width:scans.totalTickets?`${Math.min(100,100*scans.totalScanned/scans.totalTickets)}%`:0}}/>
        </View>
        {(["duplicates","refusals"] as const).map(field=><View key={field} style={[s.row,{justifyContent:"space-between"},field==="duplicates"&&{marginTop:"auto"}]}>
          <Text style={s.note}>{t(field==="refusals"?"declined":"duplicates")}</Text>
          <Text style={s.text}>{scans[field]??"—"}</Text>
        </View>)}
        <Text style={[s.note,{borderTopWidth:1,borderColor:c.line,paddingTop:12,fontSize:13}]}>
          {scans.recordedSince ? t("scanSince",{date:new Date(scans.recordedSince).toLocaleDateString(language==="ro"?"ro-RO":"en-GB",{timeZone:"Europe/Bucharest",day:"numeric",month:"short"})}) : t("missingRejections")}
        </Text>
      </View>
    </View>
    <View style={[s.card,{flexGrow:1}]}>
      <View style={[s.row,{justifyContent:"space-between"}]}>
        <Text style={s.heading}>{t("recent")}</Text>
        <Pressable accessibilityRole="button" onPress={history}><Text style={s.link}>{language==="ro"?"Vezi istoricul":"View history"}</Text></Pressable>
      </View>
      {recent.isError ? <Feedback title={t("opsError")} retry={()=>void recent.refetch()}/> :
        scans.totalScanned > 0 && recent.isPending ? <Loading/> :
        !scans.totalScanned || !recent.data?.scans.length ? (
          <View style={s.emptyEntries} testID="studio-empty-entries">
            <View style={s.emptyIcon} aria-hidden><ScanLine size={26} color="#FF4777" strokeWidth={1.8}/></View>
            <Text style={s.emptyTitle}>{t(scans.totalScanned ? "filter.noResults" : "noScans")}</Text>
            {!scans.totalScanned && <Text style={[s.note, s.emptyHint]}>{t("firstCheckInHint")}</Text>}
          </View>
        ) : <Entries rows={recent.data.scans.slice(0,4)} limited/>}
    </View>
  </>;
}

function EntryLog({id}:{id:string}) {
  const {t,language} = useFlowText();
  const {copy} = usePreferences("copy");
  const {controller,user} = useAuth("account"), token=controller.getToken();
  const [criteria, apply] = useState(()=>studioHistoryCriteria({}));
  const {scope,range,values}=criteria;
  const [query,search] = useState("");
  const focused = useIsFocused();
  const history=useInfiniteQuery({
    queryKey:["scanner-history",user?.id,id,scope,range],
    enabled:focused && !!user && !!token,
    initialPageParam:undefined as string|undefined,
    queryFn:({pageParam,signal})=>scannerApi.historyPage(id,token!,scope,pageParam,signal,range),
    getNextPageParam:page=>page.nextCursor||undefined,
    retry:false,refetchOnWindowFocus:false,
  });
  const rows = new Map<string,EntryRow>();
  if(!history.isError) for(const page of history.data?.pages??[]) for(const scan of page.scans) rows.set(scan.ticketId,scan);
  const ro=language==="ro";
  const hint=ro?"Caută în intrările încărcate":"Search loaded entries";
  return <>
    <View style={[s.row,{flexWrap:"wrap"}]}>
      <Text style={[s.heading,{marginRight:"auto"}]}>{ro?"Istoric intrări":"Entry history"}</Text>
      {studioCheckInGroups(language, history.data?.pages[0]).map(g=><StudioPicker key={g.key} hideLabel label={g.label} placeholder={g.label}
        triggerStyle={{width:154,minHeight:42,height:42,borderRadius:32}} options={g.options} value={values[g.key]??""}
        onChange={value=>apply(studioHistoryCriteria({...values,[g.key]:value}))}/>)}
      <View style={{width:252,flexDirection:"row"}}><StudioSearch placeholder={hint} query={query} onQueryChange={search}/></View>
      <Pressable accessibilityRole="button" accessibilityLabel={copy("validation.historyRefresh")} style={[s.pill,{paddingHorizontal:0,width:42}]}
        disabled={history.isFetching} onPress={()=>values.minutes?apply(studioHistoryCriteria(values)):void history.refetch()}><RefreshCw size={17} color={c.ink}/></Pressable>
    </View>
    <View style={[s.card,{flexGrow:1}]}>
      {history.isError ? <Feedback title={t("opsError")} retry={()=>void history.refetch()}/> : history.isPending ? <Loading/> :
        <Entries rows={matchEntries([...rows.values()],query)}/>}
      {history.hasNextPage && !history.isError && <Pressable accessibilityRole="button" disabled={history.isFetching} style={s.pill} onPress={()=>void history.fetchNextPage()}>
        <Text style={s.text}>{copy("validation.historyMore")}</Text>
      </Pressable>}
    </View>
  </>;
}

function Entries({rows,limited}:{rows:readonly EntryRow[];limited?:boolean}) {
  const {copy,language} = usePreferences("copy");
  const {width}=useFlowLayout();
  const [key,select] = useState<string>();
  const row=rows.find(item=>item.ticketId===key);
  const ro=language==="ro";
  const by=ro?"Validat de":"Scanned by";
  const via=ro?"Sursă":"Source";
  const actor=(item:EntryRow)=>item.scannedBy?.name?.trim()||copy("validation.historyUnknownScanner");
  const source=(item:EntryRow)=>item.source?copy(item.source==="online"?"validation.online":"validation.offline"):"—";
  if(!rows.length) return <Text style={s.note}>{copy("studioFlow.filter.noResults")}</Text>;
  return <View testID="studio-entry-table">
    <View style={[s.row,{minHeight:34}]}>
      {[ro?"Tip bilet":"Ticket type",by,via,ro?"Ora intrării":"Entry time"].map((item,i)=><Text key={item} style={[s.note,{fontSize:13,flex:[1.3,1,.8,.6][i],textAlign:i===3?"right":"left"}]}>{item}</Text>)}
    </View>
    {rows.map(item=><Pressable key={item.ticketId} accessibilityRole="button" onPress={()=>select(item.ticketId)}
      style={[s.row,{borderTopWidth:1,borderColor:c.line,minHeight:limited?49:58}]}>
      <View style={[s.row,{flex:1.3}]}>{width>1010 && <View style={s.icon}><Ticket size={15} color={c.ink}/></View>}<Text style={s.text}>{item.ticketType}</Text></View>
      <Text style={[s.note,{flex:1}]}>{actor(item)}</Text>
      <Text style={[s.note,{flex:.8}]}>{source(item)}</Text>
      <Text style={[s.note,{flex:.6,textAlign:"right"}]}>{scanTime(item.validatedAt)}</Text>
    </Pressable>)}
    {row && <AppModal title={row.ticketType} open presentation="sheet" onClose={()=>select(undefined)}>
      <Text style={s.note}>{new Date(row.validatedAt).toLocaleString(ro?"ro-RO":"en-GB",{timeZone:"Europe/Bucharest"})}</Text>
      <Text style={s.text}>{by} · {actor(row)}</Text>
      {row.scannedBy?.kind==="access" && <Text style={s.note}>{copy("validation.historyTemporaryAccess")}</Text>}
      <Text style={s.text}>{via} · {source(row)}</Text>
      <Text selectable style={s.note}>{copy("validation.ticketId",{id:row.ticketId})}</Text>
    </AppModal>}
  </View>;
}

const s=StyleSheet.create({
  row:{flexDirection:"row",alignItems:"center",gap:10},
  heading:{fontSize:18,letterSpacing:-.6,fontWeight:"700",color:c.ink,flexShrink:1},
  text:{fontSize:14,fontWeight:"600",color:c.ink,flexShrink:1},
  note:{fontSize:14,color:c.muted,flexShrink:1},
  link:{fontSize:14,color:"#FF4777",fontWeight:"500"},
  count:{fontSize:29,lineHeight:34,color:c.ink,letterSpacing:-1,fontWeight:"600"},
  tab:{minHeight:44,justifyContent:"center",borderBottomWidth:3,borderColor:"transparent"},
  pill:{borderRadius:999,flexDirection:"row",gap:9,alignItems:"center",justifyContent:"center",paddingHorizontal:18,minHeight:42,backgroundColor:c.panel},
  card:{paddingHorizontal:21,paddingVertical:17,borderRadius:18,gap:12,backgroundColor:c.panel},
  emptyEntries:{flexGrow:1,alignItems:"center",justifyContent:"center",gap:6,paddingTop:18,paddingBottom:34},
  emptyIcon:{width:52,height:52,borderRadius:26,alignItems:"center",justifyContent:"center",marginBottom:8,backgroundColor:"#FF005014"},
  emptyTitle:{fontSize:16,lineHeight:20,fontWeight:"600",letterSpacing:-.32,color:c.ink,textAlign:"center"},
  emptyHint:{maxWidth:384,lineHeight:20,textAlign:"center"},
  icon:{width:30,height:30,borderRadius:16,backgroundColor:"#2A2A31",alignItems:"center",justifyContent:"center"},
});

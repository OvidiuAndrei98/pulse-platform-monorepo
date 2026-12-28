import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ChevronRight, Ticket } from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/AuthProvider";
import type { DashboardEvent } from "../dashboard/data";
import { Text } from "../ui/Text";
import { scannerApi } from "../scanner/runtime";
import type { Admission } from "../scanner/admission";
import { useOperations } from "./useOperations";
import { useFlowText } from "./FlowControls";
import { gateClock } from "./GateFeedback";
import { flowColors as c, studioScrollProps } from "./flowTheme";

type Props = {id:string; active:boolean; manage:boolean; result?:Admission; history():void; count?:string};

export function GateActivity({id,active,manage,result,history,count}:Props) {
  const { t,language } = useFlowText(), ro = language === "ro";
  const {user,controller} = useAuth("account"), token = controller.getToken();
  const client = useQueryClient();
  const event = client.getQueryData<DashboardEvent[]>(["dashboard",user?.id,"/dashboard/events"])?.find(event=>event.id===id);
  const ops = useOperations(id,active && manage, true);
  const scans = ops.data?.scans;
  const recent = useQuery({
    queryKey:["studio-last-scans",user?.id,id],
    queryFn:({signal})=>scannerApi.historyPage(id,token!,"all",undefined,signal),
    enabled:active && !!token,
    refetchInterval:active ? 15000 : false,
    refetchOnWindowFocus:false,
    staleTime:10000, retry:false, gcTime:15000,
  });
  const list = recent.isError ? [] : recent.data?.scans ?? [];
  const entries = result?.status==="valid" && !list.some(row=>row.ticketId===result.ticketId)
    ? [result,...list] : list;
  const categories = (scans?.byType ?? []).map((row, i) => ({
    name:event?.ticketTypes?.find(item=>item.id===row.ticketTypeId)?.name ?? (ro ? "Tip " : "Type ") + (i+1),
    admitted:row.validated,total:row.sold,
  }));
  if (scans?.invitations) categories.push({
    name:ro?"Invitații":"Invitations", admitted:scans.invitations.used, total:scans.invitations.issued,
  });
  return <ScrollView {...studioScrollProps} style={{flex:1}} contentContainerStyle={{gap:20}}>
    <View style={{gap:8}}>
      <Text style={s.label}>{ro?"Intrări confirmate":"Confirmed entries"}</Text>
      <Text style={s.count}>{count ?? "—"}</Text>
    </View>
    {categories.length>0 && <View style={{gap:16}}>
      {categories.map((row,i)=><View key={i} style={{gap:8}}>
        <View style={s.row}>
          <Text style={[s.label,{flex:1}]}>{row.name}</Text>
          <Text style={s.number}>{row.admitted} / {row.total}</Text>
        </View>
        <View style={s.track}><View style={{height:5,backgroundColor:c.green,width:(row.total?Math.min(100,row.admitted/row.total*100):0)+"%" as `${number}%`}}/></View>
      </View>)}
    </View>}
    <View>
      <Pressable accessibilityRole="button" style={[s.row,{minHeight:48}]} onPress={history}>
        <Text style={s.title}>{t("recent")}</Text><ChevronRight size={20} color={c.muted}/>
      </Pressable>
      {entries.slice(0,5).map(row=><View key={row.ticketId} style={[s.row,{minHeight:46}]}>
        <Ticket size={17} color={c.green}/>
        <Text style={[s.label,{flex:1,color:c.ink}]}>{row.ticketType}</Text>
        <Text style={s.number}>{gateClock(row.validatedAt,ro)}</Text>
      </View>)}
      {!entries.length && <Text style={s.label}>{t(recent.isError ? "opsError" : "noScans")}</Text>}
    </View>
  </ScrollView>;
}

const s=StyleSheet.create({
  label:{fontSize:15,color:c.muted},
  title:{flex:1,fontSize:18,fontWeight:"600",color:c.ink},
  number:{fontVariant:["tabular-nums"],color:c.ink,fontSize:15,fontWeight:"600"},
  count:{fontSize:32,letterSpacing:-.8,fontWeight:"700",color:c.ink,fontVariant:["tabular-nums"]},
  row:{flexDirection:"row",alignItems:"center",gap:12},
  track:{backgroundColor:c.line,height:5,borderRadius:3,overflow:"hidden"},
});

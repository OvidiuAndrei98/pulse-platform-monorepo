import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { CalendarDays, ChevronRight, RefreshCw, ScanBarcode, Search, Ticket } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useQuery } from "@tanstack/react-query";
import { scannerGroups, scannerLabels, type GateEvent } from "@packages/app-core/tickets/scanner";
import { usePreferences } from "../usePreferences";
import { useAuth } from "../auth/AuthProvider";
import { Text } from "../ui/Text";
import { FormInput } from "../ui/FormInput";
import { EventImage, IconButton, Loading } from "../ui/common";
import { dColors as colors } from "../dashboard/common";
import { formatDate } from "../data/events";
import { scannerApi } from "./runtime";
import { s } from "./ScannerPanel";

export function ScannerEventList({ events, archive = [], loading, failed, offline, onSelect, onHistory, onRefresh }: {
  events: readonly GateEvent[];
  archive?: readonly GateEvent[];
  loading: boolean;
  failed: boolean;
  offline: boolean;
  onSelect: (id: string) => void;
  onHistory: (event: GateEvent) => void;
  onRefresh: () => void;
}) {
  const { copy, language } = usePreferences();
  const labels = scannerLabels(language === "ro");
  const { controller, user } = useAuth("account");
  const token = controller.getToken();
  const [search, setSearch] = useState("");
  const { live, upcoming, previous } = scannerGroups(events, archive, search, language, Date.now());
  const [hero, ...others] = live;
  const { data: totals, isError } = useQuery({
    queryKey: ["scanner-totals", user?.id, hero?.id],
    enabled: !!hero && !!token && !offline && !failed,
    retry: false,
    queryFn: async ({ signal }) => {
      if (!hero || !token) throw new Error('Missing scanner event');
      const { totalScanned, totalTickets } = await scannerApi.registry(hero.id, token, "", undefined, signal, 1);
      return { totalScanned, totalTickets };
    },
  });
  const group = (title: string, rows: GateEvent[], past = false) => rows.length > 0 && <>
    <Text accessibilityRole="header" style={[s.heading, { fontSize:18 }]}>{title}</Text>
    {rows.map(event => {
      const journal = past && events.some(item => item.id === event.id);
      return <Pressable key={event.id} testID={"validation-event-"+event.id} accessibilityRole="button"
        disabled={failed}
        onPress={() => past && !journal ? onHistory(event) : onSelect(event.id)}
        style={({ pressed }) => [s.row, styles.item, pressed && { opacity:0.8 }]}>
        {event.bannerUrl ? <EventImage uri={event.bannerUrl} style={styles.thumb}/> :
          <View style={styles.thumb}><Ticket size={20} color={colors.muted}/></View>}
        <View style={{ flex:1, gap:3 }}>
          <Text style={s.heading}>{event.title}</Text>
          <Text style={s.muted}>{[formatDate(event.startTime, language, !past),
            past ? journal ? copy("validation.offlineJournal") : labels.history : event.locationName].filter(Boolean).join(" · ")}</Text>
        </View>
        <ChevronRight size={20} color={colors.muted}/>
      </Pressable>;
    })}
  </>;
  if (loading && !events.length) return <Loading/>;
  if (failed && !events.length && !archive.length) return null;
  return <View testID="validation-event-list" style={{ gap:16 }}>
    <Text style={s.muted}>{labels.choose}</Text>
    {hero && <Pressable accessibilityRole="button" testID={"validation-event-"+hero.id}
      disabled={failed} onPress={() => onSelect(hero.id)} style={styles.hero}>
      {!!hero.bannerUrl && <EventImage uri={hero.bannerUrl} style={StyleSheet.absoluteFill}/>}
      <LinearGradient style={StyleSheet.absoluteFill} colors={["#0503052b","#060508ee"]}/>
      <LinearGradient style={StyleSheet.absoluteFill} start={{x:0,y:0}} end={{x:1,y:0}} colors={["#050305dc","#05030511"]}/>
      <View style={[s.row,{gap:10,flexWrap:"wrap"}]}>
        <View style={{backgroundColor:"#101012",borderRadius:18,paddingVertical:6,paddingHorizontal:12}}>
          <Text style={[s.tiny,{color:colors.accent}]}>{labels.live}</Text>
        </View>
        <Text style={[s.muted,{color:colors.text,fontWeight:"600"}]}>{formatDate(hero.startTime,language,true)}</Text>
      </View>
      <View style={{gap:4}}>
        <Text style={{fontWeight:"700",fontSize:28,lineHeight:34,color:colors.text}}>{hero.title}</Text>
        {!!hero.locationName && <Text style={[s.muted,{color:colors.text}]}>{hero.locationName}</Text>}
      </View>
      {totals && !offline && !failed && !isError && <View style={[s.row,{gap:8}]}>
        <Ticket size={18} color="white"/><Text style={[s.heading,{flex:1,fontSize:14}]}>{totals.totalScanned} / {totals.totalTickets} {labels.count}</Text>
      </View>}
      <View style={[s.row,styles.open]}>
        <ScanBarcode size={20} color="white"/><Text style={[s.heading,{fontSize:14}]}>{labels.open}</Text>
      </View>
    </Pressable>}
    {!events.length && !previous.length && !search && <View style={{paddingVertical:64,alignItems:"center",gap:16}}>
      <CalendarDays size={22} color={colors.accent}/>
      <Text style={[s.heading,{fontSize:20}]}>{labels.noLive}</Text>
      <Text style={[s.muted,{textAlign:"center"}]}>{copy(offline ? "validation.offlineUnprepared" : "validation.noAssignedEvents")}</Text>
    </View>}
    <View style={[s.row,{ gap:8 }]}>
      {(!!events.length || !!archive.length || !!search) && <View style={[s.row,styles.search]}>
        <Search color={colors.muted} size={18}/>
        <FormInput variant="bare" value={search} onChangeText={setSearch} accessibilityLabel={labels.searchEvent}
          placeholder={labels.searchEvent} placeholderTextColor={colors.muted} style={{flex:1,minHeight:44,color:colors.text,fontSize:15,paddingHorizontal:0}}/>
      </View>}
      <IconButton label={copy("validation.refreshEvents")} onPress={onRefresh}><RefreshCw size={17} color="white"/></IconButton>
    </View>
    {search.trim() && !hero && !upcoming.length && !previous.length ? <Text style={s.muted}>{copy("wardrobeSetup.noMatches")}</Text> : null}
    {group(labels.live, others)}
    {group(labels.upcoming, upcoming)}
    {group(labels.previous, previous, true)}
  </View>;
}

const surface = { backgroundColor:"#131315", borderWidth:1, borderColor:"#ffffff1a" };
const styles = StyleSheet.create({
  item:{ ...surface, minHeight:82,padding:12,gap:12,borderRadius:18 },
  thumb:{ width:56,height:56,borderRadius:12,alignItems:"center",justifyContent:"center",backgroundColor:"#ffffff0a" },
  hero:{ ...surface,overflow:"hidden",borderRadius:22,padding:20,minHeight:246,gap:14,justifyContent:"space-between" },
  open:{ backgroundColor:colors.accent,borderRadius:26,minHeight:48,gap:8,justifyContent:"center" },
  search:{ ...surface,flex:1,paddingHorizontal:16,borderRadius:26,minHeight:50,gap:8 },
});

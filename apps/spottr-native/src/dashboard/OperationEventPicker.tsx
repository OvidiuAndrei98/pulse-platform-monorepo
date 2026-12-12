import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronRight, RefreshCw, Search, type LucideIcon } from "lucide-react-native";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import { usePreferences } from "../usePreferences";
import { formatDate } from "../data/events";
import { EventImage } from "../ui/common";
import { FormInput } from "../ui/FormInput";
import { Text } from "../ui/Text";
import { Action, dColors as colors } from "./common";

type EventRow = {
  id: string;
  title: string;
  bannerUrl?: string;
  detail: string;
  onPress: () => void;
};
type PickerProps = {
  prefix: string;
  icon: LucideIcon;
  hero?: EventRow & {
    startTime: string;
    action: string;
    actionIcon: LucideIcon;
    indicator: string;
  };
  sections: { title: string; rows: EventRow[] }[];
  value: string;
  onSearch: (value: string) => void;
  onRefresh: () => void;
  disabled: boolean;
  loading: boolean;
  empty: string;
};

// The operational API owns membership. The organizer catalog can only supply
// artwork for an exact match, never a new event or a permission.
export function withEventPosters<T extends { id: string; bannerUrl?: string }>(
  events: readonly T[], archive?: readonly { id: string; bannerUrl?: string }[],
): readonly T[] {
  if (!archive?.length) return events;
  const byId = new Map(archive.map(e => [e.id, e.bannerUrl]));
  return events.map(event => {
    const uri = byId.get(event.id);
    return !event.bannerUrl && uri ? { ...event, bannerUrl: uri } : event;
  });
}

export function OperationThumbnail({ uri, icon: Icon }: { uri?: string; icon: LucideIcon }) {
  const [failed, setFailed] = useState<string>();
  return uri && uri !== failed
    ? <EventImage style={s.thumb} uri={uri} fadeIn={false} fallback="neutral" onError={() => setFailed(uri)} />
    : <View style={s.thumb}><Icon size={20} color={colors.muted}/></View>;
}

export function OperationEventPicker({
  prefix, icon: Icon, hero, sections, value, onSearch, onRefresh, disabled, loading, empty,
}: PickerProps) {
  const { language, copy } = usePreferences();
  const labels = scannerLabels(language === "ro");
  const [failed, setFailed] = useState<string>();
  const image = hero?.bannerUrl && hero.bannerUrl !== failed ? hero.bannerUrl : undefined;
  const hasResults = !!hero || sections.some(section => section.rows.length);
  return <View style={{gap:16}}>
    <Text style={s.subtitle}>{labels.choose}</Text>
    {hero && <View style={[s.surface, s.hero, image ? s.poster : s.compact]}>
      {image && <>
        <EventImage uri={image} style={StyleSheet.absoluteFill} fadeIn={false} fallback="neutral" onError={() => setFailed(image)}/>
        <LinearGradient style={StyleSheet.absoluteFill} colors={["#09080B12","#09080BC2"]} />
        <LinearGradient style={StyleSheet.absoluteFill} colors={["#09080BE6","#09080B14"]} start={{x:0,y:0}} end={{x:1,y:0}}/>
      </>}
      <View style={[s.row,{flexWrap:"wrap",gap:8}]}>
        <View style={s.live}><Text style={{color:colors.accent,fontSize:13,lineHeight:18}}>{labels.live}</Text></View>
        <Text style={s.date}>{formatDate(hero.startTime,language,true,{timeSeparator:" · "})}</Text>
      </View>
      <View style={{gap:4}}>
        <Text style={s.title}>{hero.title}</Text>
        {!!hero.detail && <Text style={s.detail}>{hero.detail}</Text>}
      </View>
      {!!hero.indicator && <View style={[s.row,{gap:8}]}>
        <Icon size={18} color={colors.text}/><Text style={s.indicator}>{hero.indicator}</Text>
      </View>}
      <Action testID={prefix+hero.id} disabled={disabled} onPress={hero.onPress}
        title={hero.action} icon={hero.actionIcon} style={{minHeight:48}} textStyle={{fontWeight:"700"}}/>
    </View>}
    <View style={[s.row,s.surface,s.search]}>
      <Search color={colors.muted} size={18}/>
      <FormInput variant="bare" value={value} onChangeText={onSearch} accessibilityLabel={labels.searchEvent}
        placeholder={labels.searchEvent} placeholderTextColor={colors.muted} style={s.input}/>
      <Pressable onPress={onRefresh} accessibilityRole="button" disabled={loading}
        accessibilityLabel={copy("validation.refreshEvents")} style={s.refresh}>
        <RefreshCw color={colors.muted} size={16}/>
      </Pressable>
    </View>
    {!hasResults && (loading ? <ActivityIndicator color={colors.accent}/> : !!empty && <Text style={s.subtitle}>{empty}</Text>)}
    {sections.filter(section => section.rows.length).map(({title,rows}) =>
      <View key={title} style={{gap:12}}>
        <Text accessibilityRole="header" style={s.section}>{title}</Text>
        {rows.map(item =>
          <Pressable key={item.id} testID={prefix+item.id} accessibilityRole="button" disabled={disabled}
            onPress={item.onPress} style={({pressed})=>[s.surface,s.row,s.item,pressed && {opacity:.78}]}>
            <OperationThumbnail uri={item.bannerUrl} icon={Icon}/>
            <View style={{flex:1,gap:4}}>
              <Text style={s.itemTitle}>{item.title}</Text>
              {!!item.detail && <Text style={s.itemDetail}>{item.detail}</Text>}
            </View>
            <ChevronRight size={20} color={colors.muted}/>
          </Pressable>)}
      </View>)}
  </View>;
}

const s = StyleSheet.create({
  row: { flexDirection:"row",alignItems:"center",gap:12 },
  surface: { backgroundColor:"#131315",borderWidth:1,borderColor:"#ffffff1a",borderCurve:"continuous" },
  hero: { borderRadius:22,overflow:"hidden",justifyContent:"space-between" },
  poster: { minHeight:246,padding:19,gap:12 },
  compact: { padding:15,gap:10 },
  live: { backgroundColor:"#101012e6",paddingVertical:6,paddingHorizontal:12,borderRadius:18 },
  date: { color:colors.text,fontWeight:"700",fontSize:13,lineHeight:18 },
  title: { color:colors.text,fontWeight:"700",fontSize:28,lineHeight:34 },
  subtitle: { color:colors.muted,fontSize:14,lineHeight:20 },
  detail: { color:colors.text,fontSize:14,lineHeight:20 },
  indicator: { flex:1,color:colors.text,fontWeight:"700",fontSize:14,lineHeight:20 },
  search: { paddingLeft:16,paddingRight:4,gap:10,minHeight:50,borderRadius:26 },
  input: { flex:1,minWidth:0,minHeight:44,color:colors.text,fontSize:14,paddingHorizontal:0 },
  refresh: { minHeight:44,width:44,alignItems:"center",justifyContent:"center" },
  section: { color:colors.text,fontSize:18,lineHeight:24,fontWeight:"700" },
  item: { minHeight:82,padding:11,borderRadius:18 },
  thumb: { width:56,height:56,borderRadius:12,alignItems:"center",justifyContent:"center",backgroundColor:"#ffffff0a" },
  itemTitle: { color:colors.text,fontWeight:"700",fontSize:16,lineHeight:24 },
  itemDetail: { color:colors.muted,fontSize:13,lineHeight:18 },
});

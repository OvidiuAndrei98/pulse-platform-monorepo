import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ArrowUpRight, ChevronRight, History, ScanFace, Settings2, Tag } from "lucide-react-native";
import { StudioSearch } from "./StudioFilters";
import { itemsText, type Overview, type Zone, type Deposit } from "@packages/app-core/wardrobe/model";
import { cloakroomMap, matchStored, scanTime } from "@packages/app-core/studio/operations";
import { phonePanel } from "./phonePanel";
import { wardrobeAvailability, zoneAvailability } from "@packages/app-core/wardrobe/flow";
import { Text } from "../ui/Text";
import { LinearGradient } from "expo-linear-gradient";
import { FlowBack, useFlowText } from "./FlowControls";
import { brief as b } from "./briefStyles";
import { Meter } from "./FlowHome";
import { flowColors as c, useFlowLayout, studioScrollProps } from "./flowTheme";

export function DesktopRack({overview, zone, choose, open, current}:{
  overview:Overview; zone:Zone; choose?:(id:string)=>void; open?:(item:Deposit)=>void; current?:string;
}) {
  const { t,language } = useFlowText();
  const ro = language==="ro";
  const {capacity, occupied, enabled}=zone;
  const availability = zoneAvailability(zone, ro);
  const {height,width,wide}=useFlowLayout();
  const [expanded, expand]=useState(false);
  const places=cloakroomMap(overview,zone);
  const items=overview.zones.length===1 ? overview.storedItems : undefined;
  const label=ro?"Zonă":"Zone";
  return <View style={[s.card,!wide && phonePanel,{flexGrow:1}]} testID="studio-rack">
    {choose && overview.zones.length>1 && <View accessibilityLabel={label} style={{flexDirection:"row",flexWrap:"wrap",padding:4,borderRadius:22,backgroundColor:"#212127"}}>
      {overview.zones.map(row=><Pressable accessibilityRole="button" accessibilityState={{selected:row.id===zone.id}}
        key={row.id} onPress={()=>choose(row.id)} style={{flexGrow:1,padding:10,borderRadius:20,alignItems:"center",backgroundColor:row.id===zone.id?"#393940":"transparent"}}>
        <Text style={s.text}>{row.prefix} · {row.name}</Text></Pressable>)}
    </View>}
    <View style={s.row}>
      <Text style={s.head}>{zone.name}</Text>
      <Text style={[s.text, { color: availability.color }]}>{availability.label}</Text>
    </View>
    <View style={s.row}><Text style={s.note}><Text style={s.count}>{occupied} </Text> / {capacity} {t("used")}</Text>
      {items!=null && <Text style={s.note}>{items} {ro?"obiecte":"items"}</Text>}
    </View>
    {!wide && !!places && <Pressable accessibilityRole="button" accessibilityState={{expanded}} style={s.row} onPress={()=>expand(!expanded)}>
      <Text style={s.text}>{ro?"Harta locurilor":"Place map"}</Text><ChevronRight size={16} color={c.muted} style={{transform:[{rotate:expanded?"90deg":"0deg"}]}}/>
    </Pressable>}
    {places ? (wide || expanded) && <>
      <View style={s.grid}>
        {places.map(({number,deposit})=><Pressable accessibilityRole="button" key={number}
          style={[s.slot,{minHeight:width<980?54:Math.max(54,Math.min(86,height*.1))},!!deposit&&{backgroundColor:"#2A2A31"},current===number&&{borderColor:"#FF4777"}]}
          disabled={!open || deposit?.status!=="stored"}
          accessibilityLabel={number+" · "+(deposit?t("used"):!enabled?ro?"Închisă":"Closed":ro?"Liber":"Available")}
          onPress={()=>deposit && open?.(deposit)}>
          <Text style={deposit?s.text:s.note} adjustsFontSizeToFit numberOfLines={1}>{number}</Text>
          {!!deposit && <View style={s.tick}/>}
        </Pressable>)}
      </View>
      <View style={[s.row,{marginTop:"auto",justifyContent:"flex-start",gap:25}]}>
        <Text style={s.note}><Text style={s.link}>●  </Text>{t("used")}</Text>
        {enabled && <Text style={s.note}>●  {ro?"Disponibil":"Available"}</Text>}
      </View>
    </> : <Meter value={occupied} max={capacity}/>}
  </View>;
}

type Props={
  data:Overview; zone:Zone; chooseZone(id:string):void; exit():void;
  available:boolean; list(view:"stored"|"history"):void; start(mode:"setup"|"stored",item?:Deposit):void;
  operation(mode:"receive"|"pickup"):void;
};
export function DesktopCloakroom({data,zone,chooseZone,exit,available,list,start,operation}:Props) {
  const { t,language }=useFlowText();
  const ro=language==="ro";
  const {width,inset,wide}=useFlowLayout();
  const stack=width<980;
  const [query,search]=useState("");
  const stored=matchStored(data,zone,query);
  const hint=data.nextCursor ? (ro?"Caută în locurile încărcate":"Search loaded places") : (ro?"Caută numele sau locul":"Search name or place number");
  const drop=data.accepting && data.zones.some(row=>row.enabled && row.capacity>row.occupied);
  const settings=ro?"Setări zone":"Zone settings";
  const openItem=(item:Deposit)=>start("stored",item);
  return <>
    {wide && data.canManage && <View style={[b.row,{paddingBottom:20}]}><Text style={b.sub}>{t("events")}</Text><ChevronRight size={14} color={c.muted}/>
      <Text style={[b.sub,{flexShrink:1}]} numberOfLines={1}>{data.title}</Text><ChevronRight size={14} color={c.muted}/><Text style={b.text}>{t("wardrobe")}</Text></View>}
    <View style={[s.row,{flexWrap:"wrap",paddingBottom:20}]}>
      {!wide && data.canManage && <FlowBack onPress={exit}/>}
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text accessibilityRole="header" style={[s.head,{fontSize:stack?26:31,letterSpacing:-1.3}]}>{t("wardrobe")}</Text>
        <Text style={s.note} numberOfLines={1}>{data.title}</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={()=>data.canManage?start("setup"):exit()} style={s.control}>
        {data.canManage && <Settings2 color={c.ink} size={17}/>}<Text style={s.text}>{data.canManage?settings:t("events")}</Text>
      </Pressable>
    </View>
    <ScrollView {...studioScrollProps} keyboardShouldPersistTaps="handled" contentContainerStyle={{
        flexGrow:1, gap:wide?20:14,paddingBottom:inset+ (wide?8:105)}}>
      {!wide && <View style={[phonePanel,b.split,{padding:16}]}>
        <Text style={b.text}>{ro?"Toate zonele":"All zones"}</Text><Text style={b.text}>{wardrobeAvailability(data.zones,ro).label}</Text>
      </View>}
      <View style={{ flexDirection: "row", gap: wide?20:10 }}>
        {(["receive", "pickup"] as const).map(mode => {
          const receive = mode === "receive";
          const Icon = receive ? ScanFace : Tag;
          const disabled = !available || (receive && !drop);
          return <Pressable key={mode} accessibilityRole="button" disabled={disabled}
            testID={"flow-desk-" + mode} onPress={() => operation(mode)}
            style={({ pressed }) => [s.operation, !wide && {flexDirection:"column",alignItems:"flex-start",padding:14,minHeight:150}, { opacity: disabled ? .5 : pressed ? .85 : 1 }]}>
            <LinearGradient style={StyleSheet.absoluteFill} start={{x:0,y:0}} end={{x:1,y:1}}
              colors={receive ? ["#ee0046", "#c50038"] : ["#303037", "#202026"]} />
            <View style={s.operationIcon}><Icon size={stack ? 21 : 30} color={c.ink} /></View>
            <View style={[{ gap: 4 },wide&&{flex:1}]}>
              <Text style={[s.head, { fontSize: stack ? 20 : 26 }]}>{t(receive ? "drop" : "pickup")}</Text>
              <Text style={s.text}>{t(receive ? "dropHint" : "pickupHint")}</Text>
            </View>
            <ArrowUpRight style={!wide ? {position:"absolute",top:14,right:14} : undefined} color={c.ink} size={wide?22:17} />
          </Pressable>;
        })}
      </View>
      <View style={{ flexGrow: 1, flexDirection: stack ? "column" : "row", gap: 20 }}>
      <View style={!stack&&{flex:.965}}>
        <DesktopRack overview={data} zone={zone} open={available?openItem:undefined} choose={id=>{chooseZone(id);search("");}}/>
      </View>
      <View style={[s.card,!stack&&{flex:1}]}>
        <View style={s.row}><Text style={[s.head,{flex:1}]}>{t("inventory")}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t("deskLog")} testID="flow-desk-log" onPress={()=>list("history")} hitSlop={6}><History size={17} color={c.muted}/></Pressable>
          <Pressable accessibilityRole="button" testID="flow-desk-list" onPress={()=>list("stored")} hitSlop={6}><Text style={s.link}>{t("all")}</Text></Pressable>
        </View>
        <View style={{flexDirection:"row"}}><StudioSearch placeholder={hint} query={query} onQueryChange={search}/></View>
        <View style={{marginTop:-10}}>
          {stored.slice(0,6).map((item,i)=><Pressable key={item.id} accessibilityRole="button" style={[s.row,s.item,i>0&&{borderTopWidth:1}]} disabled={!available} onPress={()=>openItem(item)}>
            <Text style={[s.text,s.label]}>{item.number}</Text>
            <View style={{flex:1,gap:4}}><Text style={s.text}>{item.customerName}</Text><Text style={s.note}>{itemsText(item.remaining,ro)}</Text></View>
            <Text style={s.note}>{scanTime(item.storedAt||item.createdAt)}</Text><ChevronRight size={14} color={c.muted}/>
          </Pressable>)}
          {!stored.length && (!data.nextCursor || !!query) && <Text style={s.note}>{query?t("matchNone"):t("emptyDesk")}</Text>}
        </View>
      </View>
      </View>
    </ScrollView>
  </>;
}

const s=StyleSheet.create({
  operation: { flex: 1, flexDirection: "row", minHeight: 126, alignItems: "center", gap: 14, padding: 20, borderRadius: 22, borderCurve: "continuous", overflow: "hidden" },
  operationIcon: { padding: 13, borderRadius: 18, backgroundColor: "#ffffff19", borderWidth: 1, borderColor: "#ffffff20" },
  row:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:11},
  head:{fontSize:18,letterSpacing:-.6,fontWeight:"700",color:c.ink,flexShrink:1},
  text:{fontSize:14,fontWeight:"600",color:c.ink,flexShrink:1},
  note:{fontSize:14,color:c.muted,flexShrink:1},
  link:{fontSize:14,color:"#FF4777",fontWeight:"500",flexShrink:1},
  count:{fontSize:32,lineHeight:39,color:c.ink,letterSpacing:-1,fontWeight:"600"},
  control:{borderRadius:999,flexDirection:"row",gap:9,alignItems:"center",justifyContent:"center",paddingHorizontal:21,minHeight:42,backgroundColor:c.panel},
  card:{paddingHorizontal:21,paddingVertical:22,borderRadius:18,gap:23,backgroundColor:c.panel},
  grid:{flexDirection:"row",flexWrap:"wrap",rowGap:8,columnGap:"1.25%"},
  slot:{width:"19%",borderRadius:12,backgroundColor:"#1D1D23",borderColor:"#FFFFFF0F",borderWidth:1,justifyContent:"center",alignItems:"center"},
  tick:{width:18,height:3,borderRadius:4,backgroundColor:"#FF4777",position:"absolute",bottom:7},
  item:{minHeight:68,borderColor:c.line},
  label:{paddingVertical:9,paddingHorizontal:14,borderRadius:8,backgroundColor:"#26262e"},
});

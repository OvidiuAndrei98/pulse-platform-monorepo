import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Animated, { useSharedValue, useAnimatedStyle, withTiming } from "react-native-reanimated";
import { Check, CircleAlert, History, ScanLine, TriangleAlert, X } from "lucide-react-native";
import { scannerLabels, scannerVerdict } from "@packages/app-core/tickets/scanner";
import type { AdmissionControls } from "../scanner/useAdmissions";
import { Text } from "../ui/Text";
import { colors, tokens } from "../ui/theme";
import { useReducedMotionPreference } from "../ui/useReducedMotionPreference";
import { flowColors as c } from "./flowTheme";

export const gateClock = (value:string, ro:boolean) => new Date(value).toLocaleTimeString(ro?"ro-RO":"en-GB",{
  timeZone:"Europe/Bucharest", hour:"2-digit", minute:"2-digit", hour12:false,
});

function Tick() {
  const reduced = useReducedMotionPreference();
  const scale = useSharedValue(reduced ? 1 : .68);
  useEffect(() => { scale.value = reduced ? 1 : withTiming(1, { duration: 170 }); }, [reduced, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{scale:scale.value}] }));
  return <Animated.View style={[style, s.tick]}><Check size={23} strokeWidth={3} color={tokens.colors.successSurface}/></Animated.View>;
}

type Props = {
  gate: AdmissionControls;
  ro: boolean;
  online: boolean;
  pending: number;
  conflicts: number;
  label?: string;
  count?: string;
  packageTime?: string;
  openHistory?():void;
  openOffline?():void;
};
export function GateFeedback({gate, ro, online, pending, conflicts, label, count, packageTime, openHistory, openOffline}:Props) {
  const {result, error, uncertain, blocked, busy} = gate;
  const [delayed, delay] = useState(false);
  useEffect(() => {
    if (!busy) { delay(false); return; }
    const timer = setTimeout(() => delay(true), 170);
    return () => clearTimeout(timer);
  },[busy]);
  const labels = scannerLabels(ro);
  const success = result?.status === "valid";
  const provisional = result?.status === "accepted";
  const duplicate = result?.status === "already_validated" || result?.status === "duplicate";
  const verdict = !busy && (result || error || uncertain);
  const warning = duplicate || provisional || uncertain || !!error;
  const color = success ? colors.success : warning ? colors.warning : colors.danger;
  const background = success ? tokens.colors.successSurface : warning ? tokens.colors.warningSurface : tokens.colors.dangerSurface;
  const reason = result && "reason" in result ? result.reason : undefined;
  const otherGate = result && "gate" in result && result.status==="other_gate" ? String(result.gate) :
    result && "gateLabel" in result && reason==="other_gate" ? result.gateLabel : undefined;
  const title = otherGate ? (ro?"Prezintă biletul la poarta ":"Use gate ")+otherGate : uncertain ? (ro ? "Rezultat neconfirmat" : "Result unconfirmed") : error ||
    (success ? labels.valid : duplicate ? scannerVerdict("already_validated", undefined, ro) :
    provisional ? (ro ? "Acceptat offline" : "Accepted offline") :
    result?.status === "unknown" ? (ro ? "Nu apare în lista salvată" : "Missing from the saved list") :
    result?.status === "unprepared" ? (ro ? "Lista nu este pregătită" : "No offline list") :
    result?.status === "expired" ? (ro ? "Lista a expirat" : "Offline list expired") :
    result?.status === "uncertain" ? labels.uncertain :
    result?.status === "wrong_event" ? (ro ? "Bilet pentru alt eveniment" : "Ticket for a different event") :
    scannerVerdict(result?.status ?? "",reason,ro));
  const detail = success ? [
      result.invitationLabel !== undefined ? (ro ? "Invitație" : "Invitation") : "",
      result.ticketType, result.gateLabel || label,
    ].filter(Boolean).join(" · ") :
    result?.status === "already_validated" ?
      [(ro ? "Intrare la " : "Entry at ") + gateClock(result.validatedAt,ro), result.gateLabel].filter(Boolean).join(" · ") :
    provisional ? [result.ticketType, ro ? "În așteptarea sincronizării" : "Pending sync"].join(" · ") :
    result?.status === "unknown" && packageTime ? (ro ? "Actualizat la " : "Updated at ") + gateClock(packageTime, ro) :
    uncertain && !online ? (ro ? "Reconectează-te pentru verificare" : "Reconnect to verify") : "";
  const Icon = duplicate ? TriangleAlert : warning ? CircleAlert : X;
  return <View style={s.wrap}>
    <View style={s.summary}>
      {openHistory && <Pressable testID="flow-camera-count" accessibilityRole="button"
        accessibilityLabel={[count, labels.viewHistory].filter(Boolean).join(", ")} disabled={busy || !online}
        style={s.info} onPress={openHistory}>
        <History size={17} color={c.muted}/><Text style={s.count}>{count || labels.viewHistory}</Text>
      </Pressable>}
      {!!openOffline && !!(pending || conflicts) && <Pressable testID="scanner-gate-pending" accessibilityRole="button" disabled={busy}
        style={s.info} onPress={openOffline}>
        <TriangleAlert size={16} color={colors.warning}/>
        <Text style={[s.count,{color:colors.warning}]}>{conflicts ? conflicts + (conflicts===1 ? " conflict" : ro ? " conflicte" : " conflicts") :
          pending + (ro ? " de sincronizat" : " pending")}</Text>
      </Pressable>}
    </View>
    <View style={[s.feedback, !!verdict && {backgroundColor:background}]} testID={verdict ? "scanner-result" : "flow-feedback"}>
      {verdict ? <>
        {success ? <Tick/> : <Icon size={28} color={color} />}
        <ScrollView style={{flex:1}} contentContainerStyle={{flexGrow:1,justifyContent:"center"}}>
          <View accessible accessibilityLiveRegion="polite" accessibilityLabel={[title,detail].filter(Boolean).join(". ")}>
            <Text style={[s.title,{color}]}>{title}</Text>
            {!!detail && <Text style={s.detail}>{detail}</Text>}
          </View>
        </ScrollView>
      </> : busy && delayed ? <>
        <ActivityIndicator color={c.ink} /><Text style={s.detail}>{ro ? "Se verifică…" : "Checking…"}</Text>
      </> : <>
        <ScanLine size={22} color={c.muted}/>
        <Text style={[s.detail,{color:c.muted}]}>{ro ? "Aștept un bilet" : "Waiting for a ticket"}</Text>
      </>}
    </View>
    {(blocked || uncertain) && !busy && <Pressable
      testID={uncertain ? "flow-camera-reconcile" : "flow-camera-next"}
      accessibilityRole="button" disabled={uncertain && !online}
      onPress={() => uncertain ? gate.reconcile() : gate.clearResult()}
      style={[s.next,uncertain && !online && {backgroundColor:c.panel}]}>
      <Text style={{color:c.ink,fontSize:15,fontWeight:"600"}}>{uncertain ? ro ? "Verifică din nou" : "Check again" : labels.next}</Text>
    </Pressable>}
  </View>;
}

const s = StyleSheet.create({
  wrap:{gap:8},
  summary:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10},
  info:{minHeight:44,flexDirection:"row",alignItems:"center",flexShrink:1,gap:8},
  count:{color:c.ink,fontSize:14,fontWeight:"600",fontVariant:["tabular-nums"],flexShrink:1},
  feedback:{height:84,borderRadius:18,borderCurve:"continuous",flexDirection:"row",alignItems:"center",gap:12,
    backgroundColor:"#17171DEE",paddingHorizontal:16,paddingVertical:8},
  tick:{width:34,height:34,borderRadius:17,backgroundColor:colors.success,alignItems:"center",justifyContent:"center"},
  title:{fontSize:19,lineHeight:24,fontWeight:"700",letterSpacing:-.35},
  detail:{fontSize:14,lineHeight:20,color:c.ink,fontWeight:"500",flexShrink:1},
  next:{minHeight:52,alignItems:"center",justifyContent:"center",borderRadius:28,backgroundColor:colors.action,paddingHorizontal:12},
});

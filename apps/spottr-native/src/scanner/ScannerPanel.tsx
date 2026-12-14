import { offlineEntrySummary, scannerLabels, scannerOutcome } from "@packages/app-core/tickets/scanner";
import { ChevronRight, Clock, Pencil, QrCode, Users, User, Check, X, TriangleAlert, ScanBarcode } from "lucide-react-native";
import { ScannerGateDialogs } from "./ScannerGateDialogs";
import { registryProblem } from "./data";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useCameraPermissions } from "expo-camera";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import { Action, dColors as colors } from "../dashboard/common";
import { SCAN_COOLDOWN_MS, type Admission, type ScanSource } from "./admission";
import { type GateStatus } from './GateToolbar';
import { useGateExperience } from './useGateExperience';
import { ScannerPreparation } from './ScannerPreparation';
import { offlinePackageStatus, type PrepareScanner } from './preparation';

export function ScannerPanel({
  active,
  busy,
  result,
  error,
  onScan,
  eventTitle,
  eventId,
  gateStatus,
  onPrepare,
  canPrepare = false,
  totals, totalsError, onRetryTotals, offlineSummary, onClearResult, onHistory, onManage, showOffline,
  children,
}: React.PropsWithChildren<{
  active: boolean;
  busy: boolean;
  result?: Admission;
  error: string;
  onScan: (value: string, source?: ScanSource) => void;
  eventTitle?: string;
  eventId?: string;
  gateStatus?: GateStatus;
  onPrepare?: PrepareScanner;
  canPrepare?: boolean;
  totals?: { totalScanned: number; totalTickets: number };
  totalsError?: unknown;
  onRetryTotals?: () => void;
  offlineSummary?: {
    confirmed?: { totalScanned: number; totalTickets: number };
    onReconnect: () => Promise<void>;
    checking: boolean;
  };
  onClearResult?: () => void;
  onHistory?: () => void;
  onManage?: (section: "team" | "links") => void;
  showOffline?: boolean;
}>) {
  const { copy, language } = usePreferences(),
    { width } = useWindowDimensions();
  const [camera, setCamera] = useState(false),
    [cameraError, setCameraError] = useState(false),
    [manual, setManual] = useState(false);
  const [cooling, setCooling] = useState(false);
  useEffect(() => {
    if (busy || (!result && !error)) {
      setCooling(false);
      return;
    }
    setCooling(true);
    const timer = setTimeout(() => setCooling(false), SCAN_COOLDOWN_MS);
    return () => clearTimeout(timer);
  }, [busy, result, error]);
  const [foreground, setForeground] = useState(
      AppState.currentState === "active",
    ),
    [permission, requestPermission] = useCameraPermissions();
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (value) =>
      setForeground(value === "active"),
    );
    return () => subscription.remove();
  }, []);
  const ro = language === "ro";
  const labels = scannerLabels(ro);
  const [offlineOpen, setOfflineOpen] = useState(false);
  const offlineExpanded = offlineOpen || !!showOffline;
  const verified = offlinePackageStatus(gateStatus?.state, Date.now()) === "ready";
  const openCamera = () => {
    setCameraError(false);
    onClearResult?.();
    setCamera(true);
  };

  const experience = useGateExperience({ visible: camera && !!permission?.granted && !cameraError, active: active && foreground, result, error, busy });
  const outcome = scannerOutcome(result?.status ?? "", ro);
  const Icon = outcome.icon === "check" ? Check : outcome.icon === "error" ? X : TriangleAlert;
  const wide = !!onHistory && width >= 1024;
  const resultPage = !!onHistory && !!result && !camera;
  const problem = totalsError ? registryProblem(totalsError, ro, true) : undefined;
  const resultKey: Record<Admission["status"], string> = {
    valid: "scanner.validTicket",
    invalid: "validation.invalidTicket",
    wrong_event: "validation.invalidTicket",
    already_validated: "scanner.usedTicket",
    accepted: "validation.offlineValid",
    duplicate: "validation.offlineDuplicate",
    expired: "validation.offlineExpired",
    unknown: "validation.offlineUnknown",
    unprepared: "validation.offlineUnprepared",
    revoked: "validation.invalidTicket",
    uncertain: "",
  };
  const feedback = (
    <>
      {busy ? (
        <ActivityIndicator
          color={colors.accent}
          accessibilityLabel={copy("scanner.validating")}
        />
      ) : null}
      {result && <View testID="scanner-result" accessibilityLiveRegion="assertive"
        style={[s.feedback, {borderColor:outcome.color,borderRadius:22,backgroundColor:"#131315"},
          resultPage && {flexDirection:"column",alignItems:"center",padding:24,gap:16}]}>
        <View style={resultPage ? s.resultIcon : undefined}><Icon color={outcome.color} size={resultPage ? 22 : 24}/></View>
        <View style={resultPage ? {alignItems:"center",gap:14} : {flex:1,gap:6}}>
          <Text style={[s.heading,{color:outcome.color},resultPage && {fontSize:28,lineHeight:34,textAlign:"center"}]}>
            {outcome.title ?? (result.status === "uncertain" ? labels.uncertain : copy(resultKey[result.status]))}
          </Text>
          {outcome.icon !== "error" && "ticketType" in result && !!result.ticketType && <Text style={[s.heading,{textAlign:"center"}]}>
            {"holder" in result && result.holder ? result.holder + " · " : ""}{result.ticketType}
          </Text>}
          {result.status === "invalid" && <Text style={[s.heading,{textAlign:"center"}]}>{labels.checkCode}</Text>}
          {result.status === "already_validated" && Number.isFinite(Date.parse(result.validatedAt)) && <Text style={s.muted}>
            {new Date(result.validatedAt).toLocaleTimeString(language,{hour:"2-digit",minute:"2-digit"})}
          </Text>}
          {outcome.hint && <Text style={[s.muted,{fontSize:16,lineHeight:24,textAlign:"center"}]}>{outcome.hint}</Text>}
          {!resultPage && "eventTitle" in result && <Text style={s.muted}>{result.eventTitle}</Text>}
        </View>
        {resultPage && totals && <View style={[s.row,s.resultTotals]}>
          <Text style={[s.muted,{flex:1}]}>{labels.checked}</Text>
          <Text style={s.heading}>{totals.totalScanned} / {totals.totalTickets}</Text>
        </View>}
      </View>}
      {error ? (
        <Text accessibilityLiveRegion="assertive" style={s.error}>
          {error}
        </Text>
      ) : null}
      {!resultPage && onClearResult && !busy && (result || error) && <View style={{gap:10}}>
        {!!totals && <Text style={[s.muted,{textAlign:"center"}]}>{labels.entries} · {totals.totalScanned} / {totals.totalTickets}</Text>}
        <Action testID="scanner-next" title={labels.next} disabled={!active || cooling}
          onPress={() => { setManual(false); openCamera(); }}/>
      </View>}
      {!resultPage && !busy && (result || error) ? <Text testID="scanner-ready" style={[s.tiny, { textAlign: 'center' }]}>
        {cooling ? (ro ? 'O clipă…' : 'One moment…') : (ro ? 'Prezintă următorul bilet. Îndepărtează QR-ul deja scanat.' : 'Present the next ticket. Move the scanned QR out of view.')}
      </Text> : null}
    </>
  );
  return (
    <View
      testID="scanner-panel"
      style={onHistory ? {flexGrow:1} : gateStatus?.quick ? undefined : [s.panel, { padding: width >= 640 ? 24 : 20 }]}
    >
      <View style={[{flexGrow:1},wide && !resultPage && {flexDirection:"row",gap:40}]}>
      <View style={resultPage ? {flexGrow:1} : wide ? {flex:1.15} : undefined}>
      {!resultPage && <>
      {onHistory && gateStatus?.connection !== "offline" && <View style={{gap:10,minHeight:125,justifyContent:"center",paddingTop:8,paddingBottom:24,alignItems:"center"}}>
        {problem ? <>
          <Text style={s.muted} accessibilityLiveRegion="polite">{problem.title}</Text>
          {!problem.denied && <Pressable testID="scanner-retry-totals" accessibilityRole="button" onPress={onRetryTotals} style={{minHeight:44,justifyContent:"center",paddingHorizontal:16}}>
            <Text style={s.heading}>{ro ? "Reîncearcă" : "Try again"}</Text>
          </Pressable>}
        </> : !totals ? <ActivityIndicator color={colors.accent} accessibilityLabel={ro ? "Se încarcă totalurile" : "Loading totals"}/> : <>
        <Text testID="scanner-progress" style={{fontWeight:"500",fontSize:24,color:colors.muted}}>
          <Text style={{fontSize:40,color:colors.text,fontWeight:"700"}}>{totals.totalScanned}</Text> / {totals.totalTickets}
        </Text>
        <Text style={s.muted}>{labels.count}</Text>
        <View style={{height:5,width:"100%",backgroundColor:"#ffffff1a",borderRadius:3}}>
          <View style={{height:5,borderRadius:3,backgroundColor:colors.accent,width:totals?.totalTickets ? (100 * totals.totalScanned / totals.totalTickets + "%") as `${number}%` : 0}}/>
        </View>
        </>}
      </View>}
      {offlineSummary && <View style={{gap:12,marginBottom:16}}>
        <Text style={s.muted} accessibilityLiveRegion="polite">
          {gateStatus?.pending ? labels.provisional : verified ? labels.onlineOnly : copy("validation.offlineUnprepared")}
        </Text>
        <View style={{borderRadius:18,backgroundColor:"#131315",paddingHorizontal:14}}>
          {offlineEntrySummary(labels,offlineSummary.confirmed,gateStatus?.pending ?? 0,verified).map(([key,value],i) =>
            <View key={key} style={[s.menuRow,{minHeight:46},i === 2 && {borderBottomWidth:0}]}>
              <Text style={[s.muted,{flex:1}]}>{key}</Text>
              <Text style={[s.heading,{fontSize:14}]}>{value}</Text>
            </View>)}
        </View>
        <Action secondary title={labels.reconnect} disabled={busy || offlineSummary.checking}
          onPress={() => { void offlineSummary.onReconnect(); }}/>
      </View>}
      {!onHistory && !gateStatus?.quick && <Text style={[s.heading,{marginBottom:16}]}>{eventTitle || copy("validation.verifyTicket")}</Text>}
      <Pressable testID="scanner-open-camera" accessibilityRole="button" disabled={!active || busy}
          onPress={openCamera} style={({pressed})=>({minHeight:wide ? 174 : 128,borderRadius:22,gap:12,alignItems:"center",justifyContent:"center",backgroundColor:colors.accent,opacity:!active||busy?0.5:pressed?0.8:1})}>
        <ScanBarcode size={34} color="#fff"/>
        <Text style={[s.heading,{fontSize:18}]}>{labels.scan}</Text>
      </Pressable>
      <View
        style={{
          marginTop: 16,
          borderRadius: 24,
          borderWidth: 1,
          borderColor: "#ffffff1a",
          backgroundColor: "#1c1c1e",
          overflow: "hidden",
        }}
      >
        <Pressable
          testID="scanner-manual-toggle"
          accessibilityRole="button"
          accessibilityState={{ expanded: manual }}
          onPress={() => setManual((value) => !value)}
          style={[s.row,{ paddingHorizontal: 16, minHeight:48,gap:8,justifyContent:"center" }]}
        >
          <Pencil size={16} color={colors.text}/>
          <Text style={[s.muted, { fontWeight: "600",color:colors.text }]}>
            {copy("validation.enterCodeManually")}
          </Text>
        </Pressable>
      </View>
      </>}
      {!camera && (result || error || busy) && (
        <View style={{ gap: 12, marginTop: resultPage ? 0 : 16 }}>{feedback}</View>
      )}
      {resultPage && <View style={{marginTop:"auto",paddingTop:20}}>
        <View style={[s.row,{gap:8,borderTopWidth:1,borderColor:"#ffffff1a",paddingTop:16,flexWrap:"wrap"}]}>
          <Action testID="scanner-open-history" title={labels.viewHistory} secondary onPress={onHistory}
            style={{paddingHorizontal:16}}/>
          <Action testID="scanner-next" title={labels.next} disabled={!active || cooling}
            onPress={() => {setManual(false);openCamera();}} style={{paddingHorizontal:16}}/>
        </View>
        {gateStatus?.connection === "offline" && <Action testID="scanner-repeat-manual" title={copy("validation.enterCodeManually")} secondary disabled={cooling}
          onPress={()=>{onClearResult?.();setManual(true);}} style={{marginTop:10}}/>}
      </View>}
      </View>
      {!!onHistory && !resultPage && <View style={[{borderRadius:22,backgroundColor:"#1c1c1e",paddingHorizontal:16,marginTop:16},wide && {flex:1,alignSelf:"flex-start",marginTop:0}]}>
        <Pressable testID="scanner-open-history" accessibilityRole="button" accessibilityLabel={copy("validation.openScanHistory")}
          style={s.menuRow} onPress={onHistory}>
          <Users size={19} color={colors.accent}/><Text style={[s.heading,{flex:1}]}>{labels.entries}</Text>
          <Text style={s.muted}>{totals?.totalScanned}</Text><ChevronRight size={17} color={colors.muted}/>
        </Pressable>
        {onManage && <>
          <Pressable accessibilityRole="button" testID="scanner-tab-team" style={s.menuRow} disabled={busy} onPress={()=>onManage("team")}>
            <User size={19} color={colors.text}/><Text style={[s.heading,{flex:1}]}>{labels.team}</Text><ChevronRight size={17} color={colors.muted}/>
          </Pressable>
          <Pressable accessibilityRole="button" testID="scanner-tab-links" style={s.menuRow} disabled={busy} onPress={()=>onManage("links")}>
            <QrCode size={19} color={colors.text}/><Text style={[s.heading,{flex:1}]}>{labels.quick}</Text><ChevronRight size={17} color={colors.muted}/>
          </Pressable>
        </>}
        <Pressable accessibilityRole="button" testID="scanner-offline-toggle" style={[s.menuRow,{borderBottomWidth:0}]}
          accessibilityState={{expanded:offlineExpanded}} disabled={busy || !!showOffline} onPress={()=>setOfflineOpen(!offlineOpen)}>
          <Clock size={19} color={colors.text}/><Text style={[s.heading,{flex:1}]}>{labels.offline}</Text>
          {verified && <Text style={[s.muted,{color:"#78d8ba"}]}>{labels.ready}</Text>}
          <ChevronRight size={17} color={colors.muted} style={offlineExpanded ? {transform:[{rotate:"90deg"}]} : undefined}/>
        </Pressable>
      </View>}
      </View>
      {!resultPage && (!onHistory || offlineExpanded) && <>
        {onPrepare && !offlineSummary && <ScannerPreparation prepare={onPrepare} verified={verified} disabled={!canPrepare || busy} camera={async () => permission?.granted || (await requestPermission()).granted} />}
        {children}
      </>}
      <ScannerGateDialogs camera={camera} setCamera={setCamera} manual={manual} setManual={setManual}
        permission={permission} requestPermission={requestPermission} cameraError={cameraError} setCameraError={setCameraError}
        experience={experience} foreground={foreground} gateStatus={gateStatus} active={active} busy={busy} cooling={cooling}
        eventTitle={eventTitle} eventId={eventId} onScan={onScan} feedback={feedback} allowShortCode={!!onHistory}
        totals={totals} onHistory={onHistory} onOpenCamera={openCamera} hasFeedback={!!result || !!error}/>
    </View>
  );
}

export const s = StyleSheet.create({
  resultIcon: {width:88,height:88,borderRadius:44,backgroundColor:"#1c1c1e",justifyContent:"center",alignItems:"center"},
  resultTotals: {alignSelf:"stretch",gap:10,borderTopWidth:1,borderColor:"#ffffff12",paddingTop:16},
  menuRow: { minHeight:56,flexDirection:"row",alignItems:"center",gap:14,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:"#ffffff22" },
  panel: {
    padding: 20,
    borderRadius: 12,
    backgroundColor: "#ffffff08",
    borderWidth: 1,
    borderColor: "#ffffff1a",
  },
  row: { flexDirection: "row", alignItems: "center" },
  heading: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "600",
    lineHeight: 24,
  },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  tiny: { color: colors.muted, fontSize: 12, lineHeight: 16 },
  error: { color: "#f87171", fontSize: 14, lineHeight: 20 },
  eyebrow: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 1.68,
    textTransform: "uppercase",
  },
  input: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: "#ffffff0d",
    color: colors.text,
    fontSize: 14,
  },
  feedback: {
    flexDirection: "row",
    alignItems: "flex-start",
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  accentButton: {
    borderWidth: 1,
    borderColor: "#ff004459",
    backgroundColor: "#ff00441a",
    borderRadius: 8,
  },
});

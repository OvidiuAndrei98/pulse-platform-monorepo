import React, { useEffect, useRef, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, View, type ViewInstance } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSearchKeyboardEvents } from "../screens/useSearchKeyboardEvents";
import { smoothMorphPhase } from "../screens/searchMorph";
import { useNavigation, usePreventRemove } from "@react-navigation/native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import QRCode from "react-native-qrcode-svg";
import { ChevronLeft, ClipboardPaste, Flashlight, Keyboard as Keys, KeyboardOff, ScanLine, Search, Settings2, X } from "lucide-react-native";
import { formatEntryCode, scannerLabels } from "@packages/app-core/tickets/scanner";
import { gateTime } from "@packages/app-core/studio/gateAccess";
import { useEventClock } from "../data/useEventClock";
import { useAuth } from "../auth/AuthProvider";
import { useScanKeyboard } from "../scanner/useScanKeyboard";
import { ScanKeyboardArea } from "../scanner/ScanKeyboardArea";
import { insideScannerFrame, singleCandidate } from "../scanner/cameraFrame";
import type { AdmissionControls } from "../scanner/useAdmissions";
import { useScannerController } from "../scanner/useScannerController";
import { useGateExperience } from "../scanner/useGateExperience";
import { ScannerFrame } from "../scanner/ScannerGateDialogs";
import { useStudioBack, StudioBackBoundary } from "../dashboard/StudioBack";
import { GlassPressable } from "../ui/GlassPressable";
import { GlassInputSurface } from "../ui/GlassInputSurface";
import { FormInput } from "../ui/FormInput";
import { KeyboardFooter } from "../ui/KeyboardForms";
import { AppModal } from "../ui/AppModal";
import { Loading, Feedback } from "../ui/common";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { StudioCapsule, useFlowText } from "./FlowControls";
import { FlowRoster } from "./FlowRoster";
import { GateFeedback } from "./GateFeedback";
import { GateActivity } from "./GateActivity";
import { useRailLock } from "./StudioRail";
import { useStudioPresence } from "./useStudioPresence";

const testQR = "SPOTTR:CAMERA:TEST";
type Lookup = "history" | "tickets";
type Props = { id: string; exit(): void; offlineAccess(): void };

export function FlowScanner({ id, exit, offlineAccess }: Props) {
  const m = useScannerController({ eventId:id, embedded:true });
  const { event, focused, foreground, offline, offlineState } = m;
  const needsApproval = m.organizer && !offline && m.profile.isSuccess && m.profile.data?.verificationStatus !== "approved";
  const checking = !!event && !offlineState && !m.offlineError;
  const authorized = !!(event?.id === id && !checking && !m.events.isError && !offlineState?.revoked &&
    !needsApproval && !m.denied && m.authenticated);
  const present = focused && foreground;
  useStudioPresence(id, "entry", authorized && present && !offline && event?.canManage === false);
  const totals = m.totals.isError ? undefined : m.totals.data;
  const history = (initialSection:Lookup) => {
    if (!event || !authorized || !present || offline || m.busy) return;
    m.navigation.navigate("ScannerHistory", {
      studio:true, fromCamera:true, eventId:id, eventTitle:event.title, startTime:event.startTime,
      locationName:event.locationName, bannerUrl:event.bannerUrl, initialSection,
    });
  };
  return <GateCamera key={m.scannerKey} gate={m} exit={exit} offlineAccess={offlineAccess}
    account={{id, manage:m.canManage, history}} title={event?.title}
    accessStartsAt={event?.accessStartsAt ?? event?.startTime} accessEndsAt={event?.accessEndsAt ?? event?.endTime}
    loading={m.events.isPending || checking} present={present} authorized={authorized} online={!offline}
    onlineOnly={m.onlineOnly}
    problem={m.offlineError || m.error} retry={m.reconnect}
    pending={offlineState?.scans.filter(x=>x.status==="pending").length ?? 0}
    conflicts={offlineState?.scans.filter(x=>x.status==="conflict").length ?? 0}
    packageTime={offlineState?.snapshot?.generatedAt}
    count={totals ? totals.totalScanned + " / " + totals.totalTickets : undefined}/>;
}

type CameraProps = {
  onlineOnly?:boolean;
  gate: AdmissionControls;
  title?:string;
  label?:string;
  expiresAt?:string;
  accessStartsAt?:string;
  accessEndsAt?:string;
  account?:{ id:string; manage:boolean; history(section:Lookup):void };
  present:boolean;
  authorized:boolean;
  loading?:boolean;
  problem?:string;
  online:boolean;
  count?:string;
  pending?:number;
  conflicts?:number;
  packageTime?:string;
  exit():void;
  retry?():void;
  offlineAccess?():void;
};

function GateLookup({ id, section, close, history }: {id:string;section:Lookup;close():void;history():void}) {
  const {user,controller} = useAuth("account"), token = controller.getToken();
  const { t } = useFlowText();
  if (!user || !token) return null;
  return <View style={{flex:1,minWidth:0,gap:12}} testID="studio-admission-lookup">
    <View style={[s.row,{justifyContent:"space-between"}]}>
      <Text style={s.head}>{t("regTickets")}</Text>
      <GlassPressable style={s.round} accessibilityRole="button" accessibilityLabel={t("goBack")}
        testID="studio-lookup-close" onPress={close}><X size={20} color={c.ink}/></GlassPressable>
    </View>
    <FlowRoster inline panelOnly userId={user.id} token={token} eventId={id} active
      initial={section==="history"?"checked":"find"} exit={close} history={history} onTotals={ignoreTotals}/>
  </View>;
}
const ignoreTotals = () => {};

export function GateCamera({
  gate, title, label, expiresAt, accessStartsAt, accessEndsAt, account, present, authorized, loading,
  problem, online, onlineOnly, count, pending=0, conflicts=0, packageTime, exit, retry, offlineAccess,
}:CameraProps) {
  const {t,language}=useFlowText(), ro = language === "ro";
  const {width,height,pad,inset,top,wide}=useFlowLayout();
  const split = !!account && wide && width>=1024 && height>=540;
  const quick = !account;
  const compact = height<670;
  const [permission, request, check] = useCameraPermissions();
  const [fault,setFault] = useState(false), [settings,setSettings] = useState(false);
  const [flash,setFlash] = useState(false), [moving,setMoving] = useState(false);
  const [lookup,setLookup] = useState<Lookup>();
  const [test,setTest] = useState<"ok"|"other">();
  const [multiple,setMultiple] = useState(false);
  const [code,setCode]=useState("");
  const [pasteFailed,setPasteFailed]=useState(false);
  const submitted=useRef(false), requesting=useRef(false);
  const keyboard=useScanKeyboard(), { typing }=keyboard;
  const manual = typing || !!code;
  const motion = useScannerMotion(typing, !!code);
  const navigation = useNavigation<any>();
  const now=useEventClock({startTime:accessStartsAt??"",endTime:accessEndsAt??""});
  const early=!!accessStartsAt && now<Date.parse(accessStartsAt);
  const closed=!!accessEndsAt && now>=Date.parse(accessEndsAt);
  const opening=accessStartsAt ? gateTime(language, accessStartsAt, undefined, true) : "";
  const closing=accessEndsAt ? gateTime(language, accessEndsAt, undefined, true) : "";
  const {busy, result, error, uncertain, blocked}=gate;
  const active = present && authorized && !closed;
  const ready=!!permission?.granted && !fault;
  const camera = active && ready;
  const viewOnly = early || ((quick || !!onlineOnly) && !online);
  const locked = busy || blocked || uncertain;
  const reading = camera && !settings && !lookup && !manual && !moving && !multiple && !locked &&
    (early || (gate.reading && !viewOnly));
  const {settings:prefs,toggle,soundAvailable} = useGateExperience({
    visible:camera, active, result, error, busy,
  });
  const {continuous} = prefs;
  useRailLock(busy);
  const goBack = () => {
    if (busy) return;
    if (settings) setSettings(false);
    else if (lookup) setLookup(undefined);
    else if (manual) { keyboard.dismiss(); setCode(""); }
    else if (multiple) setMultiple(false);
    else if (blocked && !uncertain) gate.clearResult();
    else exit();
  };
  const back=useStudioBack(present, goBack, !!(settings || lookup || manual || multiple || (blocked && !uncertain)));
  usePreventRemove(busy, () => {});
  useEffect(() => {
    if (!present) {
      setFlash(false);
      setCode("");
      return;
    }
    const start = navigation.addListener("transitionStart", () => setMoving(true));
    const end = navigation.addListener("transitionEnd", () => setMoving(false));
    const cancel = navigation.addListener("gestureCancel", () => setMoving(false));
    return () => {start(); end(); cancel();};
  }, [navigation,present]);
  useEffect(() => {
    if (!present || Platform.OS!=="web") return;
    const escape = (event:KeyboardEvent) => {
      if (event.key !== "Escape" || settings || event.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      back.back();
    };
    window.addEventListener("keydown",escape);
    return () => window.removeEventListener("keydown",escape);
  },[present,settings,back.back]);
  useEffect(() => {
    if (!present || Platform.OS==="web") return;
    void check().catch(() => setFault(true));
  },[present,check]);
  useEffect(() => {
    if (!camera || moving || lookup || settings) setFlash(false);
  },[camera,moving,lookup,settings]);
  useEffect(() => {
    if (!online || !authorized) setLookup(undefined);
  },[online,authorized]);
  useEffect(() => {
    if (!early) setTest(undefined);
  },[early]);

  const permanent = !!permission && !permission.granted && !permission.canAskAgain && Platform.OS!=="web";
  const open = async () => {
    if (requesting.current || !active) return;
    requesting.current=true;
    try {
      if (permanent) await Linking.openSettings();
      else if (!permission?.granted) await request();
      setFault(false);
    } catch { setFault(true); }
    finally { requesting.current=false; }
  };
  const handle = useRef<((value:string)=>void) | undefined>(undefined);
  const bounds = useRef<{x:number;y:number;width:number;height:number}|undefined>(undefined);
  const viewport = useRef<ViewInstance>(null), frameRef=useRef<ViewInstance>(null);
  const measure = () => {
    bounds.current=undefined;
    if (Platform.OS==="web") return;
    viewport.current?.measureInWindow((left,top) => frameRef.current?.measureInWindow((x,y,width,height) => {
      if (width && height) bounds.current = {x:x-left,y:y-top,width,height};
    }));
  };
  handle.current=reading ? value => {
    if (keyboard.engaged.current) return;
    if (early) {
      setTest(value===testQR?"ok":"other");
      return;
    }
    gate.submit(value,"camera",continuous);
  } : undefined;
  const buffer=useRef<string[]>([]);
  const animation=useRef<number|undefined>(undefined);
  useEffect(() => () => {
    if (animation.current !== undefined) cancelAnimationFrame(animation.current);
    animation.current=undefined;
    buffer.current=[];
  },[reading,early,present]);
  const onFrame = (e:BarcodeScanningResult) => {
    if (!handle.current || !insideScannerFrame(e.bounds,bounds.current)) return;
    buffer.current.push(e.data);
    if (animation.current!==undefined) return;
    animation.current=requestAnimationFrame(() => {
      animation.current=undefined;
      const candidates=buffer.current;
      buffer.current=[];
      if (!handle.current || !candidates.length || keyboard.engaged.current) return;
      const value=singleCandidate(candidates);
      if (value) handle.current(value);
      else setMultiple(true);
    });
  };
  const history = (section:Lookup) => {
    if (!account || !online || busy) return;
    handle.current=undefined;
    keyboard.dismiss();
    if (split) setLookup(section);
    else account.history(section);
  };
  const change = (value:string) => {
    submitted.current=false;
    setPasteFailed(false);
    setCode(formatEntryCode(value));
  };
  const canVerify = !!code.trim() && active && !locked && !viewOnly && !multiple && gate.reading;
  const verify = () => {
    if (!canVerify || submitted.current) return;
    submitted.current=true;
    keyboard.dismiss();
    gate.submit(code.trim(),"manual");
    setCode("");
  };
  const preview = camera && <View ref={viewport} onLayout={measure} style={StyleSheet.absoluteFill} testID="scanner-camera-viewport">
    <CameraView testID="flow-camera" style={StyleSheet.absoluteFill} facing="back" enableTorch={flash}
      barcodeScannerSettings={{barcodeTypes:["qr"]}} onMountError={() => {setFault(true); setFlash(false);}}
      onBarcodeScanned={reading ? onFrame : undefined}/>
    <LinearGradient pointerEvents="none" colors={["#000D","#0003","#0001","#000C","#000F"]}
      locations={[0,.22,.46,.74,1]} style={StyleSheet.absoluteFill}/>
  </View>;
  const connection = online ? "Online" : "Offline";
  const header = <View style={[s.row,{gap:12}]}>
    <GlassPressable testID="flow-camera-back" disabled={busy} accessibilityRole="button"
      accessibilityLabel={t("goBack")} onPress={back.back} style={s.round}>
      <ChevronLeft size={24} color={c.ink}/>
    </GlassPressable>
    <View style={{flex:1,gap:4}} testID="flow-camera-event" accessibilityLabel={title}>
      <Text numberOfLines={1} style={[s.head,{textAlign:"left"}]}>{title || t("scan")}</Text>
      <View style={[s.row,{gap:6,minHeight:16}]} testID="flow-camera-connection">
        <View style={{width:7,height:7,borderRadius:4,backgroundColor:online ? colors.success : colors.warning}}/>
        <Text style={[s.text,{fontSize:13,flexShrink:1}]} numberOfLines={1}>
          {[label,(quick || onlineOnly) && online ? (ro?"Doar online":"Online only") : connection].filter(Boolean).join(" · ")}
        </Text>
      </View>
    </View>
    {authorized && <GlassPressable testID="flow-camera-settings" disabled={busy} accessibilityRole="button"
      accessibilityLabel={t("controls")} style={s.round} onPress={() => { handle.current=undefined; setSettings(true); }}>
      <Settings2 color={c.ink} size={21}/>
    </GlassPressable>}
  </View>;
  const input = <KeyboardFooter offset={{opened:inset-8}}>
    {(manual && !online || pasteFailed) && <Text style={s.notice}>
      {pasteFailed ? ro?"Lipește codul în câmp":"Paste the code in the field" : scannerLabels(ro).onlineOnly}
    </Text>}
    <View style={[s.row,{gap:10}]}>
      <GlassInputSurface style={[s.row,s.code,Platform.OS==="web" && {backgroundColor:c.panel},typing && Platform.OS==="web" && s.codeFocus]}
        fallbackMaterialStyle={Platform.OS==="web" ? undefined : {backgroundColor:c.panel}}>
        {manual ? <Pressable testID="flow-hide-keyboard" accessibilityRole="button"
          accessibilityLabel={t("dismissKeyboard")} style={s.roundAction} onPress={keyboard.dismiss}>
          <KeyboardOff size={19} color={c.muted}/>
        </Pressable> : <Keys size={18} color={c.ink}/>}
        <FormInput nativeID="flow-manual-code" testID="flow-manual-code" variant="bare" focusOwner="container"
          ref={keyboard.ref} {...keyboard.inputProps} onSubmitEditing={verify} submitBehavior="submit"
          maxLength={96} accessibilityLabel={t("enter")} placeholder={manual ? t("enter") : ro?"Introdu codul":"Enter code"}
          autoCapitalize="none" autoCorrect={false} autoComplete="off" spellCheck={false}
          placeholderTextColor={c.ink} style={s.field} editable={!locked && !viewOnly && !multiple}
          value={code} onChangeText={change}/>
        {manual && !code && <Pressable testID="flow-camera-paste" style={s.roundAction}
          accessibilityLabel={ro?"Lipește":"Paste"} accessibilityRole="button"
          onPressIn={() => {
            void Clipboard.getStringAsync().then(value => {
              if (value && value.length<=96) change(value);
              else setPasteFailed(true);
              keyboard.ref.current?.focus();
            }).catch(() => setPasteFailed(true));
          }}>
          <ClipboardPaste size={20} color={c.ink}/>
        </Pressable>}
        {manual && <Pressable testID="flow-verify" accessibilityRole="button" disabled={!canVerify} onPress={verify}
          style={[s.verify,{backgroundColor:canVerify ? colors.action : colors.line}]}>
          <Text style={s.text}>{t("verify")}</Text>
        </Pressable>}
      </GlassInputSurface>
      {!manual && !!account && online && <StudioCapsule testID="flow-camera-find" accessibilityRole="button"
        style={[s.row,s.badge,{flex:1,minHeight:52,paddingHorizontal:6,gap:6}]}
        disabled={busy} onPress={() => history("tickets")}>
        <Search size={17} color={c.ink}/>
        <Text style={[s.text,{flexShrink:1}]}>{ro?"Caută bilet":"Find ticket"}</Text>
      </StudioCapsule>}
    </View>
  </KeyboardFooter>;
  const frame = Math.min(350, width*.69, height*.43);
  const target=<View testID="flow-camera-preview" style={s.preview}>
    {!ready ? <ScrollView contentContainerStyle={s.center}>
      {!permission && !fault ? <Loading/> : <>
        <View style={s.icon}><ScanLine size={30} color={colors.accent}/></View>
        <Text style={s.head}>{fault ? t("noCamera") : t("scanTitle")}</Text>
        <Text style={s.note}>{permanent ? ro?"Permite accesul la cameră din Setări.":"Enable camera access in Settings." :
          ro?"Poți introduce și codul de pe bilet.":"You can also enter the code on the ticket."}</Text>
        <Pressable testID="flow-camera-allow" accessibilityRole="button" style={s.primary} onPress={() => void open()}>
          <Text style={s.text}>{t(permanent?"settings":fault?"retry":"permission")}</Text>
        </Pressable>
      </>}
    </ScrollView> : <>
      <Animated.View pointerEvents="none" style={[{height:frame,flexShrink:1,alignItems:"center"},motion.frame]}>
        <View collapsable={false} ref={frameRef} onLayout={measure} style={{height:"100%",aspectRatio:1}}>
          <ScannerFrame active={reading} success={result?.status==="valid" && !gate.reading}/>
        </View>
      </Animated.View>
      <View style={[s.row,{alignSelf:"stretch",justifyContent:"center",gap:10}]}>
        {manual && !typing && <Pressable style={s.badge} accessibilityRole="button" testID="flow-camera-resume" onPress={()=>setCode("")}>
          <Text style={s.text}>{t("resumeCamera")}</Text>
        </Pressable>}
        {!manual && multiple && <Pressable style={s.badge} accessibilityRole="button" onPress={()=>setMultiple(false)}>
          <Text style={s.text}>{ro?"Prezintă un singur bilet · Reia":"Show one ticket · Resume"}</Text>
        </Pressable>}
        {!manual && !multiple && !result && !busy && !early && !error && !uncertain &&
          <Text style={[s.text,s.hint]}>{ro?"Încadrează codul QR":"Frame the QR code"}</Text>}
        {Platform.OS!=="web" && !manual && <GlassPressable style={s.round} accessibilityRole="switch"
          accessibilityState={{checked:flash}} accessibilityLabel={t("flash")} onPress={()=>setFlash(!flash)}>
          <Flashlight size={20} color={flash?colors.warning:c.ink}/>
        </GlassPressable>}
      </View>
    </>}
  </View>;
  const feedback = <GateFeedback gate={gate} ro={ro} online={online} pending={pending} conflicts={conflicts}
    packageTime={packageTime} label={label} count={split?undefined:count}
    openHistory={!split && account ? ()=>history("history"):undefined} openOffline={offlineAccess}/>;
  const area = <View style={[{flex:1,minWidth:0,gap:compact?6:14},split && s.framePanel]}>
    {split && preview}
    {early && <Text style={s.notice} testID="gate-test-mode">
      {(ro?"Mod de probă · Acces de la ":"Test mode · Entry from ")+opening}
    </Text>}
    {(quick || onlineOnly) && !online && <Text style={s.notice}>{ro?"Reconectează-te pentru validare.":"Reconnect to check tickets."}</Text>}
    {target}
    {Platform.OS!=="web" && <ScrollView style={StyleSheet.absoluteFill} pointerEvents={typing?"auto":"none"}
      scrollEnabled={typing} contentContainerStyle={{flexGrow:1}}
      keyboardDismissMode={Platform.OS==="android" && Number(Platform.Version)<30?"on-drag":"interactive"}
      keyboardShouldPersistTaps="never" alwaysBounceVertical accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants" showsVerticalScrollIndicator={false} scrollsToTop={false}
      contentInsetAdjustmentBehavior="never" automaticallyAdjustKeyboardInsets={false}>
      <View style={{flex:1}}/>
    </ScrollView>}
    {early ? <Text style={s.notice} accessibilityLiveRegion="polite">
      {test==="ok" ? (ro?"QR de probă citit":"Test QR detected") :
        test==="other" ? (ro?"Doar codul de probă este acceptat":"Only the test code works here") :
          ro?"Deschide QR-ul de probă din Setări pe alt ecran.":"Open the test QR in Settings on a second screen."}
    </Text> : <Animated.View style={motion.status} pointerEvents={typing?"none":"auto"} aria-hidden={typing}>
      {feedback}
    </Animated.View>}
    {!early && (!locked || busy) && input}
  </View>;
  const controls = ["continuous","sound","vibration"] as const;
  const panel = <View style={[{flex:1,backgroundColor:c.bg}]} testID="flow-camera-page">
    {!split && preview}
    <View style={{flex:1,paddingTop:top,paddingBottom:inset,paddingHorizontal:pad,
      gap:compact?6:16,width:"100%",maxWidth:split?undefined:680,alignSelf:"center"}}>
      {header}
      {loading ? <Loading/> : !authorized ? <Feedback title={problem || t("unavailable")} retry={retry}/> :
        closed && !uncertain ? <View style={s.center}>
          <Text style={s.head}>{(ro?"Ultima intrare a fost la ":"Last entry was at ")+closing}</Text>
          {account && online && <Pressable style={s.badge} accessibilityRole="button" onPress={()=>account.history("history")}>
            <Text style={s.text}>{scannerLabels(ro).viewHistory}</Text>
          </Pressable>}
          {offlineAccess && <Pressable style={s.badge} accessibilityRole="button" onPress={offlineAccess}><Text style={s.text}>{t("offline")}</Text></Pressable>}
        </View> :
        <View style={{flex:1,flexDirection:"row",gap:pad}}>
          {area}
          {split && account && <View style={{flex:.72,minWidth:0}}>
            {lookup && online ? <GateLookup id={account.id} section={lookup} close={()=>setLookup(undefined)}
              history={()=>account.history("history")}/> :
              online ? <GateActivity id={account.id} manage={account.manage} active={active} result={result} count={count} history={()=>history("history")}/> :
              <Text style={s.note}>{scannerLabels(ro).provisional}</Text>}
          </View>}
        </View>}
    </View>
    {settings && <AppModal title={t("controls")} open presentation="sheet" onClose={()=>setSettings(false)}>
      <Text style={s.head}>{title}</Text>
      {!!label && <Text style={s.note}>{label}</Text>}
      {!!expiresAt && <Text style={s.note}>{t("gateExpires")+" · "+gateTime(language,expiresAt,undefined,true)}</Text>}
      {quick && <Text style={s.note}>{ro?"Acces temporar. Validarea necesită internet.":"Temporary access requires an internet connection."}</Text>}
      {onlineOnly && <Text style={s.note}>{ro?"Lista offline nu poate fi folosită. Pregătește din nou dispozitivul.":"Offline entry is unavailable. Prepare this device again."}</Text>}
      {controls.map(name=>{
        if (name==="vibration" && Platform.OS==="web") return null;
        const caption = name==="continuous" ? ro?"Scanare continuă":"Continuous scanning" : t(name);
        return <View style={[s.row,{justifyContent:"space-between",gap:8}]} key={name}>
          <Text style={[s.text,{flexShrink:1}]}>{caption}</Text>
          <Switch testID={"scanner-"+name} accessibilityLabel={caption} value={prefs[name]}
            disabled={name==="sound" && !soundAvailable} onValueChange={()=>toggle(name)}/>
        </View>;
      })}
      {!uncertain && !early && <Pressable style={s.badge} accessibilityRole="button"
        testID="flow-camera-rescan" onPress={()=>{gate.clearResult(true);setSettings(false);}}>
        <Text style={s.text}>{ro?"Recitește același QR":"Scan the same QR again"}</Text>
      </Pressable>}
      {offlineAccess && <Pressable style={s.badge} testID="flow-camera-offline" accessibilityRole="button"
        onPress={()=>{setSettings(false);offlineAccess();}}><Text style={s.text}>{t("offline")}</Text>
      </Pressable>}
      {early && <View style={{alignItems:"center",gap:12}}>
        <Text style={s.note}>{ro?"QR de probă · Nu permite accesul":"Test QR · No admission"}</Text>
        <View style={{padding:14,backgroundColor:"white",borderRadius:14}}><QRCode value={testQR} size={146}/></View>
      </View>}
    </AppModal>}
  </View>;
  return <StudioBackBoundary enabled={present} {...back}>
    <ScanKeyboardArea field="flow-manual-code">{panel}</ScanKeyboardArea>
  </StudioBackBoundary>;
}
// Editing pauses admission immediately. Only the visual transition follows
// the keyboard, including partial dismissal and a cancelled interactive drag.
function useScannerMotion(typing: boolean, hasCode: boolean) {
  const progress = useSharedValue(0);
  const manualCode = useSharedValue(0);
  const follow = (event: { progress: number }) => {
    "worklet";
    progress.value = Math.max(0, Math.min(1, event.progress));
  };
  useSearchKeyboardEvents({ onMove: follow, onInteractive: follow, onEnd: follow });
  useEffect(() => {
    if (Platform.OS === "web") progress.value = withTiming(typing ? 1 : 0, { duration: 200 });
  }, [typing, progress]);
  useEffect(() => {
    manualCode.value = withTiming(hasCode ? 1 : 0, { duration: 140 });
  }, [hasCode, manualCode]);
  const frame = useAnimatedStyle(() => ({ opacity: 1 - .6 * Math.max(manualCode.value, progress.value) }));
  const status = useAnimatedStyle(() => ({ opacity: 1 - smoothMorphPhase(progress.value, 0, .22) }));
  return { frame, status };
}

const s=StyleSheet.create({
  row:{flexDirection:"row",alignItems:"center",minHeight:44},
  code:{minHeight:52,borderRadius:28,flex:1,minWidth:0,paddingLeft:10,paddingRight:5,gap:4},
  codeFocus:{outlineWidth:2,outlineOffset:0,outlineColor:colors.focus,outlineStyle:"solid"},
  field:{flex:1,color:c.ink,fontSize:16,minWidth:0,minHeight:44,paddingHorizontal:3},
  framePanel:{borderRadius:24,borderCurve:"continuous",backgroundColor:"#101014",padding:16,overflow:"hidden"},
  preview:{flex:1,gap:12,alignItems:"center",justifyContent:"center"},
  text:{fontSize:14,color:c.ink,fontWeight:"600"},
  head:{textAlign:"center",fontSize:18,color:c.ink,fontWeight:"600",letterSpacing:-.45},
  note:{textAlign:"center",fontSize:14,lineHeight:20,color:c.muted},
  hint:{fontSize:15,textAlign:"center",textShadowColor:"#000",textShadowOffset:{width:0,height:1},textShadowRadius:6},
  badge:{flexDirection:"row",alignItems:"center",justifyContent:"center",gap:10,paddingHorizontal:18,minHeight:44,
    borderRadius:30,backgroundColor:"#19191DF0",borderWidth:1,borderColor:c.line},
  round:{width:44,height:44,borderRadius:22,alignItems:"center",justifyContent:"center",
    backgroundColor:"#202025E8",borderWidth:1,borderColor:c.line},
  roundAction:{width:44,height:44,alignItems:"center",justifyContent:"center"},
  verify:{minHeight:44,paddingHorizontal:15,borderRadius:24,justifyContent:"center"},
  center:{flexGrow:1,justifyContent:"center",alignItems:"center",gap:16,maxWidth:420,alignSelf:"center"},
  notice:{textAlign:"center",color:colors.warning,fontSize:14,fontWeight:"600",paddingVertical:8,
    backgroundColor:"#161619ED",borderRadius:12,paddingHorizontal:10},
  icon:{width:68,height:68,borderRadius:34,alignItems:"center",justifyContent:"center",backgroundColor:c.panel},
  primary:{backgroundColor:colors.action,paddingHorizontal:22,minHeight:52,borderRadius:28,justifyContent:"center"},
});

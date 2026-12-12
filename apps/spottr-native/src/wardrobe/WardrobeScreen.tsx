import { ActionIcon } from '../ui/ActionIcon';
import React, { useEffect, useRef, useState } from "react";
import {
  Image,
  Modal,
  AccessibilityInfo,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { CameraView, useCameraPermissions } from "expo-camera";
import QRCode from "react-native-qrcode-svg";
import { randomUUID } from "expo-crypto";
import { CalendarDays, ChevronRight, RefreshCw, Shirt, ScanBarcode, QrCode, UserRound, Check, Search, PackageOpen, Clock, CirclePlus } from "lucide-react-native";
import { Text } from "../ui/Text";
import { FormInput } from "../ui/FormInput";
import { FormScrollView } from "../ui/KeyboardForms";
import { IconButton } from "../ui/common";
import { colors } from "../ui/theme";
import { DashboardDropdown } from "../dashboard/DashboardDropdown";
import { Action } from "../dashboard/common";
import { usePreferences } from "../usePreferences";
import { useAuth } from '../auth/AuthProvider';
import { operatorAccount, filterWardrobeEvents, wardrobeEventPhase, wardrobeEventPhaseLabel, wardrobeTabLabel, changeItemCount, taskDeposits,wardrobeFlow,wardrobeTaskGroups,deskEventDate,deskStatus,occupiedPlaces,wardrobeDeskText,availableZones,canReserveBelongings,wardrobeEventDescription,type WardrobeTask } from '@packages/app-core/wardrobe/flow';
import { WardrobeTabs } from "./WardrobeTabs";
import { useWardrobe } from "./useWardrobe";
import { WardrobeSetup } from "./WardrobeSetup";
import { wardrobeInitialView } from "@packages/app-core/wardrobe/setup";
import {
  actionLabel,
  depositedSince,
  fitsZone,
  itemKeys,
  itemsText,
  pickupActive,
  totalItems,
  wardrobeError,
  wardrobeText,
  readProfileQR,
  type Items,
  type Command,
  type Deposit,
  type WardrobeEvent,
  type Zone,
} from "@packages/app-core/wardrobe/model";

export function WardrobeCard() {
  const { state, user } = useWardrobe(false, 20000),
    { language } = usePreferences(),
    navigation = useNavigation<any>(),
    c = wardrobeText(language === "ro");
  if (
    !user ||
    (!operatorAccount(user.role) && (!state.mine || (!state.mine.deposits.length && !state.mine.staffAccess)))
  )
    return null;
  const deposit = operatorAccount(user.role) ? undefined : state.mine?.deposits[0];
  return (
    <Pressable
      accessibilityRole="button"
      testID="wardrobe-card"
      onPress={() => navigation.navigate("Wardrobe", { staff: !deposit })}
      style={[s.card, s.active, s.row, { marginVertical: 12 }]}
    >
      <Shirt size={24} color="#ff0044" />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={s.bold}>{deposit ? c.active : c.staff}</Text>
        <Text style={s.small}>
          {deposit
            ? `${deposit.eventTitle} · ${deposit.number}${(state.mine?.deposits.length ?? 0) > 1 ? ` +${state.mine!.deposits.length - 1}` : ""}`
            : c.open}
        </Text>
      </View>
      <ChevronRight size={18} color="#9ca89e" />
    </Pressable>
  );
}
function Button({title,onPress,secondary=false,disabled=false}:{title:string;onPress:()=>void;secondary?:boolean;disabled?:boolean}) {
  return <Action title={title} onPress={onPress} secondary={secondary} disabled={disabled}
    style={secondary ? s.secondaryAction : undefined} textStyle={{color:colors.text}} />;
}
function Counters({
  value,
  onChange,
  max,
  disabled,
  ro,
}: {
  value: Items;
  onChange: React.Dispatch<React.SetStateAction<Items>>;
  max?: Items;
  disabled?: boolean;
  ro: boolean;
}) {
  const c = wardrobeText(ro);
  return (
    <View>
      {itemKeys.map((key) => (
        <View key={key} style={[s.row, { paddingVertical: 6 }]}>
          <Text style={[s.text, { flex: 1 }]}>{c[key]}</Text>
          <View style={s.stepper}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`− ${c[key]}`}
            disabled={disabled || value[key] <= 0}
            onPress={() => onChange(current=>changeItemCount(current,key,-1,max))}
            style={s.counter}
          >
            <Text style={s.text}>−</Text>
          </Pressable>
          <Text style={[s.bold,{width:44,textAlign:"center"}]}>{value[key]}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`+ ${c[key]}`}
            disabled={
              disabled ||
              totalItems(value) >= 20 ||
              value[key] >= (max?.[key] ?? 20)
            }
            onPress={() => onChange(current=>changeItemCount(current,key,1,max))}
            style={s.counter}
          >
            <Text style={s.text}>+</Text>
          </Pressable>
          </View>
        </View>
      ))}
    </View>
  );
}
export function WardrobeScreen({
  route,
  embedded = false,
  initialEventId,
  onWorkspaceBusyChange,
  onEventSelectedChange,
}: {
  route?: { params?: { staff?: boolean } };
  embedded?: boolean;
  initialEventId?: string;
  onEventSelectedChange?: (selected: boolean) => void;
  onWorkspaceBusyChange?: (busy: boolean) => void;
}) {
  const {user:sessionUser}=useAuth('account'),operatorOnly=operatorAccount(sessionUser?.role);
  const [staffChoice, setStaff] = useState(embedded || !!route?.params?.staff),staff=operatorOnly||staffChoice;
  const { store, state, user, active } = useWardrobe(staff),
    { language, copy } = usePreferences(),
    navigation = useNavigation<any>(),
    safe = useSafeAreaInsets(),
    { width, height } = useWindowDimensions();
  const [task,setTask]=useState<WardrobeTask>('receive'),[intakeStep,setIntakeStep]=useState(0),[clientCode,setClientCode]=useState(''),[flowError,setFlowError]=useState(''),[advanced,setAdvanced]=useState(false),[setupTab,setSetupTab]=useState('zones');
  const ro = language === "ro",flow=wardrobeFlow(ro),
    c = wardrobeText(ro),
    overview=state.overview, o = overview,
    canManage=overview?.canManage ?? state.events.find(event=>event.id===state.eventId)?.canManage ?? false,
    d = state.selected,
    busy = state.busy;
  const desk = wardrobeDeskText(ro);
  const [manualRequest, setManualRequest] = useState("");
  const askSupervisor = async (message: string) => {
    setManualRequest("");
    try {
      if (Platform.OS !== "web") await Share.share({ message });
      else if (navigator.share) await navigator.share({ text: message });
      else setManualRequest(message);
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setManualRequest(message);
    }
  };
  const event = state.events.find(row => row.id === state.eventId);
  const { handover } = state;
  const [addingZone, setAddingZone] = useState(false);
  const [zoneDraft, setZoneDraft] = useState<Zone>();
  const createZone = async () => {
    const saved = await store.command({ action: "zone", name: name.trim(), prefix, kind, capacity: Number(capacity), enabled: true });
    if (saved) {
      setAddingZone(false);
      setName(""); setCapacity("100"); setKind("any");
    }
  };
  const saveZoneName = async () => {
    if (!zoneDraft || !zoneDraft.name.trim()) return;
    const { id, name, revision, enabled, capacity, kind, prefix } = zoneDraft;
    const saved = await store.command({ action: "zone", zoneId: id, name: name.trim(), revision, enabled, capacity, kind, prefix });
    if (saved) setZoneDraft(undefined);
  };
  const pending = d && pickupActive(d) && d.pickupItems && d.pickupId && task !== "receive" ? d : undefined;
  const [manualCode, setManualCode] = useState("");
  const [profileName, setProfileName] = useState("");
  const { countdown, locked, expired, declined } = deskStatus(d, o);
  const totals = occupiedPlaces(o?.zones ?? []);
  const [, tick] = useState(0);
  const runningTimer = !!countdown && !expired;
  useEffect(() => {
    if (!runningTimer) return;
    const timer = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [runningTimer]);
  useEffect(() => {
    if (!handover) return;
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [handover]);
  useEffect(() => { onEventSelectedChange?.(!!state.eventId); }, [onEventSelectedChange, state.eventId]);
  useEffect(() => () => onEventSelectedChange?.(false), [onEventSelectedChange]);
  const operationLocked = busy || locked || !!(d && pickupActive(d));
  useEffect(() => { onWorkspaceBusyChange?.(operationLocked); }, [operationLocked, onWorkspaceBusyChange]);
  useEffect(() => () => { onWorkspaceBusyChange?.(false); }, [onWorkspaceBusyChange]);
  const [tab, setTab] = useState<
      "operations" | "setup" | "history" | "unclaimed"
    >("operations"),
    [zone, setZone] = useState(""),
    [items, setItems] = useState<Items>({ coat: 0, bag: 0, backpack: 0 });
  const [pickupItems, setPickupItems] = useState<Items>({
      coat: 0,
      bag: 0,
      backpack: 0,
    }),
    [adding, setAdding] = useState(false),
    [moveZone, setMoveZone] = useState("");
  const [camera, setCamera] = useState(false),
    cameraGate = useRef(false),
    [permission, requestPermission] = useCameraPermissions(),
    [cameraError, setCameraError] = useState(false);
  const [search, setSearch] = useState(""),
    [reason, setReason] = useState(""),
    [recovery, setRecovery] = useState(false);
  const [name, setName] = useState(""),
    [prefix, setPrefix] = useState("A"),
    [capacity, setCapacity] = useState("100"),
    [kind, setKind] = useState("any"),
    [email, setEmail] = useState(""),
    [role, setRole] = useState("operator");
  const scroll = useRef<ScrollViewInstance>(null);
  const [pickupLookup,setPickupLookup]=useState<Deposit[]|null>(null);
  useEffect(() => {
    setZoneDraft(undefined); setAddingZone(false); setName(''); setPrefix('A'); setCapacity('100'); setKind('any'); setEmail(''); setRole('operator');
    setZone(""); setManualCode(''); setProfileName(''); setSetupTab('zones');
    setTask('receive');setIntakeStep(0);setClientCode('');setFlowError('');setAdvanced(false);
    setPickupLookup(null);
    setTab('operations');
    setSearch("");
  }, [state.eventId]);
  useEffect(() => {
    if (zone && o && !o.zones.some((z) => z.id === zone)) setZone('');
  }, [o, zone]);
  useEffect(() => {
    setPickupItems(
      d?.status === "stored"
        ? { ...d.remaining }
        : { coat: 0, bag: 0, backpack: 0 },
    );
    setRecovery(false);
    setManualRequest("");
    setReason("");
    setAdding(false);
  }, [
    o?.canRecover,
    d?.id,
    d?.status,
    d?.remaining.coat,
    d?.remaining.bag,
    d?.remaining.backpack,
  ]);
  useEffect(() => {
    setMoveZone("");setAdvanced(false);setAdding(false);
  }, [d?.id, d?.zoneId]);
  const act = (action: Command["action"], extra: Partial<Command> = {}) =>
    d &&
    void store.command({
      action,
      depositId: d.id,
      revision: d.revision,
      ...extra,
    });
  const reserve = (code: string, additional = false) =>
    store.reserve(code, zone, items, additional, randomUUID);
  const scan = async (code: string) => {
    if (cameraGate.current || busy) return;
    cameraGate.current = true;
    setCamera(false);
    setClientCode("");
    setProfileName("");
    setPickupLookup(null);
    const customer = readProfileQR(code);
    if (!customer) { setFlowError(flow.badCode); return; }
    setFlowError("");
    setManualCode("");
    const profile = "glow://friend/" + customer;
    const result = await store.command({ action: "lookup", code: profile });
    if (!result) return;
    if (task === "pickup") {
      const rows = (result.deposits ?? []).filter(row => row.status === "stored");
      setPickupLookup(rows);
      store.select(rows.length === 1 ? rows[0] : undefined);
    } else {
      setClientCode(profile);
      setProfileName(result.deposits?.[0]?.customerName || "");
      setIntakeStep(1);
    }
    scroll.current?.scrollTo({ y: 0, animated: true });
  };
  const submitProfile = () => {
    if (busy) return;
    if (!manualCode.trim()) { setFlowError(flow.badCode); return; }
    cameraGate.current = false;
    void scan(manualCode.trim());
  };
  const beginTask = (value: WardrobeTask) => {
    if (busy || locked) return;
    setTask(value);
    setSetupNotice('');
    setTab(value === "receive" || value === "pickup" || value === "stored" ? "operations" : value);
    setManualCode(""); setProfileName(""); setClientCode(""); setSearch(""); setPickupLookup(null);
    setIntakeStep(0); setFlowError(""); setAdvanced(false); setAdding(false);
    setItems({ coat: 0, bag: 0, backpack: 0 }); setZone(""); setMoveZone("");
    setPickupItems({ coat: 0, bag: 0, backpack: 0 }); setReason(""); setRecovery(false);
    void store.change({ history: value === "history", unclaimed: value === "unclaimed", search: "" });
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  useEffect(()=>{if(task==='setup'&&!canManage){setTask('receive');setTab('operations');}},[task,canManage]);
  const nextClient = () => beginTask('receive');
  const [eventView, setEventView] = useState<"active" | "past">("active");
  const [eventSearch, setEventSearch] = useState("");
  const eventResults = filterWardrobeEvents(state.events, eventView, eventSearch);
  const featured = eventView === "active" && !eventSearch.trim()
    ? eventResults.find(row => wardrobeEventPhase(row) === "live") : undefined;
  const otherEvents = eventResults.filter(row => row.id !== featured?.id);
  const searchDeposits = () => { setPickupLookup(null); void store.change({ search }); };
  const [entry, setEntry] = useState<{ id: string; view: ReturnType<typeof wardrobeInitialView> }>();
  const [setupNotice, setSetupNotice] = useState("");
  const entryView = entry?.id === state.eventId ? entry.view : undefined;
  const taskGroups = wardrobeTaskGroups(entryView === "archive", canManage);
  const secondarySelected = taskGroups.secondary.includes(task);
  const receiving = task === 'receive' && !d && !intakeStep && !handover && o?.accepting;
  const runningWorkspace = entryView === "operations" || entryView === "archive";
  useEffect(() => {
    if (Platform.OS === "web" && secondarySelected) {
      document.getElementById("wardrobe-panel")?.focus({ preventScroll: true });
    }
  }, [secondarySelected, task]);
  useEffect(() => {
    if (!state.eventId) {
      setEntry(undefined);
      setSetupNotice("");
      return;
    }
    if (!o || state.loading || state.error || state.syncError) return;
    // Keep an in-progress transaction intact across the event end boundary.
    if (entryView && (d || handover || busy || secondarySelected ||
      (entryView !== "not-ready" && o.eventEnded === (entryView === "archive")))) return;
    const view = wardrobeInitialView(o);
    if (view === entryView) return;
    setEntry({ id: state.eventId, view });
    if (view === "archive") {
      setTask("unclaimed");
      setTab("unclaimed");
      void store.change({ unclaimed: true, history: false, search: "" });
    } else {
      if (entryView === "archive") void store.change({ unclaimed:false, history:false, search:"" });
      setTask("receive");
      setTab("operations");
    }
  }, [entryView, state.eventId, state.loading, state.error, state.syncError, o, store, d, handover, busy, secondarySelected]);
  const setupFinished = (kind: "saved" | "existing" | "incomplete") => {
    setEntry({ id: state.eventId, view: "operations" });
    setSetupNotice(copy(`wardrobeSetup.${kind}`));
  };
  const enterEvent=(eventId:string)=>void store.change({eventId,history:false,unclaimed:false,search:''});
  const initialSelection = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!initialEventId || !staff || state.eventId || state.busy ||
      initialSelection.current === initialEventId || !state.events.some(event => event.id === initialEventId)) return;
    initialSelection.current = initialEventId;
    void store.change({ eventId: initialEventId, history: false, unclaimed: false, search: "" });
  }, [initialEventId, staff, state.eventId, state.busy, state.events, store]);
  const leaveEvent=()=>{if(!busy&&!locked)void store.change({eventId:'',history:false,unclaimed:false,search:''});};
  useEffect(()=>{
    if(!staff||!user)return;
    if(Platform.OS==='web'){const heading=document.getElementById(state.eventId?'wardrobe-event-heading':'wardrobe-events-heading');heading?.setAttribute('tabindex','-1');if(heading)heading.style.outline='none';heading?.focus({preventScroll:true});}
    else AccessibilityInfo.announceForAccessibility(state.eventId?(state.events.find(event=>event.id===state.eventId)?.title??c.title):(wardrobeText(ro).activeEvents));
  },[state.eventId,staff,user?.id]);
  const cover = (row: WardrobeEvent) => row.bannerUrl
    ? <Image source={{ uri: row.bannerUrl }} resizeMode="cover" style={s.eventCover} />
    : <View style={s.eventIcon}><CalendarDays color={colors.muted} size={22} /></View>;
  const eventRow=(event:WardrobeEvent)=><Pressable key={event.id} accessibilityRole="button" accessibilityLabel={(wardrobeText(ro).openEventPrefix)+[event.title,wardrobeEventPhaseLabel(event,ro),wardrobeEventDescription(event,ro)].filter(Boolean).join(' · ')} testID={'wardrobe-event-'+event.id} disabled={busy} onPress={()=>enterEvent(event.id)} style={s.eventRow}>{cover(event)}<View style={{flex:1,minWidth:0,gap:6}}><Text style={s.eventRowTitle}>{event.title}</Text><Text style={s.small}>{wardrobeEventDescription(event,ro)}</Text>{wardrobeEventPhase(event)!=='other'&&<Text style={s.small}>{wardrobeEventPhaseLabel(event,ro)}</Text>}</View><ChevronRight size={19} color="#f7faf2"/></Pressable>;

  const refreshControl = (
    <Pressable accessibilityRole="button" accessibilityLabel={c.refresh}
      accessibilityState={{ disabled: state.loading || busy }} disabled={state.loading || busy}
      onPress={() => void store.refresh(staff)} style={[s.refresh, { opacity: state.loading || busy ? .4 : 1 }]}>
      <View pointerEvents="none" accessible={false} style={s.refreshGlyph}><RefreshCw size={16} color={colors.text} /></View>
    </Pressable>
  );
  const utilityBar = <View style={s.utilityBar}>
    {taskGroups.secondary.map(value => {
      const Icon = value === "unclaimed" ? PackageOpen : value === "history" ? Clock : CirclePlus;
      const disabled = busy || locked;
      return <Pressable key={value} accessibilityRole="button" aria-pressed={task===value}
        accessibilityState={{ disabled, selected: task === value }} testID={'wardrobe-task-'+value}
        disabled={disabled} onPress={()=>beginTask(value)} style={[s.utilityButton,task===value&&{borderColor:colors.accent},disabled&&{opacity:.4}]}>
        <Icon size={17} color={colors.text}/>
        <Text style={[s.utilityLabel,task===value&&s.utilitySelected]}>{wardrobeTabLabel(value,ro)}</Text>
      </Pressable>;
    })}
  </View>;
  const button = (
    label: string,
    onPress: () => void,
    secondary = false,
    disabled = false,
  ) => (
    <Button
      title={label}
      onPress={onPress}
      secondary={secondary}
      disabled={busy || disabled}
    />
  );
  const field = (
    label: string,
    value: string,
    set: (v: string) => void,
    options: { numeric?: boolean; multiline?: boolean; max?: number } = {},
  ) => (
    <View style={s.formField}>
      <Text style={s.formLabel}>{label}</Text>
      <FormInput
        variant="billing"
        style={[s.formControl, options.multiline && s.formMultiline]}
        accessibilityLabel={label}
        value={value}
        onChangeText={set}
        editable={!busy}
        keyboardType={options.numeric ? "number-pad" : "default"}
        multiline={options.multiline}
        maxLength={options.max}
      />
    </View>
  );
  const select = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    options: { value: string; label: string }[],
  ) => (
    <View style={s.formField}>
      <Text style={s.formLabel}>{label}</Text>
      <DashboardDropdown
        label={label}
        hideLabel
        variant="billing"
        triggerStyle={s.formControl}
        value={value}
        onChange={onChange}
        options={options}
        placeholder={c.select}
        disabled={busy}
      />
    </View>
  );
  const date = (value: string) =>
    new Date(value).toLocaleString(ro ? "ro-RO" : "en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  if (!user)
    return (
      <View style={[s.page, { paddingTop: safe.top + 20 }]}>
        {button(wardrobeText(ro).signIn, () =>
          navigation.navigate("Auth"),
        )}
      </View>
    );
  if (staff && state.eventId && entryView === "setup" && o) {
    const event = state.events.find(item => item.id === state.eventId);
    return <WardrobeSetup key={user.id + state.eventId} account={user.id} eventId={state.eventId}
      title={o.title} metadata={event ? wardrobeEventDescription(event, ro) : ""} embedded={embedded}
      store={store} onExit={leaveEvent} onFinished={setupFinished} />;
  }
  const cameraSize = Math.max(
    120,
    Math.min(width - 48, height - safe.top - safe.bottom - 170, 440),
  );
  return (
    <View style={[s.root, { paddingTop: embedded ? 0 : safe.top }]}>
      {!embedded && (
        <View style={[s.row, { paddingHorizontal: 20, paddingVertical: 12 }]}>
          <IconButton
            label={c.back}
            onPress={() =>
              navigation.canGoBack()
                ? navigation.goBack()
                : navigation.navigate("Tabs", { screen: "Profile" })
            }
          >
            <ActionIcon name="back" size={20} color="white" />
          </IconButton>
          <Shirt color="#ff0044" />
          <Text style={s.title}>{c.title}</Text>
        </View>
      )}
      <FormScrollView
        ref={scroll}
        testID="wardrobe-page"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: safe.bottom + (embedded && state.eventId ? 0 : 110) }}
      >
        <View style={[s.page,{flexGrow:1}]}>
          {!staff&&<Text style={s.small}>{c.hint}</Text>}
          {!operatorOnly && (state.mine?.staffAccess || embedded) && (
            <View style={s.tabs}>
              <View style={{ flex: 1 }}>
                {button(c.mine, () => setStaff(false), staff)}
              </View>
              <View style={{ flex: 1 }}>
                {button(c.staff, () => setStaff(true), !staff)}
              </View>
            </View>
          )}
          {!!state.error && (
            <Text accessibilityRole="alert" style={s.error}>
              {wardrobeError(state.error, ro)}
            </Text>
          )}
          <Text accessibilityLiveRegion="polite" style={state.syncError&&!state.error?s.small:s.syncStatusEmpty}>{state.syncError&&!state.error?c.syncPaused:''}</Text>
          {!staff&&<View style={{alignItems:'flex-end'}}>{refreshControl}</View>}
          {!staff ? (
            <>
              {state.mine?.deposits.length === 0 && (
                <View style={s.card}>
                  <Text style={s.heading}>{c.empty}</Text>
                  <Text style={s.small}>{c.emptyHint}</Text>
                </View>
              )}
              {state.mine?.deposits.map((deposit) => (
                <View
                  key={deposit.id}
                  style={[s.card, s.active]}
                  testID="wardrobe-deposit"
                >
                  <View style={s.between}>
                    <Text style={[s.heading, { flex: 1 }]}>
                      {deposit.eventTitle}
                    </Text>
                    <Text style={s.badge}>{c[deposit.status]}</Text>
                  </View>
                  <Text
                    style={s.number}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.4}
                  >
                    {deposit.number}
                  </Text>
                  <Text style={s.small}>
                    {deposit.zoneName} · {itemsText(deposit.remaining, ro)}
                  </Text>
                  <Text style={s.small}>{date(deposit.createdAt)}</Text>
                  {pickupActive(deposit) && (
                    <View style={s.stack}>
                      <Text style={s.heading}>
                        {itemsText(deposit.pickupItems!, ro)}
                      </Text>
                      <Text style={s.small}>
                        {deposit.pickupApproved ? c.confirmed : c.confirmHint}
                      </Text>
                      {!deposit.pickupApproved &&
                        button(
                          c.approve,
                          () => void store.approve(deposit, true),
                        )}
                      {button(
                        c.decline,
                        () => void store.approve(deposit, false),
                        true,
                      )}
                    </View>
                  )}
                </View>
              ))}
              <View style={s.card}>
                <Text style={s.heading}>{c.code}</Text>
                <View style={s.qr}>
                  <QRCode value={`glow://friend/${user.id}`} size={180} />
                </View>
              </View>
            </>
          ) : (
            <>
              {!state.eventId?<>
                <View style={s.between}><Text nativeID="wardrobe-events-heading" accessibilityRole="header" style={s.title}>{copy("wardrobeSetup.chooseEvent")}</Text>{refreshControl}</View>
                {featured && <View style={s.featured}>
                  {featured.bannerUrl && <Image style={StyleSheet.absoluteFill} resizeMode="cover" source={{uri:featured.bannerUrl}} />}
                  <LinearGradient style={StyleSheet.absoluteFill} colors={["#09080bf2","#0d0a1280"]} start={{x:0,y:.75}} end={{x:1,y:.3}}/>
                  <View style={s.row}>
                    <Text style={s.liveLabel}>{desk.live}</Text>
                    <Text style={s.bold}>{wardrobeEventDescription(featured,ro)}</Text>
                  </View>
                  <Text style={s.title}>{featured.title}</Text>
                  {featured.occupiedCount !== undefined && featured.storedItems !== undefined && <View style={s.row}>
                    <Shirt size={18} color="white"/><Text style={s.bold}>{desk.items} · {featured.storedItems}   {desk.occupied} · {featured.occupiedCount}</Text>
                  </View>}
                  <Action icon={Shirt} title={desk.open} testID={'wardrobe-event-'+featured.id} onPress={()=>enterEvent(featured.id)} disabled={busy}/>
                </View>}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {(["active", "past"] as const).map(view => <Pressable key={view} onPress={() => setEventView(view)}
                    accessibilityRole="button" accessibilityState={{ selected: view === eventView }}
                    style={{ minHeight: 44, justifyContent: "center", borderRadius: 22, paddingHorizontal: 16,
                      backgroundColor: view === eventView ? colors.raised : colors.surface }}>
                    <Text style={s.bold}>{copy(view === "active" ? "wardrobeSetup.activeEvents" : "wardrobeSetup.pastEvents")}</Text>
                  </Pressable>)}
                </View>
                <FormInput accessibilityLabel={desk.search} placeholder={desk.search}
                  value={eventSearch} onChangeText={setEventSearch} />
                {state.loading && !state.events.length && <Text accessibilityLiveRegion="polite" style={s.small}>{c.loading}</Text>}
                {!!otherEvents.length && <View style={s.eventList}>{otherEvents.map(eventRow)}</View>}
                {!state.loading && !state.error && !eventResults.length && <Text style={s.small}>
                  {eventSearch ? copy("wardrobeSetup.noMatches") : eventView === "past" ? copy("wardrobeSetup.noPastEvents")
                    : state.events.length ? wardrobeText(ro).noActiveEvents : c.noEvents}
                </Text>}
              </>:<>
                <Pressable style={s.eventContext} accessibilityRole="button"
                  accessibilityLabel={copy("wardrobeSetup.changeEvent") + " · " + (overview?.title || event?.title || "")}
                  disabled={busy || locked} testID="wardrobe-back-events" onPress={leaveEvent}>
                  {event && cover(event)}
                  <View style={s.eventContextCopy}>
                    <Text nativeID="wardrobe-event-heading" accessibilityRole="header" style={s.bold}>{overview?.title || event?.title}</Text>
                    {event && <Text style={s.small}>{deskEventDate(event, ro)}</Text>}
                  </View>
                  {event && wardrobeEventPhase(event) === "live" && <Text style={[s.small,{color:colors.accent}]}>{desk.live}</Text>}
                  <ChevronRight size={18} color={colors.muted} />
                </Pressable>
                {o && runningWorkspace && !handover && !pending && !secondarySelected && <>
                  <WardrobeTabs id="wardrobe-operations" label={flow.operations} value={task} options={taskGroups.primary.map(value=>({value,label:wardrobeTabLabel(value,ro)}))} onChange={beginTask} disabled={busy} locked={locked} panelId="wardrobe-panel" ro={ro} segmented/>

                </>}
              </>}
              {state.eventId && !o && !state.error && <Text accessibilityLiveRegion="polite" style={s.small}>{c.loading}</Text>}
              {state.eventId && entryView === "not-ready" && <Text style={s.small}>{copy("wardrobeSetup.notReady")}</Text>}
              {state.eventId && (!!state.syncError || !!state.error) && refreshControl}
              {setupNotice && <Text accessibilityLiveRegion="polite" style={s.small}>{setupNotice}</Text>}
              {secondarySelected && <View style={s.between}>
                <Pressable testID="wardrobe-back-operations" style={s.returnToDesk} accessibilityRole="button" disabled={busy} onPress={() => beginTask(taskGroups.primary[0]!)}>
                  <ActionIcon name="back" size={18} color={colors.text}/><Text style={s.bold}>{flow.operations}</Text>
                </Pressable>
                {refreshControl}
              </View>}
              {pending && <View testID="wardrobe-selected" style={s.operationBody}>
                <View style={s.card}>
                  <View style={s.row}>
                    {pending.pickupApproved ? <Check size={18} color="#6ad8bb"/> : <Clock size={18} color="#ecc371"/>}
                    <Text style={[s.heading,{color:pending.pickupApproved ? "#6ad8bb" : "#ecc371"}]}>{pending.pickupApproved ? desk.approved : c.waiting}</Text>
                  </View>
                  <View><Text style={s.number}>{pending.number}</Text><Text style={s.small}>{pending.zoneName}</Text></View>
                  <View style={[s.between,s.separator]}><Text style={s.small}>{desk.client}</Text><Text style={s.bold}>{pending.customerName || c.unknown}</Text></View>
                  <View style={s.between}><Text style={s.small}>{desk.items}</Text><Text style={s.bold}>{itemsText(pending.pickupItems!,ro)}</Text></View>
                  <View style={s.between}><Text style={s.small}>{desk.time}</Text><Text style={s.bold}>{countdown}</Text></View>
                </View>
                <Text style={s.operationTitle}>{pending.pickupApproved ? desk.handover : desk.profileConfirm}</Text>
                <Text style={s.operationHelp}>{pending.pickupApproved ? desk.approvedHint : desk.waitingHint}</Text>
                {!pending.pickupApproved && button(desk.verify,()=>void store.refresh(true),true,state.loading)}
                <View style={[s.separator,s.bottomActions]}>
                  <Pressable style={s.returnToDesk} accessibilityRole="button" disabled={busy} onPress={()=>act("cancel-pickup",{pickupId:pending.pickupId!})}>
                    <Text style={s.text}>{desk.cancelPickup}</Text>
                  </Pressable>
                  {pending.pickupApproved && button(c.handover,()=>act("return",{pickupId:pending.pickupId!}))}
                </View>
              </View>}
              {handover && <View testID="wardrobe-handover" style={s.operationBody}>
                <View style={s.card}>
                  <View style={s.row}>
                    <Check size={18} color="#6ad8bb" />
                    <Text style={[s.heading, {color:"#6ad8bb"}]}>{desk.received}</Text>
                  </View>
                  <View>
                    <Text style={s.number}>{handover.deposit.number}</Text>
                    <Text style={s.small}>{handover.deposit.zoneName} · {handover.deposit.status === "returned" ? desk.free : desk.partial}</Text>
                  </View>
                  <View style={[s.between,s.separator]}><Text style={s.small}>{desk.client}</Text><Text style={s.bold}>{handover.deposit.customerName || c.unknown}</Text></View>
                  <View style={s.between}><Text style={s.small}>{desk.items}</Text><Text style={s.bold}>{itemsText(handover.items, ro)}</Text></View>
                  {handover.deposit.status === "stored" && <View style={s.between}><Text style={s.small}>{desk.remaining}</Text><Text style={s.bold}>{itemsText(handover.deposit.remaining, ro)}</Text></View>}
                </View>
                <Text accessibilityLiveRegion="polite" style={s.operationTitle}>{desk.complete}</Text>
                <Text style={s.operationHelp}>{handover.deposit.status === "returned" ? desk.available : desk.occupiedStill}</Text>
                <View style={[s.separator, {marginTop:"auto",alignItems:"flex-start"}]}>
                  {button(desk.next, () => beginTask("pickup"))}
                </View>
              </View>}
              {state.eventId && runningWorkspace && !handover && !pending && (
                <View nativeID="wardrobe-panel" role={secondarySelected ? "region" : "tabpanel"} tabIndex={secondarySelected ? -1 : undefined}
                  aria-labelledby={secondarySelected ? undefined : 'wardrobe-operations-'+task}
                  accessibilityLabel={secondarySelected ? wardrobeTabLabel(task,ro) : undefined} style={[s.stack, Platform.OS==="web" && {outlineWidth:0}]}>

                  {o&&<>

                  {task==='setup'&&<WardrobeTabs id="wardrobe-settings" label={flow.settings} value={setupTab} options={[{value:'zones',label:wardrobeText(ro).zonesAndItems},{value:'team',label:flow.team}]} onChange={setSetupTab} disabled={busy} panelId="wardrobe-settings-panel" ro={ro} segmented/>}
                  {task==='pickup'&&!d&&<View style={[s.card,s.operationCard]}>

                    <Text accessibilityRole="header" style={s.operationTitle}>{copy("wardrobeSetup.depositLookup")}</Text>
                    <Text style={s.operationHelp}>{copy("wardrobeSetup.returnHelp")}</Text>
                    {button(desk.scan,()=>{cameraGate.current=false;setCameraError(false);setCamera(true);})}
                    {pickupLookup!==null&&button(wardrobeText(ro).anotherCustomer,()=>{setPickupLookup(null);store.select();},true)}</View>}
                  {!!flowError&&<Text accessibilityLiveRegion="assertive" style={s.error}>{flowError}</Text>}

                  {task === "stored" && !d && <View style={s.card}>
                    {o.storedItems !== undefined && <View style={s.between}><Text style={s.small}>{desk.items}</Text><Text style={s.bold}>{o.storedItems}</Text></View>}
                    <View style={s.between}><Text style={s.small}>{desk.occupied}</Text><Text style={s.bold}>{totals.occupied}</Text></View>
                  </View>}

                  {tab === "unclaimed" && (
                    <View
                      style={[s.card, s.active]}
                      testID="wardrobe-unclaimed-summary"
                    >
                      <Text style={s.heading}>
                        {c.unclaimedSummary(o.unclaimedCount, o.unclaimedItems)}
                      </Text>
                      <Text style={s.small}>
                        {o.eventEnded ? c.unclaimedHint : c.unclaimedPending}
                      </Text>
                    </View>
                  )}
                  {tab === "setup" && o.canManage ? (
                    <View nativeID="wardrobe-settings-panel" role="tabpanel" aria-labelledby={'wardrobe-settings-'+setupTab} style={s.stack}>
                      <View style={[s.card,setupTab!=='zones'&&{display:'none'}]}>
                        <Text style={s.heading}>{c.zone}</Text>
                        <Text style={s.small}>{c.zonesHint}</Text>
                        {o.zones.map((z) => (
                          <View key={z.id} style={s.stack}>
                            <Text style={s.bold}>
                              {z.name} · {z.prefix}001–{z.prefix}
                              {String(z.capacity).padStart(3, "0")}
                            </Text>
                            <Text style={s.small}>
                              {z.capacity - z.occupied} {c.free}
                            </Text>
                            <Text style={s.small}>{c.capacity} · {z.capacity} · {c[z.kind]}</Text>
                            {zoneDraft?.id === z.id ? <>
                              {field(c.zoneName, zoneDraft.name, value => setZoneDraft({...zoneDraft,name:value}), { max:60 })}
                              {zoneDraft.revision !== z.revision && <Text accessibilityRole="alert" style={s.error}>{c.changed}</Text>}
                              {button(desk.saveZone,()=>void saveZoneName(),false,!zoneDraft.name.trim() || zoneDraft.revision !== z.revision)}
                              {button(c.close,()=>setZoneDraft(undefined),true)}
                            </> : button(desk.rename,()=>setZoneDraft(z),true,!!zoneDraft || addingZone)}
                            {button(
                              z.enabled ? c.disable : c.enable,
                              () =>
                                void store.command({
                                  action: "zone",
                                  zoneId: z.id,
                                  name: z.name,
                                  prefix: z.prefix,
                                  kind: z.kind,
                                  capacity: z.capacity,
                                  revision: z.revision,
                                  enabled: !z.enabled,
                                }),
                              true, !!zoneDraft,
                            )}
                          </View>
                        ))}
                        {!zoneDraft && !addingZone && button(desk.addZone, () => {
                        const firstFree = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ").find(value => !o.zones.some(z => z.prefix === value));
                        setPrefix(firstFree ?? "");
                        setAddingZone(true);
                      }, true, o.zones.length >= 20)}
                      {addingZone && <>
                        <Text style={[s.heading,s.separator]}>{desk.addZone}</Text>
                        {field(c.zoneName, name, setName, { max: 60 })}
                        {field(
                          c.prefix,
                          prefix,
                          (value) => setPrefix(value.toUpperCase()),
                          { max: 8 },
                        )}
                        {field(c.capacity, capacity, setCapacity, {
                          numeric: true,
                        })}
                        {select(
                          c.kind,
                          kind,
                          setKind,
                          (["any", "coat", "bag"] as const).map((k) => ({
                            value: k,
                            label: c[k],
                          })),
                        )}
                        {button(
                          c.createZone,
                          () => void createZone(),
                          false,
                          !name.trim() || o.zones.some(row => row.prefix === prefix) ||
                            !/^[A-Z]{1,8}$/.test(prefix) ||
                            !/^\d+$/.test(capacity) ||
                            Number(capacity) < 1 ||
                            Number(capacity) > 2000,
                        )}
                        {button(c.close, () => setAddingZone(false), true)}
                        </>}
                      </View>
                      <View style={[s.card,setupTab!=='team'&&{display:'none'}]}>
                        <Text style={s.heading}>{c.team}</Text><Text style={s.operationHelp}>{desk.operator} {desk.supervisor}</Text>
                        {o.staff.map((member) => (
                          <View style={s.stack} key={member.id}>
                            <Text style={s.bold}>
                              {member.name} · {c[member.role]}
                            </Text>
                            {button(
                              c.remove,
                              () =>
                                void store.command({
                                  action: "remove-staff",
                                  userId: member.id,
                                }),
                              true,
                            )}
                          </View>
                        ))}
                        {field(c.email, email, setEmail, { max: 254 })}
                        {select(c.team, role, setRole, [
                          { value: "operator", label: c.operator },
                          { value: "supervisor", label: c.supervisor },
                        ])}
                        {button(
                          c.addStaff,
                          () =>
                            void store.command({
                              action: "staff",
                              email,
                              role,
                            }),
                          false,
                          !email.includes("@"),
                        )}
                      </View>
                    </View>
                  ) : (
                    <>
                      {d && (
                        <View
                          style={s.card}
                          testID="wardrobe-selected"
                        >
                          <View style={s.between}>
                            <Text style={[s.heading, { flex: 1 }]}>
                              {d.customerName || c.unknown}
                            </Text>
                            <Pressable
                              accessibilityRole="button"
                              disabled={busy || locked}
                              onPress={() => task === 'receive' ? nextClient() : beginTask(task)}
                            >
                              <Text style={s.small}>{c.close}</Text>
                            </Pressable>
                          </View>
                          <Text
                            style={s.number}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.4}
                          >
                            {d.number}
                          </Text>
                          <Text style={s.bold}>
                            {d.zoneName} · {c[d.status]}
                          </Text>
                          <Text style={s.small}>
                            {itemsText(d.remaining, ro)}
                          </Text>
                          {countdown && !expired && <View style={s.between}><Text style={s.small}>{desk.time}</Text><Text style={s.bold}>{countdown}</Text></View>}
                          {expired && <Text accessibilityLiveRegion="polite" style={s.operationHelp}>{d.status === "reserved" ? desk.expired : desk.requestExpired}</Text>}
                          {declined && <Text accessibilityLiveRegion="polite" style={s.operationHelp}>{desk.declined}</Text>}
                          {d.status === "reserved" && locked && (
                            <>
                              <Text style={s.small}>{c.storeHint}</Text>
                              {button(c.store, () => act("store"))}
                              {button(c.cancel, () => act("cancel"), true)}
                            </>
                          )}
                          {d.status === "stored" && (task === "pickup" || task === "stored" || task === "unclaimed") && (
                            <>
                              {!recovery && <Text style={s.small}>{c.pickupHint}</Text>}
                              <Counters
                                value={pickupItems}
                                onChange={setPickupItems}
                                max={d.remaining}
                                disabled={
                                  busy
                                }
                                ro={ro}
                              />
                              {!recovery && button(c.pickup, () => act("request-pickup", { items: pickupItems }), false, !totalItems(pickupItems))}
                              {!o.canRecover && <>
                                {button(desk.askSupervisor, () => void askSupervisor(desk.requestHelp(o.title, d.zoneName)), true)}
                                {manualRequest === desk.requestHelp(o.title, d.zoneName) && <>
                                  <Text style={s.small}>{desk.copyRequest}</Text>
                                  <Text selectable>{manualRequest}</Text>
                                </>}
                              </>}
                              {o.canRecover &&
                                button(
                                  c.recover,
                                  () => setRecovery(!recovery),
                                  true,
                                )}
                              {recovery && o.canRecover && (
                                <View style={s.stack}>
                                  <Text style={s.small}>{desk.recoverHelp}</Text>
                                  {field(c.reason, reason, setReason, {
                                    multiline: true,
                                    max: 300,
                                  })}
                                  {button(
                                    c.recoverConfirm,
                                    () =>
                                      act("recover", {
                                        reason,
                                        items: pickupItems,
                                      }),
                                    true,
                                    Array.from(reason.trim()).length < 12 ||
                                      !totalItems(pickupItems),
                                  )}
                                </View>
                              )}
                            </>
                          )}
                          {!locked && task === 'receive' && button(flow.nextClient,nextClient)}
                          {['reserved','stored'].includes(d.status) && !expired && (task==='receive'||task==='pickup'||task==='unclaimed'||task==='stored') && button(flow.advanced,()=>setAdvanced(!advanced),true)}
                          {advanced && (d.status === "reserved" ||
                            d.status === "stored") && (
                            <>
                              <Text style={s.small}>{c.moveHint}</Text>
                              {select(
                                c.zone,
                                moveZone,
                                setMoveZone,
                                availableZones(d.remaining,o.zones).filter(z=>z.id!==d.zoneId).map((z) => ({
                                  value: z.id,
                                  label: `${z.name} · ${z.capacity - z.occupied} ${c.free}`,
                                })),
                              )}
                              {button(
                                c.move,
                                () => act("move", { zoneId: moveZone }),
                                true,
                                !availableZones(d.remaining,o.zones).some(z=>z.id===moveZone&&z.id!==d.zoneId),
                              )}
                              {d.userId &&
                                button(
                                  c.add,
                                  () => setAdding(!adding),
                                  true,
                                  !o.accepting,
                                )}
                              {adding && d.userId && (
                                <View style={s.stack}>
                                  <Text style={s.small}>{c.addHint}</Text>
                                  {select(
                                    c.zone,
                                    zone,
                                    setZone,
                                    availableZones(items,o.zones).map((z) => ({
                                      value: z.id,
                                      label: `${z.name} · ${z.capacity - z.occupied} ${c.free}`,
                                    })),
                                  )}
                                  <Counters
                                    value={items}
                                    onChange={setItems}
                                    disabled={busy}
                                    ro={ro}
                                  />
                                  {button(
                                    c.reserveMore,
                                    () =>
                                      void reserve(
                                        `glow://friend/${d.userId}`,
                                        true,
                                      ),
                                    false,
                                    !canReserveBelongings(items,zone,o.zones,o.accepting),
                                  )}
                                </View>
                              )}
                            </>
                          )}
                        </View>
                      )}
                      {task === 'receive' && !d && (receiving ? (
                        <View style={[s.desk, width >= 800 && {flexDirection:"row"}]}>
                          <View style={[s.card, width >= 800 && {flex:1.35}]} testID="wardrobe-intake">
                            <View style={s.between}>
                              <Text accessibilityRole="header" style={s.heading}>{desk.profile}</Text>
                              <UserRound size={20} color={colors.muted}/>
                            </View>
                            <LinearGradient style={[s.prompt, width >= 800 && {minHeight:220}]} colors={["#131315", "#40111d", "#131315"]}>
                              <View style={s.scanIcon}>
                                <ScanBarcode strokeWidth={2.25} color="white" size={62} />
                                <View style={s.scanLine}/>
                              </View>
                              <Text style={[s.bold,{textAlign:"center"}]}>{desk.ask}</Text>
                            </LinearGradient>
                            <Action icon={QrCode} title={desk.scan} disabled={busy} style={{ minHeight:48 }}
                              onPress={()=>{cameraGate.current=false;setCameraError(false);setCamera(true);}}/>
                            <Text style={s.bold}>{desk.profileCode}</Text>
                            <View style={s.manual}>
                              <FormInput variant="bare" accessibilityLabel={desk.profileCode} maxLength={100}
                                placeholder={desk.codePlaceholder} autoComplete="off" autoCapitalize="none" autoCorrect={false}
                                editable={!busy} value={manualCode} style={s.profileInput} onChangeText={setManualCode}
                                returnKeyType="search" onSubmitEditing={submitProfile}/>
                              <Action title={desk.lookup} disabled={busy} style={[s.secondaryAction,{width:"36%",minHeight:48}]}
                                secondary onPress={submitProfile} />
                            </View>
                          </View>
                          <View style={[s.desk, width >= 800 && {flex:1}]}>
                            <View style={s.card}>
                              <View style={s.between}><Text style={s.operationHelp}>{desk.occupied}</Text><Text style={s.operationTitle}>{totals.occupied} / {totals.capacity}</Text></View>
                              <View style={s.progress}><View style={{width:`${totals.fraction*100}%`,height:5,borderRadius:5,backgroundColor:colors.accent}}/></View>
                              {o.storedItems !== undefined && <View style={s.between}><Text style={s.operationHelp}>{desk.storedItems}</Text><Text style={s.bold}>{o.storedItems}</Text></View>}
                            </View>
                            {utilityBar}
                            {o.deposits[0]?.status === "stored" && <View style={s.card}>
                              <Text style={s.heading}>{ro ? "Ultima depunere" : "Latest check-in"}</Text>
                              <View style={s.between}><Text style={[s.small,{flex:1}]}>{o.deposits[0].customerName} · {itemsText(o.deposits[0].remaining, ro)}</Text><Text style={s.bold}>{o.deposits[0].number}</Text></View>
                              {button(ro ? "Vezi obiectele" : "View items", () => beginTask("stored"), true)}
                            </View>}
                          </View>
                        </View>
                      ) : !o.accepting ? (
                        <View style={s.card}>
                          <Text style={s.heading}>{copy("wardrobeSetup.receivingClosed")}</Text>
                          <Text style={s.operationHelp}>{copy("wardrobeSetup.receivingClosedHelp")}</Text>
                          {button(copy("wardrobeSetup.depositLookup"),()=>beginTask('pickup'),true)}
                        </View>
                      ) : (
                        <View style={s.desk} testID="wardrobe-intake">
                          <View style={s.card}>
                            <View style={s.between}>
                              <Text style={s.operationTitle}>{profileName || desk.identified}</Text>
                              <Pressable disabled={busy} accessibilityRole="button" onPress={nextClient} style={{minHeight:44,justifyContent:"center"}}>
                                <Text style={s.text}>{desk.change}</Text>
                              </Pressable>
                            </View>
                            <Text style={[s.heading,s.separator]}>{desk.intake}</Text>
                            <Counters value={items} onChange={setItems} disabled={busy} ro={ro}/>
                          </View>
                          <Text style={s.heading}>{desk.chooseZone}</Text>
                          <View style={s.zoneGrid}>
                            {availableZones(items, o.zones).map(z => <Pressable key={z.id} disabled={busy} accessibilityRole="button"
                              style={[s.card, s.zone, zone === z.id && s.chosen]} accessibilityState={{selected:zone===z.id}}
                              testID={"wardrobe-zone-"+z.id} onPress={()=>setZone(z.id)}>
                              <View style={s.between}><Text style={s.bold}>{z.name}</Text>{zone === z.id && <Check size={17} color={colors.accent} />}</View>
                              <Text style={s.small}>{copy("wardrobeSetup.freePlaces", {count: z.capacity-z.occupied})}</Text>
                              <Text style={s.small}>{c[z.kind]}</Text>
                            </Pressable>)}
                          </View>
                          <Text style={s.operationHelp}>{availableZones(items,o.zones).length ? desk.assigned : flow.noZones}</Text>
                          {button(desk.reserve,()=>void reserve(clientCode),false,!clientCode || !canReserveBelongings(items,zone,o.zones,o.accepting))}
                        </View>
                      ))}
                      {!d && task !== 'receive' && <View style={s.depositSearch}>
                        <FormInput style={{flex:1,minWidth:0}} value={search} maxLength={100} accessibilityLabel={c.search}
                          placeholder={c.search} returnKeyType="search" onChangeText={setSearch}
                          onSubmitEditing={()=>{if(!busy)searchDeposits();}} />
                        <Pressable accessibilityRole="button" accessibilityLabel={c.search} accessibilityState={{disabled:busy}}
                          disabled={busy} onPress={searchDeposits} style={[s.searchButton,busy&&{opacity:.4}]}>
                          <Search size={18} color={colors.text}/>
                        </Pressable>
                      </View>}
                      {!d && (task === 'pickup' || task === 'unclaimed' || task === 'stored') && !taskDeposits(task,pickupLookup ?? o.deposits).length && (
                        <Text style={s.small}>
                          {tab === "unclaimed" && o.eventEnded && !state.search
                            ? c.unclaimedEmpty
                            : c.noDeposits}
                        </Text>
                      )}
                      {!d && taskDeposits(task,pickupLookup ?? o.deposits).map((deposit) => (
                        <Pressable
                          accessibilityRole="button"
                          key={deposit.id}
                          testID="wardrobe-record"
                          disabled={busy}
                          style={[s.card, s.row]}
                          onPress={() => {
                            store.select(deposit);
                            scroll.current?.scrollTo({ y: 0, animated: true });
                          }}
                        >
                          <Text
                            style={[
                              s.number,
                              {
                                fontSize: 24,
                                letterSpacing: -0.6,
                                maxWidth: 100,
                              },
                            ]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.4}
                          >
                            {deposit.number}
                          </Text>
                          <View style={{ flex: 1, gap: 4 }}>
                            <Text style={s.bold}>
                              {deposit.customerName || c.unknown}
                            </Text>
                            <Text style={s.small}>
                              {itemsText(
                                deposit.status === "returned"
                                  ? deposit.items
                                  : deposit.remaining,
                                ro,
                              )}
                            </Text>
                            {tab === "unclaimed" ? (
                              <>
                                <Text style={s.small}>
                                  {deposit.zoneName} ·{" "}
                                  {date(deposit.storedAt ?? deposit.createdAt)}
                                </Text>
                                <Text style={s.small}>
                                  {depositedSince(deposit, ro)}
                                </Text>
                              </>
                            ) : (
                              <Text style={s.small}>
                                {date(deposit.createdAt)} · {c[deposit.status]}
                              </Text>
                            )}
                          </View>
                          <ChevronRight size={16} color="#9ca89e" />
                        </Pressable>
                      ))}
                      {!d && task !== 'receive' && pickupLookup === null && !!o.nextCursor &&
                        button(
                          c.next,
                          () => void store.change({ cursor: o.nextCursor }),
                          true,
                        )}
                      {tab === "history" && (
                        <View style={s.card}>
                          <Text style={s.heading}>{c.audit}</Text>
                          <Text style={s.small}>{c.retentionHint}</Text>
                          {!o.audit.length && <Text style={s.small}>{copy("wardrobeSetup.auditEmpty")}</Text>}
                          {o.audit.map((entry) => (
                            <View key={entry.id} style={s.divider}>
                              <Text style={s.bold}>
                                {actionLabel(entry.action, ro, entry.details.approved)} ·{" "}
                                {entry.actor || c.unknown}
                              </Text>
                              <Text style={s.small}>
                                {date(entry.at)}
                                {entry.details.items
                                  ? ` · ${itemsText(entry.details.items, ro)}`
                                  : ""}
                              </Text>
                              {!!entry.details.reason && (
                                <Text style={s.small}>
                                  {entry.details.reason}
                                </Text>
                              )}
                            </View>
                          ))}
                        </View>
                      )}
                    </>
                  )}
                  {state.syncError&&(task==='receive'||task==='pickup'||task==='unclaimed'||task==='stored')&&<Text style={s.small}>{c.online}</Text>}
                  </>}
                </View>
              )}
              {o && runningWorkspace && !handover && !pending && !receiving && !d && !intakeStep && !secondarySelected && <View style={s.workspaceFooter}>
                {utilityBar}
                <View style={{marginStart:'auto'}}>{refreshControl}</View>
              </View>}
            </>
          )}
        </View>
      </FormScrollView>
      <Modal
        visible={camera}
        animationType="slide"
        onRequestClose={() => setCamera(false)}
      >
        <View
          style={[
            s.root,
            {
              paddingTop: safe.top + 16,
              paddingBottom: safe.bottom + 20,
              paddingHorizontal: 24,
              gap: 20,
            },
          ]}
        >
          <View style={s.between}>
            <Text style={s.heading}>{c.scan}</Text>
            {button(c.close, () => setCamera(false), true)}
          </View>
          <Text style={s.small}>{task==='pickup'?flow.pickupHint:flow.scanHint}</Text>
          {!permission?.granted ? (
            button(c.permission, () => void requestPermission())
          ) : cameraError ? (
            <Text style={s.error}>{c.cameraError}</Text>
          ) : (
            camera &&
            active && (
              <View
                style={{
                  width: cameraSize,
                  height: cameraSize,
                  alignSelf: "center",
                  overflow: "hidden",
                  borderRadius: 28,
                }}
              >
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                  onBarcodeScanned={({ data }) => void scan(data)}
                  onMountError={() => setCameraError(true)}
                />
                <View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    width: cameraSize * 0.72,
                    height: cameraSize * 0.72,
                    top: cameraSize * 0.14,
                    left: cameraSize * 0.14,
                    borderWidth: 2,
                    borderColor: "#ff0044",
                    borderRadius: 24,
                  }}
                />
              </View>
            )
          )}
        </View>
      </Modal>
    </View>
  );
}
const s = StyleSheet.create({
  featured:{borderRadius:22,borderCurve:"continuous",borderWidth:1,borderColor:colors.line,padding:20,overflow:"hidden",gap:14,justifyContent:"space-between",minHeight:240,backgroundColor:"#131315"},
  liveLabel:{color:colors.accent,fontWeight:"600",fontSize:13,paddingVertical:6,paddingHorizontal:12,borderRadius:18,overflow:"hidden",backgroundColor:"#050508b3"},
  operationBody:{flexGrow:1,gap:16},
  bottomActions:{marginTop:"auto",flexDirection:"row",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8},
  returnToDesk:{flexDirection:"row",alignItems:"center",gap:8,minHeight:44},
  eventList:{overflow:'hidden',borderRadius:20,borderCurve:'continuous',backgroundColor:colors.profilePanel},
  eventRow:{flexDirection:'row',alignItems:'center',gap:14,minHeight:76,paddingVertical:14,paddingHorizontal:16,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:colors.line},
  eventIcon:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:12,backgroundColor:'#19191c'},
  eventRowTitle:{fontSize:17,lineHeight:25,fontWeight:'600',color:'#f7faf2'},
  eventCover:{width:46,height:46,borderRadius:12},
  desk:{gap:16},
  separator:{paddingTop:14,borderTopWidth:1,borderColor:colors.line},
  prompt:{minHeight:152,borderWidth:1,borderColor:colors.line,borderRadius:20,borderCurve:"continuous",justifyContent:"center",alignItems:"center",paddingVertical:16,paddingHorizontal:8,gap:12},
  scanIcon:{flexGrow:1,alignItems:"center",justifyContent:"center"},
  scanLine:{position:"absolute",width:88,height:2,backgroundColor:colors.accent},
  manual:{flexDirection:"row",alignItems:"center",gap:8,marginTop:-4},
  profileInput:{flex:1,minWidth:0,paddingHorizontal:12,minHeight:48,color:colors.text,borderColor:colors.line,borderWidth:1,borderRadius:12},
  progress:{height:5,borderRadius:5,backgroundColor:colors.profilePanel},
  zoneGrid:{flexDirection:"row",flexWrap:"wrap",gap:12},
  zone:{flexGrow:1,flexBasis:142,gap:6},
  chosen:{borderColor:colors.accent,backgroundColor:"#20151a"},
  stepper:{flexDirection:"row",alignItems:"center",backgroundColor:colors.profilePanel,borderRadius:22},
  eventContext:{flexDirection:'row',alignItems:'center',gap:8,borderRadius:16,borderCurve:'continuous',backgroundColor:'#131315',paddingHorizontal:12,paddingVertical:10,borderWidth:1,borderColor:colors.line,minHeight:68},
  eventContextCopy:{flex:1,minWidth:0,gap:2},
  backEvents:{justifyContent:'center',minHeight:44},
  otherEvents:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,minHeight:44},
  refresh:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center'},
  refreshGlyph:{width:36,height:36,borderWidth:1,borderColor:colors.line,borderRadius:18,backgroundColor:colors.profilePanel,alignItems:'center',justifyContent:'center'},
  operationCard:{borderWidth:0,borderRadius:22,borderCurve:'continuous',backgroundColor:colors.profilePanel,gap:12},
  operationIcon:{width:42,height:42,borderRadius:13,borderCurve:'continuous',backgroundColor:colors.surface,alignItems:'center',justifyContent:'center'},
  operationTitle:{color:colors.text,fontSize:20,lineHeight:27,fontWeight:'700'},
  operationHelp:{color:colors.muted,fontSize:14,lineHeight:21},
  utilityBar:{flexGrow:1,flexShrink:1,minWidth:0,flexDirection:'row',flexWrap:'wrap',gap:8},
  utilityButton:{flexDirection:'row',alignItems:'center',justifyContent:'center',minHeight:48,flexGrow:1,flexBasis:120,paddingHorizontal:8,gap:6,borderRadius:24,borderWidth:1,borderColor:colors.line,backgroundColor:colors.profilePanel},
  utilityLabel:{fontSize:14,lineHeight:19,color:colors.text,fontWeight:'600',flexShrink:1},
  utilitySelected:{color:colors.text,fontWeight:'700'},
  workspaceFooter:{flexDirection:'row',alignItems:'flex-start',gap:8,borderTopWidth:1,borderColor:colors.line,paddingTop:8},
  depositSearch:{flexDirection:'row',alignItems:'center',gap:8},
  searchButton:{width:44,height:44,borderRadius:22,backgroundColor:colors.profilePanel,alignItems:'center',justifyContent:'center'},
  syncStatusEmpty:{position:'absolute',width:1,height:1,overflow:'hidden'},
  reservationHint:{fontSize:13,lineHeight:20,color:'#f7faf2',padding:12,borderStartWidth:3,borderColor:'#ff0044',backgroundColor:'#1b1b1d'},
  root: { flex: 1, backgroundColor: "#000" },
  page: {
    width: "100%",
    maxWidth: 850,
    alignSelf: "center",
    padding: 20,
    gap: 16,
  },
  stack: { gap: 12 },
  formField: { gap: 6 },
  formLabel: { fontSize: 12, fontWeight: '600', color: '#ffffffb3' },
  formControl: { borderRadius: 8, borderColor: '#ffffff1a', backgroundColor: '#00000033', paddingHorizontal: 14 },
  formMultiline: { minHeight: 90, paddingVertical: 10 },
  secondaryAction: { borderColor: colors.line, backgroundColor: colors.profilePanel },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  title: {
    color: "#fff",
    fontSize: 26,
    fontWeight: "700",
    letterSpacing: -0.7,
  },
  heading: { color: colors.text, fontSize: 16, flexShrink: 1, fontWeight: "600" },
  text: { color: "#f7faf2", fontSize: 14 },
  bold: { color: colors.text, fontSize: 14, flexShrink: 1, fontWeight: "600" },
  small: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  card: {
    padding: 16,
    gap: 12,
    borderRadius: 20,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: "#ffffff1a",
    backgroundColor: "#131315",
  },
  active: { borderColor: "#ff004480", backgroundColor: "#ff004414" },
  number: {
    fontSize: 40,
    fontWeight: "700",
    color: colors.text,
    letterSpacing: -2,
  },
  badge: {
    color: "#ff0044",
    fontSize: 10,
    borderRadius: 20,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: "#ff004419",
  },
  tabs: {
    flexDirection: "row",
    gap: 4,
    padding: 4,
    borderWidth: 1,
    borderColor: "#ffffff16",
    borderRadius: 28,
    backgroundColor: "#0d0d0e",
  },
  tab: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 8,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 24,
  },
  counter: {
    height: 44,
    width: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  error: {
    color: "#ff8c99",
    fontSize: 13,
    lineHeight: 20,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ff004440",
  },
  success: { color: "#34d399", fontSize: 13, lineHeight: 20 },
  qr: {
    padding: 18,
    backgroundColor: "white",
    borderRadius: 20,
    alignSelf: "center",
  },
  divider: {
    borderTopWidth: 1,
    borderColor: "#ffffff12",
    paddingTop: 16,
    gap: 8,
  },
});

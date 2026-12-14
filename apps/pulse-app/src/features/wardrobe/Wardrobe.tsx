"use client";
import { useStudioPresence } from "../studio/useStudioPresence";
import { useEffect, useRef, useState } from "react";
import Image from 'next/image';
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { useDataProvider } from '@/core/DataProviderContext';
import { zoneAvailability, operatorAccount, filterWardrobeEvents, wardrobeEventPhase, wardrobeEventPhaseLabel, wardrobeTabLabel, changeItemCount, taskDeposits,wardrobeFlow,wardrobeTaskGroups,deskEventDate,deskStatus,occupiedPlaces,wardrobeDeskText,availableZones,canReserveBelongings,wardrobeEventDescription,type WardrobeTask } from '@packages/app-core/wardrobe/flow';
import { Shirt, ArrowLeft, CalendarDays, ChevronRight, RefreshCw, ScanBarcode, QrCode, UserRound, Check, Search, PackageOpen, Clock, CirclePlus } from "lucide-react";
import { QrCameraScanner } from "@/components/tickets/QrCameraScanner";
import { TicketQrCode } from "@/components/tickets/TicketQrCode";
import { WardrobeTabs } from "./WardrobeTabs";
import { StudioChoice } from "@/features/studio/StudioChoice";
import { ThemedSelect } from '@/features/events/form/ThemedSelect';
import { useWardrobe } from "./useWardrobe";
import { WardrobeSetup } from "./WardrobeSetup";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useStudioDesktop } from "@/features/studio/useStudioDesktop";
import type { DeskProps } from "@/features/studio/StudioDesk";
import { StudioTransaction } from "@/features/studio/StudioTransaction";
import { ZoneSettings } from "@/features/studio/ZoneSettings";
import { StudioInventory, type InventoryState } from "@/features/studio/StudioInventory";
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
import s from "./wardrobe.module.css";
import {Input as UIInput,TextArea as UITextArea} from '@/components/ui/Field';
import {ActionButton,ActionLink} from '@/components/ui/ActionButton';

export function WardrobeCard() {
  const { state, user } = useWardrobe(false, 20000),
    { i18n, t } = useTranslation(),
    c = wardrobeText(i18n.language.startsWith("ro"));
  if (
    !user ||
    (!operatorAccount(user.properties.role) && (!state.mine || (!state.mine.deposits.length && !state.mine.staffAccess)))
  )
    return null;
  const deposit = operatorAccount(user.properties.role) ? undefined : state.mine?.deposits[0];
  return (
    <Link href="/wardrobe" className={s.banner} data-testid="wardrobe-card">
      <Shirt size={24} color="#ff0044" />
      <div>
        <strong>{deposit ? c.active : c.staff}</strong>
        <p>
          {deposit
            ? `${deposit.eventTitle} · ${deposit.number}${(state.mine?.deposits.length ?? 0) > 1 ? ` +${state.mine!.deposits.length - 1}` : ""}`
            : c.open}
        </p>
      </div>
      <ChevronRight size={18} />
    </Link>
  );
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
    <div>
      {itemKeys.map((key) => (
        <div key={key} className={s.counter}>
          <span>{c[key]}</span>
          <button
            type="button"
            aria-label={`− ${c[key]}`}
            disabled={disabled || value[key] <= 0}
            onClick={() => onChange(current=>changeItemCount(current,key,-1,max))}
          >
            −
          </button>
          <b>{value[key]}</b>
          <button
            type="button"
            aria-label={`+ ${c[key]}`}
            disabled={
              disabled ||
              totalItems(value) >= 20 ||
              value[key] >= (max?.[key] ?? 20)
            }
            onClick={() => onChange(current=>changeItemCount(current,key,1,max))}
          >
            +
          </button>
        </div>
      ))}
    </div>
  );
}
export function WardrobePage({
  initialStaff = false,
  initialEventId,
  studio,
}: {
  initialStaff?: boolean;
  initialEventId?: string;
  studio?: { back: string; initialSetup?: boolean; render: (props: DeskProps) => React.ReactNode };
}) {
  const desktop = useStudioDesktop() && !!studio;
  const Select = studio ? StudioChoice : ThemedSelect;
  const [deskZone, chooseDeskZone] = useState("");
  const [deskVisible, setDeskVisible] = useState(!!studio);
  const { isOrganizer,isAdmin } = useDataProvider(), operatorOnly=isOrganizer||isAdmin;
  const [staffChoice, setStaff] = useState(initialStaff), staff=operatorOnly||staffChoice;
  const [inventory, rememberInventory] = useState<InventoryState>({});
  const [task,setTask] = useState<WardrobeTask>("receive");
  const list = task === "stored" || task === "history" || task === "unclaimed";
  const { store, state, user, request } = useWardrobe(staff,5000,!!studio && list),
    { i18n, t } = useTranslation(),
    router = useRouter();
  const [intakeStep,setIntakeStep]=useState(0),[clientCode,setClientCode]=useState(''),[flowError,setFlowError]=useState(''),[advanced,setAdvanced]=useState(false),[setupTab,setSetupTab]=useState('zones');
  const ro = i18n.language.startsWith("ro"), flow=wardrobeFlow(ro),
    c = wardrobeText(ro),
    overview=state.overview, o = overview,
    canManage=overview?.canManage ?? state.events.find(event=>event.id===state.eventId)?.canManage ?? false,
    d = state.selected;
  useStudioPresence(state.eventId, "desk", !!studio && !!overview && !canManage);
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
    [search, setSearch] = useState(""),
    [reason, setReason] = useState(""),
    [recovery, setRecovery] = useState(false);
  const [name, setName] = useState(""),
    [prefix, setPrefix] = useState("A"),
    [capacity, setCapacity] = useState("100"),
    [kind, setKind] = useState("any"),
    [email, setEmail] = useState(""),
    [role, setRole] = useState("operator");
  const busy = state.busy;
  const desk = wardrobeDeskText(ro);
  const [manualRequest, setManualRequest] = useState("");
  const askSupervisor = async (text: string) => {
    setManualRequest("");
    try {
      if (navigator.share) await navigator.share({ text });
      else setManualRequest(text);
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setManualRequest(text);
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
    document.getElementById("wardrobe-handover")?.focus();
  }, [handover]);
  const [pickupLookup,setPickupLookup]=useState<Deposit[]|null>(null);
  useEffect(() => {
    setZoneDraft(undefined); setAddingZone(false); setName(''); setPrefix('A'); setCapacity('100'); setKind('any'); setEmail(''); setRole('operator');
    setZone(""); setManualCode(''); setProfileName(''); setSetupTab('zones');
    setTask('receive');setIntakeStep(0);setClientCode('');setFlowError('');setAdvanced(false);
    setPickupLookup(null);
    setTab('operations');
    rememberInventory({});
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
  useEffect(() => {
    if (!camera) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCamera(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [camera]);
  const act = (action: Command["action"], extra: Partial<Command> = {}) =>
    d &&
    void store.command({
      action,
      depositId: d.id,
      revision: d.revision,
      ...extra,
    });
  const reserve = (code: string, additional = false) =>
    store.reserve(code, zone, items, additional, () => crypto.randomUUID());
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
    document.querySelector('[data-testid="wardrobe-page"]')?.scrollIntoView({block:"start"});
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
    setItems({ coat: studio && value === "receive" ? 1 : 0, bag: 0, backpack: 0 }); setZone(""); setMoveZone("");
    setPickupItems({ coat: 0, bag: 0, backpack: 0 }); setReason(""); setRecovery(false);
    // The settings and the desk use the same overview. Keep it mounted
    // during revalidation so Back works even on a slow connection.
    if (studio && o && (value === "setup" || (task === "setup" && value === "receive"))) {
      void store.refresh(true, { background: true, reuseCatalog: true });
    } else if (studio && (value === "stored" || value === "history" || value === "unclaimed" ||
      desktop && (value === "receive" || value === "pickup") && !state.search && !state.cursor && !state.history && !state.unclaimed) && o) store.select(undefined);
    else void store.change({ history: value === "history", unclaimed: value === "unclaimed", search: "" });
    document.querySelector('[data-testid="wardrobe-page"]')?.scrollIntoView({block:"start"});
  };
  useEffect(() => {
    if (task !== "setup" || canManage) return;
    if (studio) setDeskVisible(true);
    setTask("receive");
    setTab("operations");
  }, [task, canManage, studio]);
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
  const setupRequested = studio?.initialSetup && initialEventId === state.eventId && o?.eventId === initialEventId && o?.canManage;
  const taskGroups = wardrobeTaskGroups(entryView === "archive", canManage);
  const secondarySelected = taskGroups.secondary.includes(task);
  const receiving = task === 'receive' && !d && !intakeStep && !handover && o?.accepting;
  const runningWorkspace = entryView === "operations" || entryView === "archive";
  useEffect(() => {
    if (secondarySelected) document.getElementById("wardrobe-panel")?.focus({ preventScroll: true });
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
      if (!studio) void store.change({ unclaimed: true, history: false, search: "" });
    } else if (view === "operations" && !entryView && setupRequested) {
      setTask("setup");
      setTab("setup");
      setDeskVisible(false);
    } else {
      if (entryView === "archive") void store.change({ unclaimed:false, history:false, search:"" });
      setTask("receive");
      setTab("operations");
    }
  }, [entryView, state.eventId, state.loading, state.error, state.syncError, o, store, d, handover, busy, secondarySelected, studio, setupRequested]);
  const setupFinished = (kind: "saved" | "existing" | "incomplete") => {
    setEntry({ id: state.eventId, view: "operations" });
    setSetupNotice(t(`wardrobeSetup.${kind}`));
  };
  const enterEvent=(eventId:string)=>void store.change({eventId,history:false,unclaimed:false,search:''});
  const initialSelection = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!initialEventId || !staff || state.eventId || state.busy ||
      initialSelection.current === initialEventId || !state.events.some(event => event.id === initialEventId)) return;
    initialSelection.current = initialEventId;
    void store.change({ eventId: initialEventId, history: false, unclaimed: false, search: "" });
  }, [initialEventId, staff, state.eventId, state.busy, state.events, store]);
  const leaveEvent = () => {
    if (busy || locked) return;
    if (studio) {
      if (setupRequested && task === "setup") return router.replace(studio.back);
      if (deskVisible || entryView !== "operations") return router.push(studio.back);
      setDeskVisible(true);
      beginTask("receive");
      return;
    }
    void store.change({eventId:"",history:false,unclaimed:false,search:""});
  };
  useEffect(()=>{
    if(!staff||!user)return;
    const heading=document.getElementById(state.eventId?'wardrobe-event-heading':'wardrobe-events-heading');heading?.setAttribute('tabindex','-1');if(heading)heading.style.outline='none';heading?.focus({preventScroll:true});
  },[state.eventId,staff,user?.properties.id]);
  const cover = (row: WardrobeEvent) => row.bannerUrl
    ? <Image alt="" width={46} height={46} className={s.eventCover} src={row.bannerUrl} unoptimized />
    : <span className={s.eventIcon}><CalendarDays aria-hidden="true" size={22} /></span>;
  const eventRow=(event:WardrobeEvent)=><button type="button" key={event.id} data-testid={'wardrobe-event-'+event.id} className={s.eventRow} disabled={busy} onClick={()=>enterEvent(event.id)}>{cover(event)}<span className={s.eventRowCopy}><strong>{event.title}</strong><span>{wardrobeEventDescription(event,ro)}</span>{wardrobeEventPhase(event)!=='other'&&<span>{wardrobeEventPhaseLabel(event,ro)}</span>}</span><ChevronRight aria-hidden="true" size={19}/></button>;

  const refreshControl = (
    <button type="button" className={s.refresh} aria-label={c.refresh}
      disabled={state.loading || busy} onClick={() => void store.refresh(staff)}>
      <span className={s.refreshGlyph} aria-hidden="true"><RefreshCw size={16} /></span>
    </button>
  );
  const button = (
    label: string,
    onClick: () => void,
    secondary = false,
    disabled = false,
  ) => (
    <ActionButton
      tone={secondary?"secondary":"primary"}
      className={s.button}
      onClick={onClick}
      disabled={busy || disabled}
    >
      {label}
    </ActionButton>
  );
  const utilityBar = <div className={s.utilityBar}>
    {taskGroups.secondary.map(value => {
      const Icon = value === "unclaimed" ? PackageOpen : value === "history" ? Clock : CirclePlus;
      return <button key={value} type="button" data-testid={'wardrobe-task-'+value} aria-pressed={task===value}
        disabled={busy||locked} onClick={()=>beginTask(value)}><Icon aria-hidden="true" size={17}/>{wardrobeTabLabel(value,ro)}</button>;
    })}
  </div>;
  const date = (value: string) =>
    new Date(value).toLocaleString(ro ? "ro-RO" : "en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  if (!user)
    return (
      <main className={s.page}>
        <ActionLink href="/login" className={s.button}>
          {wardrobeText(ro).signIn}
        </ActionLink>
      </main>
    );
  if (studio && (deskVisible || list) && (!state.eventId || !o || !entryView)) {
    const unavailable = state.catalogLoaded && !state.loading && !state.events.some(row => row.id === initialEventId);
    return <main className="mx-auto max-w-lg space-y-6 p-6">
      {!desktop && <Link href={studio.back} className="inline-flex min-h-11 items-center gap-2"><ArrowLeft />{c.back}</Link>}
      {state.error || state.syncError || unavailable ?
        <RequestError message={state.error || state.syncError ? wardrobeError(state.error ?? state.syncError, ro) : unavailable ? c.noEvents : undefined} onRetry={() => {
          initialSelection.current = undefined;
          void store.refresh(true);
        }} /> : <RequestProgress />}
    </main>;
  }
  if (studio && list && o && event && !d && !handover && runningWorkspace) {
    return <StudioInventory key={event.id} mode={task} event={event} initial={o} archive={entryView === "archive"}
      request={request} owner={canManage} state={inventory} change={rememberInventory} exit={leaveEvent}
      select={item => { if (!busy && !locked) store.select(item); }}/>;
  }
  if (studio && deskVisible && entryView === "operations" && o && event) {
    return studio.render({
      overview: o, edition: event, events: state.events, switchLocked: busy || locked,
      zoneId: deskZone, chooseZone: chooseDeskZone, failed: !!state.syncError || !!state.error,
      refresh: () => void store.refresh(true),
      open: (value, item, section) => {
        if (busy || locked) return;
        if (value === "setup") setSetupTab(section ?? "zones");
        if (item) { setTask("stored"); setTab("operations"); store.select(item); }
        else beginTask(value);
        setDeskVisible(false);
      },
    });
  }
  if (studio && !deskVisible && entryView === "operations" && task === "setup" && o?.canManage && o.eventId === state.eventId) {
    return <ZoneSettings key={o.eventId} data={o} store={store} ro={ro} busy={busy || locked}
      loading={state.loading} error={state.error} syncError={state.syncError}
      fromDesk={!setupRequested} initialTeam={setupTab === "team"} onBack={leaveEvent} />;
  }
  if (studio && !deskVisible && entryView === "operations" && event && (task === "receive" || task === "pickup")) {
    return <StudioTransaction key={task} initialZone={desktop ? deskZone : ""} store={store} state={state} event={event} mode={task} back={leaveEvent}
      inventory={item => { if (item) { setTask("stored"); setTab("operations"); store.select(item); } else beginTask("stored"); }} />;
  }
  if (staff && state.eventId && entryView === "setup" && o) {
    const event = state.events.find(item => item.id === state.eventId);
    return <WardrobeSetup key={user.properties.id + state.eventId} account={user.properties.id}
      studio={studio && event ? { event, events: state.events, switchLocked: busy || locked } : undefined}
      eventId={state.eventId} title={o.title} metadata={event ? wardrobeEventDescription(event, ro) : ""}
      store={store} onExit={leaveEvent} onFinished={setupFinished} />;
  }
  return (
    <main className={`${s.page} ${s.stack}`} data-testid="wardrobe-page" data-studio-operation={state.eventId ? "active" : undefined} data-studio-busy={busy || locked || !!(d && pickupActive(d)) ? "true" : undefined}>
      {initialStaff && <h1 className={s.desktopTitle}>{c.title}</h1>}
      {!initialStaff && <div className={s.row}>
        <button
          type="button"
          aria-label={c.back}
          onClick={() =>
            window.history.length > 1 ? router.back() : router.push("/users/me")
          }
        >
          <ArrowLeft size={24} />
        </button>
        <Shirt color="#ff0044" />
        <h1>{c.title}</h1>
      </div>}
      {!staff&&<p>{c.hint}</p>}
      {!studio && !operatorOnly && (state.mine?.staffAccess || initialStaff) && (
        <div className={s.tabs}>
          {button(c.mine, () => setStaff(false), staff)}
          {button(c.staff, () => setStaff(true), !staff)}
        </div>
      )}
      {!!state.error && (
        <p role="alert" className={s.error}>
          {wardrobeError(state.error, ro)}
        </p>
      )}
      <p role="status" className={state.syncError&&!state.error?s.small:s.syncStatusEmpty}>{state.syncError&&!state.error?c.syncPaused:''}</p>
      {!staff&&<div className={s.refreshRow}>{refreshControl}</div>}
      {!staff ? (
        <>
          {state.mine?.deposits.length === 0 && (
            <div className={s.card}>
              <h2>{c.empty}</h2>
              <p>{c.emptyHint}</p>
            </div>
          )}
          {state.mine?.deposits.map((deposit) => (
            <div
              key={deposit.id}
              className={`${s.card} ${s.active}`}
              data-testid="wardrobe-deposit"
            >
              <div className={s.between}>
                <h2>{deposit.eventTitle}</h2>
                <span className={s.badge}>{c[deposit.status]}</span>
              </div>
              <strong className={s.number}>{deposit.number}</strong>
              <p>
                {deposit.zoneName} · {itemsText(deposit.remaining, ro)}
              </p>
              <p>{date(deposit.createdAt)}</p>
              {pickupActive(deposit) && (
                <div className={s.stack}>
                  <h2>{itemsText(deposit.pickupItems!, ro)}</h2>
                  <p>{deposit.pickupApproved ? c.confirmed : c.confirmHint}</p>
                  {!deposit.pickupApproved &&
                    button(c.approve, () => void store.approve(deposit, true))}
                  {button(
                    c.decline,
                    () => void store.approve(deposit, false),
                    true,
                  )}
                </div>
              )}
            </div>
          ))}
          <div className={s.card}>
            <h2>{c.code}</h2>
            <div className={s.qr}>
              <TicketQrCode
                value={`glow://friend/${user.properties.id}`}
                size={360}
                alt={c.code}
              />
            </div>
          </div>
        </>
      ) : (
        <>
          {!state.eventId?<>
            <div className={s.between}><h1 id="wardrobe-events-heading">{t("wardrobeSetup.chooseEvent")}</h1>{refreshControl}</div>
            {featured && <section className={s.featured}>
              {featured.bannerUrl && <Image src={featured.bannerUrl} alt="" fill unoptimized />}
              <div className={s.featuredMeta}><span>{desk.live}</span>{wardrobeEventDescription(featured,ro)}</div>
              <h2>{featured.title}</h2>
              {featured.occupiedCount !== undefined && featured.storedItems !== undefined && <div className={s.featuredMeta}>
                <Shirt size={18}/>{desk.items} · {featured.storedItems} &nbsp; {desk.occupied} · {featured.occupiedCount}
              </div>}
              <ActionButton size="large" data-testid={'wardrobe-event-'+featured.id} onClick={()=>enterEvent(featured.id)} disabled={busy}><Shirt size={18}/>{desk.open}</ActionButton>
            </section>}
            <div className={s.eventFilters}>
              {(["active", "past"] as const).map(view => <ActionButton key={view} tone="secondary"
                aria-pressed={eventView === view} className="aria-pressed:border-white/40" onClick={() => setEventView(view)}>
                {t(view === "active" ? "wardrobeSetup.activeEvents" : "wardrobeSetup.pastEvents")}
              </ActionButton>)}
            </div>
            <UIInput aria-label={desk.search} placeholder={desk.search}
              value={eventSearch} onChange={event => setEventSearch(event.target.value)} />
            {state.loading && !state.events.length && <p role="status">{c.loading}</p>}
            {!!otherEvents.length && <div className={s.eventList}>{otherEvents.map(eventRow)}</div>}
            {!state.loading && !state.error && !eventResults.length && <p>
              {eventSearch ? t("wardrobeSetup.noMatches") : eventView === "past" ? t("wardrobeSetup.noPastEvents")
                : state.events.length ? wardrobeText(ro).noActiveEvents : c.noEvents}
            </p>}
          </>:<>
            <button type="button" className={s.eventContext} data-testid="wardrobe-back-events"
              aria-label={t("wardrobeSetup.changeEvent")} disabled={busy || locked} onClick={leaveEvent}>
              {event && cover(event)}
              <span className={s.eventContextCopy}>
                <strong id="wardrobe-event-heading">{overview?.title || event?.title}</strong>
                {event && <span>{deskEventDate(event, ro)}</span>}
              </span>
              {event && wardrobeEventPhase(event) === "live" && <span className={s.live}>{desk.live}</span>}
              <ChevronRight size={18} />
            </button>
            {o && runningWorkspace && !handover && !pending && !secondarySelected && <>
              <WardrobeTabs id="wardrobe-operations" label={flow.operations} value={task} options={taskGroups.primary.map(value=>({value,label:wardrobeTabLabel(value,ro)}))} onChange={beginTask} disabled={busy} locked={locked} panelId="wardrobe-panel" ro={ro} segmented/>

            </>}
          </>}
          {state.eventId && !o && !state.error && <p role="status">{c.loading}</p>}
          {state.eventId && entryView === "not-ready" && <p>{t("wardrobeSetup.notReady")}</p>}
          {state.eventId && (!!state.syncError || !!state.error) && refreshControl}
          {setupNotice && <p role="status">{setupNotice}</p>}
          {secondarySelected && <div className={s.between}>
            <button type="button" className={s.backEvents} data-testid="wardrobe-back-operations" disabled={busy} onClick={studio && task === "setup" ? leaveEvent : () => beginTask(taskGroups.primary[0]!)}>
              <ArrowLeft size={18}/>{setupRequested && task === "setup" ? t("studioFlow.mOps") : flow.operations}
            </button>{refreshControl}
          </div>}
          {pending && <section data-testid="wardrobe-selected" className={s.handover}>
            <div className={s.card}>
              <strong className={pending.pickupApproved ? s.done : s.waiting}>
                {pending.pickupApproved ? <Check size={18}/> : <Clock size={18}/>}
                {pending.pickupApproved ? desk.approved : c.waiting}
              </strong>
              <div><strong className={s.number}>{pending.number}</strong><p>{pending.zoneName}</p></div>
              <div className={s.divider}/>
              <div className={s.detail}><span>{desk.client}</span><b>{pending.customerName || c.unknown}</b></div>
              <div className={s.detail}><span>{desk.items}</span><b>{itemsText(pending.pickupItems!,ro)}</b></div>
              <div className={s.detail}><span>{desk.time}</span><strong role="timer">{countdown}</strong></div>
            </div>
            <div><h2>{pending.pickupApproved ? desk.handover : desk.profileConfirm}</h2>
              <p>{pending.pickupApproved ? desk.approvedHint : desk.waitingHint}</p>
            </div>
            {!pending.pickupApproved && button(desk.verify,()=>void store.refresh(true),true,state.loading)}
            <footer className={s.bottomActions}>
              <ActionButton tone="ghost" disabled={busy} onClick={()=>act("cancel-pickup",{pickupId:pending.pickupId!})}>{desk.cancelPickup}</ActionButton>
              {pending.pickupApproved && button(c.handover,()=>act("return",{pickupId:pending.pickupId!}))}
            </footer>
          </section>}
          {handover && <section id="wardrobe-handover" className={s.handover} tabIndex={-1} data-testid="wardrobe-handover">
            <div className={s.card}>
              <strong className={s.done}><Check size={18}/>{desk.received}</strong>
              <div><strong className={s.number}>{handover.deposit.number}</strong>
                <p>{handover.deposit.zoneName} · {handover.deposit.status === "returned" ? desk.free : desk.partial}</p>
              </div>
              <div className={s.divider}/>
              <div className={s.detail}><span>{desk.client}</span><b>{handover.deposit.customerName || c.unknown}</b></div>
              <div className={s.detail}><span>{desk.items}</span><b>{itemsText(handover.items, ro)}</b></div>
              {handover.deposit.status === "stored" && <div className={s.detail}><span>{desk.remaining}</span><b>{itemsText(handover.deposit.remaining, ro)}</b></div>}
            </div>
            <div><h2>{desk.complete}</h2><p>{handover.deposit.status === "returned" ? desk.available : desk.occupiedStill}</p></div>
            <footer>{button(desk.next, () => beginTask("pickup"))}</footer>
          </section>}
          {state.eventId && runningWorkspace && !handover && !pending && (
            <section role={secondarySelected ? "region" : "tabpanel"} id="wardrobe-panel" tabIndex={secondarySelected ? -1 : undefined}
              aria-labelledby={secondarySelected ? undefined : 'wardrobe-operations-'+task}
              aria-label={secondarySelected ? wardrobeTabLabel(task,ro) : undefined} className={s.panel}>

              {o&&<>

              {task==='setup'&&<WardrobeTabs id="wardrobe-settings" label={flow.settings} value={setupTab} options={[{value:'zones',label:wardrobeText(ro).zonesAndItems},{value:'team',label:flow.team}]} onChange={setSetupTab} disabled={busy} panelId="wardrobe-settings-panel" ro={ro} segmented/>}
              {task==='pickup'&&!d&&<div className={`${s.card} ${s.operationCard}`}>
                <h2>{t("wardrobeSetup.depositLookup")}</h2><p>{t("wardrobeSetup.returnHelp")}</p>{button(desk.scan,()=>{cameraGate.current=false;setCamera(true);})}
                {pickupLookup!==null&&button(wardrobeText(ro).anotherCustomer,()=>{setPickupLookup(null);store.select();},true)}</div>}
              {!!flowError&&<p role="alert" className={s.error}>{flowError}</p>}

              {task === "stored" && !d && <div className={s.card}>
                {o.storedItems !== undefined && <div className={s.detail}><span>{desk.items}</span><b>{o.storedItems}</b></div>}
                <div className={s.detail}><span>{desk.occupied}</span><b>{totals.occupied}</b></div>
              </div>}

              {tab === "unclaimed" && (
                <div
                  className={`${s.card} ${s.active}`}
                  data-testid="wardrobe-unclaimed-summary"
                >
                  <h2>
                    {c.unclaimedSummary(o.unclaimedCount, o.unclaimedItems)}
                  </h2>
                  <p>{o.eventEnded ? c.unclaimedHint : c.unclaimedPending}</p>
                </div>
              )}
              {tab === "setup" && o.canManage ? (
                <section id="wardrobe-settings-panel" role="tabpanel" aria-labelledby={'wardrobe-settings-'+setupTab} className={s.stack}>
                  <div className={s.card} style={setupTab!=='zones'?{display:'none'}:undefined}>
                    <h2>{c.zone}</h2>
                    <p>{c.zonesHint}</p>
                    {o.zones.map((z) => (
                      <div className={s.stack} key={z.id}>
                        <div className={s.between}>
                          <b>
                            {z.name} · {z.prefix}001–{z.prefix}
                            {String(z.capacity).padStart(3, "0")}
                          </b>
                          <span>
                            {zoneAvailability(z, ro).label}
                          </span>
                        </div>
                        <p>{c.capacity} · {z.capacity} · {c[z.kind]}</p>
                        {zoneDraft?.id === z.id ? <>
                          <label className={s.field}>{c.zoneName}
                            <UIInput value={zoneDraft.name} maxLength={60} onChange={e=>setZoneDraft({...zoneDraft,name:e.target.value})}/>
                          </label>
                          {zoneDraft.revision !== z.revision && <p role="alert">{c.changed}</p>}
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
                      </div>
                    ))}
                    {!zoneDraft && !addingZone && button(desk.addZone, () => {
                        const firstFree = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ").find(value => !o.zones.some(z => z.prefix === value));
                        setPrefix(firstFree ?? "");
                        setAddingZone(true);
                      }, true, o.zones.length >= 20)}
                      {addingZone && <>
                    <h2 className={s.divider}>{desk.addZone}</h2>
                    <label className={s.field}>
                      {c.zoneName}
                      <UIInput
                        value={name}
                        maxLength={60}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                    <div className={s.row}>
                      <label className={s.field}>
                        {c.prefix}
                        <UIInput
                          value={prefix}
                          maxLength={8}
                          onChange={(e) =>
                            setPrefix(e.target.value.toUpperCase())
                          }
                        />
                      </label>
                      <label className={s.field}>
                        {c.capacity}
                        <UIInput
                          type="number"
                          min={1}
                          max={2000}
                          value={capacity}
                          onChange={(e) => setCapacity(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className={s.field}>
                      <span>{c.kind}</span>
                      <Select label={c.kind} testId="wardrobe-kind" name="wardrobe-kind" value={kind} onChange={setKind} placeholder={c.select} disabled={busy} options={(['any','coat','bag'] as const).map(value=>({value,label:c[value]}))}/>
                    </div>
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
                  </div>
                  <div className={s.card} style={setupTab!=='team'?{display:'none'}:undefined}>
                    <h2>{c.team}</h2><p>{desk.operator} {desk.supervisor}</p>
                    {o.staff.map((member) => (
                      <div className={s.between} key={member.id}>
                        <div>
                          <b>{member.name}</b>
                          <p>{c[member.role]}</p>
                        </div>
                        {button(
                          c.remove,
                          () =>
                            void store.command({
                              action: "remove-staff",
                              userId: member.id,
                            }),
                          true,
                        )}
                      </div>
                    ))}
                    <label className={s.field}>
                      {c.email}
                      <UIInput
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </label>
                    <div className={s.field}>
                      <span>{c.team}</span>
                      <Select label={c.team} name="wardrobe-role" value={role} onChange={setRole} placeholder={c.select} disabled={busy} options={[{value:'operator',label:c.operator},{value:'supervisor',label:c.supervisor}]}/>
                    </div>
                    {button(
                      c.addStaff,
                      () =>
                        void store.command({ action: "staff", email, role }),
                      false,
                      !email.includes("@"),
                    )}
                  </div>
                </section>
              ) : (
                <>
                  {task === 'receive' && !d && (receiving ? (
                    <div className={s.desk}>
                      <section className={s.card} data-testid="wardrobe-intake">
                        <div className={s.between}><h2>{desk.profile}</h2><UserRound size={20} color="var(--ui-muted)"/></div>
                        <div className={s.prompt}>
                          <span><ScanBarcode strokeWidth={2.25} size={62}/></span>
                          <b>{desk.ask}</b>
                        </div>
                        <ActionButton size="large" disabled={busy} onClick={()=>{cameraGate.current=false;setCamera(true);}}>
                          <QrCode size={18} /> {desk.scan}
                        </ActionButton>
                        <label htmlFor="wardrobe-code">{desk.profileCode}</label>
                        <form className={s.manual} onSubmit={e=>{ e.preventDefault(); submitProfile(); }}>
                          <UIInput id="wardrobe-code" aria-label={desk.profileCode} maxLength={100} value={manualCode}
                            placeholder={desk.codePlaceholder} autoComplete="off" autoCapitalize="none" spellCheck={false}
                            onChange={e=>setManualCode(e.target.value)}/>
                          <ActionButton type="submit" tone="secondary" disabled={busy}>{desk.lookup}</ActionButton>
                        </form>
                      </section>
                      <aside className={s.side}>
                        <div className={s.card}>
                          <div className={s.detail}><span>{desk.occupied}</span><b className={s.capacity}>{totals.occupied} / {totals.capacity}</b></div>
                          <div className={s.progress}><span style={{width: totals.fraction*100+'%'}}/></div>
                          {o.storedItems !== undefined && <div className={s.detail}><span>{desk.storedItems}</span><b>{o.storedItems}</b></div>}
                        </div>
                        {utilityBar}
                        {o.deposits[0]?.status === "stored" && <div className={s.card}>
                          <h2>{ro ? "Ultima depunere" : "Latest check-in"}</h2>
                          <div className={s.detail}><span>{o.deposits[0].customerName} · {itemsText(o.deposits[0].remaining, ro)}</span><b>{o.deposits[0].number}</b></div>
                          {button(ro ? "Vezi obiectele" : "View items", () => beginTask("stored"), true)}
                        </div>}
                      </aside>
                    </div>
                  ) : !o.accepting ? (
                    <section className={s.card}>
                      <h2>{t("wardrobeSetup.receivingClosed")}</h2><p>{t("wardrobeSetup.receivingClosedHelp")}</p>
                      {button(t("wardrobeSetup.depositLookup"),()=>beginTask('pickup'),true)}
                    </section>
                  ) : (
                    <section className={s.stack} data-testid="wardrobe-intake">
                      <div className={s.card}>
                        <div className={s.between}><h2>{profileName || desk.identified}</h2><button className={s.change} disabled={busy} onClick={nextClient}>{desk.change}</button></div>
                        <strong className={s.divider}>{desk.intake}</strong>
                        <Counters value={items} onChange={setItems} disabled={busy} ro={ro}/>
                      </div>
                      <h2>{desk.chooseZone}</h2>
                      <div className={s.zoneGrid}>
                        {availableZones(items, o.zones).map(z => <button key={z.id} disabled={busy} type="button"
                          className={s.card} aria-pressed={zone === z.id} data-testid={"wardrobe-zone-"+z.id} onClick={()=>setZone(z.id)}>
                          <b className={s.between}>{z.name}{zone === z.id && <Check size={17} />}</b>
                          <span>{zoneAvailability(z, ro).label}</span>
                          <span>{c[z.kind]}</span>
                        </button>)}
                      </div>
                      <p>{availableZones(items,o.zones).length ? desk.assigned : flow.noZones}</p>
                      {button(desk.reserve,()=>void reserve(clientCode),false,!clientCode || !canReserveBelongings(items,zone,o.zones,o.accepting))}
                    </section>
                  ))}
                  {d && (
                    <div
                      className={`${s.card} ${s.active}`}
                      data-testid="wardrobe-selected"
                    >
                      <div className={s.between}>
                        <h2>{d.customerName || c.unknown}</h2>
{button(c.close, () => task === 'receive' ? nextClient() : beginTask(task), true, locked)}
                      </div>
                      <strong className={s.number}>{d.number}</strong>
                      <span>
                        {d.zoneName} · {c[d.status]}
                      </span>
                      <p>{itemsText(d.remaining, ro)}</p>
                      {countdown && !expired && <div className={s.detail}><span>{desk.time}</span><strong role="timer">{countdown}</strong></div>}
                      {expired && <p role="status">{d.status === "reserved" ? desk.expired : desk.requestExpired}</p>}
                      {declined && <p role="status">{desk.declined}</p>}
                      {d.status === "reserved" && locked && (
                        <>
                          <p>{c.storeHint}</p>
                          {button(c.store, () => act("store"))}
                          {button(c.cancel, () => act("cancel"), true)}
                        </>
                      )}
                      {d.status === "stored" && (task === "pickup" || task === "stored" || task === "unclaimed") && (
                        <>
                          {!recovery && <p>{c.pickupHint}</p>}
                          <Counters
                            value={pickupItems}
                            onChange={setPickupItems}
                            max={d.remaining}
                            disabled={busy}
                            ro={ro}
                          />
                          {!recovery && button(c.pickup, () => act("request-pickup", { items: pickupItems }), false, !totalItems(pickupItems))}
                          {!o.canRecover && <>
                            {button(desk.askSupervisor, () => void askSupervisor(desk.requestHelp(o.title, d.zoneName)), true)}
                            {manualRequest === desk.requestHelp(o.title, d.zoneName) && <>
                              <p>{desk.copyRequest}</p>
                              <p className="select-text">{manualRequest}</p>
                            </>}
                          </>}
                          {o.canRecover &&
                            button(
                              c.recover,
                              () => setRecovery(!recovery),
                              true,
                            )}
                          {recovery && o.canRecover && (
                            <div className={s.stack}>
                              <p>{desk.recoverHelp}</p>
                              <label className={s.field}>
                                {c.reason}
                                <UITextArea
                                  value={reason}
                                  maxLength={300}
                                  onChange={(e) => setReason(e.target.value)}
                                />
                              </label>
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
                            </div>
                          )}
                        </>
                      )}
                      {!locked && task === 'receive' && button(flow.nextClient,nextClient)}
                      {['reserved','stored'].includes(d.status) && !expired && (task==='receive'||task==='pickup'||task==='unclaimed'||task==='stored') && button(flow.advanced,()=>setAdvanced(!advanced),true)}
                      {advanced && (d.status === "reserved" || d.status === "stored") && (
                        <>
                          <p>{c.moveHint}</p>
                          <div className={s.field}>
                            <span>{c.zone}</span>
                            <Select label={c.zone} name="wardrobe-move-zone" value={moveZone} disabled={busy} onChange={setMoveZone} placeholder={c.select} options={availableZones(d.remaining,o.zones).filter(z=>z.id!==d.zoneId).map(z=>({value:z.id,label:`${z.name} · ${zoneAvailability(z, ro).label}`}))}/>
                          </div>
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
                            <div className={s.stack}>
                              <p>{c.addHint}</p>
                              <div className={s.field}>
                                <span>{c.zone}</span>
                                <Select label={c.zone} name="wardrobe-add-zone" value={zone} disabled={busy} onChange={setZone} placeholder={c.select} options={availableZones(items,o.zones).map(z=>({value:z.id,label:`${z.name} · ${zoneAvailability(z, ro).label}`}))}/>
                              </div>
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
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                  {!d && task !== 'receive' && <form className={s.depositSearch} onSubmit={event => {
                    event.preventDefault();
                    if (!busy) searchDeposits();
                  }}>
                    <UIInput value={search} maxLength={100} aria-label={c.search} placeholder={c.search}
                      onChange={event => setSearch(event.target.value)}
                      onKeyDown={event => {
                        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                        event.preventDefault();
                        if (!busy) searchDeposits();
                      }} />
                    <button type="submit" aria-label={c.search} disabled={busy}><Search aria-hidden="true" size={18}/></button>
                  </form>}
                  {!d && (task === 'pickup' || task === 'stored') && !taskDeposits(task,pickupLookup ?? o.deposits).length && (
                    <p>
                      {c.noDeposits}
                    </p>
                  )}
                  {!d && taskDeposits(task,pickupLookup ?? o.deposits).map((deposit) => (
                    <button
                      type="button"
                      className={s.entry}
                      key={deposit.id}
                      data-testid="wardrobe-record"
                      onClick={() => {
                        store.select(deposit);
                        requestAnimationFrame(() => document.querySelector('[data-testid="wardrobe-selected"]')?.scrollIntoView({block:"start"}));
                      }}
                      disabled={busy}
                    >
                      <strong>{deposit.number}</strong>
                      <div>
                        <b>{deposit.customerName || c.unknown}</b>
                        <p>
                          {itemsText(
                            deposit.status === "returned"
                              ? deposit.items
                              : deposit.remaining,
                            ro,
                          )}
                        </p>
                        {tab === "unclaimed" ? (
                          <>
                            <p>{deposit.zoneName}</p>
                            <small>
                              {date(deposit.storedAt ?? deposit.createdAt)} ·{" "}
                              {depositedSince(deposit, ro)}
                            </small>
                          </>
                        ) : (
                          <small>{date(deposit.createdAt)}</small>
                        )}
                      </div>
                      {tab === "unclaimed" ? (
                        <ChevronRight
                          size={16}
                          className={s.small}
                          style={{ flexShrink: 0 }}
                        />
                      ) : (
                        <span className={s.badge}>{c[deposit.status]}</span>
                      )}
                    </button>
                  ))}
                  {!d && task === 'unclaimed' && !taskDeposits(task,o.deposits).length && <p>{o.eventEnded && !state.search ? c.unclaimedEmpty : c.noDeposits}</p>}
                  {!d && task !== 'receive' && pickupLookup === null && o.nextCursor &&
                    button(
                      c.next,
                      () => void store.change({ cursor: o.nextCursor }),
                      true,
                    )}
                  {tab === "history" && (
                    <div className={s.card}>
                      <h2>{c.audit}</h2>
                      <p className={s.small}>{c.retentionHint}</p>
                      {!o.audit.length && <p>{t("wardrobeSetup.auditEmpty")}</p>}
                      {o.audit.map((entry) => (
                        <div key={entry.id} className={s.divider}>
                          <b>
                            {actionLabel(entry.action, ro, entry.details.approved)} ·{" "}
                            {entry.actor || c.unknown}
                          </b>
                          <p>
                            {date(entry.at)}
                            {entry.details.items
                              ? ` · ${itemsText(entry.details.items, ro)}`
                              : ""}
                          </p>
                          {entry.details.reason && (
                            <p>{entry.details.reason}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
              {state.syncError&&(task==='receive'||task==='pickup'||task==='unclaimed'||task==='stored')&&<p className={s.small}>{c.online}</p>}
              </>}
            </section>
          )}
          {o && runningWorkspace && !handover && !pending && !receiving && !d && !intakeStep && !secondarySelected && <div className={s.workspaceFooter}>
            {utilityBar}
            {refreshControl}
          </div>}
        </>
      )}
      {camera && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={c.scan}
          className={s.camera}
        >
          <div className={s.stack}>
            {button(c.close, () => setCamera(false), true)}
            <QrCameraScanner embedded enabled onScan={scan} hint={task==='pickup'?flow.pickupHint:flow.scanHint} />
          </div>
        </div>
      )}
    </main>
  );
}

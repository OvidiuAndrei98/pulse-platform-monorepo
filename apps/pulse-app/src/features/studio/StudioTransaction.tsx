"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BadgeCheck, Check, CheckCheck, ChevronLeft, ChevronRight, Clock3, Keyboard, Minus, Plus, ScanLine, Search, Shirt } from "lucide-react";
import {
  emptyItems, itemKeys, itemsText, pickupActive, readProfileQR, totalItems, wardrobeError, wardrobeText,
  type Deposit, type Items, type WardrobeEvent, type WardrobeStore,
} from "@packages/app-core/wardrobe/model";
import { availableZones, changeItemCount, deskStatus } from "@packages/app-core/wardrobe/flow";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { formatEventTime } from "@/features/events/dateFormat";
import { EntryCamera } from "./EntryCamera";
import { StudioChoice } from "./StudioChoice";
import { DeskInventory } from "./StudioDesk";
import { DesktopRack } from "./DesktopCloakroom";
import { useStudioDesktop } from "./useStudioDesktop";
import desk from "./desk.module.css";
import s from "./transaction.module.css";

type Props = {
  store: WardrobeStore;
  initialZone?: string;
  state: ReturnType<WardrobeStore["snapshot"]>;
  event: WardrobeEvent;
  mode: "receive" | "pickup";
  inventory(item?: Deposit): void;
  back(): void;
};
const coat = () => ({ ...emptyItems(), coat: 1 });

function Quantities({ value, change, limit }: { value: Items; change(items: Items): void; limit?: Items }) {
  const { i18n } = useTranslation();
  const labels = wardrobeText(i18n.language.startsWith("ro"));
  return <div>{itemKeys.filter(key => !limit || limit[key]).map(key =>
    <div key={key} className={s.counter}>{labels[key]}
      <button type="button" aria-label={"− " + labels[key]} disabled={!value[key]} data-testid={"studio-" + key + "-minus"}
        onClick={() => change(changeItemCount(value, key, -1, limit))}><Minus size={18}/></button>
      {value[key]}
      <button type="button" aria-label={"+ " + labels[key]} disabled={totalItems(value) >= 20 || value[key] >= (limit?.[key] ?? 20)}
        data-testid={"studio-" + key + "-plus"} onClick={() => change(changeItemCount(value, key, 1, limit))}><Plus size={18}/></button>
    </div>)}</div>;
}

export function StudioTransaction({ store, state, event, mode, inventory, back, initialZone }: Props) {
  const { t, i18n } = useTranslation(undefined, {keyPrefix: "studioFlow"});
  const { t: local } = useTranslation("studio");
  const { t: labels } = useTranslation();
  const ro = i18n.language.startsWith("ro");
  const { selected: row, overview, handover, busy, loading, syncError } = state;
  const [profile, showProfile] = useState(mode === "receive");
  const [manual, showManual] = useState(false);
  const [editing, edit] = useState(false);
  const [code, setCode] = useState("");
  const desktop = useStudioDesktop();
  const [identified, identifyProfile] = useState(false);
  const [zoneId, setZone] = useState(initialZone || "");
  const [items, setItems] = useState(coat);
  const [retrieving, setRetrieving] = useState<Items>();
  const [error, fail] = useState("");
  const [saved, stored] = useState(false);
  const [requested, request] = useState<string>();
  const [query, search] = useState("");
  const [matches, found] = useState<Deposit[]>();
  const [expanded, expand] = useState(false);
  const [active, setActive] = useState(true);
  const last = useRef("");
  const latch = useRef(false);
  const drop = mode === "receive";
  const { countdown, locked, expired } = deskStatus(row, overview);
  const waiting = !!row && pickupActive(row);
  const pickup = waiting && row.pickupItems && totalItems(row.pickupItems) > 0 ? row.pickupItems : undefined;
  const blocked = busy || !!syncError || !active || !overview || overview.eventId !== event.id;
  const critical = locked || waiting || busy;
  const zones = availableZones(items, overview?.zones ?? []);
  const selected = zones.find(zone => zone.id === zoneId) ?? (zones.length === 1 ? zones[0] : undefined);
  const locating = desktop && drop && !identified;
  const scanAllowed = !blocked && (!drop || !!overview?.accepting && (locating || !!selected && totalItems(items)>0));
  const rack = overview?.zones.find(zone=>zone.id===(row?.zoneId ?? selected?.id ?? zoneId)) ?? overview?.zones[0];
  const listing = !profile && !row && !handover;
  const deposits = matches ?? overview?.deposits.filter(item => item.status === "stored") ?? [];
  const recent = !state.search && !state.cursor && !matches && !expanded;
  const showing = recent ? deposits.slice(0, 3) : deposits;
  const chosen = retrieving ?? row?.remaining ?? emptyItems();
  const pendingSearch = query.trim() !== state.search && !matches;

  useEffect(() => {
    const resume = () => {
      setActive(!document.hidden && navigator.onLine);
      if (document.hidden) { last.current = ""; setCode(""); identifyProfile(false); }
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("offline", resume);
    window.addEventListener("online", resume);
    resume();
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("offline", resume);
      window.removeEventListener("online", resume);
    };
  }, []);
  useEffect(() => {
    if (!listing || !pendingSearch || busy || !active) return;
    const timer = setTimeout(() => void store.change({ search: query.trim() }), 280);
    return () => clearTimeout(timer);
  }, [store, query, pendingSearch, listing, busy, active]);
  useEffect(() => {
    if (waiting && row?.pickupId) request(row.pickupId);
  }, [waiting, row?.pickupId]);
  useEffect(() => { setRetrieving(undefined); }, [row?.id, row?.remaining.coat, row?.remaining.bag, row?.remaining.backpack]);

  function reset() {
    if (critical || latch.current) return;
    store.select(undefined);
    last.current = "";
    setItems(coat());
    setZone(initialZone || "");
    identifyProfile(false);
    setCode("");
    showManual(false);
    edit(false);
    found(undefined);
    search("");
    expand(false);
    setRetrieving(undefined);
    request(undefined);
    stored(false);
    showProfile(drop);
    fail("");
    if (state.search || state.cursor) void store.change({search: ""});
  }
  function leave() {
    if (critical || latch.current) return;
    if (manual) { showManual(false); setCode(""); fail(""); return; }
    if (desktop && identified && !row) { reset(); return; }
    if (editing) { edit(false); return; }
    if (!drop && (profile || row)) { reset(); return; }
    last.current = "";
    back();
  }
  async function identify(value: string, additional = false) {
    if (latch.current || !scanAllowed || row && !additional) return;
    const id = readProfileQR(value.trim());
    if (!id) { fail(t("invalidProfile")); return; }
    latch.current = true;
    const credential = "glow://friend/" + id;
    fail("");
    setCode("");
    try {
      if (locating && !additional) {
        const response = await store.command({action:"lookup",code:credential});
        if (!response || document.hidden) return;
        last.current = credential;
        identifyProfile(true);
      } else if (drop && selected) {
        last.current = credential;
        await store.reserve(credential, selected.id, items, additional, () => crypto.randomUUID());
      } else {
        const response = await store.command({ action: "lookup", code: credential });
        if (!response) return;
        const rows = response.deposits?.filter(item => item.status === "stored" && item.eventId === event.id) ?? [];
        found(rows);
        showProfile(false);
        if (rows.length === 1) store.select(rows[0]);
      }
      showManual(false);
    } finally { latch.current = false; }
  }
  async function commit(action: "store" | "cancel" | "request-pickup" | "cancel-pickup" | "return") {
    if (!row || row.eventId !== event.id || blocked || latch.current) return;
    if (action === "return" && (!pickup || !row.pickupApproved || !row.pickupId || !pickupActive(row))) return;
    latch.current = true;
    try {
      const result = await store.command({action, depositId: row.id, revision: row.revision,
        ...(action === "request-pickup" ? { items: chosen } : {}),
        ...(action === "cancel-pickup" || action === "return" ? { pickupId: row.pickupId ?? undefined } : {})});
      if (!result) return;
      if (action === "store" && result.deposit?.status === "stored") stored(true);
      if (action === "cancel") { last.current = ""; identifyProfile(false); store.select(undefined); }
      if (action === "cancel-pickup") request(undefined);
    } finally { latch.current = false; }
  }
  const action = (label: string, callback: () => void, secondary = false, disabled = false) =>
    <button className={s.action} type="button" data-testid={"studio-" + label} data-secondary={secondary}
      disabled={blocked || disabled} onClick={callback}>
      {label === "storeConfirm" && <Check size={19}/>}
      {label === "manualProfile" && <Keyboard size={20}/>}
      {(label === "nextCustomer" || label === "scanGuest") && <ScanLine size={19}/>}
      {label === "nextPickup" && <Search size={18}/>}
      {t(label)}
    </button>;
  const title = t(drop ? "drop" : "pickup");
  const badge = (text: string, wait = false) => <div className={s.success} data-wait={wait}>
    <span>{wait ? <Clock3 /> : drop ? <Check /> : <CheckCheck />}</span>
    <h2>{text}</h2>
  </div>;
  const heading = <header className={s.header}>
    {!locked && !waiting && <button type="button" aria-label={local("back")} data-testid="studio-op-back" onClick={leave} disabled={busy}><ChevronLeft /></button>}
    <div><h1>{title}</h1><p>{event.title}</p></div>
    <span><img src="/spottr-logo.svg" alt="" width={20} height={20} />{event.title}</span>
    <small data-online={active && !syncError}>{labels(active && !syncError ? "validation.online" : "validation.offline")}</small>
  </header>;
  const label = row && <section className={s.tag} data-reserved={locked}>
    <span>{waiting && row.pickupApproved ? local("handoverItems") : t(locked ? "reservedLabel" : waiting ? "pickupPending" : "confirmedLabel")}</span>
    <strong data-testid="studio-slot" style={{ "--label-length": row.number.length } as React.CSSProperties}>{row.number}</strong>
    <div />
    {row.zoneName}　·　{waiting && !pickup ? local("unavailable") : itemsText(pickup ?? row.remaining, ro)}
  </section>;
  const time = countdown && !expired && <p className={s.timer}><Clock3 size={16} />{t(drop ? "reservedTime" : "expires", { time: countdown })}</p>;
  const failure = error || (state.error || syncError ? wardrobeError(state.error ?? syncError, ro) : "");
  return <main className={desk.owner + " " + s.page} data-testid={"studio-transaction-" + mode}
    data-desktop={desktop || undefined} data-studio-busy={critical} data-profile={profile && !row && !handover} data-pickup={!drop}>
    {heading}
    <section className={s.work}>
      {failure && <RequestError message={failure} onRetry={() => { fail(""); void store.refresh(true); }} />}
      {handover ? <>
        {badge(t("returnedOK"))}
        <p>{handover.deposit.customerName}　·　{itemsText(handover.items, ro)}</p>
        <div className={s.freed}><strong data-long={handover.deposit.number.length > 6}>{handover.deposit.number}</strong>
          {totalItems(handover.deposit.remaining) ? <div>{t("partial")}<p>{itemsText(handover.deposit.remaining, ro)}</p></div> : t("placeFreed")}</div>
        {action("nextPickup", reset)}
      </> : row ? <>
        {drop ? <>
          {saved && badge(t("storedOK"))}
          <div className={s.customer}>{row.customerName}<BadgeCheck size={22} />{time}</div>
          {row.status === "stored" || locked ? label : null}
          {locked ? <>
            <div className={s.clock}>{time}</div>
            <h3>{t("storeHint", {code: row.number})}</h3>
            <footer>{action("storeConfirm", () => void commit("store"))}{action("storeCancel", () => void commit("cancel"), true)}</footer>
          </> : <>
            <h3>{t(saved ? "storedOK" : row.status === "stored" ? "alreadyStored" : "expiredReservation")}</h3>
            <footer>{action("nextCustomer", reset)}
              {!saved && row.status === "stored" && last.current && action("additional", () => void identify(last.current, true), true, !scanAllowed)}
            </footer>
          </>}
        </> : waiting ? <>
          {badge(t(row.pickupApproved ? "approved" : "awaitPickup"), !row.pickupApproved)}
          <p>{row.customerName}{!row.pickupApproved && "　·　" + t("approveHint")}</p>
          {label}{time}
          <footer>{row.pickupApproved && action("handOver", () => void commit("return"), false, !pickup)}
            {action("stopPickup", () => void commit("cancel-pickup"), true)}</footer>
        </> : row.status !== "stored" ? <>
          <p role="alert">{t("closedPickup")}</p>{action("nextPickup", reset)}
        </> : <>
          <h2>{row.customerName}</h2>{label}
          {requested && <p role="alert">{t("closedPickup")}</p>}
          <h3>{t("readyPickup")}</h3><Quantities value={chosen} limit={row.remaining} change={setRetrieving} />
          <footer>{action("requestPickup", () => void commit("request-pickup"), false, !totalItems(chosen))}
            {action("inventoryAccess", () => inventory(row), true)}</footer>
        </>}
      </> : desktop && drop && identified ? <>
        <h2>{ro?"Profil verificat":"Profile verified"}</h2>
        <p>{ro?"Alege obiectele și zona pentru rezervare.":"Choose the items and zone to reserve a place."}</p>
        <Quantities value={items} change={setItems}/>
        {!zones.length ? <p>{t("fullZone")}</p> : zones.length === 1 && selected ?
          <p>{selected.name} · {local("free",{count:selected.capacity-selected.occupied})}</p> :
          <StudioChoice value={selected?.id ?? ""} label={ro?"Zonă":"Zone"} placeholder={t("pickZone")}
            options={zones.map(zone=>({value:zone.id,label:zone.name+" · "+local("free",{count:zone.capacity-zone.occupied})}))}
            onChange={setZone}/>}

        <button type="button" className={s.action} data-testid="studio-reserve" disabled={!scanAllowed}
          onClick={()=>void identify(last.current)}>{ro?"Rezervă locul":"Reserve place"}</button>
      </> : listing ? <>
        <label className={s.search}><Search size={19} /><input type="search" value={query} placeholder={t("customerQuery")}
          enterKeyHint="done" onKeyDown={e => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
          onChange={e => { found(undefined); search(e.target.value); }} /></label>
        {action("scanGuest", () => showProfile(true), true)}
        <h3>{t(recent ? "recentStorage" : "inventory")}{showing.length < deposits.length &&
          <button type="button" onClick={() => expand(true)}>{local("viewAll")}</button>}</h3>
        <div>
          {loading || pendingSearch ? <RequestProgress /> : !showing.length ? <p>{t("matchNone")}</p> :
            showing.map(item => <button disabled={blocked} type="button" className={desk.row} key={item.id}
              data-testid="studio-deposit" onClick={() => store.select(item)}>
              <span>{item.number}</span><div>{item.customerName}<small>{itemsText(item.remaining, ro)}</small></div>
              <time>{formatEventTime(item.storedAt ?? item.createdAt)}</time><ChevronRight size={16} />
            </button>)}
        </div>
        {!matches && showing.length === deposits.length && overview?.nextCursor && action("moreItems", () => void store.change({ cursor: overview.nextCursor }), true)}
        <p>{t("findPickup")}</p>
      </> : <>
        {!manual && !editing && <div className={s.focus}>
          <div><h2>{title}</h2><h3>{t("guestQR")}</h3></div>
          {!failure && scanAllowed && <EntryCamera onRead={value => void identify(value)} />}
          {loading && <RequestProgress />}
          {!desktop && <p>{drop && t("autoReserve")}</p>}
        </div>}
        {drop && !desktop && <>
          <button type="button" disabled={busy} className={s.change} data-testid="studio-change-items"
            onClick={() => { showManual(false); edit(!editing); }} aria-expanded={editing}>
            <Shirt /><div>{itemsText(items, ro)}<p>{selected && selected.name + " · " + local("free", { count: selected.capacity - selected.occupied })}</p></div>
            <span>{t(editing ? "goBack" : "changeItems")}</span>
          </button>
          {editing && <Quantities value={items} change={setItems} />}
          {!loading && !selected && <p>{t(zones.length ? "pickZone" : "fullZone")}</p>}
          {zones.length > 1 && <div className={s.zones}>{zones.map(zone =>
            <button type="button" key={zone.id} aria-pressed={zone.id === zoneId} onClick={() => setZone(zone.id)}>{zone.name}</button>)}</div>}
          {!editing && <p className={s.phone}>{t("autoReserve")}</p>}
        </>}
        {manual ? <>
          <input type="text" data-testid="studio-profile-code" className={s.input} value={code}
            autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="done" maxLength={256}
            onChange={e => { setCode(e.target.value); fail(""); }} placeholder={t("manualProfile")} aria-label={t("manualProfile")}
            onKeyDown={e => { if (e.key === "Escape" || e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />
          {action("verify", () => void identify(code), false, !code.trim() || !scanAllowed)}
        </> : action("manualProfile", () => { showManual(true); edit(false); }, true)}
      </>}
    </section>
    {desktop && overview && rack && <DesktopRack overview={overview} zone={rack} current={row?.number}/>}
    {!desktop && overview && <DeskInventory compact overview={overview} failed={false} refresh={() => void store.refresh(true)}
      blocked={blocked || critical} open={(_, item) => inventory(item)} current={row?.number} />}
  </main>;
}

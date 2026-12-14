"use client";

import { useEffect, useRef, useState } from "react";
import { BadgePercent, CalendarDays, ChevronRight, Minus, Plus, Search, SlidersHorizontal, Ticket, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { normalizeStudioSearch, type StudioFilterValues } from "@packages/app-core/studio/filters";
import { studioDateParts } from "@packages/app-core/studio/flow";
import { promoIssues, stepInvitationCount, validInvitationCount } from "@packages/app-core/studio/guestForms";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { StudioChoice } from "./StudioChoice";
import { StudioWhen } from "./StudioWhen";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { TicketQrCode } from "@/components/tickets/TicketQrCode";
import { createInvitationBatchPdf, downloadPdfBlob } from "@/components/tickets/invitationBatchPdf";
import type { InvitationTicket, PromoCode } from "@/core/DataProvider";
import type { ManagementPart } from "./StudioManage";
import { useStudio } from "./StudioWorkspace";
import { EventTool } from "./EventTool";
import s from "./tool.module.css";
import f from "./events.module.css";
import g from "./guestForm.module.css";

type Confirmation = {title: string; promo?: PromoCode; rows?: InvitationTicket[]; permanent?: boolean};
function phase(row: PromoCode) {
  if (!row.active || row.endsAt && Date.parse(row.endsAt) <= Date.now() ||
    row.maxRedemptions != null && row.redemptionsCount >= row.maxRedemptions) return "mClosed";
  return row.startsAt && Date.parse(row.startsAt) > Date.now() ? "mPending" : "mActive";
}

export function StudioGuests({ invitations, event, readOnly, busy, setBusy, extra, exit, embedded }: ManagementPart & {invitations: boolean}) {
  const { t, i18n } = useTranslation(undefined, {keyPrefix:"studioFlow"});
  const { t: local } = useTranslation("studio");
  const { t: copy } = useTranslation();
  const { user } = useStudio();
  const [tickets, setTickets] = useState<InvitationTicket[]>([]);
  const [codes, setCodes] = useState<PromoCode[]>([]);
  const [retry, refresh] = useState(0);
  const [loading, load] = useState(true);
  const [failed, setFailed] = useState(false);
  const [error, fail] = useState("");
  const [creating, create] = useState(false);
  const [query, search] = useState("");
  const [filters, apply] = useState<StudioFilterValues>({});
  const [draft, choose] = useState<StudioFilterValues>();
  const [preview, show] = useState<InvitationTicket>();
  const [confirm, ask] = useState<Confirmation>();
  const [expanded, expand] = useState<string>();
  const [label, name] = useState("");
  const [qty, amount] = useState("1");
  const [selectedTier, select] = useState("");
  const tier = event.ticketTypes.length === 1 ? event.ticketTypes[0].id : selectedTier;
  const [code, identify] = useState("");
  const [discount, percent] = useState("10");
  const [limit, restrict] = useState("");
  const [start, from] = useState("");
  const [end, until] = useState("");
  const [period, schedule] = useState(false);
  const latch = useRef(false);
  const id = event.id;
  const title = t(invitations ? "mTickets" : "mPromo");
  const heading = t(invitations ? "mNewInv" : "mNewCode");
  useEffect(() => {
    let active = true;
    setFailed(false);
    load(true);
    const task = invitations ? user.listInvitations(id).then(items => { if (active) setTickets(items); }) :
      user.listPromoCodes(id).then(items => { if (active) setCodes(items); });
    void task.catch(() => { if (active) setFailed(true); }).finally(() => { if (active) load(false); });
    return () => { active = false; };
  }, [invitations, id, user, retry]);

  const types = Array.from(new Set(tickets.map(item => item.ticketType || copy("invitations.general"))));
  const groups = invitations ? [
    {key:"status", label:t("mStatus"), values:["active","used","revoked"]},
    {key:"tier", label:t("mType"), values:types},
  ] : [
    {key:"status", label:t("mStatus"), values:["mActive","mPending","mClosed"]},
    {key:"usage", label:t("mUsage"), values:["mUsed","mUnused"]},
  ];
  const q = normalizeStudioSearch(query);
  const visible = (values: StudioFilterValues) => tickets.filter(row => (!values.status || row.status === values.status) &&
    (!values.tier || values.tier === (row.ticketType || copy("invitations.general"))) &&
    normalizeStudioSearch(row.label + " " + (row.ticketType ?? "")).includes(q));
  const filtered = (values: StudioFilterValues) => codes.filter(row => (!values.status || values.status === phase(row)) &&
    (!values.usage || values.usage === (row.redemptionsCount ? "mUsed" : "mUnused")) && normalizeStudioSearch(row.code).includes(q));
  const rows = visible(filters);
  const promos = filtered(filters);
  const count = draft ? invitations ? visible(draft).length : filtered(draft).length : 0;
  const batches = new Map<string, InvitationTicket[]>();
  for (const ticket of rows) {
    if (!batches.has(ticket.batchId)) batches.set(ticket.batchId, []);
    batches.get(ticket.batchId)!.push(ticket);
  }
  const metrics = invitations ? [
    ["mIssue",rows.length],["mUsed",rows.filter(row => row.status === "used").length],["mActive",rows.filter(row => row.status === "active").length],
  ] as const : [
    ["mUses",promos.reduce((sum,row) => sum + row.redemptionsCount, 0)],
    ["mLimit",promos.some(row => row.maxRedemptions == null) ? "—" : promos.reduce((sum,row) => sum + (row.maxRedemptions ?? 0), 0)],
    ["mDiscount",new Set(promos.map(row => row.discountPercent)).size === 1 ? promos[0].discountPercent + "%" : "—"],
  ] as const;
  const duplicate = codes.some(row => row.code.toUpperCase() === code.trim().toUpperCase());
  const issues = promoIssues(code, discount, limit, duplicate, period ? { start, end } : undefined);
  const valid = invitations ? !!label.trim() && event.ticketTypes.some(type => type.id === tier) &&
    validInvitationCount(qty) : !Object.values(issues).some(Boolean);
  const date = studioDateParts(event.startTime, i18n.language);
  const submitLabel = invitations ? copy("invitations.generate", {count: validInvitationCount(qty) ? +qty : 1}) : t("mCreateCode");
  function resetForm() {
    create(false); name(""); amount("1"); identify(""); percent("10"); restrict(""); schedule(false); from(""); until("");
    select("");
    fail("");
  }

  async function run(task: () => Promise<void>, fallback: string, write = true) {
    if (busy || latch.current || write && readOnly) return;
    latch.current = true;
    setBusy(true);
    fail("");
    try { await task(); } catch { fail(fallback); }
    finally {
      latch.current = false;
      setBusy(false);
      if (write) refresh(n => n + 1);
    }
  }
  function save() {
    if (!valid) return;
    void run(async () => {
      if (invitations) await user.createInvitation(id, {label: label.trim(), ticketTypeId:tier, quantity:+qty});
      else await user.createPromoCode(id, { code:code.trim(), discountPercent:+discount, maxRedemptions:limit ? +limit : undefined,
        ...(period ? {startsAt:new Date(start).toISOString(), endsAt:new Date(end).toISOString()} : {}) });
      resetForm(); apply({}); search("");
    },copy(invitations ? "invitations.generateFailed" : "promoCodes.createFailed"));
  }
  function erase(value: Confirmation) {
    void run(async () => {
      if (value.promo) await user.deactivatePromoCode(id, value.promo.id);
      if (value.rows) {
        for (let i=0; i<value.rows.length; i+=5) {
          const results = await Promise.allSettled(value.rows.slice(i,i+5).map(row =>
            value.permanent ? user.deleteInvitation(id,row.id) : user.revokeInvitation(id,row.id)));
          if (results.some(item => item.status === "rejected")) fail(t("mBatchError"));
        }
      }
      ask(undefined);
    }, value.promo ? copy("promoCodes.deactivateFailed") : t("mBatchError"));
  }
  function pdf(batch: InvitationTicket[], share = false) {
    void run(async () => {
      const file = await createInvitationBatchPdf(event, batch, copy, i18n.language);
      if (share && navigator.share) {
        const files = [new File([file.blob], file.fileName, {type:"application/pdf"})];
        if (!navigator.canShare || navigator.canShare({files})) {
          try { await navigator.share({title:batch[0].label, files}); }
          catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) throw e; }
          return;
        }
      }
      downloadPdfBlob(file.blob,file.fileName);
    },copy("invitations.pdfFailed"),false);
  }
  const confirmation = (value: Confirmation) => <button type="button" disabled={busy} data-testid="studio-guest-revoke"
    onClick={() => { fail(""); ask(value); }}>{value.title}</button>;
  const reset = () => {search(""); apply({}); expand(undefined);};
  const action = !readOnly && !failed && <button className={s.action} type="button" data-testid="studio-guest-create" disabled={busy || loading || (creating && !valid)}
    onClick={() => { if (creating) save(); else {fail("");create(true);} }}>{!creating && <Plus size={20}/>}{creating ? submitLabel : heading}</button>;
  return <EventTool id="manage" event={event} title={creating ? heading : title} busy={busy} extra={extra}
    embedded={embedded} dialog={creating} dirty={!!label || !!code || period || !!limit || qty!=="1" || discount!=="10" || (!!tier && event.ticketTypes.length > 1)}
    exit={() => { if (!creating) exit(); else if (embedded) resetForm(); else {create(false);fail("");} }} footer={action}
    control={!creating && <button type="button" data-testid="studio-guest-filter" className={s.circle} aria-label={local("filters")}
      onClick={() => choose(filters)}><SlidersHorizontal size={19}/></button>}>
    {error && !confirm && <p role="alert">{error}</p>}
    {failed ? <RequestError onRetry={() => refresh(n => n+1)} /> : loading ? <RequestProgress /> : creating ?
      <div className={g.form}>
        {embedded && <div className={g.event}>
          {event.bannerUrl && <img src={event.bannerUrl} alt=""/>}
          <div><strong>{event.title}</strong><small>{[event.locationName, date.day+" "+date.month, date.time].filter(Boolean).join(" · ")}</small></div>
        </div>}
        {invitations ? <>
          <label className={g.field}>{t("mLabel")}
            <input autoComplete="off" placeholder={t("mListExample")} value={label} data-testid="studio-guest-name" onChange={e => name(e.target.value)} maxLength={120}/>
          </label>
          <div className={g.field}>{t("mTier")}
            {!event.ticketTypes.length ? <small>{copy("invitations.noTicketTypes")}</small> :
              event.ticketTypes.length === 1 ? <div className={g.tier}><Ticket size={19}/>{event.ticketTypes[0].name}</div> :
              <StudioChoice value={tier} label={t("mTier")} icon={Ticket} placeholder={copy("invitations.typePlaceholder")} onChange={select}
                options={event.ticketTypes.map(type => ({value:type.id,label:type.name}))} />}
          </div>
          <div className={g.quantity}>
            <div className={g.line}>
              <label htmlFor="guest-qty">{copy("invitations.quantity")}</label>
              <div className={g.stepper}>
                <button type="button" aria-label={t("mMinus")} disabled={!qty || +qty <= 1} onClick={() => amount(stepInvitationCount(qty,-1))}><Minus size={18}/></button>
                <input id="guest-qty" data-testid="guest-quantity" value={qty} inputMode="numeric" maxLength={3} aria-invalid={!validInvitationCount(qty)} onChange={e => amount(e.target.value.replace(/\D/g,""))}/>
                <button type="button" data-testid="guest-increment" aria-label={t("mPlus")} disabled={+qty >= 100} onClick={() => amount(stepInvitationCount(qty,1))}><Plus size={18}/></button>
              </div>
            </div>
            <small data-error={!validInvitationCount(qty)}>{t("mQuantityHint")}</small>
          </div>
        </> : <>
          <label className={g.field}>{t("mId")}
            <input value={code} data-testid="studio-guest-name" placeholder="VIP20" autoComplete="off" spellCheck={false}
              onChange={e => identify(e.target.value.toUpperCase())} maxLength={40} />
            <small data-error={!!code && !!issues.code}>{t(duplicate ? "mDuplicate" : "mCodeHint")}</small>
          </label>
          <div className={g.amounts}>
            <label className={g.field}>{t("mDiscount")}
              <span><input data-testid="guest-discount" value={discount} inputMode="numeric" maxLength={2} onChange={e => percent(e.target.value.replace(/\D/g,""))}/><b>%</b></span>
              {issues.discount && <small data-error>{t(issues.discount)}</small>}
            </label>
            <label className={g.field}>{t("mMaxUses")}
              <input data-testid="guest-limit" value={limit} inputMode="numeric" maxLength={10} placeholder={t("mUnlimited")} onChange={e => restrict(e.target.value.replace(/\D/g,""))}/>
              {issues.limit && <small data-error>{t(issues.limit)}</small>}
            </label>
          </div>
          <div className={g.period}>
            <button type="button" className={g.line} data-testid="guest-schedule" role="switch" aria-checked={period} onClick={() => schedule(!period)}>
              <CalendarDays size={20}/><span>{t("mPeriod")}{!period && <small>{t("mNoPeriod")}</small>}</span><i/>
            </button>
            {period && <><StudioWhen id="promoFrom" label={t("gateFrom")} value={start} onChange={from}/>
              <StudioWhen id="promoUntil" label={t("gateUntil")} value={end} onChange={until}/>
              {start && end && issues.period && <small data-error>{t(issues.period)}</small>}</>}
          </div>
        </>}
      </div> : <>
        {(query || tickets.length+codes.length > (embedded ? 5 : 0)) && <>
          <div className={s.metrics}>{metrics.map(([key,value]) => <p key={key}>{t(key)}<strong>{value}</strong></p>)}</div>
          <label className={g.search}><Search size={18}/><input type="search" aria-label={t("mSearch")} placeholder={t("mSearch")} value={query} onChange={e => search(e.target.value)} /></label>
        </>}
        {(query || Object.values(filters).some(Boolean)) && <button type="button" onClick={reset}>{t("mReset")}</button>}
        {!embedded && invitations && <h2>{t("mBatches")}</h2>}
        {!rows.length && !promos.length && <p>{!tickets.length && !codes.length ? copy(invitations ? "invitations.empty" : "promoCodes.empty") : t("mNoResults")}</p>}
        {Array.from(batches, ([key,batch]) => {
          const item = batch[0];
          const active = batch.filter(row => row.status === "active");
          const revoked = batch.filter(row => row.status === "revoked");
          return <div key={key} className={s.box}>
            <button type="button" className={s.row} data-testid="studio-guest-row" aria-expanded={expanded === key}
              onClick={() => expand(expanded === key ? undefined : key)}>
              <Ticket /><div>{item.label}<small>{item.ticketType || copy("invitations.general")}</small></div>
              <small>{copy("invitations.count",{count:batch.length})}</small><ChevronRight/>
            </button>
            {expanded === key && <div className={s.batch}>
              {active.length > 0 && <>
                <button type="button" disabled={busy} onClick={() => pdf(active)}>{copy("invitations.downloadPdf")}</button>
                <button type="button" disabled={busy} onClick={() => pdf(active,true)}>{copy("invitations.share")}</button>
                {!readOnly && confirmation({rows:active,title:copy("invitations.revokeBatch",{count:active.length})})}
              </>}
              {!readOnly && revoked.length > 0 && confirmation({rows:revoked,permanent:true,title:copy("invitations.removeBatch",{count:revoked.length})})}
              {batch.map(row => <div key={row.id} className={s.row}>
                <button type="button" disabled={row.status !== "active"} onClick={() => show(row)}>
                  #{row.batchIndex} · {copy("invitations.status." + row.status)}{row.status === "active" && " · QR"}
                </button>
                {!readOnly && row.status !== "used" && confirmation({rows:[row],permanent:row.status === "revoked",
                  title:copy(row.status === "active" ? "invitations.revoke" : "invitations.remove")})}
              </div>)}
            </div>}
          </div>;
        })}
        {!!promos.length && <div className={s.box}>{promos.map(item => <div key={item.id}>
          <button type="button" className={s.row} data-testid="studio-guest-row" aria-expanded={expanded === item.id}
            onClick={() => expand(expanded === item.id ? undefined : item.id)}>
            <BadgePercent/><div>{item.code}<small>{item.discountPercent}% · {item.redemptionsCount} / {item.maxRedemptions ?? "—"}</small></div>
            <small>{t(phase(item))}</small><ChevronRight/>
          </button>
          {expanded === item.id && <div className={s.batch}>
            <p>{new Date(item.startsAt || item.createdAt).toLocaleString()} – {item.endsAt ? new Date(item.endsAt).toLocaleString() : "—"}</p>
            {item.active && !readOnly && confirmation({promo:item,title:copy("promoCodes.deactivate")})}
          </div>}
        </div>)}</div>}
        <p className={invitations ? undefined : s.discount}>{t(invitations ? "mHow" : "mDiscountHint")}</p>
      </>}
    {draft && <ModalFrame open sheet label={local("filters")} className={f.sheet} onClose={() => choose(undefined)}>
      <div className={f.handle}/>
      <header><button type="button" aria-label={local("back")} onClick={() => choose(undefined)}><X/></button>
        <h2>{local("filters")}<small>{title}</small></h2><button type="button" onClick={() => choose({})}>{local("reset")}</button></header>
      <div className={f.groups}>{groups.map(group => <fieldset key={group.key}><legend>{group.label}</legend><div>
        {["",...group.values].map(value => <button type="button" aria-pressed={(draft[group.key] || "") === value} key={value}
          onClick={() => choose({...draft,[group.key]:value})}>{!value ? local("allRoles") : group.key === "tier" ? value :
            invitations ? copy("invitations.status." + value) : t(value)}</button>)}
      </div></fieldset>)}</div>
      <footer><button type="button" disabled={!count} onClick={() => {apply(draft); expand(undefined); choose(undefined); window.scrollTo({top:0});}}>
        {count ? t("filter.show",{count}) : local("noResults")}</button></footer>
    </ModalFrame>}
    {preview && <ModalFrame open label={title} onClose={() => show(undefined)}>
      <ModalHeader title={preview.label} onClose={() => show(undefined)} />
      <div className="flex justify-center p-8"><TicketQrCode value={preview.validationHash} alt={title}/></div>
    </ModalFrame>}
    {confirm && <ModalFrame open sheet label={confirm.title} dismissible={!busy} onClose={() => ask(undefined)}>
      <ModalHeader title={confirm.title} onClose={() => ask(undefined)} disabled={busy}/>
      <div className={s.dialog}><p>{confirm.promo?.code || confirm.rows?.[0]?.label}</p>
        {error && <p role="alert">{error}</p>}
        <button type="button" data-testid="studio-guest-confirm" className={s.action} disabled={busy} onClick={() => erase(confirm)}>{t("mConfirm")}</button>
      </div>
    </ModalFrame>}
  </EventTool>;
}

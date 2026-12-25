"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BadgePercent, CalendarDays, ChevronRight, Download, Mail, Minus, Plus, QrCode, Search, Share2, SlidersHorizontal, Ticket, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { phoneCopy } from "@packages/app-core/studio/phoneEvent";
import { filterInvitations, filterPromos, guestPage, invitationBatches, invitationResults, phaseLabel, promoPhase, promoResults } from "@packages/app-core/studio/guestLists";
import type { StudioFilterValues } from "@packages/app-core/studio/filters";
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
import { useStudioDesktop } from "./useStudioDesktop";
import { useStudio } from "./StudioWorkspace";
import { Pager } from "./StudioPager";
import { EventTool } from "./EventTool";
import s from "./tool.module.css";
import f from "./events.module.css";
import g from "./guestForm.module.css";
import l from "./guestList.module.css";
import settings from "@/components/profile/ProfileSettings.module.css";

type Confirmation = {title: string; promo?: PromoCode; rows?: InvitationTicket[]; permanent?: boolean};

export function StudioGuests({ workspaceTabs, invitations, startInvite = false, event, readOnly, busy, setBusy, extra, exit, embedded }: ManagementPart & {invitations: boolean; startInvite?: boolean; workspaceTabs?:(counts: {invites?: number; codes?: number}) => React.ReactNode}) {
  const { t, i18n } = useTranslation(undefined, {keyPrefix:"studioFlow"});
  const { t: local } = useTranslation("studio");
  const { t: copy } = useTranslation();
  const { user } = useStudio();
  const desktop = useStudioDesktop();
  const words=phoneCopy(i18n.language.startsWith("ro"));
  const [copied,mark]=useState("");
  const panel = desktop ? l.widePanel : settings.surface;
  const [tickets, setTickets] = useState<InvitationTicket[]>([]);
  const [codes, setCodes] = useState<PromoCode[]>([]);
  const [retry, refresh] = useState(0);
  const [loading, load] = useState(true);
  const [failed, setFailed] = useState(false);
  const [error, fail] = useState("");
  const [creating, create] = useState(startInvite && invitations);
  const [query, search] = useState("");
  const [filters, apply] = useState<StudioFilterValues>({});
  const [draft, choose] = useState<StudioFilterValues>();
  const [preview, show] = useState<InvitationTicket>();
  const [confirm, ask] = useState<Confirmation>();
  const [expanded, setExpanded] = useState<string>();
  const [page, setPage] = useState(0);
  const [viewing, setViewing] = useState(false);
  const [otherCount, setOtherCount] = useState<number>();
  const [ticketPage, setTicketPage] = useState(0);
  const expand = (key?: string) => { setExpanded(key); setViewing(false); setTicketPage(0); };
  const changePage = (index: number) => { setPage(index); expand(); };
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
  const title = desktop ? t(invitations ? "mTickets" : "mPromo") : invitations?words.guests:words.codes;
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

  const inWorkspace = !!workspaceTabs;
  useEffect(() => {
    if (!inWorkspace) return;
    let active = true;
    setOtherCount(undefined);
    const task = invitations ? user.listPromoCodes(id).then(items => items.length)
      : user.listInvitations(id).then(items => invitationBatches(items).length);
    void task.then(value => { if (active) setOtherCount(value); }, () => {});
    return () => { active = false; };
  }, [inWorkspace, invitations, id, user]);
  const batchCount = useMemo(() => invitationBatches(tickets).length, [tickets]);
  const types = Array.from(new Set(tickets.map(item => item.ticketType || copy("invitations.general"))));
  const groups = invitations ? [
    {key:"status", label:t("mStatus"), values:["active","used","revoked"]},
    {key:"tier", label:t("mType"), values:types},
  ] : [
    {key:"status", label:t("mStatus"), values:["mActive","mPending","mClosed"]},
    {key:"usage", label:t("mUsage"), values:["mUsed","mUnused"]},
  ];
  const general = copy("invitations.general");
  const visible = (values: StudioFilterValues) => filterInvitations(tickets, values, query, general);
  const filtered = (values: StudioFilterValues) => filterPromos(codes, values, query);
  const invitationsList = useMemo(() => invitationResults(tickets, filters, query, general),
    [tickets, filters, query, general]);
  const codesList = promoResults(codes, filters, query);
  const count = draft ? invitations ? visible(draft).length : filtered(draft).length : 0;
  const batches = guestPage(invitationsList.batches, page);
  const promoList = guestPage(codesList.rows, page);
  const list = invitations ? batches : promoList;
  const listId = invitations ? "guest-batches" : "guest-codes";
  const placeholder = invitations ? copy("invitations.batchSearch") : t("mFindCode");
  const hasFilters = Object.values(filters).some(Boolean);
  const metrics = invitations ? invitationsList.metrics : codesList.metrics;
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
      resetForm(); reset();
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
      if (value.rows) expand();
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
  const confirmation = (value: Confirmation, name?: string) => <button type="button" disabled={busy}
    data-testid={name ? "studio-guest-revoke-one" : "studio-guest-revoke"} title={name && value.title}
    aria-label={name && value.title + " · " + name}
    onClick={() => { fail(""); ask(value); }}>{name ? <Trash2 size={16}/> : value.title}</button>;
  const reset = () => {search(""); apply({}); changePage(0);};
  const action = !readOnly && !failed && <button className={s.action} type="button" data-testid="studio-guest-create" disabled={busy || loading || (creating && !valid)}
    onClick={() => { if (creating) save(); else {fail("");create(true);} }}>{!creating && <Plus size={20}/>}{creating ? submitLabel : heading}</button>;
  return <EventTool id="manage" subtitle={event.title + " · " + date.day + " " + date.month}
    workspaceTabs={workspaceTabs?.({
      invites: invitations ? loading || failed ? undefined : batchCount : otherCount,
      codes: invitations ? otherCount : loading || failed ? undefined : codes.length,
    })} workspace={creating || embedded ? undefined : "guests"} event={event} title={creating ? heading : workspaceTabs ? (i18n.language.startsWith("ro")?"Invitații și reduceri":"Invitations and discounts") : title} busy={busy} extra={extra}
    embedded={embedded} dialog={creating} dirty={!!label || !!code || period || !!limit || qty!=="1" || discount!=="10" || (!!tier && event.ticketTypes.length > 1)}
    exit={() => { if (!creating || (startInvite && !desktop)) exit(); else if (embedded) resetForm(); else {create(false);fail("");} }}
    footer={desktop || !creating ? action : <div style={{minHeight:54,display:"grid",gap:10}}>
      {invitations && action && !valid && <small>{!label.trim() ? words.nameRequired : !tier ? copy("invitations.typePlaceholder") : t("mQuantityHint")}</small>}
      {action}
    </div>}>
    {error && !confirm && !viewing && <p role="alert">{error}</p>}
    {failed ? <RequestError onRetry={() => refresh(n => n+1)} /> : loading ? <RequestProgress /> : creating ?
      <div className={desktop ? g.form : g.form+" "+settings.surface+" "+g.phone}>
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
        <div className={l.list} data-testid={listId}>
          {(!!(tickets.length || codes.length) || !!query || hasFilters) && <div className={l.toolbar}>
            <label className={g.search}><Search size={18}/><input type="search" aria-label={placeholder}
              data-testid={listId+"-search"} placeholder={placeholder} value={query}
              onChange={e => {search(e.target.value); changePage(0);}} /></label>
            <button type="button" data-testid="studio-guest-filter" className={l.filter} aria-label={local("filters")+" · "+title}
              data-active={hasFilters} onClick={() => choose(filters)}><SlidersHorizontal size={17}/>{local("filters")}</button>
          </div>}
          {hasFilters && <button className={l.reset} type="button" onClick={reset}>{t("mReset")}</button>}
          {!list.total ? <p className={l.empty + " " + panel}>{!tickets.length && !codes.length ? copy(invitations ? "invitations.empty" : "promoCodes.empty") : t("mNoResults")}</p> :
          <div className={l.table + " " + panel} data-kind={listId}>
            <div className={l.columns} aria-hidden="true">
              {(invitations ? [t("mBatch"), copy("invitations.batchType"), copy("invitations.validated"), t("mStatus")]
                : [t("mId"),t("mDiscount"),t("mUses"),t("mStatus")]).map(label => <span key={label}>{label}</span>)}
            </div>
            {batches.items.map(({id:key,items:batch,label,ticketType}) => {
              const active = batch.filter(row => row.status === "active");
              const revoked = batch.filter(row => row.status === "revoked");
              const used = batch.length - active.length - revoked.length;
              const open = expanded === key;
              const detail = guestPage(batch, ticketPage);
              return <div key={key}>
                <button type="button" className={l.entry} data-testid="studio-guest-row" aria-expanded={open}
                  aria-label={[label,ticketType || general, t("mIssue")+" "+batch.length,t("mUsed")+" "+used,t("mActive")+" "+active.length].join(", ")}
                  onClick={() => { fail(""); expand(open ? undefined : key); if(!desktop && !open){ if(batch.length===1 && active[0]) show(active[0]); else setViewing(true); } }}>
                  <span className={l.name}><i className={desktop ? l.wideTile : settings.tile}><Mail size={18}/></i><span><strong>{label}</strong>
                    <small className={l.compact}>{ticketType || general} · {copy("invitations.count",{count:batch.length})}</small>
                  </span></span>
                  <span className={l.wide}>{ticketType || general}</span>
                  <span className={l.wide}>{used} / {batch.length}</span>
                  <span className={l.status} data-positive={active.length > 0}>{copy("invitations.available",{count:active.length})}</span>
                  <ChevronRight size={16}/>
                </button>
                {open && <div className={l.overview}>
                  <div>
                    <strong>{copy("invitations.progress",{used,count:batch.length})}</strong>
                    {active.length > 0 && <button type="button" disabled={busy} onClick={() => pdf(active)}>
                      {copy("invitations.exportBatch")}<Download size={16}/>
                    </button>}
                  </div>
                  <div className={l.track} aria-hidden="true"><span style={{width:100 * used / batch.length + "%"}}/></div>
                  <small><Ticket size={17}/>{ticketType || general} · {copy("invitations.singleEntry")}</small>
                  <button type="button" aria-haspopup="dialog" data-testid="guest-view-invitations"
                    disabled={busy} onClick={() => { fail(""); setViewing(true); }}>
                    <QrCode size={17}/>{copy("invitations.viewBatch")}
                  </button>
                </div>}
                {open && viewing && <ModalFrame open sheet placement={desktop ? "side" : "center"} label={label}
                  testId="guest-batch-panel" className={l.batch} dismissible={!busy} onClose={() => setViewing(false)}>
                  <ModalHeader title={label} description={(ticketType || general) + " · " + copy("invitations.count", {count: batch.length})}
                    disabled={busy} onClose={() => setViewing(false)} />
                  <div key={detail.index} className={l.tickets} tabIndex={0} role="region" aria-label={title} data-testid="guest-ticket-list">
                    {error && !confirm && <p role="alert">{error}</p>}
                    {detail.items.map(row => {
                      const name = copy("invitations.numbered", {number: row.batchIndex});
                      return <div key={row.id} className={l.ticket}>
                        <button type="button" disabled={busy || row.status !== "active"} onClick={() => show(row)}>
                          <i>{row.status === "active" ? <QrCode size={18}/> : <Ticket size={18}/>}</i>
                          <strong>{name}</strong>
                          <span data-status={row.status}>{copy("invitations.batchStatus." + row.status)}</span>
                        </button>
                        {!readOnly && row.status !== "used" && confirmation({rows:[row],permanent:row.status === "revoked",
                          title:copy(row.status === "active" ? "invitations.revoke" : "invitations.remove")}, name)}
                      </div>;
                    })}
                    {!readOnly && active.length > 0 && confirmation({rows:active,title:copy("invitations.revokeBatch",{count:active.length})})}
                    {!readOnly && revoked.length > 0 && confirmation({rows:revoked,permanent:true,title:copy("invitations.removeBatch",{count:revoked.length})})}
                  </div>
                  {(detail.pages > 1 || active.length > 0) && <footer data-testid="guest-batch-footer">
                    <Pager page={detail} name={label} id="guest-tickets" onChange={setTicketPage}/>
                    {active.length > 0 && <div className={l.exports}>
                      <button type="button" disabled={busy} onClick={() => pdf(active)}><Download size={17}/>{copy("invitations.downloadPdf")}</button>
                      <button type="button" disabled={busy} onClick={() => pdf(active,true)}><Share2 size={17}/>{copy("invitations.share")}</button>
                    </div>}
                  </footer>}
                </ModalFrame>}
              </div>;
            })}
            {promoList.items.map(item => {
              const status = promoPhase(item);
              const open = expanded === item.id;
              const uses = item.redemptionsCount + " / " + (item.maxRedemptions ?? "∞");
              return <div key={item.id}>
                <button type="button" className={l.entry} data-testid="studio-guest-row" aria-expanded={open}
                  aria-label={[item.code,item.discountPercent+"%",t("mUses")+" "+uses,t(phaseLabel[status])].join(", ")}
                  onClick={() => expand(open ? undefined : item.id)}>
                  <span className={l.name}>{desktop ? <BadgePercent size={17}/> :
                    <i className={settings.tile}><BadgePercent size={17}/></i>}<span><strong>{item.code}</strong>
                    <small className={l.compact}>{item.discountPercent}% · {uses} {t("mUses").toLowerCase()}</small></span></span>
                  <span className={l.wide}>{item.discountPercent}%</span><span className={l.wide}>{uses}</span>
                  <span className={l.status} data-status={status}>{t(phaseLabel[status])}</span><ChevronRight size={16}/>
                </button>
                {open && <div className={l.details}>
                  <strong>{item.code}</strong>
                  {!desktop && <button type="button" onClick={async()=>{
                    try { await navigator.clipboard.writeText(item.code); mark(item.id); }
                    catch {fail(t("gateClipboard"));}
                  }}>{copied===item.id?words.copied:words.copy}</button>}
                  <p>{new Date(item.startsAt || item.createdAt).toLocaleString(i18n.language)}{item.endsAt && " – " + new Date(item.endsAt).toLocaleString(i18n.language)}</p>
                  {item.active && !readOnly && confirmation({promo:item,title:copy("promoCodes.deactivate")})}
                </div>}
              </div>;
            })}
          </div>}
          {!!list.total && <div className={l.bottom}>
            {!invitations && <div className={l.summary}>{metrics.map(([key,value]) => <span key={key}>{t(key)} <b>{value}</b></span>)}</div>}
            <Pager page={list} name={title} id={listId} onChange={changePage}
              summary={invitations ? copy("invitations.range",{start:list.start+1,end:list.end,count:list.total}) : undefined}/>
          </div>}
        </div>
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
      <footer><button type="button" disabled={!count} onClick={() => {apply(draft); changePage(0); choose(undefined);}}>
        {count ? t("filter.show",{count}) : local("noResults")}</button></footer>
    </ModalFrame>}
    {preview && <ModalFrame open label={title} onClose={() => show(undefined)}>
      <ModalHeader title={preview.label} onClose={() => show(undefined)} />
      <div className="flex justify-center p-8"><TicketQrCode value={preview.validationHash} alt={title}/></div>
      {!desktop && preview.status==="active" && <div className={l.exports}>
        <button type="button" disabled={busy} onClick={()=>pdf([preview])}><Download size={17}/>{copy("invitations.downloadPdf")}</button>
        <button type="button" disabled={busy} onClick={()=>pdf([preview],true)}><Share2 size={17}/>{copy("invitations.share")}</button>
      </div>}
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

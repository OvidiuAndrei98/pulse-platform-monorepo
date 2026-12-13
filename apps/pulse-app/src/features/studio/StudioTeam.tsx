"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { ChevronRight, Copy, ScanLine, Shirt, UserPlus, Wallet, X } from "lucide-react";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { dashboardEventCapabilities } from "@packages/app-core/events/dashboardEvents";
import { changeStudioFilter, studioFilterSelection, type StudioFilterValues } from "@packages/app-core/studio/filters";
import { matchesTeamMember, teamFilterGroups, teamStatus } from "@packages/app-core/studio/scanReport";
import { startVisiblePolling } from "@/lib/visiblePolling";
import type { Event } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { toDateTimeLocal, type ScannerAccess } from "@/features/scanner/useTicketValidation.contracts";
import { editionParent, entryLink, reportLink, returnToEdition } from "./edition";
import { EventTool, OwnedEvent } from "./EventTool";
import { DesktopTeam } from "./DesktopTeam";
import { StudioChoice } from "./StudioChoice";
import { desktopCopy } from "@packages/app-core/studio/desktopEvent";
import { useStudioDesktop } from "./useStudioDesktop";
import { StudioWhen } from "./StudioWhen";
import { OperationsFilters } from "./OperationsFilters";
import s from "./tool.module.css";
import filters from "./events.module.css";

type Role = "entry" | "desk";
type Member = { id: string; name: string; role: Role; supervisor?: boolean; online?: boolean };
type Removal = Member | { id: string; name: string; role: "gate" };
type Panel = "team" | "member" | "gate";
const staffPath = "/dashboard/ticket-validation/events/{id}/staff";
const linkPath = "/dashboard/ticket-validation/events/{id}/quick-access";
const commands = "/wardrobe/events/{eventId}/commands";

export function StudioTeam() {
  return <OwnedEvent>{event => <Team key={event.id} event={event} />}</OwnedEvent>;
}

function Team({ event }: {event: Event}) {
  const { t,i18n } = useTranslation(undefined, {keyPrefix: "studioFlow"});
  const desktop=useStudioDesktop();
  const ui=desktopCopy(i18n.language.startsWith("ro"));
  const [both,combine]=useState(false);
  const [partial,partialGrant]=useState(false);
  const { t: local } = useTranslation("studio");
  const api = ApiClient.instance;
  const router = useRouter();
  const params = useSearchParams();
  const from = params.get("from");
  const id = event.id;
  const external = !!event.externalTicketUrl;
  const editable = dashboardEventCapabilities(event, Date.now()).editable && ["published","scheduled"].includes(event.status);
  const [members, setMembers] = useState<Member[]>();
  const [access, setAccess] = useState<ScannerAccess[]>([]);
  const [failed, setFailed] = useState({entry: false, desk: false, gate: false});
  const [retry, refresh] = useState(0);
  const section = from === "entry-settings" && !external && !desktop ? params.get("section") : null;
  const [panel, show] = useState<Panel>(section === "temporary" ? "gate" : "team");
  const [role, assign] = useState<Role>(external ? "desk" : "entry");
  const [lead, supervise] = useState(false);
  const [email, contact] = useState("");
  const [label, name] = useState("");
  const [start, setStart] = useState(toDateTimeLocal(event.startTime));
  const [end, setEnd] = useState(toDateTimeLocal(event.endTime));
  const [preview, review] = useState(false);
  const [link, reveal] = useState("");
  const [copied, mark] = useState(false);
  const [remove, confirm] = useState<Removal>();
  const [filter, apply] = useState<StudioFilterValues>(section === "entry" ? { role: "entry" } : {});
  const [busy, lock] = useState(false);
  const [error, fail] = useState(false);
  const latch = useRef(false);
  const mounted = useRef(false);
  const roles: Role[] = external ? ["desk"] : ["entry", "desk"];
  const title = t(panel === "team" ? "edition.team" : panel === "member" ? "addTeammate" : "gateTemporary");
  const wireDate = (value: string, original: string) => value === toDateTimeLocal(original) ? original : new Date(value).toJSON();
  const startsAt = wireDate(start, event.startTime);
  const endsAt = wireDate(end, event.endTime);
  const valid = !!startsAt && !!endsAt && Date.parse(startsAt) >= Date.parse(event.startTime) &&
    Date.parse(endsAt) <= Date.parse(event.endTime) && Date.parse(startsAt) < Date.parse(endsAt) && Date.parse(endsAt) > Date.now();
  const groups = teamFilterGroups(external, !!filter.availability || !!members?.some(item => typeof item.online === "boolean"), t);
  const selected = studioFilterSelection(groups, filter);
  const slot = panel === "gate";
  const watchTeam = !desktop && panel === "team" && Date.parse(event.endTime) > Date.now();
  useEffect(() => {
    mounted.current = true;
    const update = () => { if (!watchTeam && !document.hidden) refresh(n => n + 1); };
    document.addEventListener("visibilitychange", update);
    return () => { mounted.current = false; document.removeEventListener("visibilitychange", update); };
  }, [watchTeam]);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setMembers(undefined);
    setAccess([]);
    let loading = false;
    async function load() {
      if (loading || signal.aborted) return;
      loading = true;
      const entry: Promise<ReadableSchema<"ValidationStaffResponse">[]> = external ? Promise.resolve([]) :
        api.get(staffPath, {params:{path:{id}}, signal, cache:"no-store"});
      const desk: Promise<ReadableSchema<"WardrobeStaff">[]> = api.get("/wardrobe/events/{eventId}", {params:{path:{eventId:id},query:{includeAudit:false}}, signal, cache:"no-store"})
        .then(data => {
          if (!data.canManage || data.eventId !== id) throw new Error("INVALID_DESK");
          return data.staff || [];
        });
      const gates = !slot || external ? Promise.resolve([]) : api.get(linkPath, {params:{path:{id}}, signal, cache:"no-store"});
      const [a,b,c] = await Promise.allSettled([entry, desk, gates]);
      loading = false;
      if (signal.aborted) return;
      setFailed({entry:a.status === "rejected", desk:b.status === "rejected", gate:c.status === "rejected"});
      setMembers([
        ...(a.status === "fulfilled" ? a.value.map(p => ({id:p.id, name:p.username || p.email, role:"entry" as const, online:p.online})) : []),
        ...(b.status === "fulfilled" ? b.value.map(p => ({id:p.id, name:p.name, role:"desk" as const, supervisor:p.role === "supervisor", online:p.online})) : []),
      ]);
      if (c.status === "fulfilled") setAccess(c.value);
      return a.status === "fulfilled" && b.status === "fulfilled";
    }
    void load();
    const stop = watchTeam ? startVisiblePolling(load, 30_000) : undefined;
    return () => { stop?.(); controller.abort(); };
  }, [api, id, external, retry, slot, watchTeam]);

  function go(next: Panel) {
    combine(false);
    partialGrant(false);
    show(next);
    confirm(undefined);
    assign(external || failed.entry ? "desk" : "entry");
    supervise(false);
    contact(""); name(""); reveal(""); mark(false); fail(false); review(false);
    setStart(toDateTimeLocal(event.startTime));
    setEnd(toDateTimeLocal(event.endTime));
  }
  function exit() {
    if (busy) return;
    if (preview && !link) return review(false);
    if (panel !== "team" && section !== "temporary") return go("team");
    const back = editionParent(id, params) ?? (from === "scans" ? reportLink(id, "scans") :
      from === "scan" ? entryLink(id, "scan") : "/studio");
    returnToEdition(router, back);
  }
  async function act(run: () => Promise<unknown>, done: () => void) {
    if (latch.current || !members) return;
    latch.current = true;
    lock(true);
    fail(false);
    try {
      await run();
      if (mounted.current) { done(); refresh(n => n + 1); }
    } catch { if (mounted.current) fail(true); }
    finally { latch.current = false; if (mounted.current) lock(false); }
  }
  function revoke(person: Removal) {
    void act(() => {
      if (person.role === "gate") return api.delete("/dashboard/ticket-validation/events/{id}/quick-access/{accessId}", {params:{path:{id,accessId:person.id}}});
      if (person.role === "entry") return api.delete("/dashboard/ticket-validation/events/{id}/staff/{userId}", {params:{path:{id,userId:person.id}}});
      return api.post(commands, {params:{path:{eventId:id}},body:{action:"remove-staff",userId:person.id}});
    }, () => { confirm(undefined); reveal(""); mark(false); });
  }
  function add() {
    if (!editable || failed[role] || (both && (external || failed.entry || failed.desk))) return;
    void act(async () => {
      if (role === "entry" || both) await api.post(staffPath, {params:{path:{id}},body:{email:email.trim()}});
      if (both && mounted.current) { combine(false); assign("desk"); partialGrant(true); }
      if ((role === "desk" || both) && mounted.current) {
        try {
          await api.post(commands, {
            params: { path: { eventId: id } },
            body: { action: "staff", email: email.trim(), role: lead ? "supervisor" : "operator" },
          });
        } catch (error) {
          // A combined grant may already have assigned scanner access.
          if (both && mounted.current) refresh(n => n + 1);
          throw error;
        }
      }
    }, () => { apply({}); go("team"); });
  }
  function create() {
    if (!valid || !label.trim() || !editable || failed.entry || !preview) return;
    void act(async () => {
      const result = await api.post(linkPath, {params:{path:{id}},body:{label:label.trim(), startsAt, endsAt}});
      if (!result.url) throw new Error("MISSING_LINK");
      if (mounted.current) reveal(result.url);
    }, () => review(false));
  }
  const action = (label: string, run: () => void, disabled = false) =>
    <button type="button" className={s.action} data-testid={"studio-" + label} onClick={run} disabled={disabled || busy || !members}>
      {label === "addTeammate" ? <UserPlus size={20}/> : label === "gateCopy" ? <Copy size={18}/> : <ScanLine size={19}/>}{t(label)}
    </button>;
  const issue = error && <p role="alert">{partial?ui.partial:t("teamFailure")}</p>;
  const footer = panel === "team" ? editable && roles.some(key => !failed[key]) && action("addTeammate", () => go("member")) :
    panel === "member" ? action("addTeammate", add, !editable || failed[role] || !/^\S+@\S+\.\S+$/.test(email.trim())) :
      link ? action(copied ? "gateCopied" : "gateCopy", () => {
        if (!navigator.clipboard) { fail(true); return; }
        void navigator.clipboard.writeText(link).then(() => mark(true), () => fail(true));
      }) :
        editable && action(preview ? "gateMake" : "gatePreview", preview ? create : () => review(true), !valid || !label.trim() || failed.entry || failed.gate);
  const confirmation=remove && <ModalFrame open onClose={() => confirm(undefined)} label={t("memberRemove")} dismissible={!busy} sheet>
    <ModalHeader title={t("memberRemove")} onClose={() => confirm(undefined)} disabled={busy}/>
    <div className={s.dialog}><p>{t(remove.role === "gate" ? "gateRevoke" : "memberConfirm", {name:remove.name})}</p>
      {issue}{action("memberRemove", () => revoke(remove))}</div>
  </ModalFrame>;
  const feedback=<>
    {!members && <RequestProgress/>}
    {members && (failed.entry || failed.desk || failed.gate) && <RequestError onRetry={() => refresh(n => n+1)} />}
    {!remove && issue}
  </>;
  const form=desktop && panel==="team" ? null : <EventTool id="team" title={title} event={event} exit={exit} busy={busy} footer={footer}
    embedded={desktop} dialog dirty={!!email || (!!label && !link && !preview)}
    control={panel === "team" && <OperationsFilters id="studio-role-filter" title={title}
      className={s.circle} groups={groups} values={filter} onApply={apply} />}>
    {feedback}
    {panel === "team" ? <>
      {selected.length > 0 && <div className={filters.chips} style={{ paddingTop: 0 }}>
        {selected.map(({ label, key }) => <button key={key} type="button" aria-label={t("filter.remove", { label })}
          onClick={() => apply(changeStudioFilter(filter, key, ""))}>{label}<X size={15} aria-hidden /></button>)}
        <button type="button" onClick={() => apply({})}>{local("clearAll")}</button>
      </div>}
      {roles.filter(key => !filter.role || key === filter.role).map(key => {
        const people = members?.filter(item => item.role === key && matchesTeamMember(item, filter));
        return <section key={key}><h2>{key === "entry" ? t("entryRole") : local("cloakroom")}
          {key === "entry" && members && !failed.entry && <button type="button" data-testid="studio-gate" onClick={() => go("gate")}>{t("gateLink")}</button>}
        </h2>
          {people && !people.length && !failed[key] && <p>{t(filter.availability ? "filter.noResults" : "unassigned")}</p>}
          {people?.map(item => <button type="button" key={item.id} className={s.row} disabled={busy}
            data-testid={"studio-member-" + key} onClick={() => {fail(false);confirm(item);}}>
            <b>{item.name.slice(0,2)}</b><div>{item.name}<small>{t(key === "entry" ? "gateCamera" : item.supervisor ? "deskLead" : "deskRole")}</small></div>
            <span className={s.presence} data-online={item.online}>
              {typeof item.online === "boolean" ? t(teamStatus(item.online)) : <><span aria-hidden>—</span><span className="sr-only">{t("teamUnknown")}</span></>}
              <span className="sr-only">{t("memberRemove")}</span><ChevronRight size={14} aria-hidden />
            </span>
          </button>)}
        </section>;
      })}
    </> : panel === "member" ? <>
      <label>{t("memberEmail")}<input type="email" autoComplete="off" disabled={busy||partial} value={email} onChange={e => contact(e.target.value)} maxLength={254}/></label>
      {desktop?<section><h2>{ui.eventAccess}</h2>
        <StudioChoice value={both?"both":role} placeholder={ui.eventAccess} disabled={busy || partial} testId="team-role-picker"
          options={[...roles.filter(key=>!failed[key]).map(key=>({value:key,label:key==="entry"?t("scans"):local("cloakroom")})),
            ...(!external && !failed.entry && !failed.desk ? [{value:"both",label:ui.both}] : [])]}
          onChange={value=>{combine(value==="both");assign(value==="entry"?"entry":"desk");}}/>
      </section>:<section><h2>{t("teamAssignment")}</h2><div className={s.choices}>
        {roles.map(key => <button type="button" key={key} aria-pressed={role === key} disabled={busy || failed[key]}
          onClick={() => assign(key)} data-testid={"studio-role-" + key}>{key === "entry" ? t("entryRole") : local("cloakroom")}</button>)}
      </div></section>}
      {role === "desk" && <><div className={s.choices}>{[false,true].map(value =>
        <button type="button" key={String(value)} aria-pressed={lead === value} disabled={busy} onClick={() => supervise(value)}
          data-testid={value ? "studio-lead" : "studio-operator"}>{t(value ? "deskLead" : "deskRole")}</button>)}</div><p>{t("roleHint")}</p></>}
    </> : <>
      {link ? <p role="status">{t("gateOnce")}</p> : editable && <>
        <label>{t("gateLabel")}<input value={label} maxLength={100} data-testid="studio-gate-title"
          readOnly={preview} disabled={busy} onChange={e => name(e.target.value)} /></label>
        <StudioWhen id="gateFrom" label={t("gateFrom")} value={start} disabled={busy || preview} onChange={setStart}/>
        <StudioWhen id="gateUntil" label={t("gateUntil")} value={end} disabled={busy || preview} onChange={setEnd}/>
        {!valid && <p role="alert">{t("gateTimeError")}</p>}
      </>}
      {editable && <><section><h2>{t("gateSummary")}</h2><div className={s.box}>
        {[ScanLine, Wallet, Shirt].map((Icon,index) => <div key={index} className={s.row}>
          <Icon /><div>{index === 0 ? t("gateCamera") : index === 1 ? t("gateFinance") : local("cloakroom")}</div>
          <small>{t(index ? "gateDeny" : "gateAllow")}</small></div>)}
      </div></section><p>{t("gateHint")}</p></>}
      {!preview && !!access.length && <div>{access.map(item => {
        const state = item.revokedAt ? "gateRevoked" : Date.parse(item.endsAt) <= Date.now() ? "gatePast" : undefined;
        return <button type="button" className={s.row} key={item.id} data-testid="studio-access" disabled={busy || !!state}
          onClick={() => {fail(false);confirm({role:"gate",id:item.id,name:item.label});}}>
          <div>{item.label}<small>{new Date(item.startsAt).toLocaleString()} – {new Date(item.endsAt).toLocaleString()}</small></div>
          <span>{t(state || "memberRemove")}</span></button>;
      })}</div>}
    </>}
    {confirmation}
  </EventTool>;
  if(!desktop)return form;
  return <DesktopTeam event={event} members={members} busy={busy} failed={failed} feedback={panel==="team"?feedback:null}
    gate={members&&!external&&!failed.entry?()=>go("gate"):undefined}
    add={members&&editable&&roles.some(key=>!failed[key])?()=>go("member"):undefined}
    revoke={person=>{fail(false);confirm(person);}}>
    {form}
    {panel==="team" && confirmation}
  </DesktopTeam>;
}

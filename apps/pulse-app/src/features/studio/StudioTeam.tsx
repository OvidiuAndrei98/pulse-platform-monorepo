"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { Copy, ScanLine, Shirt, SlidersHorizontal, UserPlus, Wallet, X } from "lucide-react";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { dashboardEventCapabilities } from "@packages/app-core/events/dashboardEvents";
import type { Event } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { toDateTimeLocal, type ScannerAccess } from "@/features/scanner/useTicketValidation.contracts";
import { entryLink, manageLink, reportLink } from "./edition";
import { EventTool, OwnedEvent } from "./EventTool";
import s from "./tool.module.css";
import filters from "./events.module.css";

type Role = "entry" | "desk";
type Member = { id: string; name: string; role: Role; supervisor?: boolean };
type Removal = Member | { id: string; name: string; role: "gate" };
type Panel = "team" | "member" | "gate";
const staffPath = "/dashboard/ticket-validation/events/{id}/staff";
const linkPath = "/dashboard/ticket-validation/events/{id}/quick-access";
const commands = "/wardrobe/events/{eventId}/commands";

export function StudioTeam() {
  return <OwnedEvent>{event => <Team key={event.id} event={event} />}</OwnedEvent>;
}

function Team({ event }: {event: Event}) {
  const { t } = useTranslation(undefined, {keyPrefix: "studioFlow"});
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
  const [panel, show] = useState<Panel>("team");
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
  const [filter, apply] = useState<Role | "">("");
  const [draft, choose] = useState<Role | "">();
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
  const pendingCount = members?.filter(item => !draft || draft === item.role).length || 0;
  const slot = panel === "gate";
  useEffect(() => {
    mounted.current = true;
    const update = () => { if (!document.hidden) refresh(n => n + 1); };
    document.addEventListener("visibilitychange", update);
    return () => { mounted.current = false; document.removeEventListener("visibilitychange", update); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setMembers(undefined);
    setAccess([]);
    const entry: Promise<ReadableSchema<"ValidationStaffResponse">[]> = external ? Promise.resolve([]) :
      api.get(staffPath, {params:{path:{id}}, signal, cache:"no-store"});
    const desk: Promise<ReadableSchema<"WardrobeStaff">[]> = api.get("/wardrobe/events/{eventId}", {params:{path:{eventId:id},query:{includeAudit:false}}, signal, cache:"no-store"})
      .then(data => {
        if (!data.canManage || data.eventId !== id) throw new Error("INVALID_DESK");
        return data.staff || [];
      });
    const gates = !slot || external ? Promise.resolve([]) : api.get(linkPath, {params:{path:{id}}, signal, cache:"no-store"});
    void Promise.allSettled([entry, desk, gates]).then(([a,b,c]) => {
      if (signal.aborted) return;
      setFailed({entry:a.status === "rejected", desk:b.status === "rejected", gate:c.status === "rejected"});
      setMembers([
        ...(a.status === "fulfilled" ? a.value.map(p => ({id:p.id, name:p.username || p.email, role:"entry" as const})) : []),
        ...(b.status === "fulfilled" ? b.value.map(p => ({id:p.id, name:p.name, role:"desk" as const, supervisor:p.role === "supervisor"})) : []),
      ]);
      if (c.status === "fulfilled") setAccess(c.value);
    });
    return () => controller.abort();
  }, [api, id, external, retry, slot]);

  function go(next: Panel) {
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
    if (panel !== "team") return go("team");
    router.push(from === "event" ? manageLink(id, "studio-events") : from === "scans" ? reportLink(id, "scans") :
      from === "scan" ? entryLink(id, "scan") : "/studio");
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
    if (!editable || failed[role]) return;
    void act(() => role === "entry" ? api.post(staffPath, {params:{path:{id}},body:{email:email.trim()}}) :
      api.post(commands,{params:{path:{eventId:id}},body:{action:"staff",email:email.trim(),role:lead ? "supervisor" : "operator"}}),
      () => { apply(""); go("team"); });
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
  const issue = error && <p role="alert">{t("teamFailure")}</p>;
  const footer = panel === "team" ? editable && roles.some(key => !failed[key]) && action("addTeammate", () => go("member")) :
    panel === "member" ? action("addTeammate", add, !editable || failed[role] || !/^\S+@\S+\.\S+$/.test(email.trim())) :
      link ? action(copied ? "gateCopied" : "gateCopy", () => {
        if (!navigator.clipboard) { fail(true); return; }
        void navigator.clipboard.writeText(link).then(() => mark(true), () => fail(true));
      }) :
        editable && action(preview ? "gateMake" : "gatePreview", preview ? create : () => review(true), !valid || !label.trim() || failed.entry || failed.gate);
  return <EventTool id="team" title={title} event={event} exit={exit} busy={busy} footer={footer}
    control={panel === "team" && roles.length > 1 && <button className={s.circle} type="button" onClick={() => choose(filter)}
      data-testid="studio-role-filter" aria-label={local("filters")} aria-pressed={!!filter}><SlidersHorizontal size={20}/></button>}>
    {!members && <RequestProgress />}
    {members && (failed.entry || failed.desk || failed.gate) && <RequestError onRetry={() => refresh(n => n+1)} />}
    {!remove && issue}
    {panel === "team" ? <>
      {filter && <button type="button" className="flex items-center gap-2" onClick={() => apply("")}>{local("clearAll")}<X size={16}/></button>}
      {roles.filter(key => !filter || key === filter).map(key => {
        const people = members?.filter(item => item.role === key);
        return <section key={key}><h2>{key === "entry" ? t("entryRole") : local("cloakroom")}
          {key === "entry" && members && !failed.entry && <button type="button" data-testid="studio-gate" onClick={() => go("gate")}>{t("gateLink")}</button>}
        </h2>
          {people && !people.length && !failed[key] && <p>{t("unassigned")}</p>}
          {people?.map(item => <button type="button" key={item.id} className={s.row} disabled={busy}
            data-testid={"studio-member-" + key} onClick={() => {fail(false);confirm(item);}}>
            <b>{item.name.slice(0,2)}</b><div>{item.name}<small>{t(key === "entry" ? "gateCamera" : item.supervisor ? "deskLead" : "deskRole")}</small></div>
            <span>{t("memberRemove")}</span>
          </button>)}
        </section>;
      })}
    </> : panel === "member" ? <>
      <label>{t("memberEmail")}<input type="email" autoComplete="off" disabled={busy} value={email} onChange={e => contact(e.target.value)} maxLength={254}/></label>
      <section><h2>{t("teamAssignment")}</h2><div className={s.choices}>
        {roles.map(key => <button type="button" key={key} aria-pressed={role === key} disabled={busy || failed[key]}
          onClick={() => assign(key)} data-testid={"studio-role-" + key}>{key === "entry" ? t("entryRole") : local("cloakroom")}</button>)}
      </div></section>
      {role === "desk" && <><div className={s.choices}>{[false,true].map(value =>
        <button type="button" key={String(value)} aria-pressed={lead === value} disabled={busy} onClick={() => supervise(value)}
          data-testid={value ? "studio-lead" : "studio-operator"}>{t(value ? "deskLead" : "deskRole")}</button>)}</div><p>{t("roleHint")}</p></>}
    </> : <>
      {link ? <p role="status">{t("gateOnce")}</p> : editable && <>
        <label>{t("gateLabel")}<input value={label} maxLength={100} data-testid="studio-gate-title"
          readOnly={preview} disabled={busy} onChange={e => name(e.target.value)} /></label>
        <div className={s.choices}>
          <label>{t("gateFrom")}<input type="datetime-local" value={start} readOnly={preview} disabled={busy} onChange={e => setStart(e.target.value)} /></label>
          <label>{t("gateUntil")}<input type="datetime-local" value={end} readOnly={preview} disabled={busy} onChange={e => setEnd(e.target.value)} /></label>
        </div>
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
    {remove && <ModalFrame open onClose={() => confirm(undefined)} label={t("memberRemove")} dismissible={!busy} sheet>
      <ModalHeader title={t("memberRemove")} onClose={() => confirm(undefined)} disabled={busy}/>
      <div className={s.dialog}><p>{t(remove.role === "gate" ? "gateRevoke" : "memberConfirm", {name:remove.name})}</p>
        {issue}{action("memberRemove", () => revoke(remove))}</div>
    </ModalFrame>}
    {draft !== undefined && <ModalFrame open onClose={() => choose(undefined)} sheet label={local("filters")} className={filters.sheet}>
      <div className={filters.handle} />
      <header>
        <button type="button" aria-label={local("back")} onClick={() => choose(undefined)}><X size={20}/></button>
        <h2>{local("filters")}<small>{title}</small></h2>
        <button type="button" onClick={() => choose("")}>{local("reset")}</button>
      </header>
      <div className={filters.groups}><fieldset><legend>{t("teamAssignment")}</legend>
        <div>{(["", ...roles] as const).map(key => <button type="button" aria-pressed={draft === key}
          onClick={() => choose(key)} key={key}>{key === "entry" ? t("entryRole") : key === "desk" ? local("cloakroom") : local("allRoles")}</button>)}</div>
      </fieldset></div>
      <footer>
        <button type="button" disabled={!pendingCount && !!draft} onClick={() => {apply(draft);choose(undefined);}}>
          {pendingCount ? t("filter.show", {count:pendingCount}) : draft ? local("noResults") : local("clearAll")}
        </button>
      </footer>
    </ModalFrame>}
  </EventTool>;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { ScanLine, Shirt, UserPlus } from "lucide-react";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { dashboardEventCapabilities } from "@packages/app-core/events/dashboardEvents";
import { startVisiblePolling } from "@/lib/visiblePolling";
import type { Event } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { wallTime, venueTime } from "@packages/app-core/events/dateTimeValues";
import { toDateTimeLocal, type ScannerAccess } from "@/features/scanner/useTicketValidation.contracts";
import { editionParent, entryLink, reportLink, returnToEdition } from "./edition";
import { EventTool, OwnedEvent } from "./EventTool";
import { gateLabel } from "@packages/app-core/studio/phoneEvent";
import { DesktopTeam } from "./DesktopTeam";
import { TeamMemberAccess } from "./TeamMemberAccess";
import { desktopCopy, toggleTeamRole, type Assignment as Member, type TeamRole as Role } from "@packages/app-core/studio/desktopEvent";
import { useStudioDesktop } from "./useStudioDesktop";
import { GateAccess } from "./GateAccess";
import { ActionButton } from "@/components/ui/ActionButton";
import choice from "./choice.module.css";
import s from "./tool.module.css";

type Gate = { id: string; name: string; role: "gate" };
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

  const [partial,partialGrant]=useState(false);
  const api = ApiClient.instance;
  const router = useRouter();
  const params = useSearchParams();
  const from = params.get("from");
  const id = event.id;
  const external = !!event.externalTicketUrl;
  const editable = dashboardEventCapabilities(event, Date.now()).editable && ["published","scheduled"].includes(event.status);
  const [members, setMembers] = useState<Member[]>();
  const [access, setAccess] = useState<ScannerAccess[]>();
  const [failed, setFailed] = useState({entry: false, desk: false, gate: false});
  const [retry, refresh] = useState(0);
  const section = from === "entry-settings" && !external && !desktop ? params.get("section") : null;
  const addMember = !desktop && editable && from === "event" && params.get("section") === "add-member";
  const [panel, show] = useState<Panel>(section === "temporary" ? "gate" : addMember ? "member" : "team");
  const [grant, assign] = useState<Role[]>([]);
  const both = grant.length === 2;
  const grantReady = editable && grant.length > 0 && grant.every(key => !failed[key] && !(external && key === "entry"));
  const [lead, supervise] = useState(false);
  const [email, contact] = useState("");
  const [label, name] = useState("");
  const pickerTime = desktop ? toDateTimeLocal : wallTime;
  const [start, setStart] = useState(pickerTime(event.startTime));
  const [end, setEnd] = useState(pickerTime(event.endTime));
  const [link, reveal] = useState("");
  const [copied, mark] = useState(false);
  const [dialog, setDialog] = useState<Gate | { role: "member"; id: string }>();
  const [busy, lock] = useState(false);
  const [error, fail] = useState(false);
  const latch = useRef(false);
  const copyRevision = useRef(0);
  const mounted = useRef(false);
  const roles: Role[] = external ? ["desk"] : ["entry", "desk"];
  const title = t(panel === "team" ? "edition.team" : panel === "member" ? "addTeammate" : "gateTemporary");
  const wireDate = (value: string, original: string) => {
    if (!desktop) return venueTime(value, original);
    return value === toDateTimeLocal(original) ? original : new Date(value).toJSON();
  };
  const startsAt = wireDate(start, event.startTime);
  const endsAt = wireDate(end, event.endTime);
  const valid = !!startsAt && !!endsAt && Date.parse(startsAt) >= Date.parse(event.startTime) &&
    Date.parse(endsAt) <= Date.parse(event.endTime) && Date.parse(startsAt) < Date.parse(endsAt) && Date.parse(endsAt) > Date.now();
  const [history, showHistory] = useState(params.get("tab") === "links" || section === "temporary");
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
    if (!external) {
      // The links badge should not delay the member list.
      void api.get(linkPath, {params:{path:{id}}, signal, cache:"no-store"}).then(data => {
        if (signal.aborted) return;
        setAccess(data);
        setFailed(previous => ({...previous, gate:false}));
      }, () => {
        if (signal.aborted) return;
        setAccess(undefined);
        setFailed(previous => ({...previous, gate:true}));
      });
    }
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
      const [a,b] = await Promise.allSettled([entry, desk]);
      loading = false;
      if (signal.aborted) return;
      setFailed(previous => ({...previous, entry:a.status === "rejected", desk:b.status === "rejected"}));
      setMembers([
        ...(a.status === "fulfilled" ? a.value.map(p => ({id:p.id, name:p.username || p.email, role:"entry" as const, online:p.online})) : []),
        ...(b.status === "fulfilled" ? b.value.map(p => ({id:p.id, name:p.name, role:"desk" as const, supervisor:p.role === "supervisor", online:p.online})) : []),
      ]);
      return a.status === "fulfilled" && b.status === "fulfilled";
    }
    void load();
    const stop = watchTeam ? startVisiblePolling(load, 30_000) : undefined;
    return () => { stop?.(); controller.abort(); };
  }, [api, id, external, retry, watchTeam]);

  function go(next: Panel) {
    copyRevision.current++;
    partialGrant(false);
    show(next);
    setDialog(undefined);
    assign([]);
    supervise(false);
    contact(""); name(""); reveal(""); mark(false); fail(false);
    setStart(pickerTime(event.startTime));
    setEnd(pickerTime(event.endTime));
  }
  function exit() {
    if (busy) return;
    if (panel !== "team" && section !== "temporary") return go("team");
    const back = editionParent(id, params) ?? (from === "scans" ? reportLink(id, "scans") :
      from === "scan" ? entryLink(id, "scan") : "/studio");
    returnToEdition(router, back);
  }
  async function act(run: () => Promise<unknown>, done?: () => void) {
    if (latch.current || !members) return;
    latch.current = true;
    lock(true);
    fail(false);
    try {
      await run();
      if (mounted.current) { done?.(); refresh(n => n + 1); }
    } catch { if (mounted.current) fail(true); }
    finally { latch.current = false; if (mounted.current) lock(false); }
  }
  function revoke(person: Member | Gate) {
    void act(() => {
      if (person.role === "gate") return api.delete("/dashboard/ticket-validation/events/{id}/quick-access/{accessId}", {params:{path:{id,accessId:person.id}}});
      if (person.role === "entry") return api.delete("/dashboard/ticket-validation/events/{id}/staff/{userId}", {params:{path:{id,userId:person.id}}});
      return api.post(commands, {params:{path:{eventId:id}},body:{action:"remove-staff",userId:person.id}});
    }, () => { setDialog(undefined); reveal(""); mark(false); });
  }
  function add() {
    if (!grantReady) return;
    void act(async () => {
      if (grant.includes("entry")) await api.post(staffPath, {params:{path:{id}},body:{email:email.trim()}});
      if (both && mounted.current) { assign(["desk"]); partialGrant(true); }
      if (grant.includes("desk") && mounted.current) {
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
    }, () => { go("team"); });
  }
  function create() {
    if (link || !valid || !label.trim() || !editable || external || !access || failed.entry || failed.gate) return;
    void act(async () => {
      const result = await api.post(linkPath, {params:{path:{id}},body:{label:label.trim(), startsAt, endsAt}});
      if (!result.url) throw new Error("MISSING_LINK");
      if (mounted.current) reveal(result.url);
    });
  }
  async function copyLink() {
    const revision = ++copyRevision.current;
    fail(false);
    mark(false);
    try {
      await navigator.clipboard.writeText(link);
      if (mounted.current && revision === copyRevision.current) mark(true);
    } catch {
      if (mounted.current && revision === copyRevision.current) fail(true);
    }
  }
  const action = (label: string, run: () => void, disabled = false) =>
    <button type="button" className={s.action} data-testid="team-grant" onClick={run} disabled={disabled || busy || !members}>
      <UserPlus size={20}/>{t(label)}
    </button>;
  const issue = error && <p role="alert">{partial ? ui.partial : panel !== "gate" ? t("teamFailure") :
    t(dialog ? "gateRemoveError" : link ? "gateClipboard" : "gateFailure")}</p>;
  const footer = panel === "team" ? null :
    panel === "member" ? action("addTeammate", add, !grantReady || !/^\S+@\S+\.\S+$/.test(email.trim())) :
      null;
  const inspect = (id: string) => { fail(false); setDialog({ role: "member", id }); };
  const confirmation = dialog?.role === "member" ? (
    <TeamMemberAccess id={dialog.id} eventTitle={event.title} rows={members}
      partial={failed.entry || failed.desk} error={error} busy={busy}
      onClose={() => { setDialog(undefined); fail(false); }} onRevoke={revoke} />
  ) : dialog && <ModalFrame open onClose={() => setDialog(undefined)} label={t("memberRemove")} dismissible={!busy} sheet className={choice.sheet}>
    <ModalHeader title={t("memberRemove")} onClose={() => setDialog(undefined)} disabled={busy}/>
    <div className={s.dialog}><p>{t("gateRevoke", {name:dialog.name})}</p>
      {issue}<ActionButton tone="danger" data-testid="studio-memberRemove" busy={busy} onClick={() => revoke(dialog)}>
        {t("memberRemove")}</ActionButton></div>
  </ModalFrame>;
  const feedback=<>
    {!members && (desktop || panel!=="team") && <RequestProgress/>}
    {members && (failed.entry || failed.desk || ((history || panel === "gate") && failed.gate)) && <RequestError onRetry={() => refresh(n => n+1)} />}
    {!dialog && issue}
  </>;
  const confirmLink = (item: { id: string; label: string }) => {
    fail(false);
    setDialog({ role: "gate", id: item.id, name: desktop?item.label:gateLabel(item,access??undefined) });
  };
  const form = panel !== "team" && <EventTool id="team" title={title} event={event} exit={exit} busy={busy} footer={footer}
    embedded sheet={!desktop} dialog dirty={!!email || (!!label && !link)}>
    {feedback}
    {panel === "member" ? <>
      <label>{t("memberEmail")}<input data-testid="flow-member-email" type="email" autoComplete="off" disabled={busy||partial} value={email} onChange={e => contact(e.target.value)} maxLength={254}/></label>
      <fieldset className={s.permissions} disabled={busy || partial}>
        <legend>{ui.eventAccess}</legend>
        <p>{t("chooseRoles")}</p>
        {roles.map(key => {
          const Icon = key === "entry" ? ScanLine : Shirt;
          return <label key={key}>
            <Icon size={21} />
            <strong>{t(key === "entry" ? "scans" : "wardrobe")}</strong>
            <input type="checkbox" checked={grant.includes(key)} disabled={failed[key]} data-testid={"studio-role-" + key}
              onChange={() => { assign(current => toggleTeamRole(current, key)); if (key === "desk") supervise(false); }} />
          </label>;
        })}
      </fieldset>
      {grant.includes("desk") && <><div className={s.choices}>{[false,true].map(value =>
        <button type="button" key={String(value)} aria-pressed={lead === value} disabled={busy} onClick={() => supervise(value)}
          data-testid={value ? "studio-lead" : "studio-operator"}>{t(value ? "deskLead" : "deskRole")}</button>)}</div><p>{t("roleHint")}</p></>}
    </> : <GateAccess editable={editable} busy={busy} valid={valid}
      disabled={!members || !access || failed.entry || failed.gate} label={label}
      start={link && !desktop ? startsAt : start} end={link && !desktop ? endsAt : end}
      created={!!link} copied={copied} entries={desktop || section==="temporary" ? access ?? [] : []}
      onLabel={name} onStart={setStart} onEnd={setEnd} onCreate={create} onCopy={copyLink}
      onReset={() => go("gate")} onRevoke={confirmLink} />}
    {confirmation}
  </EventTool>;
  return <DesktopTeam back={exit} event={event} members={members} busy={busy} failed={failed} feedback={panel==="team"?feedback:null}
    gate={members && !external && !failed.entry ? () => go("gate") : undefined}
    showHistory={showHistory} history={history}
    links={access} onRevoke={confirmLink} editable={editable}
    add={members&&editable&&roles.some(key=>!failed[key])?()=>go("member"):undefined}
    inspect={inspect}>
    {form}
    {panel==="team" && confirmation}
  </DesktopTeam>;
}

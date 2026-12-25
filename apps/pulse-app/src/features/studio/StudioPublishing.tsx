"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ArrowRight, Clock, ImagePlus, Send, Trash2, TriangleAlert } from "lucide-react";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import type { EventCancellationRequest } from "@/core/DataProvider";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import type { ManagementPart } from "./StudioManage";
import { EventTool } from "./EventTool";
import { eventLabel, useStudio } from "./StudioWorkspace";
import s from "./tool.module.css";
import settings from "@/components/profile/ProfileSettings.module.css";
import { cancellationInput, phoneCopy } from "@packages/app-core/studio/phoneEvent";

type Update = ReadableSchema<"OrganizerEventUpdateResponse">;

function Poster({image,title,subtitle}: {image?: string; title: string; subtitle?: string}) {
  return <div className={s.poster}>
    {image && <img src={image} alt="" />}
    <strong>{title}</strong>
    <p>{subtitle}</p>
  </div>;
}

export function StudioUpdates({event, busy, setBusy, readOnly, extra, exit, embedded}: ManagementPart) {
  const { t } = useTranslation(undefined, {keyPrefix:"studioFlow"});
  const { t: copy } = useTranslation(undefined, {keyPrefix:"organizerUpdates"});
  const { user } = useStudio();
  const id = event.id;
  const organizer = user.properties.id;
  const {i18n}=useTranslation();
  const words=phoneCopy(i18n.language.startsWith("ro"));
  const [transferred, cache] = useState("");
  const [uncertain, reconcile] = useState(false);
  const [updates, setUpdates] = useState<Update[]>();
  const [all, setAll] = useState<Update[]>([]);
  const [failed, setFailed] = useState(false);
  const [error, fail] = useState("");
  const [retry, refresh] = useState(0);
  const [adding, add] = useState(false);
  const [file, choose] = useState<File>();
  const [image, preview] = useState("");
  const [caption, write] = useState("");
  const [removal, ask] = useState<Update>();
  const input = useRef<HTMLInputElement>(null);
  const latch = useRef(false);
  const [now, tick] = useState(Date.now);
  const count = all.filter(item => Date.parse(item.expiresAt) > now).length;
  const active = updates?.filter(item => item.eventId === id && Date.parse(item.expiresAt) > now);
  const allowed = !readOnly && event.status === "published" && Date.parse(event.endTime) > now;
  const limits = (signal?: AbortSignal): Promise<Update[]> => ApiClient.instance.get("/organizers/{id}/updates",
    {params:{path:{id:organizer}}, signal, cache:"no-store"});
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setFailed(false);
    void Promise.all([
      ApiClient.instance.get("/events/{id}/updates", {params:{path:{id}}, signal, cache:"no-store"}), limits(signal),
    ]).then(([rows, total]) => {
      if (signal.aborted) return;
      setUpdates(rows ?? []);
      setAll(total ?? []);
      // A lost POST response is resolved only by fresh reads of both resources.
      if (uncertain) {
        if (rows?.some((row: Update) => row.eventId === id && row.imageUrl === transferred)) reset();
        else reconcile(false);
      }
    }).catch(() => { if (!signal.aborted) setFailed(true); });
    const timer = setInterval(() => tick(Date.now()), 30000);
    const focus = () => { if (!document.hidden) refresh(n => n+1); };
    document.addEventListener("visibilitychange",focus);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange",focus); };
  },[id, organizer, retry]);
  useEffect(() => {
    if (!file) { preview(""); return; }
    const url = URL.createObjectURL(file);
    preview(url);
    return () => URL.revokeObjectURL(url);
  },[file]);
  function reset() { cache(""); reconcile(false); add(false); choose(undefined); write(""); ask(undefined); fail(""); }
  async function submit() {
    if (busy || latch.current || !allowed || failed) return;
    if (!adding) {
      if (!embedded) return input.current?.click();
      return add(true);
    }
    if (!embedded && uncertain) {
      refresh(n=>n+1);
      return;
    }
    if (!file || !image) return input.current?.click();
    latch.current = true;
    setBusy(true);
    fail("");
    try {
      const current = (await limits()) ?? [];
      setAll(current);
      if (current.filter(item => Date.parse(item.expiresAt) > Date.now()).length >= 3) {
        if (embedded) fail(t("uLimitReached"));
        return;
      }
      if (Date.parse(event.endTime) <= Date.now()) { fail(copy("unavailable")); return; }
      let url=transferred;
      if (!url) {
        try { url=(await user.uploadOrganizerUpdateImage(file)).url; }
        catch { fail(embedded ? copy("publishFailed") : words.upload); return; }
        if (!embedded) {
          cache(url);
          if (error === words.upload) return;
        }
      }
      if (!embedded && Date.parse(event.endTime) <= Date.now()) { fail(copy("unavailable")); return; }
      try { await user.createEventUpdate(id,{ imageUrl:url, caption:caption.trim() || undefined }); }
      catch (error) {
        if (!embedded) reconcile(true);
        throw error;
      }
      reset();
    } catch { fail(copy("publishFailed")); }
    finally { latch.current = false; setBusy(false); refresh(n => n+1); }
  }
  async function remove() {
    if (busy || latch.current || !removal || readOnly) return;
    latch.current = true;
    setBusy(true);
    try { await user.deleteEventUpdate(id,removal.id); reset(); }
    catch { fail(copy("deleteFailed")); }
    finally { latch.current = false; setBusy(false); refresh(n => n+1); }
  }
  const action = allowed && !failed && !!updates && <button className={s.action} type="button" disabled={busy || (!uncertain && count >= 3)}
    onClick={submit} data-testid="studio-publish">
    {image ? <Send size={20}/> : <ImagePlus size={20}/>}{uncertain ? t("retry") : !adding ? t("uNew") : error===words.upload ? words.retry : image ? copy("publish") : t("uPhoto")}
  </button>;
  return <EventTool event={event} id="manage" busy={busy} extra={extra} exit={adding ? reset : exit}
    embedded={embedded} dialog={adding} dirty={!!image || !!caption}
    title={t(adding ? image ? "uPreview" : "uNew" : "mUpdates")} footer={action}>
    <input ref={input} hidden disabled={busy} type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
        const selected = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (!selected) return;
        const valid = selected.size > 0 && selected.size <= 2 * 1024 * 1024 && ["image/jpeg","image/png","image/webp"].includes(selected.type);
        if (valid || embedded) { choose(valid ? selected : undefined); cache(""); add(true); }
        fail(valid ? "" : words.invalid);
      }}/>
    {failed ? <RequestError onRetry={() => refresh(n=>n+1)} /> : !updates ? <RequestProgress/> : adding ? <>
      <button type="button" className={embedded ? s.photo : settings.surface+" "+s.photo} onClick={() => input.current?.click()} disabled={busy || uncertain} aria-label={image ? words.replace : t("uPhoto")}>
        {image ? embedded ? <Poster image={image} title={event.title} subtitle={caption}/> :
          <img className={s.previewPhoto} src={image} alt={event.title}/> : <><ImagePlus size={38}/><strong>{t("uPhoto")}</strong><p>{t("uRules")}</p></>}
      </button>
      {!embedded && image && <button className={s.replacePhoto} disabled={busy||uncertain} onClick={()=>input.current?.click()}>{words.replace}</button>}
      <label>{t("uCaption")}<input type="text" maxLength={embedded?160:undefined} value={caption} disabled={busy||uncertain} onChange={e=>write(embedded?e.target.value:Array.from(e.target.value).slice(0,160).join(""))}
        placeholder={copy("captionPlaceholder")} /></label>
      <p>{embedded ? caption.length : Array.from(caption).length} / 160　·　{t("uDuration")}</p>
    </> : embedded ? <>
      {active?.map(item=><div key={item.id} className={s.box}>
        <div className={s.row}>
          <img alt="" src={item.imageUrl} width={50} height={50} style={{width:50,height:50,borderRadius:10,objectFit:"cover"}}/>
          <div>{item.caption || event.title}<small>{copy("expires",{time:formatEventDateShort(item.expiresAt)+" · "+formatEventTime(item.expiresAt)})}</small></div>
          {!readOnly && <button type="button" className={s.circle} aria-label={copy("delete")} disabled={busy} onClick={()=>ask(item)}><Trash2 size={17}/></button>}
        </div>
      </div>)}
      {!active?.length && <p>{copy("empty")}</p>}
      <p>{allowed ? t("uLimit") : copy("unavailable")} · {count} / 3</p>
    </> : <>
      <div className={settings.surface+" "+s.quota}>
      <h2>{words.global}<small>{count} / 3</small></h2>
      <div className={s.slots}>{[0,1,2].map(n => <span key={n} data-active={n < count}/>)}</div>
      <p>{allowed ? t("uLimit") : copy("unavailable")}</p></div>
      <h2>{words.here}<small>{active?.length}</small></h2>
      {!active?.length && <div className={settings.surface+" "+s.quota}>
        {event.bannerUrl && <Poster image={event.bannerUrl} title={event.title}/>}
        <p>{copy("empty")}</p>
      </div>}
      {active?.map(item => <section key={item.id}>
        <Poster image={item.imageUrl} title={event.title} subtitle={item.caption}/>
        <div className={settings.surface+" "+s.quota}>
          <div className={s.row}><Clock/><div>{copy("expires",{time:formatEventDateShort(item.expiresAt)+" · "+formatEventTime(item.expiresAt)})}</div>
            <small>{Math.ceil((Date.parse(item.expiresAt)-now)/60000)} min</small></div>
          {!readOnly && <button type="button" className={s.row} disabled={busy} onClick={() => ask(item)}><Trash2/>{copy("delete")}</button>}
        </div>
      </section>)}
    </>}
    {count >= 3 && <p>{t("uLimitReached")}</p>}
    {error && !removal && <p role="alert">{error}</p>}
    {removal && <ModalFrame open label={t("uRemove")} onClose={() => ask(undefined)} dismissible={!busy}>
      <ModalHeader title={t("uRemove")} onClose={() => ask(undefined)} disabled={busy}/>
      <div className={s.dialog}>{error && <p role="alert">{error}</p>}
        <button type="button" className={s.action} onClick={remove} disabled={busy}>{copy("delete")}</button></div>
    </ModalFrame>}
  </EventTool>;
}

function validEvidence(text: string) {
  if (!text.trim()) return true;
  try { const url = new URL(text.trim()); return url.protocol === "https:" && !url.username && !url.password; }
  catch { return false; }
}

export function StudioCancellation({event, busy, setBusy, readOnly, extra, exit, current, refresh, embedded}: ManagementPart & {
  current?: EventCancellationRequest | null; refresh(): void;
}) {
  const { t } = useTranslation(undefined, {keyPrefix:"studioFlow"});
  const { t: copy } = useTranslation();
  const { user } = useStudio();
  const {i18n}=useTranslation();
  const words=phoneCopy(i18n.language.startsWith("ro"));
  const [again, retry]=useState(false);
  const [uncertain, verify]=useState(false);
  const [request, created] = useState<EventCancellationRequest>();
  const [reason, write] = useState("");
  const [evidence, attach] = useState("");
  const [review, check] = useState(false);
  const [error, fail] = useState(false);
  const latch = useRef(false);
  const item = request ?? current;
  const processing = item && (item.status !== "rejected" || (!embedded && !again));
  const result = cancellationInput(reason,evidence);
  const valid = embedded ? reason.trim().length >= 10 && reason.length <= 4000 && validEvidence(evidence) : result.valid;
  async function resolveSubmission() {
    verify(true);
    fail(false);
    try {
      const confirmed=await user.getEventCancellationRequest(event.id);
      if (confirmed) {
        created(confirmed);
        retry(false);
        check(false);
        refresh();
      } else {
        fail(true);
        check(false);
      }
      verify(false);
    } catch { fail(true); }
  }
  async function recheck() {
    if (latch.current) return;
    latch.current=true;
    setBusy(true);
    try { await resolveSubmission(); }
    finally {latch.current=false;setBusy(false);}
  }
  async function submit() {
    if (busy || latch.current || processing || uncertain || readOnly || !valid) return;
    if (!review) return check(true);
    latch.current = true;
    setBusy(true);
    try {
      created(await user.requestEventCancellation(event.id, reason.trim(), evidence.trim() || undefined));
      check(false);
      refresh();
    } catch {
      if (embedded) { fail(true); refresh(); }
      else await resolveSubmission();
    }
    finally { latch.current = false; setBusy(false); }
  }
  const declined = item?.status==="rejected";
  const canRepeat = !embedded && declined && !!processing && !readOnly;
  const action = canRepeat ? <button className={s.action} type="button" data-testid="cancel-again" disabled={busy}
    onClick={()=>{retry(true);verify(false);fail(false);}}>{words.again}</button> :
    uncertain && !processing ? <button className={s.action} type="button" disabled={busy} onClick={recheck}>{t("retry")}</button> :
    processing || readOnly ? <button className={embedded?s.action:s.action+" "+s.secondary} type="button" onClick={exit}>{embedded?t("cBack"):words.backEvent}</button> :
    <button className={s.action} type="button" data-testid="studio-cancel-next" disabled={busy || !valid} onClick={submit}>
      {review ? <Send size={18}/> : <ArrowRight size={18}/>}{t(review ? "cSubmit" : "cReview")}
    </button>;
  return <EventTool event={event} id="manage" busy={busy} extra={extra} exit={review && !processing ? () => check(false) : again && !processing ? ()=>retry(false) : exit}
    phoneStep={!embedded && !processing ? words.progress(review?2:1) : undefined}
    embedded={embedded} dialog dirty={!processing && (embedded || !review) && (!!reason || !!evidence)}
    title={t(processing ? "mRequest" : review ? "cReview" : "mCancel")} footer={action}>
    {!embedded && !processing && <div className={s.slots} aria-hidden><span data-active/><span data-active={review}/></div>}
    {!embedded ? <div className={settings.surface+" "+s.compactEvent}>
      {event.bannerUrl && <img src={event.bannerUrl} alt=""/>}
      <div><strong>{event.title}</strong><p>{[event.locationName, new Date(event.startTime).toLocaleString(i18n.language.startsWith("ro")?"ro-RO":"en-GB",{timeZone:"Europe/Bucharest",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})].filter(Boolean).join(" · ")}</p>
      {review && event.stats?.totalTicketsSold!=null && <p>{copy("studioFlow.editor.sold",{count:event.stats.totalTicketsSold})}</p>}</div>
    </div> : <Poster image={event.bannerUrl} title={event.title} subtitle={review && event.stats?.totalTicketsSold != null ?
      formatEventDateShort(event.startTime)+" · "+copy("studioFlow.editor.sold",{count:event.stats.totalTicketsSold}) : eventLabel(event)} />}
    {processing && item ? <>
      {embedded ? <><h2>{copy("eventCancellation.status." + item.status)}</h2>
        <p>{item.reason}</p>{item.adminNote && <p>{item.adminNote}</p>}</> : <>
        <div className={settings.surface+" "+s.quota} data-status={item.status} role="status">
          <strong>{declined ? <TriangleAlert size={18}/> : <Clock size={18}/>}
            {declined ? words.declined : item.status==="pending" ? t("cPending") : t("mRequest")}
          </strong>
          <p>{copy("eventCancellation.status." + item.status)}</p>
        </div>
        {item.adminNote && <div className={settings.surface+" "+s.quota}><strong>{words.review}</strong><p>{item.adminNote}</p></div>}
        <div className={settings.surface+" "+s.quota}><strong>{words.reason}</strong><p>{item.reason}</p>
          {item.evidenceUrl && <p>{item.evidenceUrl}</p>}
        </div>
      </>}
      {(item.status === "refunding" || item.status === "failed") && <Link href="/dashboard/finance?view=refunds">{t("cFinance")}</Link>}
    </> : review ? <>
      {embedded ? <>
        <h2>{t("cReason").split(" · ")[0]}<button type="button" disabled={busy} onClick={() => check(false)}>{t("mEdit")}</button></h2>
        <p>{reason.trim()}</p>
        {evidence && <p>{evidence}</p>}
      </> : <>
        <div className={settings.surface+" "+s.quota}>
          <h2>{t("cReason").split(" · ")[0]}<button type="button" disabled={busy} onClick={()=>check(false)}>{words.change}</button></h2>
          <p>{reason.trim()}</p>{evidence.trim() && <p>{evidence.trim()}</p>}
        </div>
        <h2>{words.nextSteps}</h2>
      </>}
      <ol className={s.steps}>{[1,2,3].map(n => <li key={n}>{t("cStep" + n)}<p>{t("cDesc" + n)}</p></li>)}</ol>
    </> : <>
      {item?.adminNote && <p>{item.adminNote}</p>}
      <section className={s.warning}><TriangleAlert size={20}/><div>{t("cWarning")}<p>{t("cWarn")}</p></div></section>
      <label>{t("cReason")}<textarea rows={embedded?2:5} maxLength={embedded?4000:undefined} aria-invalid={!embedded && !!reason && (result.count<10 || result.count>4000)} value={reason} onChange={e=>write(e.target.value)} /></label>
      {!embedded && <p aria-live="polite">{result.count} / 4000 {result.count<10 && " · "+words.minimum}</p>}
      <label>{t("cEvidence")}<input type="url" maxLength={embedded?2048:undefined} placeholder="https://…" value={evidence} onChange={e=>attach(e.target.value)}
        aria-invalid={embedded?!validEvidence(evidence):!result.secure}/></label>
      {!embedded && !result.secure && <p role="alert">{words.linkError}</p>}
    </>}
    {uncertain && busy && <p role="status">{words.verifying}</p>}
    {error && (embedded || !processing) && <p role="alert">{t("cState")}</p>}
  </EventTool>;
}

"use client";

import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ApiError } from "@packages/api-client/client";
import { withStudioVenue, type Venue } from "@packages/app-core/venues/domain";
import { changedLocationError } from "@packages/app-core/venues/association";
import { useStudioClubs } from "./useStudioClubs";
import { dashboardEventCapabilities } from "@packages/app-core/events/dashboardEvents";
import { sameEditorValues } from "@packages/app-core/events/editorSections";
import { redactOfferCode } from "@packages/app-core/events/ticketOffers";
import { isEditionSection } from "@packages/app-core/studio/editionSummary";
import { eventSections } from "@packages/app-core/studio/desktopEvent";
import { inventoryErrorKey } from "@packages/app-core/events/ticketInventory";
import type { Event } from "@/core/DataProvider";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { studioDraftPrefix } from "@/lib/native/sessionStorage";
import { useBackLayer } from "@/lib/navigation/useBackLayer";
import { useStudio } from "./StudioWorkspace";
import { adminLink, editionOrigin, manageLink, returnToEdition } from "./edition";
import { draftValues, editorPayload, editorValidation, readEditorDraft, type Draft, type Panel } from "./editorData";
import { LockedEditor } from "./StudioEditorMenu";
import { EditorFields } from "./StudioEditorFields";
import { useStudioDesktop as useWideEditor } from "./useStudioDesktop";
import s from "./editor.module.css";

export function StudioEditor() {
  const params = useSearchParams();
  const id = params.get("eventId") || params.get("template") || "";
  const from = params.get("from");
  const section = params.get("section");
  const origin = editionOrigin(params.get("origin"));
  const summary = params.get("summary");
  const tab = eventSections.find(key => key === params.get("returnTab"));
  const wideEditor=useWideEditor();
  const suffix = !wideEditor && ["details","types","orders"].includes(params.get("returnTab")??"") ? "&section="+params.get("returnTab") : tab ? "&section=" + tab : "";
  const back = id && from === "manage" ? adminLink(id, origin) + (isEditionSection(summary) ? "&section=" + summary : suffix) :
    id && from === "event" ? manageLink(id, origin) + suffix :
    from === "studio-account" ? "/studio/account" : from === "studio-events" ? "/studio/events" : "/studio";
  return <EditorLoad key={params.toString()} id={id} back={back} template={!params.has("eventId") && params.has("template")}
    section={section === "lineup" || section === "tickets" || section === "date" || section === "details" || section === "templates" && !id ? section : undefined}/>;
}

type Route = { id: string; back: string; template: boolean; section?: Panel };
function EditorLoad({id, back, template, section}: Route) {
  const { user, events } = useStudio();
  const { t } = useTranslation("studio");
  const clubs = useStudioClubs(user.properties.id, !id || template, true);
  const [detail, received] = useState<Event>();
  const [retry, refresh] = useState(0);
  const [failed, fail] = useState(false);
  const allowed = events.some(item => item.id === id && item.organizerId === user.properties.id);
  useEffect(() => {
    if (!id || !allowed) return;
    let active = true;
    fail(false);
    void user.handleGetOrganizerEvent(id).then(item => {
      if (!active) return;
      if (item.id !== id || item.organizerId !== user.properties.id ||
        template && !dashboardEventCapabilities(item,Date.now()).canUseTemplate) fail(true);
      else received(item);
    }).catch(() => { if (active) fail(true); });
    return () => { active = false; };
  },[user,id,template,allowed,retry]);
  if (id && (!detail || failed || !allowed)) return <main className="p-6 space-y-6"><a href={back}>{t("back")}</a>
    {!allowed ? <p role="alert">{t("unavailable")}</p> : failed ? <RequestError onRetry={() => refresh(n=>n+1)} /> : <RequestProgress/>}</main>;
  if (clubs.loading) return <main className="p-6"><a href={back}>{t("back")}</a><RequestProgress/></main>;
  return <Editor original={template ? undefined : detail} template={template ? detail : undefined}
    venues={clubs.venues} preferred={clubs.preferred} back={back} section={section} />;
}

function Editor({original,template,back,section,venues,preferred}: {
  original?:Event; template?:Event; back:string; section?:Panel; venues:Venue[]; preferred?:string|null;
}) {
  const { user, events, now, savedEvent } = useStudio();
  const { t } = useTranslation(undefined,{keyPrefix:"studioFlow.editor"});
  const { t: copy, i18n } = useTranslation();
  const router = useRouter();
  const editing = !!original && original.status !== "draft";
  const locked = !!original && !dashboardEventCapabilities(original, now).editable;
  const [initial] = useState(() => withStudioVenue(draftValues(original,template), venues, preferred, !!(original || template)));
  const form = useForm<Draft>({defaultValues:initial});
  const [panel, setPanel] = useState<Panel>(section ?? "details");
  const [busy, saving] = useState(false);
  const [leaving, confirm] = useState("");
  const [error, fail] = useState("");
  const latch = useRef(false);
  const [source, selected] = useState(template?.title);
  const identity = studioDraftPrefix + user.properties.id + ":" + user.properties.role + ":" + (original?.id ?? (template ? "template-"+template.id : "new"));
  const [resume, offer] = useState(()=>locked ? undefined : readEditorDraft(identity,original));
  const [restored, restore] = useState(false);
  const values = form.watch();
  const dirty = original ? !sameEditorValues(initial, values) : form.formState.isDirty || !!source || restored;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload",warn);
    return () => window.removeEventListener("beforeunload",warn);
  },[dirty]);
  function leave(href = back) {
    if (busy) return;
    if (dirty) confirm(href);
    else if (href === back) returnToEdition(router, href);
    else router.push(href);
  }
  useBackLayer(dirty,()=>{ if (!busy) confirm(back); return false; });
  function discard() {
    try { sessionStorage.removeItem(identity); } catch { /* May be disabled. */ }
    offer(undefined);
  }
  function saveLocally(destination?:string) {
    try {
      sessionStorage.setItem(identity,JSON.stringify({values:form.getValues(),updatedAt:original?.updatedAt},redactOfferCode));
      toast.success(t("savedHere"));
      if (destination) {
        window.dispatchEvent(new window.Event("spottr:layer-navigation"));
        router.push(destination);
      }
    } catch { toast.error(t("error")); }
  }
  function show(next: Panel) {
    setPanel(next);
    window.scrollTo({top:0});
  }
  function go(next: Panel) {
    if (busy) return;
    fail("");
    form.clearErrors();
    show(next);
  }
  function validate(next?: Panel, scoped = false) {
    form.clearErrors();
    fail("");
    const check = editorValidation(form.getValues(),original);
    const issues = check.issues.filter(issue => !scoped || issue.step === panel);
    if (issues.length) {
      for (const {key,message} of issues) form.setError(key,{type:"validate",message});
      show(issues[0].step);
      fail(copy("eventEditor.fixErrors"));
      return;
    }
    if (next) show(next);
    return check.data;
  }
  async function submit(draft = false) {
    if (locked || busy || latch.current || editing && (panel !== "review" || !dirty || draft)) return;
    if (draft && !editing) form.setValue("status","draft",{shouldDirty:true});
    if (draft && editorValidation(form.getValues(),original).issues.length) return saveLocally(back);
    const data = validate();
    if (!data) return;
    latch.current = true;
    saving(true);
    try {
      const payload = editorPayload(data,original);
      const profile = await user.getOrganizerProfile().catch(()=>undefined);
      const issue = !profile || profile.userId !== user.properties.id ? t("reconnect") :
        !profile.isVerified || profile.verificationStatus !== "approved" ? t("approved") :
        payload.ticketTypes?.some(tier=>tier.priceRon>0) && (!profile.stripeChargesEnabled || !profile.stripePayoutsEnabled) ?
          copy("ticketForm.configureStripePaid") : undefined;
      if (issue) {
        latch.current = false;
        saving(false);
        if (draft) saveLocally(back);
        else fail(issue);
        return;
      }
      const event = original ? await user.handleUpdateEvent(original.id,payload) : await user.handleCreateEvent(payload);
      if (event.organizerId !== user.properties.id || original && event.id !== original.id) throw new Error();
      toast.success(copy(original ? "eventForm.eventSaved" : "eventForm.eventCreated"));
      discard();
      window.dispatchEvent(new window.Event("spottr:layer-navigation"));
      savedEvent(event);
      router.replace(editing && back.startsWith("/studio/") && back.includes("?eventId=") ? back : manageLink(event.id,"studio-events"));
    } catch (reason) {
      const code = reason instanceof ApiError ? (reason.data as {code?:string})?.code : undefined;
      const location = changedLocationError(reason, i18n.language.startsWith("ro"));
      if (location) show("date");
      fail(location ?? (code === "EVENT_CONFIGURATION_CHANGED" ? t("changed") : copy(inventoryErrorKey(code) ?? "studioFlow.editor.error")));
      latch.current = false;
      saving(false);
    }
  }
  async function useTemplate(id: string) {
    if (busy || original || latch.current) return;
    latch.current = true;
    saving(true);
    fail("");
    try {
      const item = await user.handleGetOrganizerEvent(id);
      if (item.id !== id || item.organizerId !== user.properties.id || !dashboardEventCapabilities(item,Date.now()).canUseTemplate) throw new Error();
      form.reset(draftValues(undefined,item));
      selected(item.title);
      show("details");
    } catch { fail(t("reconnect")); }
    finally { latch.current = false; saving(false); }
  }
  const props = {busy, error, go, leave, submit, validate, values, panel, dirty};
  return <>
    {original && locked ?
      <LockedEditor event={original} leave={leave} busy={busy}/> :
      <EditorFields {...props} venues={venues} initial={initial} editing={editing} form={form} original={original} source={source} choose={useTemplate}
        templates={events.filter(item => item.organizerId === user.properties.id && dashboardEventCapabilities(item,now).canUseTemplate)}/>}
    {resume && <ModalFrame open label={t("resume")} onClose={()=>offer(undefined)}>
      <ModalHeader title={t("resume")} onClose={()=>offer(undefined)}/>
      <div className={s.dialog}>
        <button type="button" data-testid="studio-resume" onClick={()=>{ form.reset(withStudioVenue(resume, venues, null, true),{keepDefaultValues:true});restore(true);offer(undefined); }}>{t("keep")}</button>
        <button type="button" onClick={discard}>{t("discard")}</button>
      </div>
    </ModalFrame>}
    {leaving && <ModalFrame open label={t("unsaved")} onClose={() => confirm("")}>
      <ModalHeader title={t("unsaved")} onClose={() => confirm("")}/>
      <div className={s.dialog}>
        <button type="button" onClick={() => confirm("")}>{t("keep")}</button>
        <button type="button" data-testid="studio-local-draft" onClick={() => saveLocally(leaving)}>{t("local")}</button>
        <button type="button" onClick={() => { discard();window.dispatchEvent(new window.Event("spottr:layer-navigation"));router.push(leaving); }}>{t("discard")}</button>
      </div>
    </ModalFrame>}
  </>;
}

export type EditorProps = {
  busy:boolean; error:string; values:Draft; panel: Panel; dirty:boolean;
  go(next:Panel):void; leave(href?:string):void; submit(draft?:boolean):Promise<void>;
  validate(next?:Panel,scoped?:boolean):Draft|undefined;
};

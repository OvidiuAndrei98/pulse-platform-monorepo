"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import type { UseFormReturn } from "react-hook-form";
import { ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Copy, ImagePlus, MapPin, MicVocal, Pencil, Send, Ticket } from "lucide-react";
import { venueTime } from "@packages/app-core/events/dateTimeValues";
import { eventCategories } from "@packages/app-core/events/categories";
import { eventCities, eventVibes } from "@packages/app-core/events/constants";
import type { Event } from "@/core/DataProvider";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { ClubPicker } from "@/app/clubs/Controls";
import { studioVenueOptions, venuePatch, type Venue, type LocationPatch } from "@packages/app-core/venues/domain";
import { StudioVenue } from "./StudioVenue";
import { EventBannerUpload } from "@/features/events/form/EventBannerUpload";
import { StudioLineup } from "./StudioLineup";
import { ORGANIZER_AGREEMENT_VERSION } from "@/features/scanner/useTicketValidation.contracts";
import { eventLabel, useStudio } from "./StudioWorkspace";
import { EditorChanges } from "./StudioEditorMenu";
import { EditorTickets } from "./StudioEditorTickets";
import { StudioChoice } from "./StudioChoice";
import { StudioWhen } from "./StudioWhen";
import { StudioProgram } from "./StudioProgram";
import { accessSummary } from "@packages/app-core/events/accessSchedule";
import { editorValidation, steps, type Draft, type Panel } from "./editorData";
import type { EditorProps } from "./StudioEditor";
import s from "./editor.module.css";

type Fields = EditorProps & {
  venues: Venue[];
  initial:Draft; form:UseFormReturn<Draft>; editing:boolean; source?:string; original?:Event; templates:Event[]; choose(id:string):Promise<void>;
};

function AgreementNotice() {
  const { user } = useStudio();
  const { t } = useTranslation(undefined,{keyPrefix:"studioFlow.editor"});
  const [notice, show] = useState(false);
  useEffect(() => {
    let active = true;
    void user.getOrganizerProfile().then(profile => {
      if (active && profile?.userId === user.properties.id) show(profile.organizerAgreementVersion !== ORGANIZER_AGREEMENT_VERSION);
    }).catch(() => { /* Submit checks the profile again. */ });
    return () => { active = false; };
  },[user]);
  return notice ? <p><a href="/organizers/agreement?returnTo=%2Fstudio%2Fprofile" target="_blank" rel="noopener noreferrer">{t("agreement")}</a></p> : null;
}

import { useStudioDesktop } from "./useStudioDesktop";
export function EditorFields({venues, initial, form, original, editing, source, templates, choose, panel, dirty, values, busy, error, go, leave, submit, validate}: Fields) {
  const { t } = useTranslation(undefined,{keyPrefix:"studioFlow.editor"});
  const { t: copy, i18n } = useTranslation();
  const [cover, modal] = useState(false);
  const [selected, select] = useState(templates[0]?.id);
  const [active, open] = useState<number|"fees">();
  const {errors} = form.formState;
  const { selected: selectedVenue, options } = studioVenueOptions(venues, values.locationSelection, values.googlePlaceId);
  const locationError = errors.locationName?.message || errors.city?.message || errors.latitude?.message || errors.longitude?.message;
  const chooseVenue = (patch: LocationPatch) => {
    for (const key of Object.keys(patch) as Array<keyof LocationPatch>) form.setValue(key, patch[key], { shouldDirty: true });
    form.clearErrors(["locationName", "googlePlaceId", "latitude", "longitude", "city"]);
  };
  const choice = templates.find(item => item.id === selected);
  const step = Math.max(0,steps.findIndex(item => item === panel));
  const params = useSearchParams();
  const phone=!useStudioDesktop();
  const directLineup=phone && params.get("section")==="lineup" && panel==="lineup";
  const fromPreparation = editing && params.get("via") === "preparation" && panel === params.get("section");
  const price = values.ticketTypes.map(item => item.priceRon);
  const quantity = values.ticketTypes.reduce((sum,item) => sum + item.capacity,0);
  const locale = i18n.language === "ro" ? "ro-RO" : "en-GB";
  const start = venueTime(values.startTime,original?.startTime);
  const end = venueTime(values.endTime,original?.endTime);
  const elapsed = (Date.parse(end)-Date.parse(start))/60000;
  const unit = (value:number,unit:string) => value > 0 && new Intl.NumberFormat(locale,{style:"unit",unit,unitDisplay:"long"}).format(value);
  const next = new Date(values.startTime.slice(0,10)+"T12:00Z");
  next.setUTCDate(next.getUTCDate()+1);
  const tomorrow = start && end && next.toISOString().slice(0,10) === values.endTime.slice(0,10);
  const date = start ? new Intl.DateTimeFormat(locale,{timeZone:"Europe/Bucharest",weekday:"short",day:"numeric",month:"short"}).format(new Date(start))
    +"　·　"+values.startTime.slice(11,16) : "";
  const info = [values.title,values.category,values.vibe].filter(Boolean).join("　·　");
  const place = [date,values.locationName].filter(Boolean).join("　·　");
  const internal = values.ticketingMode === "spottr";
  const tickets = internal ? t("types",{count:price.length})+"　·　"+t("count",{count:quantity}) : t("external");
  const summary = [info, place, tickets, t(editing ? "changes" : "chooseWhen")];
  const canReview = dirty || original?.status === "scheduled";
  const sub = active != null && panel === "tickets";
  const heading = sub ? active === "fees" ? "fees" : values.ticketTypes[active!]?.id ? "editTier" : "tier" :
    panel === "templates" ? "useTemplate" : panel === "review" && editing ? "check" :
    panel === "review" && values.status === "scheduled" ? "schedule" : panel;
  function switchTier(next?:number|"fees") {
    open(next);
    window.scrollTo({top:0});
  }
  function advance() {
    if (busy) return;
    if (panel === "templates") return choice && void choose(choice.id);
    if (sub) {
      form.clearErrors();
      const fields = editorValidation(values,original).issues.filter(issue => active === "fees" ? issue.key === "vatPercentage" :
        issue.key.startsWith("ticketTypes."+active+"."));
      if (fields.length) {
        fields.forEach(({key,message}) => form.setError(key,{type:"validate",message}));
        return;
      }
      switchTier();
      return;
    }
    if (panel === "lineup") return go("details");
    if (editing && panel === "tickets") return validate("review");
    if (panel === "review") return void submit();
    if (panel === "tickets" && values.status === "draft") form.setValue("status","published",{shouldDirty:true});
    validate(steps[step+1],true);
  }
  function back() {
    if (busy) return;
    if (sub) switchTier();
    else if (directLineup) leave();
    else if (panel === "lineup" || panel === "templates") go("details");
    else if (step && !fromPreparation) go(steps[step-1]);
    else leave();
  }
  const action = panel === "templates" ? choice ? t("use",{name:choice.title}) : t("noPast") : sub ? copy("datePicker.done") :
    panel === "lineup" ? phone ? (i18n.language.startsWith("ro")?"Confirmă programul":"Confirm lineup") : t("details") :
    editing && panel === "review" ? t("save") : editing && panel === "tickets" ? t("check") :
    panel === "review" ? t(values.status === "scheduled" ? "schedule" : "publish") :
    t(panel === "tickets" ? "reviewEvent" : steps[step+1]);
  const previous = <button type="button" className={s.back} disabled={busy} onClick={back} aria-label={copy("common.back")}><ChevronLeft size={22}/></button>;
  const useTemplate = !original && panel === "details" && templates.length > 0 &&
    <button type="button" data-testid="studio-templates" onClick={()=>go("templates")}><Copy size={16}/>{t("useTemplate")}</button>;
  const poster = <div className={s.poster}>
    {values.bannerUrl && <img alt="" src={values.bannerUrl}/>}
    <div>{useTemplate}
      {panel === "details" && <button type="button" onClick={()=>modal(true)}><ImagePlus size={16}/>{t(values.bannerUrl ? "editCover" : "addCover")}</button>}
    </div>
    <strong>{values.title || t("newEvent")}</strong>
    <p>{panel === "review" ? place : [values.category,values.vibe].filter(Boolean).join("　·　")}</p>
  </div>;
  const icons = [Pencil,CalendarDays,Ticket,Send];
  const field = (key:"city"|"category"|"vibe", options:readonly string[], label:string) =>
    <div className={s.choice}>{label}<StudioChoice label={label} testId={"studio-"+key} placeholder="—" value={values[key]}
      options={(values[key] && !options.includes(values[key]) ? [values[key],...options] : options).map(text=>({value:text,label:text}))}
      invalid={!!errors[key]} onChange={value=>{form.setValue(key,value,{shouldDirty:true});form.clearErrors(key);}}/>
      <small role="alert">{errors[key]?.message}</small></div>;
  return <main className={s.page} data-testid={"studio-editor-"+panel}>
    <aside inert={busy}>
      {poster}{previous}
      <nav className={s.createSteps}>{steps.map((key,i) => {
        const Icon = icons[i];
        return <button type="button" key={key} aria-current={step === i ? "step" : undefined}
          data-testid={"studio-step-" + key} disabled={editing ? key === "review" && !canReview : i > step + 1}
          onClick={()=>{
            switchTier();
            if (editing && key === "review") validate("review");
            else if (!editing && i > step) advance();
            else go(key);
          }}>
          {i < step ? <Check className={s.complete}/> : <Icon/>}<span>{t(editing && key === "review" ? "check" : key)}<small>{summary[i]}</small></span><ChevronRight size={16}/>
        </button>;
      })}</nav>
    </aside>
    <section>
      <header>{previous}<div><h1>{t(heading)}</h1><p>{directLineup?values.title:copy("checkout.stepOf",{step:step+1,total:4})}</p></div>
        {editing && dirty && !sub && step < 3 && <button className={s.text} type="button" data-testid="studio-check-changes"
          aria-label={t("check")} onClick={()=>validate("review")} disabled={busy}>{t("checkShort")}</button>}
        {!editing && <button className={s.text} type="button" data-testid="studio-save-draft" onClick={()=>void submit(true)} disabled={busy}>{t("saveDraft")}</button>}
      </header>
      <div className={s.progress}>{steps.map((key,i)=><span key={key} data-active={i<=step}/>)}</div>
      <fieldset disabled={busy} className={s.fields} data-tier={typeof active === "number"}>
        {error && <p role="alert">{error}</p>}
        {panel === "details" && <>
          <div className={s.wide}><b>{t(source ? "newEdition" : "info")}</b>{source ? <small>{t("from",{name:source})}</small> : useTemplate}</div>
          {poster}
          {errors.bannerUrl && <p role="alert">{errors.bannerUrl.message}</p>}
          <label>{t("name")}<input {...form.register("title")} placeholder={copy("eventForm.titlePlaceholder")}/><small role="alert">{errors.title?.message}</small></label>
          <div className={s.columns}>{field("category",eventCategories,copy("eventForm.category"))}{field("vibe",eventVibes,copy("filters.vibe"))}</div>
          <label>{copy("eventForm.description")}<textarea rows={4} {...form.register("description")}/><small role="alert">{errors.description?.message}</small></label>
          <button type="button" className={s.card} data-testid="studio-open-lineup" onClick={()=>go("lineup")}><MicVocal size={20}/><span>{t("lineup")}
            <small>{copy("eventEditor.artistCount",{count:values.lineup.length})} · {t("artists")}</small></span><ChevronRight size={16}/></button>
          {source && <p className={s.mobile}>{t("from",{name:source})} · {t("freshHint")}</p>}
        </>}
        {panel === "templates" && <>
          <h2>{t("choose")}</h2><p>{t("chooseHint")}</p>
          {templates.map(item=><button type="button" className={s.poster+" "+s.template} key={item.id} aria-pressed={selected === item.id} onClick={()=>select(item.id)}>
            {item.bannerUrl && <img src={item.bannerUrl} alt=""/>}<strong>{item.title}</strong><p>{eventLabel(item,true)}</p>
          </button>)}
          <div className={s.card}><CalendarDays size={20}/><span>{t("fresh")}<small>{t("freshHint")}</small></span></div>
          <p>{t("safe")}</p>
        </>}
        {panel === "lineup" && <StudioLineup lineup={values.lineup} start={values.startTime}
          change={lineup=>form.setValue("lineup",lineup,{shouldDirty:true,shouldValidate:true})}/>}
        {panel === "date" && <>
          <h2>{t("when")}</h2>
          {(["startTime","endTime"] as const).map(key => <StudioWhen id={key} key={key} value={values[key]}
            label={t(key === "startTime" ? "starts" : "ends")} error={errors[key]?.message}
            onChange={value=>{form.setValue(key,value,{shouldDirty:true});form.clearErrors(key);}}/>)}
          {elapsed > 0 && <p className={s.duration}><Clock3 size={15}/>
            {[unit(Math.floor(elapsed/60),"hour"),unit(Math.floor(elapsed%60),"minute")].filter(Boolean).join(" ")}
            {tomorrow && "　·　"+t("tomorrow")}</p>}
          <StudioProgram form={form} values={values}/>
          <h2>{t("where")}</h2>
          {options.length ? <>
            {options.length === 1 && selectedVenue ?
              <div className={s.card} data-testid="studio-venue"><MapPin size={20}/>
                <span>{selectedVenue.name}<small>{selectedVenue.address} · {selectedVenue.city}</small></span>
              </div> :
              <StudioChoice testId="studio-venue" label={copy("eventForm.venue")} placeholder={copy("eventForm.venue")}
                value={selectedVenue?.id ?? ""} options={options} invalid={!!locationError}
                onChange={id => {
                  const venue = venues.find(v => v.id === id);
                  if (venue) chooseVenue(venuePatch(venue));
                }} />}
            {locationError && <small role="alert">{locationError}</small>}
          </> : <>
            {field("city",eventCities,copy("eventForm.city"))}
            <div className={s.choice}>{copy("eventForm.venue")}
              <ClubPicker ro={i18n.language.startsWith("ro")} choose={chooseVenue}/>
              <StudioVenue value={values.locationName} invalid={!!(errors.locationName || errors.latitude || errors.longitude || errors.googlePlaceId)}
                onSelect={location=>{
                  form.setValue("locationName",location.name,{shouldDirty:true});
                  form.setValue("locationSelection",{kind:"google",googlePlaceId:location.placeId},{shouldDirty:true});
                  form.setValue("locationAddress",undefined);
                  form.setValue("googlePlaceId",location.placeId,{shouldDirty:true});
                  form.setValue("latitude",location.lat,{shouldDirty:true});
                  form.setValue("longitude",location.lng,{shouldDirty:true});
                  form.clearErrors(["locationName","googlePlaceId","latitude","longitude"]);
                }}/>
              <small role="alert">{errors.locationName?.message || errors.latitude?.message || errors.longitude?.message || errors.googlePlaceId?.message}</small>
            </div>
          </>}
          <p>{t("zone")}</p>
        </>}
        {panel === "tickets" && <EditorTickets form={form} values={values} active={active} open={switchTier}
          legacy={!!original && !original.accessStartsAt}/>}
        {panel === "review" && editing && original && <>
          {poster}
          <EditorChanges event={original} initial={initial} values={values} go={go} busy={busy}/>
        </>}
        {panel === "review" && !editing && <>
          {poster}
          <div className={s.wide}><h2>{t("summary")}</h2></div>
          <button type="button" className={s.card+" "+s.wide} onClick={()=>go("details")}><Pencil size={20}/><span>{values.title}
            <small>{copy("eventEditor.artistCount",{count:values.lineup.length})} · {values.category}</small></span><ChevronRight size={16}/></button>
          <button className={s.card} type="button" onClick={()=>go("date")}><CalendarDays/><span>{date}<small>{values.locationName} · {values.city}</small></span><ChevronRight size={16}/></button>
          <button className={s.card} type="button" onClick={()=>go("tickets")}><Ticket/><span>{tickets}
            <small>{internal ? price.length ? Math.min(...price)+" – "+Math.max(...price)+" RON" : copy("eventEditor.noTickets") : values.externalTicketUrl}</small>
          </span><ChevronRight size={16}/></button>
          {(!original || values.accessStartsAt) && <button className={s.card} type="button" onClick={()=>go("tickets")}>
            <Clock3/><span>{t("program")}<small>{accessSummary(values)} · {t("zone")}</small></span><ChevronRight size={16}/>
          </button>}
          <AgreementNotice/>
          <h2>{t("timing")}</h2>
          <div className={s.switch}>{(["published","scheduled"] as const).map(status=>
            <button type="button" key={status} aria-pressed={values.status === status} data-testid={"studio-"+status}
              onClick={()=>form.setValue("status",status,{shouldDirty:true})}>{t(status === "published" ? "publishNow" : "scheduled")}</button>)}</div>
          {values.status !== "scheduled" && <p>{t("publishHint")}</p>}
        </>}
        {panel === "review" && values.status === "scheduled" && <>
          {editing && initial.publishAt && initial.publishAt !== values.publishAt &&
            <p>{copy("eventForm.publishAt")} · {initial.publishAt.replace("T"," ")} → {values.publishAt?.replace("T"," ")}</p>}
          <StudioWhen id="publishAt" label={copy("eventForm.publishAt")+" · "+t("zone")}
            value={values.publishAt || ""} error={errors.publishAt?.message}
            onChange={value=>{form.setValue("publishAt",value,{shouldDirty:true});form.clearErrors("publishAt");}}/>
        </>}
      </fieldset>
      <button type="button" className={s.action} data-testid={editing && panel === "review" ? "studio-editor-save" : "studio-editor-next"}
        disabled={busy || panel === "templates" && !choice || editing && (panel === "tickets" && !sub && !canReview || panel === "review" && !dirty)} onClick={advance}>
        {sub || editing && panel === "review" ? <Check size={18}/> : panel === "review" ? <Send size={18}/> : <ArrowRight size={18}/>}{action}
      </button>
    </section>
    {cover && <ModalFrame open sheet label={t("editCover")} onClose={()=>modal(false)}>
      <ModalHeader title={t("editCover")} onClose={()=>modal(false)}/>
      <div className={s.dialog}><EventBannerUpload value={values.bannerUrl} onChange={url=>{
        form.setValue("bannerUrl",url ?? "",{shouldDirty:true});modal(false);
      }}/></div>
    </ModalFrame>}
  </main>;
}

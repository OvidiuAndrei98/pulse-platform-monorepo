"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { UseFormReturn } from "react-hook-form";
import { ChevronDown, ChevronUp } from "lucide-react";
import { assignedSessions, programDate, programEditor, programFields, programModes, programPreview, sessionLabels, type EventProgram } from "@packages/app-core/events/program";
import type { Draft } from "./editorData";
import { StudioChoice } from "./StudioChoice";
import { StudioWhen } from "./StudioWhen";
import s from "./editor.module.css";

export function StudioProgram({values, form}: {values:Draft; form:UseFormReturn<Draft>}) {
  const { t, i18n } = useTranslation(undefined, {keyPrefix:"studioFlow.editor"});
  const [opened, open] = useState("");
  const editor = programEditor(values, () => crypto.randomUUID());
  const {program} = values;
  const dates = program && programPreview(program, i18n.language);
  const error = form.formState.errors.program?.message;
  if (!editor.ready && !program) return null;
  function apply(next?: EventProgram) {
    if (!next || next === program) return;
    form.setValue("program",next,{shouldDirty:true});
    form.clearErrors("program");
    values.ticketTypes.forEach((ticket,i) => {
      if (ticket.sessionIds) form.setValue(`ticketTypes.${i}.sessionIds`, assignedSessions(ticket,next), {shouldDirty:true});
    });
  }
  return <section className={s.program}>
    <div className={s.choice}>{t("program")}
      <StudioChoice testId="studio-program" label={t("program")} value={program?.mode ?? (editor.needsReview ? "" : "single")}
        placeholder={t("program")} disabled={!editor.ready || editor.locked}
        options={programModes.map(value=>({value,label:t(value)}))}
        onChange={value=>{ apply(editor.choose(value as EventProgram["mode"])); open(""); }}/>
    </div>
    {editor.needsReview && <p>{t("checkProgram")}</p>}
    {editor.locked && <p>{t("protectedAccess")}</p>}
    {error && <p role="alert">{error}</p>}
    {!!editor.sessions.length && <p role="status" data-testid="studio-program-preview">{dates ? t("appears",{dates}) : t("noSessions")}</p>}
    {editor.sessions.map((row,i)=>{
      const active = row.id === opened;
      const {title,hours,cutoff} = sessionLabels(row,i18n.language);
      const opening = row.startTime.slice(0,10), implicit = programDate(row.startTime);
      return <div key={row.id} className={s.program}>
        <button className={s.card} type="button" aria-expanded={active} data-testid={"studio-session-"+i}
          onClick={()=>open(active ? "" : row.id)}>
          <span>{title}<small>{row.cancelled ? t("cancelSession") : hours}
            {!row.cancelled && cutoff && " · "+t("lastEntry")+" "+cutoff}</small></span>
          {active ? <ChevronUp size={18}/> : <ChevronDown size={18}/>}
        </button>
        {active && <>
          {programFields.map(key => key === "lastEntryAt" && !row.lastEntryAt ? null :
            <StudioWhen id={"session-"+i+"-"+key} key={key} value={row[key] ?? ""}
              label={t(key === "startTime" ? "opening" : key === "endTime" ? "closing" : "lastEntry")}
              onChange={value=>apply(editor.replace(row,{[key]:value}))}/>)}
          {implicit !== opening && <label className={s.card}><input type="checkbox" checked={row.date===opening}
            onChange={()=>apply(editor.replace(row,{date:row.date===opening ? implicit : opening}))}/>{t("calendarDay")}</label>}
          <button type="button" className={s.programLink} data-testid={"studio-cutoff-"+i}
            onClick={()=>apply(editor.replace(row,{lastEntryAt:row.lastEntryAt ? undefined : row.endTime}))}>
            {t(row.lastEntryAt ? "clearCutoff" : "addCutoff")}</button>
          <label className={s.card}><input type="checkbox" data-testid={"studio-cancel-session-"+i} checked={!!row.cancelled}
            onChange={()=>apply(editor.replace(row,{cancelled:!row.cancelled}))}/>{t("cancelSession")}</label>
          {editor.canDuplicate && <button className={s.secondary} type="button" data-testid={"studio-duplicate-"+i}
            onClick={()=>{const next=editor.duplicate(row); apply(next); open(next.sessions[next.sessions.length-1].id);}}>
            {t("duplicateSession")}</button>}
          {editor.canRemove(row) && <button className={s.programLink} type="button" data-testid={"studio-remove-session-"+i}
            onClick={()=>apply(editor.remove(row))}>{t("removeSession")}</button>}
        </>}
      </div>;
    })}
  </section>;
}

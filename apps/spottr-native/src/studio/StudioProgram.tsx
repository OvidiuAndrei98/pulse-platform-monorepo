import React from "react";
import { Pressable, Switch, View } from "react-native";
import { ChevronDown, ChevronUp, Clock3, Copy, Trash2 } from "lucide-react-native";
import { randomUUID } from "expo-crypto";
import { assignedSessions, programDate, programEditor, programFields, programModes, programPreview, sessionLabels, type EventProgram } from "@packages/app-core/events/program";
import { DateTimeField } from "../dashboard/DateTimeField";
import { Text } from "../ui/Text";
import { e, EditorAction, EditorTarget, useEditorText } from "./StudioEditorControls";
import type { StepProps } from "./StudioEditorSteps";
import { StudioPicker } from "./StudioPicker";
import { flowColors as c } from "./flowTheme";

export function StudioProgram({draft, update, error}: StepProps) {
  const { t, language } = useEditorText();
  const [opened, open] = React.useState("");
  const editor = programEditor(draft, randomUUID);
  const {program} = draft;
  const dates = program && programPreview(program, language);
  if (!editor.ready && !program) return null;
  function apply(next?: EventProgram) {
    if (!next || next === program) return;
    update({ program:next, ticketTypes:draft.ticketTypes?.map(ticket => ticket.sessionIds ?
      {...ticket,sessionIds:assignedSessions(ticket,next)} : ticket) });
  }
  return <EditorTarget field="program" style={{gap:12}}>
    <StudioPicker testID="studio-program" label={t("program")} value={program?.mode ?? (editor.needsReview ? "" : "single")}
      placeholder={t("program")} disabled={!editor.ready || editor.locked}
      options={programModes.map(value=>({value,label:t(value)}))} error={error("program")}
      onChange={value=>{ apply(editor.choose(value as EventProgram["mode"])); open(""); }}/>
    {editor.needsReview && <Text style={e.label}>{t("checkProgram")}</Text>}
    {editor.locked && <Text style={e.label}>{t("protectedAccess")}</Text>}
    {!!editor.sessions.length && <Text accessibilityLiveRegion="polite" style={e.label} testID="studio-program-preview">
      {dates ? t("appears",{dates}) : t("noSessions")}
    </Text>}
    {editor.sessions.map((row,i)=>{
      const active = row.id === opened;
      const {title,hours,cutoff} = sessionLabels(row,language);
      const opening = row.startTime.slice(0,10), implicit = programDate(row.startTime);
      return <View key={row.id} style={{gap:12}}>
        <Pressable style={[e.control,e.line,{gap:10}]} accessibilityRole="button" accessibilityState={{expanded:active}}
          testID={"studio-session-"+i} onPress={()=>open(active ? "" : row.id)}>
          <View style={{flex:1,gap:4}}>
            <Text style={e.strong}>{title}</Text>
            <Text style={e.label}>{row.cancelled ? t("cancelSession") : hours}
              {!row.cancelled && cutoff && " · "+t("lastEntry")+" "+cutoff}</Text>
          </View>
          {active ? <ChevronUp color={c.muted} size={18}/> : <ChevronDown color={c.muted} size={18}/>}
        </Pressable>
        {active && <>
          {programFields.map(key => key === "lastEntryAt" && !row.lastEntryAt ? null :
            <DateTimeField key={key} value={row[key] ?? ""} triggerStyle={e.control}
              label={t(key === "startTime" ? "opening" : key === "endTime" ? "closing" : "lastEntry")}
              onChange={value=>apply(editor.replace(row,{[key]:value}))}/>)}
          {implicit !== opening && <View style={[e.line,{gap:12,minHeight:48,justifyContent:"space-between"}]}>
            <Text style={e.strong}>{t("calendarDay")}</Text>
            <Switch accessibilityLabel={t("calendarDay")} value={row.date===opening}
              onValueChange={enabled=>apply(editor.replace(row,{date:enabled ? opening : implicit}))}/>
          </View>}
          <EditorAction id={"studio-cutoff-"+i} icon={Clock3} small secondary
            label={t(row.lastEntryAt ? "clearCutoff" : "addCutoff")}
            onPress={()=>apply(editor.replace(row,{lastEntryAt:row.lastEntryAt ? undefined : row.endTime}))}/>
          <View style={[e.line,{gap:12,minHeight:48,justifyContent:"space-between"}]}>
            <Text style={e.strong}>{t("cancelSession")}</Text>
            <Switch accessibilityLabel={t("cancelSession")} testID={"studio-cancel-session-"+i} value={!!row.cancelled}
              onValueChange={cancelled=>apply(editor.replace(row,{cancelled}))}/>
          </View>
          {editor.canDuplicate && <EditorAction id={"studio-duplicate-"+i} label={t("duplicateSession")} icon={Copy} small secondary
            onPress={()=>{const next=editor.duplicate(row); apply(next); open(next.sessions[next.sessions.length-1]!.id);}}/>}
          {editor.canRemove(row) && <EditorAction id={"studio-remove-session-"+i} label={t("removeSession")} icon={Trash2} small secondary
            onPress={()=>apply(editor.remove(row))}/>}
        </>}
      </View>;
    })}
  </EditorTarget>;
}

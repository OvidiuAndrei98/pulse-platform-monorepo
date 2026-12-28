import React from "react";
import { Pressable, Switch, View, type TextInputInstance } from "react-native";
import { BadgePercent, CalendarDays, ChevronRight, ExternalLink, Minus, Plus, Ticket, Trash2 } from "lucide-react-native";
import { canRemoveTicket, stockFloor } from "@packages/app-core/events/ticketInventory";
import { offerSummary } from "@packages/app-core/events/ticketOffers";
import { TierOffers } from "./StudioTierOffers";
import { sessionLabels, toggleSession } from "@packages/app-core/events/program";
import { accessFields, accessPicker, accessValue } from "@packages/app-core/events/accessSchedule";
import type { EventDraft } from "../dashboard/data";
import { validHttps } from "../dashboard/data";
import { DateTimeField } from "../dashboard/DateTimeField";
import { FormInput } from "../ui/FormInput";
import { Text } from "../ui/Text";
import { useOpenLink } from "../ui/common";
import { displayDate, e, EditorAction, EditorCard, EditorField, EditorPoster, EditorTarget, summary, useEditorText } from "./StudioEditorControls";
import type { StepProps } from "./StudioEditorSteps";
import { StudioFilterTabs } from "./StudioFilters";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Tier = NonNullable<EventDraft["ticketTypes"]>[number];

export function TicketStep({ draft, update, error, external, setExternal, edit, add, fees, legacy }: StepProps & {
  legacy: boolean;
  external: boolean; setExternal(value: boolean): void; edit(index: number): void; add(): void; fees(): void;
}) {
  const { t, copy, language } = useEditorText();
  const { desktop, wide } = useFlowLayout();
  const link = useOpenLink();
  const types = draft.ticketTypes ?? [];
  const locked = types.some(item => !!item.id) || !!draft.removedTicketTypeIds?.length;
  const [notice, warn] = React.useState(false);
  return <View style={{ gap: desktop ? 33 : 26 }}>
    <View style={{gap:12}}>
      <View style={[e.line,{gap:8,flexWrap:"wrap",justifyContent:"space-between"}]}>
        <Text style={e.section}>{t("program")}</Text><Text style={e.label}>{t("zone")}</Text>
      </View>
      {legacy && draft.accessStartsAt == null && draft.accessEndsAt == null ? <>
        <Text style={e.label}>{t("legacyAccess")}</Text>
        <EditorAction id="flow-set-access" small secondary icon={CalendarDays} label={t("setAccess")}
          onPress={()=>update({accessStartsAt:draft.startTime,accessEndsAt:draft.endTime})}/>
      </> : <>
        {accessFields.map(key=>{
          const label = t(key === "accessStartsAt" ? "doors" : "lastEntry");
          const value = accessValue(draft,key);
          const {local, choices, skipped} = accessPicker(value);
          return <EditorTarget key={key} field={key} style={{gap:8}}>
            <DateTimeField label={label} value={local} onChange={next=>update({[key]:next})}/>
            {!!choices.length && <StudioFilterTabs variant="editor" value={value}
              options={choices.map(choice=>({label:choice.label,value:choice.instant}))} onChange={next=>update({[key]:next})}/>}
            {(skipped || !!error(key)) && <Text style={e.error}>{skipped ? t("skipped") : error(key)}</Text>}
          </EditorTarget>;
        })}
        {!!draft.program?.sessions.length && <Text style={e.label}>{t("sessionLimits")}</Text>}
        {legacy && <EditorAction id="flow-reset-access" small secondary icon={CalendarDays} label={t("accessReset")}
          onPress={()=>update({accessStartsAt:undefined,accessEndsAt:undefined})}/>}
      </>}
    </View>
    <Text style={[e.section, !wide && { marginTop: 4 }]}>{t("access")}</Text>
    <StudioFilterTabs variant="editor" options={[{ value: "spottr", label: t("internal") }, { value: "external", label: t("external") }]}
      value={external ? "external" : "spottr"} onChange={next => {
        warn(next === "external" && locked);
        if (!locked || next === "spottr") setExternal(next === "external");
      }} />
    {notice && <Text style={e.error}>{copy("ticketForm.externalLocked")}</Text>}
    {external ? <>
      <View style={{ marginTop: 20 }}>
        <EditorField id="external" label={copy("ticketForm.externalUrl")} value={draft.externalTicketUrl}
          error={error("externalTicketUrl")} maxLength={2048} onChange={externalTicketUrl => update({ externalTicketUrl })} />
      </View>
      <Text style={e.label}>{t("externalHint")}</Text>
      <View style={[e.box, { marginTop: wide ? 33 : 25, overflow: "hidden" }]}>
        <EditorPoster title={draft.title} caption="" uri={draft.bannerUrl} size={22} height={118} />
        <View style={{ padding: 15, paddingTop: 21, paddingBottom: 32 }}>
          <EditorAction id="flow-visit" small secondary icon={ExternalLink} label={t("get")} disabled={!validHttps(draft.externalTicketUrl ?? "")}
            onPress={() => draft.externalTicketUrl && void link.open(draft.externalTicketUrl)} />
        </View>
        {link.error && <Text style={e.error}>{copy("feedback.loadFailed")}</Text>}
      </View>
    </> : <>
      <View style={[e.line, { marginTop: 11, gap: 8, justifyContent: "space-between" }]}>
        <Text style={e.section}>{copy("ticketForm.title")}</Text>
        <Text style={[e.label, { fontSize: 14 }]}>{t("count", { count: types.reduce((n, type) => n + (type.capacity || 0), 0) })}</Text>
      </View>
      {!!types.length && <View style={{ gap: 11, marginTop: -3, marginBottom: wide ? -3 : 3 }}>
        {types.map((item, index) => <EditorCard key={item.id ?? index} icon={Ticket} id={"flow-tier-" + index}
          label={item.name || t("tier")} hint={offerSummary(item,language)}
          value={Number.isFinite(item.priceRon) ? item.priceRon + " RON" : "—"} style={{ minHeight: 63 }} onPress={() => edit(index)} />)}
      </View>}
      <EditorAction id="flow-add-tier" onPress={add} label={copy("ticketForm.addTypeTitle")} small icon={Plus} secondary />
      <EditorCard icon={BadgePercent} label={t("fees")} id="flow-fees" onPress={fees}
        style={{ marginTop: wide ? 30 : 35, minHeight: 71, marginBottom: -4 }} hint={draft.vatPercentage == null ? copy("ticketForm.vatRequired") :
          summary(t("vat"), draft.vatPercentage + "%")} />
      <Text style={error("vatPercentage") ? e.error : e.label}>{error("vatPercentage") ?? t("confirmTax")}</Text>
    </>}
  </View>;
}

export function TierStep({ draft, error, update, index, remove }: StepProps & { index: number; remove?: () => void }) {
  const { copy, t, language } = useEditorText();
  const item = draft.ticketTypes![index]!;
  const change = (patch: Partial<Tier>) => update({ ticketTypes: draft.ticketTypes?.map((row, i) => i === index ? { ...row, ...patch } : row) });
  const issue = (name: string) => error("ticketTypes." + index + "." + name);
  const minimum = stockFloor(item);
  const quantity = React.useRef<TextInputInstance>(null);
  const step = (amount: number) => {
    const Icon = amount < 0 ? Minus : Plus;
    return <Pressable testID={"flow-qty-" + (amount < 0 ? "minus" : "plus")} accessibilityRole="button"
      accessibilityLabel={t("qty") + " " + (amount > 0 ? "+1" : "−1")}
      onPress={() => change({ capacity: Math.max(minimum, (item.capacity || 0) + amount) })}
      disabled={amount < 0 && item.capacity <= minimum}
      style={{ minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}><Icon size={17}
        color={amount < 0 && item.capacity <= minimum ? c.muted : c.ink} /></Pressable>;
  };
  return <View style={{ gap: 20, paddingTop: 5 }}>
    <EditorField id="tier-name" label={t("tierName")} value={item.name} onChange={name => change({ name })} error={issue("name")} />
    <StudioFilterTabs variant="editor" value={item.priceRon === 0 ? "free" : "paid"}
      options={[{ label: t("paid"), value: "paid" }, { label: t("free"), value: "free" }]}
      onChange={choice => { if (choice === "free") change({ priceRon: 0 }); else if (!item.priceRon) change({ priceRon: NaN }); }} />
    <View style={[e.line, { gap: 14, marginTop: 5, alignItems: "flex-start", flexWrap: "wrap" }]}>
      {item.priceRon !== 0 && <View style={{ flex: 1, minWidth: 112 }}>
        <EditorField id="price" label={t("price")} value={Number.isFinite(item.priceRon) ? String(item.priceRon) : ""}
          numeric onChange={raw => change({ priceRon: /^\d+$/.test(raw) && Number(raw) > 0 ? Number(raw) : NaN })}
          error={issue("priceRon")} />
      </View>}
      <EditorTarget field="capacity" input={quantity} style={{ flex: 1, gap: 7, minWidth: 144 }}>
        <Text style={e.label}>{t("qty")}</Text>
        <View style={[e.control, e.line, { paddingVertical: 0, paddingHorizontal: 0 }]}>
          {step(-1)}
          <FormInput ref={quantity} invalid={!!issue("capacity")} testID="flow-qty" accessibilityLabel={t("qty")} keyboardType="number-pad" variant="bare"
            style={[e.strong, { fontSize: 17, textAlign: "center", flex: 1, minHeight: 44, minWidth: 0 }]}
            value={Number.isFinite(item.capacity) ? String(item.capacity) : ""}
            onChangeText={value => change({ capacity: /^\d+$/.test(value) ? Number(value) : NaN })} />
          {step(1)}
        </View>
        {!!issue("capacity") && <Text style={e.error}>{issue("capacity")}</Text>}
      </EditorTarget>
    </View>
    {!!draft.program?.sessions.length && <EditorTarget field="sessionIds" style={{gap:12}}>
      <Text style={e.section}>{t("chooseSessions")}</Text>
      <Text style={e.label}>{t("oneEntry")}</Text>
      {draft.program.sessions.map((session,i)=>{
        const {title,hours,cutoff} = sessionLabels(session,language);
        return <View key={session.id} style={[e.line,e.control,{gap:10}]}>
        <View style={{flex:1,gap:4}}>
          <Text style={e.strong}>{title}</Text>
          <Text style={e.label}>{hours}{session.cancelled ? " · "+t("cancelSession") : cutoff && " · "+t("lastEntry")+" "+cutoff}</Text>
        </View>
        <Switch testID={"studio-tier-session-"+i} accessibilityLabel={title+" "+hours}
          value={!!item.sessionIds?.includes(session.id)} disabled={!!item.ticketsSold}
          onValueChange={()=>change({sessionIds:toggleSession(item,session.id)})}/>
      </View>;})}
      {!!issue("sessionIds") && <Text style={e.error}>{issue("sessionIds")}</Text>}
    </EditorTarget>}
    <Text style={[e.section, { marginTop: 6 }]}>{t("sales")}</Text>
    <EditorTarget field={issue("startSales") ? "startSales" : "endSales"} style={{ marginTop: 1, gap: 13 }}>
      {(["startSales", "endSales"] as const).map(key => {
        const label = t(key === "startSales" ? "starts" : "ends");
        const start = key === "startSales";
        const placeholder = language === "ro" ? (start ? "Alege începutul" : "Alege finalul") : start ? "Choose start" : "Choose end";
        return <View key={key} testID={"flow-target-" + key}>
          <DateTimeField label={label} hideLabel value={item[key]} triggerHeight={54}
            onChange={value => change({ [key]: value })} triggerStyle={[e.control, { minHeight: 54, gap: 12 }, issue(key) ? { borderColor: c.pink } : {}]}
            triggerContent={<>
              <CalendarDays color={c.pink} size={19} /><Text style={[e.text, { flex: 1, fontSize: 15 }]}>{label}</Text>
              <Text style={[e.label, { fontSize: 15, lineHeight: 19, maxWidth: "56%" }, !item[key] && { color: "#FF3363" }]}>
                {item[key] ? summary(displayDate(item[key], language, false), item[key].slice(11)) : placeholder}
              </Text>
              <ChevronRight color={c.muted} size={16} />
            </>} />
        </View>;
      })}
      {(issue("startSales") || issue("endSales")) && <Text accessibilityLiveRegion="polite" style={[e.error, { marginTop: -3, marginBottom: 6 }]}>{!item.startSales || !item.endSales ? t("setDates") :
        issue("startSales") || issue("endSales")}</Text>}
    </EditorTarget>
    <TierOffers ticket={item} update={change} issue={issue}/>
    <EditorField id="tier-description" maxLength={1000} value={item.description} label={t("optional")}
      onChange={description => change({ description })} error={issue("description")} />
    {remove && canRemoveTicket(item, draft.ticketTypesRevision) && <EditorAction id="flow-remove-tier" secondary small icon={Trash2}
      onPress={remove} label={copy("ticketForm.deleteType")} />}
  </View>;
}

export function FeeStep({ draft, update, error }: StepProps) {
  const { copy } = useEditorText();
  return <View style={{ gap: 16 }}>
    <Text style={e.section}>{copy("ticketForm.vatLabel")}</Text>
    {([21, 11, 0] as const).map(vatPercentage => {
      const active = draft.vatPercentage === vatPercentage;
      return <Pressable key={vatPercentage} accessibilityRole="radio" accessibilityState={{ checked: active }}
        testID={"flow-vat-" + vatPercentage} style={[e.control, { justifyContent: "center" }, active && { backgroundColor: c.ink }]}
        onPress={() => update({ vatPercentage })}>
        <Text style={[e.strong, active && { color: c.bg }]}>{copy("ticketForm." +
          (vatPercentage === 21 ? "vatStandard" : vatPercentage === 11 ? "vatReduced" : "noVat"))}</Text>
      </Pressable>;
    })}
    {!!error("vatPercentage") && <Text style={e.error}>{error("vatPercentage")}</Text>}
    <Text style={e.label}>{copy("ticketForm.vatHint")}</Text>
    <View style={[e.line, { gap: 12, justifyContent: "space-between" }]}>
      <Text style={e.strong}>{copy("ticketForm.absorbFee")}</Text>
      <Switch testID="flow-absorb" accessibilityLabel={copy("ticketForm.absorbFee")} value={!!draft.organizerAbsorbsServiceFee}
        onValueChange={organizerAbsorbsServiceFee => update({ organizerAbsorbsServiceFee })} />
    </View>
    <Text style={e.label}>{copy("ticketForm.absorbFeeHint")}</Text>
  </View>;
}

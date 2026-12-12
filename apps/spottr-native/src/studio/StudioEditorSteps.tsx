import React from "react";
import { Pressable, View, type TextInputInstance } from "react-native";
import { CalendarClock, CalendarDays, Check, ChevronDown, Clock3, Copy, Images, Mic2, Pencil, Tickets } from "lucide-react-native";
import { eventCities, eventVibes } from "@packages/app-core/events/constants";
import { shiftCalendarDay } from "@packages/app-core/events/discoveryFilters";
import { categories } from "../data/events";
import type { DashboardEvent, EventDraft } from "../dashboard/data";
import { DateTimeField, EditorTimeField } from "../dashboard/DateTimeField";
import { DashboardDropdown } from "../dashboard/DashboardDropdown";
import { PlacesField } from "../dashboard/PlacesField";
import { Text } from "../ui/Text";
import { StudioFilterTabs } from "./StudioFilters";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { venueTime, wallTime } from "./editorDraft";
import { displayDate, e, EditorAction, EditorCard, EditorField, EditorPoster, EditorTarget, summary, useEditorText } from "./StudioEditorControls";

export type StepProps = {
  draft: EventDraft;
  update(value: Partial<EventDraft>): void;
  error(key: string): string | undefined;
};

export function CoverButtons({ edit, template }: { edit(): void; template?: () => void }) {
  const { t } = useEditorText();
  return <>
    {template && <Pressable testID="flow-template" accessibilityRole="button" onPress={template} style={e.chip}>
      <Copy color={c.ink} size={16} /><Text style={[e.strong, { fontSize: 13 }]}>{t("useTemplate")}</Text>
    </Pressable>}
    <View style={{ flex: 1 }} />
    <Pressable testID="flow-cover" accessibilityRole="button" onPress={edit} style={e.chip}>
      <Images color={c.ink} size={16} /><Text style={[e.strong, { fontSize: 13 }]}>{t("editCover")}</Text>
    </Pressable>
  </>;
}

export function DetailsStep({ draft, update, error, source, template, edit, lineup }: StepProps & {
  source?: string; template?: () => void; edit(): void; lineup(): void;
}) {
  const { t, copy } = useEditorText();
  const { wide, desktop, width } = useFlowLayout();
  const filter = (id: "category" | "vibe", options: readonly string[], label: string) =>
    <EditorTarget field={id} style={{ flex: 1, minWidth: 130, gap: 7 }}>
      <Text style={e.label}>{label}</Text>
      <DashboardDropdown testID={"flow-input-" + id} hideLabel label={label} value={draft[id]}
        options={[...new Set([draft[id], ...options])].filter(Boolean).map(value => ({ value, label: value }))}
        onChange={value => update({ [id]: value })}
        triggerStyle={e.control} error={error(id)} placeholder={copy("eventEditor.select")} />
    </EditorTarget>;
  return <View style={{ gap: wide ? desktop ? 36 : 24 : 12 }}>
    {!wide ? <EditorPoster title={draft.title || t("newEvent")} uri={draft.bannerUrl} size={width < 360 ? 26 : 34} height={146}
      caption={source ? summary(draft.locationName, t("newEdition")) : summary(draft.category, draft.vibe)}>
      <CoverButtons edit={edit} template={template} />
    </EditorPoster> : <View style={[e.line, { minHeight: 44, gap: 8, justifyContent: "space-between" }]}>
      <Text style={[e.link, { textTransform: "uppercase", fontSize: 12, letterSpacing: 1 }]}>{t(source ? "newEdition" : "info")}</Text>
      {source ? <Text style={e.label}>{t("from", { name: source })}</Text> : template &&
        <EditorAction id="flow-template" label={t("useTemplate")} icon={Copy} onPress={template} secondary small />}
    </View>}
    <EditorField id="name" label={t("name")} value={draft.title} onChange={title => update({ title })} error={error("title")} />
    <View style={[e.line, { flexWrap: "wrap", alignItems: "flex-start", gap: 14 }]}>
      {filter("category", categories, copy("eventForm.category"))}
      {filter("vibe", eventVibes, copy("eventEditor.atmosphere"))}
    </View>
    <EditorField id="description" label={copy("eventForm.description")} multiline={desktop ? 144 : wide ? 126 : 96}
      value={draft.description} onChange={description => update({ description })} error={error("description")} />
    <EditorCard id="flow-lineup" icon={source ? Copy : Mic2} label={t(source ? "newEdition" : "lineup")}
      style={{ marginTop: wide ? 10 : 14, minHeight: wide ? 84 : 72 }}
      hint={summary(copy("eventEditor.artistCount", { count: draft.lineup?.length ?? 0 }), t(source ? "freshHint" : "artists"))} onPress={lineup} />
  </View>;
}

export function Templates({ events, selected, change }: {
  events: readonly DashboardEvent[]; selected?: string; change(id: string): void;
}) {
  const { language, t } = useEditorText();
  const { wide } = useFlowLayout();
  return <View style={{ gap: 28 }}>
    <Text style={e.section}>{t("choose")}</Text>
    <Text style={[e.label, { marginBottom: 18 }]}>{t(events.length ? "chooseHint" : "noPast")}</Text>
    {events.map(item => <EditorPoster id={"flow-source-" + item.id} key={item.id} title={item.title}
      uri={item.bannerUrl} caption={summary(displayDate(wallTime(item.startTime), language), item.locationName)}
      size={wide ? 45 : 43} height={214} onPress={() => change(item.id)}>
      {events.length > 1 && selected === item.id && <Check size={24} color={c.green} />}
    </EditorPoster>)}
    {!!events.length && <>
      <EditorCard icon={CalendarClock} label={t("fresh")} hint={t("freshHint")} />
      <Text style={e.label}>{t("safe")}</Text>
    </>}
  </View>;
}

export function VenueStep({ draft, update, error }: StepProps) {
  const { copy, language, t } = useEditorText();
  const venue = React.useRef<TextInputInstance>(null);
  const { wide, desktop } = useFlowLayout();
  const date = (key: "startTime" | "endTime", label: string) => {
    const [day = "", clock = ""] = draft[key].split("T");
    const set = (nextDay: string, nextClock: string) => update({ [key]: nextDay + "T" + nextClock });
    return <EditorTarget field={key} style={{ gap: 6 }}>
      <View style={[e.line, { gap: 13, alignItems: "flex-start" }]}>
        <View style={{ flex: 1.55, gap: 7 }}>
          <Text style={e.label}>{label}</Text>
          <DateTimeField label={label} hideLabel dateOnly value={day} onChange={day => set(day, clock)}
            triggerHeight={53} triggerStyle={e.control}
            triggerContent={<><Text style={[e.text, { flex: 1 }]}>{displayDate(day, language) || t("enterDate")}</Text>
              <ChevronDown size={16} color={c.muted} /></>} />
        </View>
        <View style={{ flex: 1, gap: 7 }}>
          <Text style={e.label}>{copy("datePicker.time")}</Text>
          <EditorTimeField value={clock} onChange={clock => set(day, clock)} />
        </View>
      </View>
      {!!error(key) && <Text style={e.error}>{error(key)}</Text>}
    </EditorTarget>;
  };
  const duration = Date.parse(venueTime(draft.endTime)) - Date.parse(venueTime(draft.startTime));
  const nextDay = duration > 0 && shiftCalendarDay(draft.startTime.slice(0, 10), 1) === draft.endTime.slice(0, 10);
  return <View style={{ gap: desktop ? 32 : wide ? 16 : 20 }}>
    <Text style={e.section}>{t("when")}</Text>
    {date("startTime", t("starts"))}
    {date("endTime", t("ends"))}
    {duration > 0 && <View style={[e.line, e.control, { gap: 12, minHeight: 42 }]}>
      <Clock3 size={17} color={c.pink} />
      <Text style={e.label}>{summary(Math.floor(duration / 3600000) + " h" +
        (duration % 3600000 ? " " + Math.floor(duration / 60000 % 60) + " min" : ""), nextDay ? t("tomorrow") : "")}</Text>
    </View>}
    <Text style={[e.section, { marginTop: 10 }]}>{t("where")}</Text>
    <EditorTarget field="city">
      <DashboardDropdown testID="flow-city" label={copy("eventForm.city")} value={draft.city}
        placeholder={copy("eventForm.cityPlaceholder")} triggerStyle={e.control}
        options={[...new Set([draft.city, ...eventCities])].filter(Boolean).map(value => ({ value, label: value }))}
        onChange={city => update({ city })} error={error("city")} />
    </EditorTarget>
    <EditorTarget field="locationName" input={venue}>
      <PlacesField inputRef={venue} value={draft.locationName} error={error("locationName") || error("latitude") || error("longitude")}
        onChange={locationName => update({ locationName, googlePlaceId: "", latitude: NaN, longitude: NaN })}
        onSelect={place => update({ locationName: place.name, googlePlaceId: place.placeId, latitude: place.lat, longitude: place.lng })} />
    </EditorTarget>
    <Text style={e.label}>{summary(t("zone"), draft.googlePlaceId && Number.isFinite(draft.latitude) && Number.isFinite(draft.longitude)
      ? draft.latitude.toFixed(5) + ", " + draft.longitude.toFixed(5) : "")}</Text>
  </View>;
}

export function ReviewStep({ draft, update, error, navigate, external }: StepProps & {
  navigate(step: number): void; external: boolean;
}) {
  const { wide } = useFlowLayout();
  const { t, copy, language } = useEditorText();
  const date = summary(displayDate(draft.startTime, language), draft.startTime.slice(11));
  const tickets = draft.ticketTypes ?? [];
  const prices = [...new Set(tickets.map(type => type.priceRon))].sort((a, b) => a - b);
  const capacity = tickets.reduce((sum, type) => sum + type.capacity, 0);
  return <View style={{ gap: 15 }}>
    {wide ? <>
      <Text style={e.section}>{t("summary")}</Text>
      <EditorCard id="flow-review-info" label={draft.title} icon={Pencil} hint={summary(draft.category, copy("eventEditor.artistCount", { count: draft.lineup?.length ?? 0 }))} onPress={() => navigate(0)} />
    </> : <EditorPoster title={draft.title} caption={summary(date, draft.locationName)} size={35} height={138} uri={draft.bannerUrl}
      onPress={() => navigate(0)} id="flow-review-info" />}
    <EditorCard id="flow-review-date" label={date} icon={CalendarDays} hint={summary(draft.locationName, draft.city)} onPress={() => navigate(1)} />
    <EditorCard id="flow-review-tickets" label={external ? t("external") : summary(t("count", { count: capacity }), t("types", { count: tickets.length }))}
      icon={Tickets} hint={external ? draft.externalTicketUrl : prices.length ? prices.join(" / ") + " RON" : ""} onPress={() => navigate(2)} />
    <Text style={[e.section, { marginTop: 18 }]}>{t("timing")}</Text>
    <StudioFilterTabs options={[{ value: "published", label: t("publishNow") }, { value: "scheduled", label: t("scheduled") }]}
      value={draft.status === "scheduled" ? "scheduled" : "published"} onChange={status => update({ status })} />
    {draft.status === "scheduled" ? <EditorTarget field="publishAt">
      <DateTimeField label={t("zone")} value={draft.publishAt ?? ""} triggerStyle={e.control}
        onChange={publishAt => update({ publishAt })} error={error("publishAt")} />
    </EditorTarget> :
      <Text style={[e.label, { marginTop: 20 }]}>{t("publishHint")}</Text>}
  </View>;
}

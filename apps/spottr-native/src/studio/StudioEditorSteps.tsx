import { ClubPicker } from "../venues/ClubsScreen";
import { studioVenueOptions, venuePatch, type Venue } from "@packages/app-core/venues/domain";
import React from "react";
import { Pressable, View } from "react-native";
import { CalendarClock, CalendarDays, Check, ChevronDown, ChevronRight, Clock3, MapPin, Mic2, Pencil, Ticket } from "lucide-react-native";
import { eventCities, eventVibes } from "@packages/app-core/events/constants";
import { shiftCalendarDay } from "@packages/app-core/events/discoveryFilters";
import { accessSummary } from "@packages/app-core/events/accessSchedule";
import { normalizeStudioSearch } from "@packages/app-core/studio/filters";
import { categories } from "../data/events";
import type { DashboardEvent, EventDraft } from "../dashboard/data";
import { DateTimeField, EditorTimeField } from "../dashboard/DateTimeField";
import { StudioPicker } from "./StudioPicker";
import { StudioProgram } from "./StudioProgram";
import { PlacesField } from "../dashboard/PlacesField";
import { Text } from "../ui/Text";
import { StudioFilterTabs } from "./StudioFilters";
import { flowColors as c, useFlowLayout } from "./flowTheme";
import { artistCount, eventDuration, venueTime, wallTime } from "./editorDraft";
import { displayDate, e, EditorCard, EditorField, EditorPoster, EditorTarget, summary, useEditorText } from "./StudioEditorControls";

export type StepProps = {
  draft: EventDraft;
  update(value: Partial<EventDraft>): void;
  error(key: string): string | undefined;
};

// Keep the stored value intact if its capitalization or diacritics differ from the catalog.
function pickerOptions(current: string, choices: readonly string[], genre = false) {
  const seen = new Set<string>();
  return [current, ...choices].flatMap(value => {
    if (!value) return [];
    const key = normalizeStudioSearch(value);
    if (seen.has(key)) return [];
    seen.add(key);
    const label = genre && choices.includes(value)
      ? value.toLowerCase().replace(/\b[a-z]/g, first => first.toUpperCase()) : value;
    return [{ value, label }];
  });
}

export function DetailsStep({ draft, update, error, source, cover, lineup }: StepProps & {
  source?: string; cover?: React.ReactNode; lineup?(): void;
}) {
  const { t, copy, language } = useEditorText();
  const { wide, desktop, width, height } = useFlowLayout();
  const compact = wide && height < 850;
  const filter = (id: "category" | "vibe", options: readonly string[], label: string) =>
    <EditorTarget field={id} style={{ flex: 1, minWidth: 130, gap: 7 }}>
      <Text style={e.label}>{label}</Text>
      <StudioPicker testID={"flow-input-" + id} hideLabel label={label} value={draft[id]}
        options={pickerOptions(draft[id], options, id === "category")}
        onChange={value => update({ [id]: value })}
        triggerStyle={e.control} error={error(id)} placeholder={copy("eventEditor.select")} />
    </EditorTarget>;
  return <View style={{ gap: compact ? 18 : wide ? 24 : 14 }}>
    {!wide ? <EditorTarget field="bannerUrl" style={{ marginBottom: 3 }}>
      <EditorPoster title={draft.title || t("newEvent")} uri={draft.bannerUrl} size={width < 360 ? 26 : 35} height={146}
        caption={source ? summary(draft.locationName, t("newEdition")) : summary(draft.category, draft.vibe)} cover={cover} />
    </EditorTarget> : <View style={[e.line, { minHeight: 44, gap: 8, justifyContent: "space-between" }]}>
      <Text style={[e.link, { textTransform: "uppercase", fontSize: 12, letterSpacing: 1 }]}>{t(source ? "newEdition" : "info")}</Text>
      {source && <Text style={[e.label, { flexShrink: 1 }]}>{t("from", { name: source })}</Text>}
    </View>}
    <EditorField id="name" label={t("name")} value={draft.title} onChange={title => update({ title })} error={error("title")} />
    <View style={[e.line, { flexWrap: "wrap", alignItems: "flex-start", gap: 14 }]}>
      {filter("category", categories, copy("eventForm.category"))}
      {filter("vibe", eventVibes, copy("eventEditor.atmosphere"))}
    </View>
    <EditorField id="description" label={copy("eventForm.description")} multiline={compact ? 100 : desktop ? 126 : wide ? 110 : 97}
      value={draft.description} onChange={description => update({ description })} error={error("description")} />
    {!!source && <Text style={e.label}>{t("freshHint")}</Text>}
    {lineup && <EditorCard id="flow-lineup" icon={Mic2} label={t("lineup")}
      style={{ marginTop: wide ? 0 : 12, minHeight: wide ? 72 : 73 }}
      hint={summary(artistCount(language, draft.lineup?.length ?? 0), t("artists"))} onPress={lineup} />}
  </View>;
}

export function Templates({ events, selected, change }: {
  events: readonly DashboardEvent[]; selected?: string; change(id: string): void;
}) {
  const { language, t } = useEditorText();
  const { wide } = useFlowLayout();
  return <View style={{ gap: 28 }}>
    <Text style={[e.section, { marginTop: 6, marginBottom: -6 }]}>{t("choose")}</Text>
    <Text style={[e.label, { marginBottom: 24 }]}>{t(events.length ? "chooseHint" : "noPast")}</Text>
    {events.map(item => <EditorPoster id={"flow-source-" + item.id} key={item.id} title={item.title}
      uri={item.bannerUrl} caption={summary(displayDate(wallTime(item.startTime), language, false), item.locationName)}
      size={wide ? 45 : 43} height={216} onPress={() => change(item.id)}>
      {events.length > 1 && selected === item.id && <Check size={24} color={c.green} />}
    </EditorPoster>)}
    {!!events.length && <>
      <EditorCard icon={CalendarClock} label={t("fresh")} hint={t("freshHint")} style={{ marginTop: 7 }} />
      <Text style={[e.label, { marginTop: 16 }]}>{t("safe")}</Text>
    </>}
  </View>;
}

export function VenueStep({ draft, update, error, venues }: StepProps & { venues: Venue[] }) {
  const { selected, options } = studioVenueOptions(venues, draft.locationSelection, draft.googlePlaceId);
  const locationError = error("locationName") || error("city") || error("latitude") || error("longitude");
  const { copy, language, t } = useEditorText();
  const { wide, desktop } = useFlowLayout();
  const caret = <ChevronDown size={17} color={c.muted} />;
  const date = (key: "startTime" | "endTime", label: string) => {
    const [day = "", clock = ""] = draft[key].split("T");
    const set = (nextDay: string, nextClock: string) => update({ [key]: nextDay + "T" + nextClock });
    return <EditorTarget field={key} style={{ gap: 6 }}>
      <View style={[e.line, { gap: 14, alignItems: "flex-start" }]}>
        <View style={{ flex: 1.58, gap: 7 }}>
          <Text style={e.label}>{label}</Text>
          <DateTimeField label={label} hideLabel dateOnly value={day} onChange={day => set(day, clock)}
            triggerHeight={53} triggerStyle={e.control}
            triggerContent={<><Text style={[e.text, { flex: 1 }]}>{displayDate(day, language) || t("enterDate")}</Text>{caret}</>} />
        </View>
        <View style={{ flex: 1, gap: 7 }}>
          <Text style={e.label}>{copy("datePicker.time")}</Text>
          <EditorTimeField value={clock} onChange={clock => set(day, clock)} triggerStyle={e.control}
            accessibilityLabel={summary(label, copy("datePicker.time"), clock)}
            triggerContent={<><Text style={[e.text, { flex: 1 }]}>{clock || "--:--"}</Text>{caret}</>} />
        </View>
      </View>
      {!!error(key) && <Text style={e.error}>{error(key)}</Text>}
    </EditorTarget>;
  };
  const duration = Date.parse(venueTime(draft.endTime)) - Date.parse(venueTime(draft.startTime));
  const nextDay = duration > 0 && shiftCalendarDay(draft.startTime.slice(0, 10), 1) === draft.endTime.slice(0, 10);
  const durationText = eventDuration(duration, language);
  return <View style={{ gap: desktop ? 35 : wide ? 21 : 24 }}>
    <Text style={[e.section, !wide && { marginTop: 4, marginBottom: 4 }]}>{t("when")}</Text>
    {date("startTime", t("starts"))}
    {date("endTime", t("ends"))}
    {duration > 0 && <View style={[e.line, { gap: 12, minHeight: 42, borderRadius: 15, backgroundColor: "#1B1B20", paddingHorizontal: 14, marginTop: wide ? 0 : -5 }]}>
      <Clock3 size={17} color={c.pink} />
      <Text style={[e.label, { color: c.ink, fontSize: 14 }]}>{summary(durationText, nextDay ? t("tomorrow") : "")}</Text>
    </View>}
    <StudioProgram draft={draft} update={update} error={error}/>
    <Text style={[e.section, { marginTop: 8, marginBottom: 2 }]}>{t("where")}</Text>
    {options.length ? <EditorTarget field="locationName" style={{ gap: 7 }}>
      {options.length === 1 && selected ?
        <EditorCard id="studio-venue" icon={MapPin} label={selected.name} hint={summary(selected.address, selected.city)} /> :
        <StudioPicker testID="studio-venue" label={copy("eventForm.venue")} value={selected?.id ?? ""}
          placeholder={copy("eventForm.venue")} triggerStyle={e.control} options={options}
          onChange={id => {
            const venue = venues.find(v => v.id === id);
            if (venue) update(venuePatch(venue));
          }} />}
      {!!locationError && <Text style={e.error}>{locationError}</Text>}
    </EditorTarget> : <>
      <EditorTarget field="city" style={{ gap: 7 }}>
        <Text style={e.label}>{copy("eventForm.city")}</Text>
        <StudioPicker testID="flow-city" hideLabel label={copy("eventForm.city")} value={draft.city}
          placeholder={copy("eventForm.cityPlaceholder")} triggerStyle={e.control}
          options={pickerOptions(draft.city, eventCities)}
          onChange={city => update({ city })} error={error("city")} />
      </EditorTarget>
      <EditorTarget field="locationName" style={{ gap: 7 }}>
        <Text style={e.label}>{copy("eventForm.venue")}</Text>
        <ClubPicker choose={update}/>
        <PlacesField value={draft.locationName} error={error("locationName") || error("latitude") || error("longitude")}
          onSelect={place => update({locationSelection:{kind:"google",googlePlaceId:place.placeId},locationAddress:undefined, locationName: place.name, googlePlaceId: place.placeId, latitude: place.lat, longitude: place.lng })} />
      </EditorTarget>
    </>}
    <Text style={[e.label, { marginTop: -6 }]}>{t("zone")}</Text>
  </View>;
}

export function PublishTime({ draft, update, error, previous }: StepProps & { previous?: string }) {
  const { t, copy, language } = useEditorText();
  return <EditorTarget field="publishAt" testID="flow-publishAt" style={{ marginTop: 20, gap: 8 }}>
    {previous !== undefined && <Text style={e.label}>{copy("eventForm.publishAt")}{previous && previous !== draft.publishAt
      ? " · " + summary(displayDate(previous, language), previous.slice(11)) + " →" : ""}</Text>}
    <DateTimeField hideLabel label={t("zone")} value={draft.publishAt ?? ""} triggerHeight={72}
      triggerStyle={[e.option, { minHeight: 72, paddingHorizontal: 15, gap: 14 }]}
      triggerContent={<><CalendarClock color={c.ink} size={21} strokeWidth={1.8} />
        <View style={{ flex: 1, gap: 7 }}>
          <Text style={e.strong}>{draft.publishAt ? summary(displayDate(draft.publishAt, language), draft.publishAt.slice(11)) : t("enterDate")}</Text>
          <Text style={e.label}>{t("zone")}</Text>
        </View><ChevronRight size={16} color="#898994" /></>}
      onChange={publishAt => update({ publishAt })} error={error("publishAt")} />
  </EditorTarget>;
}

export function ReviewStep({ draft, update, error, navigate, external, cover }: StepProps & {
  navigate(step: number): void; external: boolean; cover?: React.ReactNode;
}) {
  const { wide, desktop } = useFlowLayout();
  const { t, language } = useEditorText();
  const date = summary(displayDate(draft.startTime, language), draft.startTime.slice(11));
  const tickets = draft.ticketTypes ?? [];
  const prices = [...new Set(tickets.map(type => type.priceRon))].sort((a, b) => a - b);
  const capacity = tickets.reduce((sum, type) => sum + type.capacity, 0);
  const priceRange = prices.length > 1 ? [prices[0], prices[prices.length - 1]].join(language === "ro" ? " – " : " to ") : prices[0];
  return <View style={{ gap: desktop ? 28 : wide ? 20 : 14, paddingTop: desktop ? 9 : 0 }}>
    {wide ? <Text style={e.section}>{t("summary")}</Text> :
      <EditorPoster title={draft.title} caption={summary(date, draft.locationName)} size={35} height={138} uri={draft.bannerUrl}
        cover={cover} />}
    <EditorCard id="flow-review-info" label={wide ? draft.title : t("details")} icon={Pencil}
      hint={summary(draft.category, artistCount(language, draft.lineup?.length ?? 0))} onPress={() => navigate(0)} />
    <EditorCard id="flow-review-date" style={{ marginTop: desktop ? 11 : 2 }} label={date} icon={CalendarDays} hint={summary(draft.locationName, draft.city)} onPress={() => navigate(1)} />
    <EditorCard id="flow-review-tickets" label={external ? t("external") : summary(t("count", { count: capacity }), t("types", { count: tickets.length }))}
      icon={Ticket} hint={external ? draft.externalTicketUrl : prices.length ? priceRange + " RON" : ""} onPress={() => navigate(2)} />
    <EditorCard id="flow-review-doors" label={t("program")} icon={CalendarClock}
      hint={accessSummary(draft)+" · "+t("zone")} onPress={()=>navigate(2)}/>
    <Text style={[e.section, { marginTop: 20, marginBottom: 12 }]}>{t("timing")}</Text>
    <StudioFilterTabs variant="editor" options={[{ value: "published", label: t("publishNow") }, { value: "scheduled", label: t("scheduled") }]}
      value={draft.status === "scheduled" ? "scheduled" : "published"} onChange={status => update({ status })} />
    {draft.status === "scheduled" ? <PublishTime draft={draft} update={update} error={error} /> :
      <Text style={[e.label, { marginTop: 20 }]}>{t("publishHint")}</Text>}
  </View>;
}

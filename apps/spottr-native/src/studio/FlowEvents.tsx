import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Keyboard, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronLeft, ChevronRight, Package, Plus, Shirt, X } from "lucide-react-native";
import { dashboardEventStatus, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { isDashboardEventLive } from "@packages/app-core/events/dashboardFeatured";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import {
  filterStudioEvents, parseStudioEventFilter, studioEventFilterGroups, studioFilterSelection,
  type StudioEventsTab, type StudioFilterValues,
} from "@packages/app-core/studio/filters";
import type { WardrobeEvent } from "@packages/app-core/wardrobe/model";
import { accountApi, useAuth } from "../auth/AuthProvider";
import type { DashboardEvent } from "../dashboard/data";
import { useStudioBackStep } from "../dashboard/StudioBack";
import { usePreferences } from "../usePreferences";
import { EventImage } from "../ui/common";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { PosterTitle, useFlowText } from "./FlowControls";
import { Meter } from "./FlowHome";
import { formatAmount } from "./FlowMetrics";
import { StudioFilterButton, StudioFilterChips, StudioFilters, StudioFilterTabs } from "./StudioFilters";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Props = {
  events: DashboardEvent[];
  onEvent(id: string): void;
  onEditDraft?(id: string): void;
  onUnclaimed?(id: string): void;
  onCreate(): void;
  initialFilter?: string;
  active?: boolean;
  now: number;
};

const tabs = ["active", "drafts", "past"] as const;
type ListState = { query: string; values: StudioFilterValues; limit: number };
const pageSize = 12;

export function FlowEvents(props: Props) {
  const { user } = useAuth("account");
  const scope = JSON.stringify([user?.id, user?.role, props.events[0]?.organizerId]);
  return <EventCatalog key={scope} {...props} scope={scope} />;
}

function EventCatalog({ events, now, initialFilter, active = true, scope, onCreate, onEvent, onEditDraft, onUnclaimed }: Props & { scope: string }) {
  const { wide, desktop, top, pad, bottom, width } = useFlowLayout();
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const [tab, setTab] = useState<StudioEventsTab>(() => parseStudioEventFilter(initialFilter).tab);
  const [lists, setLists] = useState<Record<StudioEventsTab, ListState>>(() => {
    const empty = { query: "", values: {}, limit: pageSize };
    const initial = parseStudioEventFilter(initialFilter);
    return { active: empty, drafts: empty, past: empty, [initial.tab]: { ...empty, values: initial.values } };
  });
  const { query, values, limit } = lists[tab];
  const [showSearch, setShowSearch] = useState(false);
  const searching = !wide && showSearch;
  const list = useRef<ScrollViewInstance>(null);
  const offsets = useRef({ active: 0, drafts: 0, past: 0, search: 0 });
  const section = searching ? "search" : tab;
  const groups = useMemo(() => studioEventFilterGroups(tab, language, events), [tab, language, events]);
  const selected = studioFilterSelection(groups, values);
  const filtered = useMemo(() => filterStudioEvents(events, tab, query, values, now), [events, tab, query, values, now]);
  const rows = filtered.slice(0, limit);
  const clothes = useQuery({
    queryKey: ["studio-wardrobe-catalog", scope],
    enabled: active && tab === "past" && !!onUnclaimed && events.length > 0,
    queryFn: ({ signal }) => accountApi<WardrobeEvent[]>("/wardrobe/events", { signal }),
    retry: false,
  });
  const stored = new Map((clothes.isSuccess && !clothes.isFetching ? clothes.data ?? [] : [])
    .filter(item => item.canManage && item.storedItems).map(item => [item.id, item.storedItems]));

  const closeSearch = () => { Keyboard.dismiss(); setShowSearch(false); };
  useStudioBackStep(active && searching ? closeSearch : undefined);
  useLayoutEffect(() => {
    if (active) list.current?.scrollTo({ y: offsets.current[section], animated: false });
  }, [active, section]);
  const change = (patch: Partial<ListState>) => {
    offsets.current[section] = offsets.current[tab] = 0;
    list.current?.scrollTo({ y: 0, animated: false });
    setLists(previous => ({ ...previous, [tab]: { ...previous[tab], ...patch, limit: pageSize } }));
  };
  const selection = { groups, values, onApply: (next: StudioFilterValues) => change({ values: next }) };
  const filters = <StudioFilters {...selection} title={t(tab === "drafts" ? "filter.drafts" : tab === "past" ? "past" : "events")}
    query={query} placeholder={t("filter.search")} onQueryChange={next => change({ query: next })}
    onOpenSearch={!wide && !searching ? () => setShowSearch(true) : undefined} autoFocus={searching}
    count={draft => filterStudioEvents(events, tab, query, draft, now).length}
    resultLabel={count => t("filter.showEvents", { count })} />;
  const chips = <StudioFilterChips {...selection} resultLabel={t("filter.events", { count: filtered.length })} />;
  const toolWidth = desktop ? 350 : Math.min(394, width * .33);
  const compact = !wide && (tab !== "active" || searching);
  const firstUpcoming = tab === "active" ? rows.findIndex(event => !isDashboardEventLive(event, now)) : -1;
  const divided = wide && firstUpcoming > 0;
  const hasCriteria = selected.length > 0 || !!query.trim();
  const more = () => {
    if (limit >= filtered.length) return;
    setLists(previous => ({ ...previous, [tab]: { ...previous[tab], limit: limit + pageSize } }));
  };
  const month = useMemo(() => new Intl.DateTimeFormat(language, {
    month: "long", year: "numeric", timeZone: DISCOVERY_TIME_ZONE,
  }), [language]);
  const heading = (item: DashboardEvent) => {
    if (tab === "past") return Number.isFinite(Date.parse(item.endTime)) ? month.format(new Date(item.endTime)) : t("past");
    if (tab === "drafts") return t("resumeAction");
    return isDashboardEventLive(item, now) ? t("live") : t("filter.coming");
  };

  return <View style={[s.page, { paddingTop: top }]} testID="flow-events">
    <View style={{ paddingHorizontal: pad }}>
      <View style={[s.line, { minHeight: 56, gap: wide ? 16 : searching ? 12 : 6 }]}>
        {searching && <StudioFilterButton icon={ChevronLeft} id="studio-close-search"
          label={t("goBack")} onPress={closeSearch} />}
        <Text accessibilityRole="header" style={[s.title, wide && s.wideTitle, width < 360 && { fontSize: 24 }]}>
          {t(searching ? "filter.find" : "events")}
        </Text>
        {!searching && (wide ?
          <MotionPressable testID="flow-create" accessibilityRole="button" onPress={onCreate} style={s.create}>
            <Plus color={c.ink} size={19} /><Text style={s.createText}>{t("newEvent")}</Text>
          </MotionPressable> : <>
            {filters}
            <StudioFilterButton icon={Plus} id="flow-create" label={t("newEvent")} onPress={onCreate} />
          </>)}
      </View>
      {searching ? <View style={{ marginTop: 33 }}>{filters}</View> :
        <View style={[s.line, { marginTop: wide ? (desktop ? 40 : 34) : 14, gap: 18 }]}>
          <View style={{ width: wide ? toolWidth : "100%" }}>
            <StudioFilterTabs<StudioEventsTab> value={tab} onChange={setTab} options={tabs.map(value => ({ value, label: t("filter." + value) }))} />
          </View>
          {wide && <>
            <View style={{ flex: 1 }}>{chips}</View>
            <View style={{ width: toolWidth }}>{filters}</View>
          </>}
        </View>}
      {!wide && selected.length > 0 && <View style={{ marginTop: 13 }}>{chips}</View>}
      {!wide && !searching && !!query && <MotionPressable accessibilityRole="button" style={s.term}
        accessibilityLabel={copy("search.clearInput")} onPress={() => change({ query: "" })}>
        <Text style={s.caption} numberOfLines={1}>{query}</Text><X size={17} color={c.ink} />
      </MotionPressable>}
    </View>
    <ScrollView ref={list} style={{ flex: 1 }} testID="flow-events-list" showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" scrollEventThrottle={32}
      onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
        if (!active || layoutMeasurement.height <= 0) return;
        offsets.current[section] = Math.max(0, contentOffset.y);
        if (contentSize.height - contentOffset.y - layoutMeasurement.height < 300) more();
      }}
      contentContainerStyle={{ paddingHorizontal: pad, paddingBottom: bottom, paddingTop: wide ? 35 : compact ? 38 : 15 }}>
      {!rows.length && <View style={s.empty}>
        <Text style={s.caption}>{t("filter." + (hasCriteria ? "noMatches" :
          tab === "active" ? "noActive" : tab === "past" ? "noPast" : "noDrafts"))}</Text>
        {hasCriteria && <MotionPressable accessibilityRole="button" style={s.secondary}
          onPress={() => change({ values: {}, query: "" })}>
          <Text style={s.createText}>{copy("common.reset")}</Text>
        </MotionPressable>}
      </View>}
      <View style={[s.grid, wide && s.wideGrid]}>
        {rows.map((event, index) => {
          const previous = rows[index - 1];
          const upcoming = divided && index >= firstUpcoming;
          const count = tab === "past" && Date.parse(event.endTime) <= now ? stored.get(event.id) : undefined;
          const open = () => (tab === "drafts" && onEditDraft ? onEditDraft : onEvent)(event.id);
          const sectionTitle = compact && (!previous || heading(previous) !== heading(event)) ? heading(event) : undefined;
          return <React.Fragment key={event.id}>
            {sectionTitle && <Text accessibilityRole="header" style={s.groupTitle}>{sectionTitle}</Text>}
            {divided && index === firstUpcoming && <Text accessibilityRole="header" style={s.upcoming}>{t("filter.coming")}</Text>}
            <View style={wide ? [s.column, upcoming && { width: "100%" }] : { width: "100%" }}>
              {compact ? <EventRow {...{ event, tab, open }} /> :
                <EventPoster {...{ event, tab, now, open }} strip={upcoming} />}
            </View>
            {!!count && onUnclaimed && <View style={wide ? s.column : { width: "100%" }}>
              <MotionPressable testID={"flow-unclaimed-" + event.id}
              accessibilityRole="button" style={s.review}
              onPress={() => onUnclaimed(event.id)}>
              {wide ? <Package size={23} color={c.pink} /> : <Shirt size={22} color="#FFB169" />}
              <View style={{ flex: 1, gap: 10 }}>
                <Text style={s.name}>{t("filter.stored", { count })}</Text>
                <Text style={s.caption}>{event.title}</Text>
                <Text style={s.reviewAction}>{t("filter.review")}</Text>
              </View>
              <ChevronRight size={18} color={c.muted} />
              </MotionPressable>
            </View>}
          </React.Fragment>;
        })}
      </View>
      {tab === "drafts" && !wide && !searching && <MotionPressable accessibilityRole="button" style={s.secondary} onPress={onCreate}>
        <Plus size={19} color={c.ink} /><Text style={s.createText}>{t("filter.create")}</Text>
      </MotionPressable>}
    </ScrollView>
  </View>;
}

type ItemProps = { event: DashboardEvent; tab: StudioEventsTab; open(): void };

function eventDate(time: string, language: string, dateOnly = false) {
  const date = new Date(time);
  if (!Number.isFinite(date.getTime())) return "";
  const day = date.toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB", {
    day: "numeric", month: "short", timeZone: DISCOVERY_TIME_ZONE,
  });
  return dateOnly ? day : day + "  ·  " + date.toLocaleTimeString("en-GB", {
    hour: "2-digit", minute: "2-digit", timeZone: DISCOVERY_TIME_ZONE,
  });
}

function EventRow({ event, tab, open }: ItemProps) {
  const { t, language } = useFlowText();
  const draft = tab === "drafts";
  const city = event.locationName || event.city || t("filter.noVenue");
  const sold = studioEventMetrics(event).sold;
  return <MotionPressable accessibilityRole="button" onPress={open} testID={"flow-event-row-" + event.id} style={s.item}>
    <EventImage uri={event.bannerUrl} style={s.thumb} fallback="neutral" fadeIn={false} />
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={s.name}>{event.title || t("filter.noTitle")}</Text>
      <Text style={s.caption}>{draft ? [event.category, event.vibe].filter(Boolean).join("  ·  ") :
        eventDate(event.startTime, language, tab === "past") + (tab === "past" ? "  ·  " + city : "")}</Text>
      <Text style={s.note}>{draft && event.updatedAt ? t("filter.edited", { date: eventDate(event.updatedAt, language) }) :
        tab === "past" && sold != null ? sold + " " + t("tickets") : city}</Text>
    </View>
    <ChevronRight size={17} color={c.muted} />
  </MotionPressable>;
}

function EventPoster({ event, tab, now, open, strip }: ItemProps & { now: number; strip: boolean }) {
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const { wide, desktop, width } = useFlowLayout();
  const { sold, capacity, revenue, scanned } = studioEventMetrics(event);
  const live = isDashboardEventLive(event, now);
  const status = tab === "drafts" ? t("filter.draft") : live ? t("filter.live") : event.status === "published" && tab === "active"
    ? t("filter.upcoming") : copy(dashboardEventStatus(event, now));
  const date = eventDate(event.startTime, language, tab === "past");
  const location = event.locationName || event.city || t("filter.noVenue");
  const sale = sold == null ? "" : sold + (capacity ? " / " + capacity : "") + " " + t("filter.sold");
  const salesStyle = [s.sales, wide && { fontSize: 16.5, lineHeight: 21 }];
  const titleSize = wide && !strip ? Math.min(65, width * .057, Math.max(35, 65 * Math.sqrt(18 / Math.max(1, event.title.length)))) : 37;
  const meter = tab === "active" && <Meter value={sold} max={capacity} />;
  return <MotionPressable accessibilityRole="button" testID={"flow-event-row-" + event.id} onPress={open}
    style={[s.poster, wide && s.widePoster, { minHeight: strip ? 127 : desktop ? 360 : wide ? 336 : 179 },
      strip && s.strip]}>
    <EventImage uri={event.bannerUrl} fallback="neutral" style={StyleSheet.absoluteFill} fadeIn={false} />
    <LinearGradient style={StyleSheet.absoluteFill} colors={["#080911BD", "#0C0D144A", "#06060A05"]}
      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} locations={[0, .52, 1]} />
    <LinearGradient style={StyleSheet.absoluteFill} colors={["#07070B47", "#07070B08", "#07070B45", "#08080CEB", "#060609FA"]}
      locations={[0, .28, .56, .88, 1]} />
    {!strip && <View style={[s.line, { justifyContent: "space-between", gap: 10 }]}>
      <View style={[s.status, wide && s.wideStatus]}>
        {live && <View style={s.dot} />}
        <Text style={[s.statusText, wide && { fontSize: 14 }]}>{status}</Text>
      </View>
      <Text style={[s.date, wide && { fontSize: 15.5 }]}>{date}</Text>
    </View>}
    <View style={{ flexGrow: 1, justifyContent: "center", gap: wide ? 6 : 2,
      flexShrink: strip ? 1 : 0, paddingTop: desktop && !strip ? 36 : 4, paddingBottom: wide ? 4 : 26 }}>
      <PosterTitle title={event.title || t("filter.noTitle")} size={titleSize} />
      <Text style={[s.location, wide && { fontSize: strip ? 15 : 18, lineHeight: strip ? 20 : 23 }]}>
        {strip && date + "   ·   "}{location}
      </Text>
    </View>
    <View style={[{ gap: wide ? 20 : 8 }, strip && { width: "20%" }]}>
      <View style={[s.salesLine, strip && { justifyContent: "flex-end" }]}>
        {tab === "drafts" ? <Text style={salesStyle}>{t("resumeAction")}</Text> : <>
          {!!sale && <Text style={salesStyle}>{sale}</Text>}
          {!strip && scanned != null && (live || tab === "past") &&
            <Text style={[salesStyle, { fontWeight: "500" }]}>{scanned} {t("filter.scanned")}</Text>}
          {!strip && revenue != null && <Text style={[salesStyle, live && { color: "#FFCBDA" }]}>
            {formatAmount(revenue, language)} RON
          </Text>}
        </>}
      </View>
      {meter}
    </View>
  </MotionPressable>;
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.bg },
  title: { flex: 1, color: c.ink, fontSize: 29, fontWeight: "700", lineHeight: 37, letterSpacing: -1.28 },
  wideTitle: { fontSize: 39, lineHeight: 49, letterSpacing: -1.64 },
  line: { flexDirection: "row", alignItems: "center" },
  create: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9,
    minHeight: 53, minWidth: 186, paddingHorizontal: 20, backgroundColor: c.pink, borderRadius: 99 },
  createText: { color: c.ink, fontSize: 15, fontWeight: "600", letterSpacing: -.3, flexShrink: 1 },
  term: { flexDirection: "row", gap: 10, alignItems: "center", minHeight: 44, alignSelf: "flex-start" },
  grid: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", rowGap: 13 },
  wideGrid: { marginHorizontal: -12, rowGap: 24 },
  column: { width: "50%", paddingHorizontal: 12 },
  groupTitle: { color: c.ink, width: "100%", fontSize: 20, fontWeight: "700", lineHeight: 26, letterSpacing: -.8, marginBottom: 9 },
  upcoming: { width: "100%", paddingHorizontal: 12, color: c.ink, fontSize: 23, letterSpacing: -.96, fontWeight: "700", lineHeight: 29, marginBottom: -14 },
  empty: { alignItems: "center", paddingVertical: 28 },
  secondary: { flexDirection: "row", gap: 9, alignItems: "center", justifyContent: "center", borderWidth: 1,
    borderRadius: 99, borderColor: c.line, backgroundColor: c.panel, minHeight: 52, paddingHorizontal: 20, marginTop: 32 },
  review: { flexDirection: "row", gap: 13, alignItems: "center", padding: 18, borderRadius: 21, borderCurve: "continuous", backgroundColor: c.panel },
  reviewAction: { color: "#FFB169", fontWeight: "600", fontSize: 14 },
  item: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: c.panel, borderRadius: 20, borderCurve: "continuous", padding: 10, paddingRight: 16 },
  thumb: { width: 70, height: 70, borderRadius: 13, borderCurve: "continuous", overflow: "hidden" },
  name: { color: c.ink, fontSize: 16, lineHeight: 20, letterSpacing: -.4, fontWeight: "600" },
  caption: { color: c.muted, fontSize: 13, fontWeight: "500", lineHeight: 17, flexShrink: 1 },
  note: { color: "#E6E6EB", fontSize: 12.5, lineHeight: 16 },
  poster: { borderRadius: 22, paddingHorizontal: 15, paddingTop: 10, paddingBottom: 14, borderCurve: "continuous",
    borderWidth: 1, borderColor: "#FBFBFC21", overflow: "hidden", backgroundColor: "#111117" },
  widePoster: { borderRadius: 27, paddingHorizontal: 24, paddingTop: 20, paddingBottom: 28 },
  strip: { flexDirection: "row", alignItems: "center", gap: 24, paddingTop: 16, paddingBottom: 16, paddingHorizontal: 20 },
  status: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 24, paddingHorizontal: 12,
    borderRadius: 20, backgroundColor: "#0D0E13CF", borderWidth: 1, borderColor: "#FBFBFC2E", flexShrink: 1 },
  wideStatus: { minHeight: 32, paddingHorizontal: 19 },
  statusText: { color: c.ink, fontSize: 12, fontWeight: "600", letterSpacing: -.42, flexShrink: 1 },
  date: { color: c.ink, fontWeight: "600", fontSize: 12.5, letterSpacing: -.2, flexShrink: 1, textAlign: "right" },
  dot: { width: 6, height: 6, backgroundColor: c.pink, borderRadius: 3 },
  location: { color: "#F2F1F6", fontSize: 13, lineHeight: 17, fontWeight: "500", letterSpacing: -.16 },
  salesLine: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 5 },
  sales: { color: c.ink, fontWeight: "600", fontSize: 13, letterSpacing: -.26, lineHeight: 17 },
});

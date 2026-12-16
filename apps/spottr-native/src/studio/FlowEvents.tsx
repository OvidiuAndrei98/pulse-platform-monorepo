import { MobileEventCatalog } from "./MobileEventCatalog";
import { StudioTabActive } from "./StudioTabPane";
import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Keyboard, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { ArrowRight, CalendarDays, ChevronRight, FilePenLine, History, Package, Plus, SearchX, Shirt, X } from "lucide-react-native";
import { dashboardEventStatus, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { isDashboardEventLive } from "@packages/app-core/events/dashboardFeatured";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import {
  filterStudioEvents, parseStudioEventFilter, studioEventFilterGroups, studioFilterSelection,
  type StudioEventsTab, type StudioFilterValues,
} from "@packages/app-core/studio/filters";
import type { WardrobeEvent } from "@packages/app-core/wardrobe/model";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import { accountApi, useAuth } from "../auth/AuthProvider";
import type { DashboardEvent } from "../dashboard/data";
import { useStudioAction, useStudioBackStep } from "../dashboard/StudioBack";
import { usePreferences } from "../usePreferences";
import { EventImage } from "../ui/common";
import { MotionPressable } from "../ui/MotionPressable";
import { DesktopTableRow } from "./DesktopTableRow";
import { Text } from "../ui/Text";
import { studioDateParts, studioOverview } from "@packages/app-core/studio/flow";
import { FlowButton, useFlowText } from "./FlowControls";
import { EventSearchHeader } from "./EventSearchHeader";
import { OverviewProgress } from "./LiveOverview";
import { formatAmount } from "./FlowMetrics";
import { StudioFilterChips, StudioFilters, StudioFilterTabs } from "./StudioFilters";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";
import { useStudioDesktop } from "./useStudioDesktop";
import { useOperations } from "./useOperations";

type Props = {
  events: DashboardEvent[];
  onEvent(id: string): void;
  onEditDraft?(id: string): void;
  onUnclaimed?(id: string): void;
  onCreate(): void;
  initialFilter?: string;
  now: number;
};

const tabs = ["active", "drafts", "past"] as const;
type ListState = { query: string; values: StudioFilterValues; limit: number; revision: number };
const pageSize = 12;
const ActiveListVisible = React.createContext(true);
const noStoredItems: ReadonlyMap<string, number> = new Map();

// Keep each visited tab's sorted results. Switching tabs doesn't change the
// filters or clock, and extending a page only needs a new slice.
function useEventPage(events: DashboardEvent[], tab: StudioEventsTab, state: ListState, now: number) {
  const { query, values, limit } = state;
  const visited = limit > 0;
  const filtered = useMemo(() => visited ? filterStudioEvents(events, tab, query, values, now) : [],
    [visited, events, tab, query, values, now]);
  const rows = useMemo(() => filtered.slice(0, limit), [filtered, limit]);
  return { rows, total: filtered.length };
}

export const FlowEvents = React.memo(function FlowEvents(props: Props) {
  const { user } = useAuth("account");
  const scope = JSON.stringify([user?.id, user?.role, props.events[0]?.organizerId]);
  return <EventCatalog key={scope} {...props} scope={scope} />;
});

function EventCatalog({ events, now, initialFilter, scope, onCreate, onEvent, onEditDraft, onUnclaimed }: Props & { scope: string }) {
  const active = React.useContext(StudioTabActive);
  const { wide, desktop, top, pad, bottom, width } = useFlowLayout();
  const catalog = useStudioDesktop();
  const tight = width < 960;
  const { copy, language } = usePreferences("copy");
  const t = React.useCallback((key: string, values?: Record<string, string | number>) =>
    copy("studioFlow." + key, values), [copy]);
  const [tab, setTab] = useState<StudioEventsTab>(() => parseStudioEventFilter(initialFilter).tab);
  const [lists, setLists] = useState<Record<StudioEventsTab, ListState>>(() => {
    const empty = { query: "", values: {}, limit: 0, revision: 0 };
    const initial = parseStudioEventFilter(initialFilter);
    return { active: empty, drafts: empty, past: empty, [initial.tab]: { ...empty, values: initial.values, limit: pageSize } };
  });
  const { query, values, limit } = lists[tab];
  const [showSearch, setShowSearch] = useState(false);
  const searching = !wide && showSearch;
  const list = useRef<ScrollViewInstance>(null);
  const [gridWidth, setGridWidth] = useState(0);
  const columns = Math.max(1, Math.min(2, Math.floor(gridWidth / 308)));
  const cardWidth = gridWidth / columns - 24;
  const [headerHeight, setHeaderHeight] = useState(0);
  const offsets = useRef({ active: 0, drafts: 0, past: 0 });
  const groups = useMemo(() => studioEventFilterGroups(tab, language, events), [tab, language, events]);
  const selected = studioFilterSelection(groups, values);
  const pages = {
    active: useEventPage(events, "active", lists.active, now),
    drafts: useEventPage(events, "drafts", lists.drafts, now),
    past: useEventPage(events, "past", lists.past, now),
  };
  const { rows, total } = pages[tab];
  const openRow = useStudioAction((eventId: string, section: StudioEventsTab) => {
    (section === "drafts" && onEditDraft ? onEditDraft : onEvent)(eventId);
  });
  const clothes = useQuery({
    queryKey: ["studio-wardrobe-catalog", scope],
    enabled: active && tab === "past" && !!onUnclaimed && events.length > 0,
    queryFn: ({ signal }) => accountApi<WardrobeEvent[]>("/wardrobe/events", { signal }),
    retry: false,
  });
  const storage = clothes.isSuccess && !clothes.isFetching ? clothes.data : undefined;
  const stored = useMemo(() => {
    const items = storage?.filter(item => item.canManage && item.storedItems);
    return items?.length ? new Map(items.map(item => [item.id, item.storedItems])) : noStoredItems;
  }, [storage]);
  const openUnclaimed = useStudioAction((id: string) => onUnclaimed?.(id));
  const canReview = !!onUnclaimed;

  const closeSearch = () => { Keyboard.dismiss(); setShowSearch(false); if (query) change({ query: "" }); };
  useStudioBackStep(active && searching ? closeSearch : undefined);
  useLayoutEffect(() => {
    if (active) list.current?.scrollTo({ y: offsets.current[tab], animated: false });
  }, [active, tab]);
  const selectTab = (next: StudioEventsTab) => {
    if (!lists[next].limit) setLists(previous => ({ ...previous, [next]: { ...previous[next], limit: pageSize } }));
    setTab(next);
  };
  const change = (patch: Partial<ListState>) => {
    offsets.current[tab] = 0;
    list.current?.scrollTo({ y: 0, animated: false });
    setLists(previous => ({ ...previous, [tab]: { ...previous[tab], ...patch,
      limit: !wide && !patch.values ? previous[tab].limit : pageSize, revision: previous[tab].revision + 1 } }));
  };
  const selection = { groups, values, onApply: (next: StudioFilterValues) => change({ values: next }) };
  const filters = <StudioFilters {...selection} groups={catalog ? groups : []} title={t(tab === "drafts" ? "filter.drafts" : tab === "past" ? "past" : "events")}
    query={query} placeholder={t("filter.search")} onQueryChange={next => change({ query: next })}
    count={draft => filterStudioEvents(events, tab, query, draft, now).length}
    resultLabel={count => t("filter.showEvents", { count })} />;
  const chips = <StudioFilterChips {...selection} wrap={!wide} resultLabel={t("filter.events", { count: total })} />;
  const toolWidth = catalog ? Math.min(318, (width - 210) * .42) : desktop ? 350 : Math.min(340, (width - 190 - pad * 2 - 36) * .49);
  const firstUpcoming = wide && tab === "active" ? rows.findIndex(event => !isDashboardEventLive(event, now)) : -1;
  const showSchedule = wide && firstUpcoming >= 0;
  const posters = showSchedule ? rows.slice(0, firstUpcoming) : rows;
  const hasCriteria = selected.length > 0 || !!query.trim();
  const more = () => {
    if (limit >= total) return;
    setLists(previous => ({ ...previous, [tab]: { ...previous[tab], limit: limit + pageSize } }));
  };
  const month = useMemo(() => new Intl.DateTimeFormat(language, {
    month: "long", year: "numeric", timeZone: DISCOVERY_TIME_ZONE,
  }), [language]);
  // Keep the cell renderer independent of the selected tab. Only live
  // previews need to subscribe to changes in the active list's visibility.
  const row = React.useCallback((event: DashboardEvent, index: number, rows: DashboardEvent[], tab: StudioEventsTab) => {
    const heading = (item: DashboardEvent) => {
      if (tab === "drafts") return t("resumeAction");
      return Number.isFinite(Date.parse(item.endTime)) ? month.format(new Date(item.endTime)) : t("past");
    };
    const compact = !wide && tab !== "active";
    const previous = rows[index - 1];
    const count = tab === "past" && Date.parse(event.endTime) <= now ? stored.get(event.id) : undefined;
    const title = compact ? heading(event) : undefined;
    const sectionTitle = title && (!previous || heading(previous) !== title) ? title : undefined;
    const live = tab === "active" && !event.externalTicketUrl && isDashboardEventLive(event, now);
    return <React.Fragment key={event.id}>
      {sectionTitle && <Text accessibilityRole="header" style={s.groupTitle}>{sectionTitle}</Text>}
      <View style={wide ? [s.column, { width: catalog && tab === "active" ? "100%" : (100 / columns + "%") as `${number}%` }] : { width: "100%" }}>
        {compact ? <EventRow {...{ event, tab, now, openRow, count }} /> :
          live ? <LivePoster {...{ event, tab, now, openRow, count, cardWidth }} preview={index < 2} /> :
          <EventPoster {...{ event, tab, now, openRow, count, cardWidth }} />}
      </View>
      {!!count && canReview && <View style={wide ? s.column : { width: "100%" }}>
        <MotionPressable testID={"flow-unclaimed-" + event.id}
        accessibilityRole="button" accessibilityLabel={event.title + ", " + t("filter.stored", { count }) + ", " + t("filter.review")}
        style={[s.review, wide ? s.wideReview : { marginTop: 15 }]}
        onPress={() => openUnclaimed(event.id)}>
          {wide ? <>
            <View style={[s.line, { gap: 14 }]}>
              <Package size={23} color={c.pink} />
              <Text style={s.reviewTitle}>{t("filter.stored", { count })}</Text>
            </View>
            <Text style={[s.caption, { fontSize: 16, lineHeight: 20 }]}>{event.title}</Text>
            <View style={[s.line, s.reviewButton]}><ArrowRight size={18} color={c.ink} /><Text style={s.createText}>{t("filter.review")}</Text></View>
          </> : <>
            <View style={{ alignSelf: "flex-start", marginTop: 1 }}><Shirt size={22} color="#FFB169" /></View>
            <View style={{ flex: 1, gap: 14, alignSelf: "flex-start" }}>
              <Text style={s.name}>{language === "en" ? count + (count === 1 ? " item" : " items") + " still in storage" :
                t("filter.stored", { count })}</Text>
              <Text style={s.reviewAction}>{language === "en" ? "Review unclaimed items" : t("filter.review")}</Text>
            </View>
            <ChevronRight size={18} color={c.muted} />
          </>}
        </MotionPressable>
      </View>}
    </React.Fragment>;
  }, [t, month, wide, now, stored, catalog, columns, openRow, cardWidth, canReview, openUnclaimed, language]);
  const EmptyIcon = hasCriteria ? SearchX : tab === "drafts" ? FilePenLine : tab === "past" ? History : CalendarDays;
  const empty = <View style={[s.empty, !wide && s.phoneEmpty]} testID="studio-events-empty">
    {!wide && <EmptyIcon size={34} strokeWidth={1.6} color={c.muted} />}
    <Text style={wide ? s.caption : s.emptyTitle}>{t("filter." + (hasCriteria ? wide ? "noMatches" : "noResults" :
      tab === "active" ? "noActive" : tab === "past" ? "noPast" : "noDrafts"))}</Text>
    {!wide && !hasCriteria && tab === "active" && !searching &&
      <FlowButton id="studio-empty-create" label={t("filter.create")} icon={Plus} onPress={onCreate}
        squircle compactStyle={s.emptyAction} />}
    {hasCriteria && <MotionPressable accessibilityRole="button" style={[s.secondary, !wide && s.emptyAction]}
      onPress={() => change({ values: {}, query: "" })}>
      <Text style={s.createText}>{copy("common.reset")}</Text>
    </MotionPressable>}
  </View>;
  if (!wide) {
    const panes = tabs.filter(key => lists[key].limit > 0).map(value => {
      const state = lists[value];
      return {
        value, revision: state.revision, hasQuery: !!state.query, filters: state.values,
        rows: pages[value].rows,
      };
    });
    return <ActiveListVisible.Provider value={tab === "active"}>
      <MobileEventCatalog {...{ active, searching, tab, panes, row, empty, more }}
        select={selectTab} tabs={tabs.map(value => ({ value, label: t("filter." + value) }))}
        title={motion => <EventSearchHeader motion={motion} open={searching} query={query} onOpen={() => setShowSearch(true)}
          onClose={closeSearch} onChange={next => change({ query: next })} onCreate={onCreate} />}
        chips={selected.length || (!searching && query) ? <View style={{ marginBottom: 15 }}>
          {selected.length > 0 && chips}
          {!searching && !!query && <MotionPressable accessibilityRole="button" style={s.term}
            accessibilityLabel={copy("search.clearInput")} onPress={() => change({ query: "" })}>
            <Text style={s.caption} numberOfLines={1}>{query}</Text><X size={17} color={c.ink} />
          </MotionPressable>}
        </View> : null}
      />
    </ActiveListVisible.Provider>;
  }

  const header = (
    <View testID="flow-events-header" style={{ paddingTop: top, paddingHorizontal: pad, paddingBottom: catalog ? 0 : 16 }}
      onLayout={({nativeEvent: {layout}}) => {
        if (active && layout.height > 0) setHeaderHeight(layout.height);
      }}>
      <View style={[s.line, { minHeight: catalog ? 44 : 56, gap: 16 }]}>
        <Text accessibilityRole="header" style={[s.title, s.wideTitle, !catalog && desktop && { fontSize: 34, lineHeight: 43 }]}>{t("events")}</Text>
        <MotionPressable testID="flow-create" accessibilityRole="button" onPress={onCreate} style={[s.create, catalog && {minHeight: 44, paddingHorizontal: 24}]}>
          <Plus color={c.ink} size={19} /><Text style={s.createText}>{t("newEvent")}</Text>
        </MotionPressable>
      </View>
      <View style={[s.line, { marginTop: catalog ? 15 : desktop ? 40 : 34, gap: 18, borderBottomWidth: catalog ? 1 : 0, borderColor: c.line }]}>
        <View style={{ width: catalog ? undefined : toolWidth }}>
          <StudioFilterTabs<StudioEventsTab> variant="events" value={tab} onChange={selectTab} options={tabs.map(value => ({ value, label: t("filter." + value) }))} />
        </View>
        <View style={{ flex: 1 }}>{!catalog && chips}</View>
        <View style={{ width: toolWidth, marginBottom: catalog ? 9 : 0 }}>{filters}</View>
      </View>
      {catalog && selected.length > 0 && <View style={{ marginTop: 13 }}>{chips}</View>}
    </View>
  );
  return <View style={s.page} testID="flow-events">
    <ScrollView {...studioScrollProps} ref={list} style={{ flex: 1 }} testID="flow-events-list" showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" scrollEventThrottle={16}
      onScroll={event => {
        const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
        if (!active || layoutMeasurement.height <= 0) return;
        offsets.current[tab] = Math.max(0, contentOffset.y);
        if (contentSize.height - contentOffset.y - layoutMeasurement.height < 300) more();
      }}
      contentContainerStyle={{ paddingHorizontal: pad, paddingBottom: bottom, paddingTop: (headerHeight || top + 108) + 16 }}>
      {!rows.length && empty}
      <View style={[s.grid, wide && s.wideGrid]} onLayout={({ nativeEvent: { layout } }) => {
        if (wide && active && layout.width > 0) setGridWidth(layout.width);
      }}>
        {posters.map((event, index) => row(event, index, posters, tab))}
      </View>
      {catalog && showSchedule && <Text style={[s.upcoming, {marginTop:posters.length ? 26 : 0, marginBottom:18}]}>{t("upNextTitle")}</Text>}
      {showSchedule && <View style={[s.schedule, { marginTop: !catalog && posters.length ? 18 : 0 }, catalog && s.table]}>
        {catalog ? <View style={[s.line, { gap:tight ? 10 : 18, minHeight:44, paddingHorizontal:18 }]}>
          <Text style={[s.caption,{flex:1.6}]}>{language==="ro" ? "Eveniment" : "Event"}</Text>
          <Text style={[s.caption,{flex:1}]}>{language==="ro" ? "Data și ora" : "Date & time"}</Text>
          <Text style={[s.caption,{flex:.82}]}>{t("sold")}</Text>
          <Text style={[s.caption,{flex:.72,textAlign:"right"}]}>{language==="ro" ? "Încasări" : "Revenue"}</Text>
          <View style={{width:16}}/>
        </View> : <Text accessibilityRole="header" style={s.upcoming}>{t("upNextTitle")}</Text>}
        {rows.slice(firstUpcoming).map((event, index) =>
          <ScheduleRow key={event.id} event={event} open={() => onEvent(event.id)} separator={index > 0} />)}
      </View>}
    </ScrollView>
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, backgroundColor: "#09090B" }}>
      {header}
    </View>
  </View>;
}

type ItemProps = { event: DashboardEvent; tab: StudioEventsTab; now: number; count?: number; openRow(id: string, tab: StudioEventsTab): void };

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

const EventRow = React.memo(function EventRow({ event, tab, now, count, openRow }: ItemProps) {
  const open = () => openRow(event.id, tab);
  const { t, language } = useFlowText();
  const draft = tab === "drafts";
  const city = event.locationName || event.city || t("filter.noVenue");
  const sold = studioEventMetrics(event).sold;
  const updated = draft && event.updatedAt;
  const minutes = updated ? Math.floor((now - Date.parse(updated)) / 60000) : -1;
  const edited = updated && (minutes > 0 && minutes < 60 ?
    (language === "en" ? t("filter.edited", { date: minutes + " min ago" }) : "Editat acum " + minutes + " min") :
    t("filter.edited", { date: eventDate(updated, language) }));
  const result = [sold != null && sold + " " + t("tickets").toLocaleLowerCase(), count && t("filter.stored", { count })].filter(Boolean).join("  ·  ");
  return <MotionPressable accessibilityRole="button" onPress={open} testID={"flow-event-row-" + event.id} style={s.item}>
    <EventImage uri={event.bannerUrl} style={s.thumb} fadeIn={false} />
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={s.name}>{event.title || t("filter.noTitle")}</Text>
      <Text style={s.caption}>{draft ? [event.category, event.vibe].filter(Boolean).join("  ·  ") :
        eventDate(event.startTime, language, tab === "past") + (tab === "past" ? "  ·  " + city : "")}</Text>
      <Text style={s.note}>{edited || (tab === "past" && result) || city}</Text>
    </View>
    <ChevronRight size={17} color={c.muted} />
  </MotionPressable>;
});

function ScheduleRow({ event, open, separator }: { event: DashboardEvent; open(): void; separator: boolean }) {
  const { t, language } = useFlowText();
  const { day, month, time } = studioDateParts(event.startTime, language);
  const { sold, capacity, revenue } = studioOverview(event);
  const { width, desktop } = useFlowLayout();
  const compact = width < 960;
  if (useStudioDesktop()) return <DesktopTableRow inset={18} onPress={open} testID={"flow-event-row-" + event.id}
    style={{gap:compact ? 10 : 18, paddingVertical:10, minHeight:78}}>
    <View style={[s.line, {flex:1.6,gap:compact ? 8 : 14}]}>
      <EventImage uri={event.bannerUrl} style={{width:compact ? 42 : 62, height:compact ? 38 : 46,borderRadius:10}} fadeIn={false}/>
      <View style={{flex:1,gap:3}}>
        <Text style={[s.name,{fontSize:16}]}>{event.title || t("filter.noTitle")}</Text>
        <Text style={s.caption}>{event.locationName || event.city}</Text>
      </View>
    </View>
    <Text style={[s.caption,{flex:1}]}>{day} {month}  ·  {time}</Text>
    {event.externalTicketUrl ? <Text style={[s.caption,{flex:1.54}]}>{t("edition.external")}</Text> : <>
      <View style={{flex:.82,gap:7}}>
        <Text style={s.sales}>{formatAmount(sold,language)}{capacity ? " / " + formatAmount(capacity,language) : ""}</Text>
        <View style={{maxWidth:120}}><OverviewProgress value={sold} max={capacity}/></View>
      </View>
      <Text style={[s.sales,{flex:.72,textAlign:"right"}]}>{revenue == null ? "—" : formatAmount(revenue,language)+" RON"}</Text>
    </>}
    <ChevronRight color={c.muted} size={16}/>
  </DesktopTableRow>;
  return <MotionPressable accessibilityRole="button" onPress={open} testID={"flow-event-row-" + event.id}
    style={[s.line, { gap: compact ? 10 : 18, minHeight: desktop ? 82 : 74, paddingVertical: 11 },
      separator && { borderTopWidth: 1, borderTopColor: c.line }]}>
    <EventImage uri={event.bannerUrl} style={{ width: compact ? 54 : 78, height: 50, borderRadius: 10 }} fadeIn={false} />
    <View style={{ flex: 2, minWidth: 0, gap: 4 }}>
      <Text style={s.name}>{event.title || t("filter.noTitle")}</Text>
      <Text style={s.caption}>{[event.locationName || event.city, time].filter(Boolean).join("  ·  ")}</Text>
    </View>
    <View style={{ alignItems: "center", minWidth: 45 }}>
      <Text style={s.name}>{day}</Text>
      <Text style={[s.caption, { color: "#FF416B", fontSize: 11, fontWeight: "600" }]}>{month.toUpperCase()}</Text>
    </View>
    {event.externalTicketUrl ? <Text style={[s.caption, { flex: 2 }]}>{t("edition.external")}</Text> : <>
      <View style={{ flex: 1.25, minWidth: 0, gap: 6 }}>
        <Text style={s.sales}>{formatAmount(sold, language)}{capacity ? " / " + formatAmount(capacity, language) : ""} {t("soldLabel")}</Text>
        <OverviewProgress value={sold} max={capacity} white />
      </View>
      <Text style={[s.sales, { textAlign: "right", flex: 1 }]}>{revenue == null ? "—" : formatAmount(revenue, language) + " RON"}</Text>
    </>}
    <ChevronRight color={c.muted} size={16} />
  </MotionPressable>;
}

type PosterProps = ItemProps & { cardWidth: number };

const LivePoster = React.memo(function LivePoster({ preview, ...props }: PosterProps & { preview: boolean }) {
  const { event } = props;
  const { user } = useAuth("account");
  const owner = user?.id === event.organizerId && (user?.role === "organizer" || user?.role === "admin");
  const active = React.useContext(StudioTabActive);
  const visible = React.useContext(ActiveListVisible);
  // Only preview the leading live editions. Their detail screen owns polling.
  const { data } = useOperations(owner ? event.id : undefined, owner && preview && active && visible, false);
  return <EventPoster {...props} operations={owner && data?.eventId === event.id ? data : undefined} />;
});

const EventPoster = React.memo(function EventPoster({ event, tab, now, count, openRow, cardWidth, operations }:
  PosterProps & { operations?: StudioOperations }) {
  const open = () => openRow(event.id, tab);
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const { wide, width } = useFlowLayout();
  const catalog = useStudioDesktop();
  const live = isDashboardEventLive(event, now);
  const { sold, capacity, revenue, scanned } = studioOverview(event, operations);
  const status = tab === "drafts" ? t("filter.draft") : live ? t("filter.live") : event.status === "published" && tab === "active"
    ? t("filter.upcoming") : tab === "past" && event.status === "completed" ? t("filter.past") : copy(dashboardEventStatus(event, now));
  const date = eventDate(event.startTime, language, tab === "past");
  const location = event.locationName || event.city || t("filter.noVenue");
  const sale = sold == null ? "" : sold + (capacity && tab !== "past" ? " / " + capacity : "") + " " + t(sold === 1 ? "filter.soldOne" : "filter.sold");
  const extra = count ? t("filter.stored", { count }) : !live && revenue != null ? formatAmount(revenue, language) + " RON" : "";
  if (catalog && tab === "active" && live) {
    const tight = width < 960;
    const metric = (label:string, value:string) => <View style={{flex:1,minWidth:0,gap:5}}>
      <Text style={s.caption}>{label}</Text>
      <Text style={[s.name,{fontSize:width < 1120 ? 16 : 20}]}>{value}</Text>
    </View>;
    return <MotionPressable accessibilityRole="button" testID={"flow-event-row-" + event.id} onPress={open}
      style={[s.line,{padding:tight ? 14 : 0, paddingRight:16,gap:tight ? 12 : 20,backgroundColor:"#18181D",borderRadius:20,flexWrap:"wrap"}]}>
      <View style={[s.line,{flexGrow:1,flexBasis:tight ? "100%" : 0, gap:width < 1120 ? 12 : 24}]}>
        <EventImage uri={event.bannerUrl} fadeIn={false}
          style={{width:tight ? 106 : width < 1120 ? 110 : Math.min(235,width*.18), height:tight ? 80 : width < 1120 ? 130 : 150, borderRadius:tight ? 13 : 20}}/>
        <View style={{flex:1,gap:tight ? 4 : 9,paddingVertical:8}}>
          <Text style={[s.caption,{color:"#ff4673"}]}>●  {status}</Text>
          <Text style={[s.name,{fontSize:width < 1120 ? 19 : 24,lineHeight:29}]}>{event.title}</Text>
          <Text style={s.caption}>{location}  ·  {date}</Text>
        </View>
      </View>
      {event.externalTicketUrl ? <Text style={s.caption}>{t("edition.external")}</Text> :
        <View style={[s.line,{width:tight ? undefined : width < 1120 ? 267 : Math.min(510,width*.33),flexGrow:tight?1:0,gap:12}]}>
          {metric(t("sold"),formatAmount(sold,language)+(capacity ? " / "+capacity : ""))}
          {metric(t("admitted"),formatAmount(scanned,language))}
          {metric(language==="ro"?"Încasări":"Revenue",revenue==null?"—":formatAmount(revenue,language)+" RON")}
        </View>}
      <ChevronRight color={c.muted} size={16}/>
    </MotionPressable>;
  }
  const salesStyle = s.sales;
  const titleSize = wide ? Math.max(23, Math.min(34, cardWidth * .07)) : 26;
  const meter = tab === "active" ? <OverviewProgress value={sold} max={capacity} /> : <View style={{ height: 6 }} />;
  return <MotionPressable accessibilityRole="button" testID={"flow-event-row-" + event.id} onPress={open}
    style={[s.poster, wide && s.widePoster, { minHeight: wide ? Math.max(236, cardWidth * .55) : 179 }]}>
    <EventImage uri={event.bannerUrl} style={StyleSheet.absoluteFill} fadeIn={false} />
    <LinearGradient style={StyleSheet.absoluteFill} colors={["#080911BD", "#0C0D144A", "#06060A05"]}
      start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} locations={[0, .52, 1]} />
    <LinearGradient style={StyleSheet.absoluteFill} colors={wide ? ["#08080B73", "#08080B00", "#08080B51", "#0F0F16F2", "#121217"] :
        ["#07070B27", "#07070B0A", "#07070B60", "#09090BEC", "#09090B"]}
      locations={[0, .28, .56, .88, 1]} />
    <View style={[s.line, { justifyContent: "space-between", gap: 10 }]}>
      <View style={[s.status, wide && s.wideStatus]}>
        {live && <View style={s.dot} />}
        <Text style={[s.statusText, wide && { fontSize: 14 }]}>{status}</Text>
      </View>
      {!wide && <Text style={s.date}>{date}</Text>}
    </View>
    <View style={{ flexGrow: 1, justifyContent: wide ? "flex-end" : "center", gap: 2, paddingTop: wide ? 24 : 4, paddingBottom: wide ? 16 : 8 }}>
      <Text style={{ color: c.ink, fontWeight: "700", fontSize: titleSize, letterSpacing: -1, lineHeight: Math.ceil(titleSize * 1.2) }}>{event.title || t("filter.noTitle")}</Text>
      <Text style={[s.location, wide && { fontSize: 15, lineHeight: 20 }]}>
        {wide ? [location, date].filter(Boolean).join("   ·   ") : location}
      </Text>
    </View>
    <View style={{ gap: wide ? 9 : 6 }}>
      <View style={s.salesLine}>
        {tab === "drafts" ? <>
          <Text style={salesStyle}>{t("resumeAction")}</Text>
          <Text style={[salesStyle, { color: "#FFCBDA" }]}>{t("filter.draft")}</Text>
        </> : event.externalTicketUrl ? <Text style={s.caption}>{t("edition.external")}</Text> : <>
          {!!sale && <Text style={salesStyle}>{sale}</Text>}
          {scanned != null && (live && wide || tab === "past") &&
            <Text style={[salesStyle, { fontWeight: "500" }]}>{scanned} {t(live ? "checkLabel" : scanned === 1 ? "filter.scannedOne" : "filter.scanned")}</Text>}
          {live && !wide && revenue != null && <Text style={salesStyle}>{formatAmount(revenue, language)} RON</Text>}
          {!!extra && <Text style={[salesStyle, (live || !!count) && { color: "#FFCBDA" }]}>{extra}</Text>}
        </>}
      </View>
      {!event.externalTicketUrl && meter}
      {wide && live && !event.externalTicketUrl && <View style={[s.line, { justifyContent: "space-between", marginTop: 6 }]}>
        <Text style={s.sales}>{revenue == null ? "—" : formatAmount(revenue, language) + " RON"}</Text>
        <ChevronRight color={c.muted} size={16} />
      </View>}
    </View>
  </MotionPressable>;
});

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#09090B" },
  title: { flex: 1, color: c.ink, fontSize: 29, fontWeight: "700", lineHeight: 37, letterSpacing: -1.28 },
  wideTitle: { fontSize: 30, lineHeight: 38, letterSpacing: -1.2 },
  line: { flexDirection: "row", alignItems: "center" },
  create: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9,
    minHeight: 53, minWidth: 186, paddingHorizontal: 20, backgroundColor: c.pink, borderRadius: 99 },
  createText: { color: c.ink, fontSize: 15, fontWeight: "600", letterSpacing: -.3, flexShrink: 1 },
  term: { flexDirection: "row", gap: 10, alignItems: "center", minHeight: 44, alignSelf: "flex-start" },
  grid: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", rowGap: 15 },
  wideGrid: { marginHorizontal: -12, rowGap: 24 },
  column: { width: "50%", paddingHorizontal: 12 },
  groupTitle: { color: c.ink, width: "100%", fontSize: 20, fontWeight: "700", lineHeight: 26, letterSpacing: -.8, marginBottom: 9 },
  schedule: { backgroundColor: "#18181D", paddingHorizontal: 18, paddingVertical: 10, borderRadius: 21, borderCurve: "continuous" },
  table: { paddingHorizontal: 0, paddingVertical: 0, overflow: "hidden" },
  upcoming: { color: c.ink, fontSize: 19, letterSpacing: -.55, fontWeight: "600", marginVertical: 8 },
  empty: { alignItems: "center", paddingVertical: 28 },
  phoneEmpty: { flexGrow: 1, justifyContent: "center", paddingBottom: 64, paddingHorizontal: 12, gap: 14 },
  emptyTitle: { color: c.ink, fontSize: 19, lineHeight: 25, letterSpacing: -.45, fontWeight: "600", textAlign: "center" },
  emptyAction: { paddingHorizontal: 22, minHeight: 46, marginTop: 6 },
  secondary: { flexDirection: "row", gap: 9, alignItems: "center", justifyContent: "center", borderWidth: 1,
    borderRadius: 99, borderColor: c.line, backgroundColor: c.panel, minHeight: 52, paddingHorizontal: 20, marginTop: 32 },
  review: { flexDirection: "row", gap: 13, alignItems: "center", paddingHorizontal: 16, paddingVertical: 18, minHeight: 98, borderRadius: 21, borderCurve: "continuous", backgroundColor: c.panel },
  wideReview: { flexDirection: "column", alignItems: "flex-start", gap: 20, minHeight: 190, borderRadius: 26, paddingHorizontal: 23,
    paddingVertical: 23, backgroundColor: "#121215", borderWidth: 1, borderColor: "#FBFBFC0F" },
  reviewTitle: { color: c.ink, fontSize: 22, lineHeight: 28, letterSpacing: -.94, fontWeight: "700", flexShrink: 1 },
  reviewButton: { backgroundColor: "#28282F", gap: 9, paddingHorizontal: 24, minWidth: 204, minHeight: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  reviewAction: { color: "#FFB169", fontWeight: "500", fontSize: 14, lineHeight: 18 },
  item: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: c.panel, borderRadius: 20, borderCurve: "continuous", padding: 10, paddingRight: 16 },
  thumb: { width: 70, height: 70, borderRadius: 13, borderCurve: "continuous", overflow: "hidden" },
  name: { color: c.ink, fontSize: 16, lineHeight: 20, letterSpacing: -.4, fontWeight: "500" },
  caption: { color: c.muted, fontSize: 13, lineHeight: 17, flexShrink: 1 },
  note: { color: "#E6E6EB", fontSize: 12.5, lineHeight: 16 },
  poster: { borderRadius: 22, paddingHorizontal: 17, paddingTop: 14, paddingBottom: 16, borderCurve: "continuous",
    overflow: "hidden", backgroundColor: "#111117" },
  widePoster: { borderRadius: 23, paddingHorizontal: 19, paddingTop: 16, paddingBottom: 19 },
  status: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 26, paddingHorizontal: 11,
    borderRadius: 20, backgroundColor: "#0D0E13CF", flexShrink: 1 },
  wideStatus: { minHeight: 28, paddingHorizontal: 13 },
  statusText: { color: c.ink, fontSize: 12, fontWeight: "600", letterSpacing: -.42, flexShrink: 1 },
  date: { color: c.ink, fontWeight: "500", fontSize: 12.5, letterSpacing: -.2, flexShrink: 1, textAlign: "right" },
  dot: { width: 6, height: 6, backgroundColor: c.pink, borderRadius: 3 },
  location: { color: "#F2F1F6", fontSize: 14, lineHeight: 18, fontWeight: "500", letterSpacing: -.25 },
  salesLine: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 5 },
  sales: { color: c.ink, fontWeight: "600", fontSize: 14, letterSpacing: -.26, lineHeight: 19 },
});

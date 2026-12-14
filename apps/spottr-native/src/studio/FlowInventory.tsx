import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
  type TextInputInstance,
} from "react-native";
import { ChevronRight, History, RefreshCw, Search } from "lucide-react-native";
import {
  studioWardrobeCriteria,
  studioWardrobeFilterGroups,
  type StudioFilterValues,
  type StudioWardrobeView,
} from "@packages/app-core/studio/filters";
import {
  actionLabel,
  itemsText,
  wardrobeError,
  wardrobeListPath,
  wardrobeText,
  type Deposit,
  type Overview,
  type Zone,
} from "@packages/app-core/wardrobe/model";
import {
  wardrobePlaceGrid,
  wardrobePlaceText,
  withWardrobePlaces,
} from "@packages/app-core/wardrobe/inventory";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { useStudioBackStep } from "../dashboard/StudioBack";
import { Text } from "../ui/Text";
import { Feedback, Loading } from "../ui/common";
import type { WardrobeDeskProps } from "../wardrobe/WardrobeScreen";
import { FlowBack, FlowButton, RoundControl, useFlowText } from "./FlowControls";
import { StudioPicker } from "./StudioPicker";
import { StudioFilters, StudioFilterTabs, StudioFilterChips } from "./StudioFilters";
import { pageLayout } from "../ui/pageLayout";
import { studioTitleRow, flowColors as c, useFlowLayout } from "./flowTheme";
import { StationCover } from "./StationCover";

type Search = { q: string; values: StudioFilterValues; pages: string[] };
export type InventoryNavigation = {
  view?: StudioWardrobeView;
  search?: Partial<Record<StudioWardrobeView, Search>>;
};
type Props = WardrobeDeskProps & {
  navigation: InventoryNavigation;
  change(value: InventoryNavigation): void;
  initial: Overview;
  exit(): void;
};
type Result = { path: string; data?: Overview; error?: unknown; account?: string };

function InventoryPlaces({
  data,
  zone,
  ro,
  chooseZone,
  select,
  search,
  disabled,
}: {
  data: Overview;
  zone: Zone;
  ro: boolean;
  disabled: boolean;
  chooseZone(id: string): void;
  select(row: Deposit): void;
  search(number: string): void;
}) {
  const [page, show] = useState("0");
  const grid = wardrobePlaceGrid(data, zone, page);
  const text = wardrobePlaceText(ro);
  const { narrow } = useFlowLayout();
  return (
    <View
      style={[s.places, data.zones.length > 1 && { gap: 14, marginTop: 8, marginBottom: 22 }]}
      testID="studio-places"
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        {data.zones.length > 1 ? (
          <View style={{ flex: 1 }}>
            <StudioPicker
              hideLabel
              testID="studio-place-zone"
              label={text.zone}
              placeholder={text.zone}
              value={zone.id}
              options={data.zones.map((z) => ({ value: z.id, label: z.name }))}
              onChange={chooseZone}
            />
          </View>
        ) : (
          <Text accessibilityRole="header" style={s.zone}>
            {zone.name}
          </Text>
        )}
        {grid?.items != null && <Text style={s.items}>{text.items(grid.items)}</Text>}
      </View>
      {!grid ? (
        <Text style={s.note}>{text.unavailable}</Text>
      ) : (
        <>
          {grid.ranges.length > 1 && (
            <StudioPicker
              hideLabel
              testID="studio-place-range"
              label={text.range}
              placeholder={text.range}
              value={grid.range.value}
              options={grid.ranges}
              onChange={show}
            />
          )}
          <View style={{ gap: 9 }}>
            {Array.from({ length: Math.ceil(grid.places.length / grid.columns) }, (_, i) => (
              <View key={i} style={{ flexDirection: "row", gap: narrow ? 6 : 10 }}>
                {Array.from({ length: grid.columns }, (_, j) => {
                  const place = grid.places[i * grid.columns + j];
                  if (!place) return <View key={j} style={{ flex: 1 }} />;
                  const { state, number, row } = place;
                  const taken = state === "reserved" || state === "stored";
                  return (
                    <Pressable
                      key={number}
                      testID={"studio-place-" + number}
                      accessibilityRole="button"
                      accessibilityLabel={number + " · " + text.state(state)}
                      disabled={!taken || disabled}
                      onPress={() => (row ? select(row) : search(number))}
                      style={({ pressed }) => [
                        s.place,
                        taken && s.taken,
                        state === "reserved" && s.reserved,
                        pressed && { opacity: 0.75 },
                      ]}
                    >
                      <Text
                        style={[
                          s.number,
                          narrow && { fontSize: 12 },
                          taken && { color: c.ink },
                          state === "closed" && { textDecorationLine: "line-through" },
                        ]}
                      >
                        {number}
                      </Text>
                      {taken && <View style={[s.tick, state === "reserved" && s.reservedTick]} />}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
          <View style={s.legend} accessibilityLiveRegion="polite">
            {grid.legend.map(({ state, count }) => (
              <View key={state} style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
                <View
                  style={[
                    s.dot,
                    {
                      backgroundColor:
                        state === "stored" ? "#ff295c" : state === "reserved" ? "#ffca76" : "#8f8f98",
                    },
                  ]}
                />
                <Text
                  style={[
                    s.note,
                    { fontSize: 14, fontWeight: "500" },
                    state === "stored" && { color: c.ink },
                  ]}
                >
                  {count} {text.state(state, count)}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

// The transactional desk owns the clock. A tick must not abort a slow list request.
function usePage(id: string, path: string, enabled: boolean, signalTick?: Overview) {
  const { controller, user } = useAuth("account"),
    token = controller.getToken(),
    account = user?.id;
  const [result, set] = useState<Result>();
  const [attempt, retry] = useState(0);
  const onDeskRefresh = useRef<((snapshot: Overview) => void) | undefined>(undefined);
  useEffect(() => {
    if (!path || !token || !account || !enabled) {
      set(undefined);
      return;
    }
    const abort = new AbortController();
    let reading = false,
      dirty = false,
      lastRead = 0;
    let previous: string | undefined;
    const read = async () => {
      if (abort.signal.aborted || reading) return;
      reading = true;
      dirty = false;
      lastRead = Date.now();
      try {
        const data = await accountApi<Overview>(path, { token, signal: abort.signal });
        if (data.eventId !== id) throw Error("WRONG_EDITION");
        if (!abort.signal.aborted) set({ path, account, data });
      } catch (error) {
        if (!abort.signal.aborted) set({ path, account, error });
        dirty = false;
      } finally {
        reading = false;
        if (dirty && !abort.signal.aborted) void read();
      }
    };
    const timer = setTimeout(read, 200);
    onDeskRefresh.current = (snapshot) => {
      const signature = [
        snapshot.audit[0]?.id,
        snapshot.storedItems,
        snapshot.unclaimedCount,
        ...snapshot.zones.map((zone) => [zone.id, zone.revision, zone.occupied].join("/")),
      ].join(":");
      if (previous !== undefined && previous !== signature) dirty = true;
      previous = signature;
      // Re-read time windows and older pages even when the counters do not change.
      if (lastRead && (dirty || Date.now() - lastRead >= 15_000)) void read();
    };
    return () => {
      onDeskRefresh.current = undefined;
      clearTimeout(timer);
      abort.abort();
    };
  }, [account, id, path, token, enabled, attempt]);
  useEffect(() => {
    if (signalTick?.eventId === id) onDeskRefresh.current?.(signalTick);
  }, [signalTick, account, id, path, token, enabled, attempt]);
  return {
    result: enabled && result?.account === account && result?.path === path ? result : undefined,
    retry: () => retry((a) => a + 1),
  };
}

export function FlowInventory({
  navigation,
  change,
  initial,
  event,
  exit,
  state,
  start,
  active,
  store,
}: Props) {
  const { t, language } = useFlowText(),
    ro = language === "ro",
    labels = wardrobeText(ro);
  const { wide, top, inset, pad } = useFlowLayout();
  const phone = !wide && !initial.eventEnded;
  const places = wardrobePlaceText(ro);
  const search = useRef<TextInputInstance>(null);
  const [draft, preview] = useState<StudioFilterValues>();
  const closePreview = useCallback(() => preview(undefined), []);
  const scroll = useRef<ScrollViewInstance>(null);
  const stock = initial.eventEnded ? "unclaimed" : "stored";
  const view = navigation.view === "history" ? "history" : stock;
  const history = view === "history";
  const current = navigation.search?.[view] ?? { q: "", values: {}, pages: [] };
  const { q, values, pages } = current;
  const id = initial.eventId;
  const filtersFor = (filters: StudioFilterValues, cursor?: string) =>
    withWardrobePlaces(studioWardrobeCriteria(view, q, filters, cursor), phone);
  const pathFor = (filters: StudioFilterValues) => wardrobeListPath(id, filtersFor(filters));
  const applied = filtersFor(values, pages.at(-1));
  const path = wardrobeListPath(id, applied),
    trial = draft ? pathFor(draft) : "";
  const enabled = active && !state.syncError && !state.error;
  const page = usePage(id, path, enabled, initial),
    result = page.result;
  const retry = () => {
    if (state.syncError || state.error) void store.refresh(true);
    else page.retry();
  };
  const pending = usePage(id, trial === path ? "" : trial, enabled);
  const error = state.syncError || state.error || result?.error;
  const data = result?.data;
  const zone =
    applied.places &&
    data &&
    (values.zoneId ? data.zones.find((z) => z.id === values.zoneId) : data.zones[0]);
  const groups = studioWardrobeFilterGroups(view, language, data?.zones ?? initial.zones);
  const count = (o?: Overview) => (history ? o?.matchedAudit : o?.matchedDeposits);
  const cursor = history ? data?.nextAuditCursor : data?.nextCursor;
  const update = (patch: Partial<Search>) => {
    change({ view, search: { ...navigation.search, [view]: { ...current, pages: [], ...patch } } });
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const switchView = (next: StudioWardrobeView) => {
    Keyboard.dismiss();
    preview(undefined);
    change({ ...navigation, view: next });
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const back = () => {
    Keyboard.dismiss();
    if (pages.length) update({ pages: pages.slice(0, -1) });
    else if ((initial.eventEnded || phone) && history) switchView(stock);
    else exit();
  };
  useStudioBackStep(back);
  const selection = { groups, values, onApply: (value: StudioFilterValues) => update({ values: value }) };
  const filtered = !!q.trim() || Object.keys(values).length > 0;
  const found =
    phone && !history && q.trim() && data?.matchedDeposits != null
      ? places.found(data.matchedDeposits)
      : undefined;
  const select = (row: Deposit) => {
    Keyboard.dismiss();
    start(stock, row);
  };
  const refresh = <RoundControl label={labels.refresh} icon={RefreshCw} onPress={retry} />;
  const name = t(history ? "deskActivity" : initial.eventEnded ? "deskEnded" : "deskInventory");
  const time = (at: string) =>
    new Date(at).toLocaleString(ro ? "ro-RO" : "en-GB", {
      timeZone: "Europe/Bucharest",
      hour: "2-digit",
      minute: "2-digit",
      ...(history ? { day: "numeric", month: "short" } : {}),
    });
  return (
    <View
      style={{
        flex: 1,
        paddingTop: top,
        paddingHorizontal: pad,
        paddingBottom: inset,
        flexDirection: "row",
        gap: wide ? 26 : 0,
      }}
      testID={"flow-inventory-" + view}
    >
      {wide && event && (
        <View style={{ flex: 1 }}>
          <StationCover event={{ ...event, locationName: event.location }} />
        </View>
      )}
      <View style={[{ flex: 1, gap: pageLayout.sectionGap }, wide && s.panel]}>
        <View style={studioTitleRow}>
          <FlowBack onPress={back} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text accessibilityRole="header" style={s.title}>
              {phone ? (history ? t("deskLog") : places.title) : initial.eventEnded ? name : t("wardrobe")}
            </Text>
            <Text style={s.note} numberOfLines={1}>
              {initial.title}
            </Text>
          </View>
          {phone && !history ? (
            <RoundControl
              id="studio-place-history"
              label={t("deskLog")}
              icon={History}
              onPress={() => switchView("history")}
            />
          ) : (
            refresh
          )}
        </View>
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={!phone}
          style={phone && { marginHorizontal: -pad }}
          contentContainerStyle={[
            { gap: 14, paddingBottom: 16 },
            phone && { paddingHorizontal: pad, paddingTop: 4 },
          ]}
        >
          {!initial.eventEnded && !phone && (
            <StudioFilterTabs
              options={[
                { value: stock, label: t(initial.eventEnded ? "deskEnded" : "deskInventory") },
                { value: "history", label: t("deskLog") },
              ]}
              value={view}
              onChange={switchView}
            />
          )}
          <StudioFilters
            {...selection}
            key={view}
            title={name}
            query={q}
            searchRef={search}
            placeholder={phone && !history ? places.search : t(history ? "deskFindLog" : "deskFind")}
            onQueryChange={(term) => update({ q: term.slice(0, 100) })}
            count={(candidate) => {
              const p = pathFor(candidate);
              const page = p === path ? result : pending.result;
              if (page?.path !== p) return "loading";
              return page.error ? "error" : (count(page.data) ?? null);
            }}
            onPreview={preview}
            onCancelPreview={closePreview}
            onRetry={(candidate) => (pathFor(candidate) === path ? retry() : pending.retry())}
          />
          {!!Object.keys(values).length && <StudioFilterChips {...selection} />}
          {error ? (
            <Feedback title={wardrobeError(error, ro)} retry={retry} />
          ) : !data ? (
            <Loading />
          ) : (
            <View testID="flow-inventory-data">
              {zone && (
                <InventoryPlaces
                  key={zone.id}
                  data={data}
                  zone={zone}
                  ro={ro}
                  disabled={state.busy || !active}
                  select={select}
                  search={(q) => update({ q })}
                  chooseZone={(zoneId) => update({ values: { ...values, zoneId } })}
                />
              )}
              {view === "unclaimed" && !filtered && (
                <Text style={[s.name, { paddingVertical: 16 }]}>
                  {labels.unclaimedSummary(data.unclaimedCount, data.unclaimedItems)}
                </Text>
              )}
              {count(data) != null &&
                (!zone || data.zones.length > 1) &&
                (view !== "unclaimed" || filtered) && (
                  <Text
                    accessibilityLiveRegion="polite"
                    style={found ? [s.zone, { marginTop: 28, marginBottom: 14 }] : s.note}
                  >
                    {found ?? name + " · " + count(data)}
                  </Text>
                )}
              {history
                ? data.audit.map((entry) => (
                    <View key={entry.id} style={[s.row, s.line]}>
                      <View style={{ flex: 1, gap: 5 }}>
                        <Text style={s.name}>{actionLabel(entry.action, ro, entry.details?.approved)}</Text>
                        <Text style={s.note}>
                          {entry.actor || labels.unknown}
                          {!!entry.details?.items && " · " + itemsText(entry.details.items, ro)}
                        </Text>
                      </View>
                      <Text style={s.note}>{time(entry.at)}</Text>
                    </View>
                  ))
                : data.deposits.map((row) => (
                    <Pressable
                      key={row.id}
                      testID="flow-inventory-row"
                      accessibilityRole="button"
                      disabled={state.busy || !active}
                      style={[s.row, s.line]}
                      onPress={() => select(row)}
                    >
                      <Text style={[s.name, s.slot]}>{row.number}</Text>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={s.name}>{row.customerName || labels.unknown}</Text>
                        <Text style={s.note}>
                          {itemsText(row.remaining, ro)}
                          {(!phone || data.zones.length > 1) && " · " + row.zoneName}
                        </Text>
                        {row.status === "reserved" && <Text style={s.note}>{labels.reserved}</Text>}
                      </View>
                      <Text style={s.note}>{time(row.storedAt ?? row.createdAt)}</Text>
                      <ChevronRight size={17} color={c.muted} />
                    </Pressable>
                  ))}
              {view === "unclaimed" && <Text style={[s.note, { marginTop: 24 }]}>{t("deskRestricted")}</Text>}
              {!found &&
                !(history ? data.audit : data.deposits).length &&
                (filtered || !initial.eventEnded) && (
                  <Text style={[s.note, { marginVertical: 28 }]}>{t("deskNoMatch")}</Text>
                )}
              <View style={[s.row, { justifyContent: "space-between" }, phone && { marginTop: 16 }]}>
                {phone && !history && refresh}
                {pages.length > 0 && (
                  <Pressable
                    testID="studio-list-prev"
                    onPress={back}
                    accessibilityRole="button"
                    style={s.row}
                  >
                    <Text style={s.name}>{t("deskPrev")}</Text>
                  </Pressable>
                )}
                {!!cursor && (
                  <Pressable
                    testID="studio-list-next"
                    onPress={() => update({ pages: [...pages, cursor] })}
                    accessibilityRole="button"
                    style={[s.row, { marginLeft: "auto" }]}
                  >
                    <Text style={s.name}>{labels.next}</Text>
                    <ChevronRight color={c.ink} size={16} />
                  </Pressable>
                )}
              </View>
            </View>
          )}
          {initial.eventEnded && (
            <Pressable
              accessibilityRole="button"
              onPress={() => switchView(history ? "unclaimed" : "history")}
              style={s.row}
            >
              <Text style={[s.name, { color: c.pink }]}>{t(history ? "deskEnded" : "deskActivity")}</Text>
              <ChevronRight color={c.muted} size={16} />
            </Pressable>
          )}
        </ScrollView>
        {zone && (
          <View style={s.find}>
            <FlowButton
              id="studio-place-find"
              stacked
              icon={Search}
              label={places.find}
              onPress={() => {
                scroll.current?.scrollTo({ y: 0, animated: false });
                search.current?.focus();
              }}
            />
          </View>
        )}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  places: { gap: 22, marginTop: 26, marginBottom: 42 },
  zone: { flex: 1, color: c.ink, fontSize: 20, fontWeight: "700", lineHeight: 26, letterSpacing: -0.8 },
  items: { color: "#ff3669", fontSize: 14, fontWeight: "500" },
  place: {
    flex: 1,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: "#ffffff14",
    backgroundColor: "#141417",
    paddingVertical: 8,
  },
  number: { fontSize: 13, fontWeight: "500", color: "#9999a4", letterSpacing: -0.3, textAlign: "center" },
  taken: { backgroundColor: "#29292f" },
  reserved: { backgroundColor: "#31281e" },
  tick: { position: "absolute", bottom: 4, width: 14, height: 2, backgroundColor: "#ff295c" },
  reservedTick: { width: 4, height: 4, borderRadius: 2, backgroundColor: "#ffca76" },
  legend: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", rowGap: 10, columnGap: "12%" },
  dot: { width: 7, height: 7, borderRadius: 4 },
  find: { paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line },
  panel: { backgroundColor: "#101013", borderRadius: 24, borderCurve: "continuous", padding: 24 },
  row: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 44 },
  line: {
    minHeight: 70,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: c.line,
  },
  name: { fontSize: 15, fontWeight: "600", color: c.ink, flexShrink: 1 },
  title: { fontSize: 23, fontWeight: "700", color: c.ink, letterSpacing: -0.8 },
  slot: {
    minWidth: 52,
    maxWidth: "32%",
    paddingHorizontal: 10,
    paddingVertical: 12,
    textAlign: "center",
    borderRadius: 13,
    borderCurve: "continuous",
    backgroundColor: "#27272D",
    overflow: "hidden",
  },
  note: { fontSize: 13, lineHeight: 19, color: c.muted, flexShrink: 1 },
});

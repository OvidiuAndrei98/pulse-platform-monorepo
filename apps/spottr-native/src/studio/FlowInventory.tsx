import React, { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { ChevronRight, RefreshCw } from "lucide-react-native";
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
  type Overview,
} from "@packages/app-core/wardrobe/model";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { useStudioBackStep } from "../dashboard/StudioBack";
import { Text } from "../ui/Text";
import { Feedback, Loading } from "../ui/common";
import type { WardrobeDeskProps } from "../wardrobe/WardrobeScreen";
import { FlowBack, RoundControl, useFlowText } from "./FlowControls";
import { StudioFilters, StudioFilterTabs, StudioFilterChips } from "./StudioFilters";
import { flowColors as c, useFlowLayout } from "./flowTheme";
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
  const [draft, preview] = useState<StudioFilterValues>();
  const closePreview = useCallback(() => preview(undefined), []);
  const scroll = useRef<ScrollViewInstance>(null);
  const stock = initial.eventEnded ? "unclaimed" : "stored";
  const view = navigation.view === "history" ? "history" : stock;
  const history = view === "history";
  const current = navigation.search?.[view] ?? { q: "", values: {}, pages: [] };
  const { q, values, pages } = current;
  const id = initial.eventId;
  const pathFor = (filters: StudioFilterValues, cursor?: string) =>
    wardrobeListPath(id, studioWardrobeCriteria(view, q, filters, cursor));
  const path = pathFor(values, pages.at(-1)),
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
    else if (initial.eventEnded && history) switchView("unclaimed");
    else exit();
  };
  useStudioBackStep(back);
  const selection = { groups, values, onApply: (value: StudioFilterValues) => update({ values: value }) };
  const filtered = !!q.trim() || Object.keys(values).length > 0;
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
      <View style={[{ flex: 1, gap: 12 }, wide && s.panel]}>
        <View style={s.row}>
          <FlowBack onPress={back} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text accessibilityRole="header" style={s.title}>
              {initial.eventEnded ? name : t("wardrobe")}
            </Text>
            <Text style={s.note} numberOfLines={1}>
              {initial.title}
            </Text>
          </View>
          <RoundControl label={labels.refresh} icon={RefreshCw} onPress={retry} />
        </View>
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ gap: 14, paddingBottom: 16 }}
        >
          {!initial.eventEnded && (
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
            placeholder={t(history ? "deskFindLog" : "deskFind")}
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
              {view === "unclaimed" && !filtered && (
                <Text style={[s.name, { paddingVertical: 16 }]}>
                  {labels.unclaimedSummary(data.unclaimedCount, data.unclaimedItems)}
                </Text>
              )}
              {count(data) != null && (view !== "unclaimed" || filtered) && (
                <Text accessibilityLiveRegion="polite" style={s.note}>
                  {name} · {count(data)}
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
                      onPress={() => {
                        Keyboard.dismiss();
                        start(stock, row);
                      }}
                    >
                      <Text style={[s.name, s.slot]}>{row.number}</Text>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={s.name}>{row.customerName || labels.unknown}</Text>
                        <Text style={s.note}>
                          {itemsText(row.remaining, ro)} · {row.zoneName}
                        </Text>
                        {row.status === "reserved" && <Text style={s.note}>{labels.reserved}</Text>}
                      </View>
                      <Text style={s.note}>{time(row.storedAt ?? row.createdAt)}</Text>
                      <ChevronRight size={17} color={c.muted} />
                    </Pressable>
                  ))}
              {view === "unclaimed" && <Text style={[s.note, { marginTop: 24 }]}>{t("deskRestricted")}</Text>}
              {!(history ? data.audit : data.deposits).length && (filtered || !initial.eventEnded) && (
                <Text style={[s.note, { marginVertical: 28 }]}>{t("deskNoMatch")}</Text>
              )}
              <View style={[s.row, { justifyContent: "space-between" }]}>
                {pages.length > 0 && (
                  <Pressable onPress={back} accessibilityRole="button" style={s.row}>
                    <Text style={s.name}>{t("deskPrev")}</Text>
                  </Pressable>
                )}
                {!!cursor && (
                  <Pressable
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
      </View>
    </View>
  );
}
const s = StyleSheet.create({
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

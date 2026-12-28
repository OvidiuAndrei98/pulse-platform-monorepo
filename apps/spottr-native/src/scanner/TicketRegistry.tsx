import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { Check, Ticket } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { phoneCopy } from "@packages/app-core/studio/phoneEvent";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";

import { colors } from "../ui/theme";
import { Feedback, webListScrollProps } from "../ui/common";
import { scannerApi } from "./runtime";
import { useQueryClient } from "@tanstack/react-query";
import { registryProblem, scannerTotalsKey, type RegistryPage } from "./data";
import type { RegistryFilters } from "./data";

export function TicketRegistry({
  eventId,
  userId,
  onTotals,
  token,
  active,
  query,
  filters,
  onResult,
  renderRow,
  panel,
  revision = 0,
}: {
  revision?: number;
  panel?:ViewStyle;
  renderRow?: (row: RegistryPage["tickets"][number]) => React.ReactElement;
  eventId: string;
  userId: string;
  onTotals: (value: Pick<RegistryPage, "totalScanned" | "totalTickets"> | null) => void;
  token: string;
  active: boolean;
  query: string;
  filters?: RegistryFilters;
  onResult?: (page: RegistryPage | undefined) => void;
}) {
  const { language, copy } = usePreferences();
  const labels = scannerLabels(language === "ro");
  const insets = useSafeAreaInsets();

  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState<RegistryPage>();
  const client = useQueryClient();
  const [failure, setFailure] = useState<ReturnType<typeof registryProblem>>();
  const [cursor, setCursor] = useState<string>();
  const previousQuery = useRef(query);
  const loaded = useRef<{revision:number; count:number; at:number; cursor?:string}>({revision, count:0, at:0});
  const [refreshing, setRefreshing] = useState(false);
  const matches = !!query.trim() || Object.keys(filters ?? {}).some(key=>key!=="status");
  const ready = !renderRow || previousQuery.current === query;
  const loading = useRef(false);

  // The text may be a credential. It stays out of persistent query keys.
  useEffect(() => {
    if (!active) {
      if (renderRow) return;
      setPage(undefined);
      setCursor(undefined);
      return;
    }
    if (previousQuery.current !== query) {
      loaded.current = {revision,count:0,at:0};
      previousQuery.current = query;
      setPage(undefined);
      if (cursor) {
        setCursor(undefined);
        return;
      }
    }
    const revisiting = cursor === loaded.current.cursor && loaded.current.at > 0;
    const replacing = !!renderRow && (revision !== loaded.current.revision || revisiting);
    if (renderRow && revisiting && revision === loaded.current.revision && Date.now()-loaded.current.at < 15000) return;
    if (replacing && cursor) {
      loaded.current.at = 0;
      setCursor(undefined);
      return;
    }
    const previousCount = loaded.current.count;
    if (renderRow && previousCount) setRefreshing(true);
    const controller = new AbortController();
    loading.current = true;
    setFailure(undefined);
    const timer = setTimeout(
      async () => {
        try {
          const read = (next?:string) => scannerApi.registry(eventId, token, query.trim(), next, controller.signal, 30, filters, !!renderRow);
          let response = await read(cursor);
          // Keep the loaded range mounted during refresh. Never append a previously read cursor twice.
          const seen = new Set<string>();
          while (renderRow && !cursor && response.nextCursor && response.tickets.length < previousCount) {
            if (controller.signal.aborted) return;
            if (seen.has(response.nextCursor)) break;
            seen.add(response.nextCursor);
            const next = await read(response.nextCursor);
            response = {...next,tickets:[...response.tickets,...next.tickets]};
          }
          if (controller.signal.aborted) return;
          const { totalScanned, totalTickets } = response;
          client.setQueryData(scannerTotalsKey(userId, eventId), { totalScanned, totalTickets });
          onTotals({ totalScanned, totalTickets });
          loaded.current = {revision,cursor,count:(cursor ? previousCount : 0)+response.tickets.length,at:Date.now()};
          onResult?.(response);
          setPage((previous) => cursor && previous
            ? { ...response, tickets: [...previous.tickets, ...response.tickets] }
            : response);
        } catch (error) {
          if (!controller.signal.aborted) {
            const problem = registryProblem(error, language === "ro");
            loaded.current = {revision,count:0,at:0};
            onResult?.(undefined);
            if (problem.denied) onTotals(null);
            setFailure(problem);
            setPage(undefined);
          }
        } finally {
          if (!controller.signal.aborted) { loading.current = false; setRefreshing(false); }
        }
      },
      query && !cursor ? 300 : 0,
    );
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, userId, eventId, token, query, cursor, active, retry, language, onTotals, filters, onResult, revision, !!renderRow]);

  if (!active && !renderRow) return <Feedback title={copy("validation.historyOffline")} />;
  return (
    <View style={{ flex: 1, paddingHorizontal: filters ? 0 : 20 }}>
      {refreshing && renderRow && <ActivityIndicator style={{position:"absolute",top:5,right:7,zIndex:1}} size="small" color={colors.accent}/>}
      {failure ? (
        <Feedback
          title={failure.title}
          retry={failure.denied ? undefined : () => {
            setCursor(undefined);
            setRetry((n) => n + 1);
          }}
        />
      ) : !page || !ready ? (
        <ActivityIndicator style={{ margin: 32 }} color={colors.accent} />
      ) : (
        <FlatList
          {...webListScrollProps}
          keyboardShouldPersistTaps="handled"
          data={page.tickets}
          keyExtractor={(row) => row.ticketId}
          testID="scanner-roster-list"
          contentContainerStyle={panel ? [panel,{paddingBottom:page.tickets.length?6:14}] : { paddingBottom: insets.bottom + 24 }}
          ListHeaderComponent={
            filters ? (!renderRow || matches) && page.matchedTickets != null && page.matchedTickets !== page.totalTickets ?
              <Text style={[s.muted,!!renderRow && {paddingHorizontal:16,paddingTop:14}]}>{page.matchedTickets === 1 ?
                language === "ro" ? "1 rezultat" : "1 match" :
                copy("studioFlow.regTotal", {count:page.matchedTickets})}</Text> : undefined :
            <View style={s.header}>
              <Text style={[s.title, { fontSize: 18 }]}>{labels.all}</Text>
              <Text style={s.muted}>
                {page.totalTickets - page.totalScanned} {labels.pending}
              </Text>
            </View>
          }
          ListEmptyComponent={renderRow && page.totalTickets===0 ?
            <View style={{padding:16,gap:6}}><Text style={s.title}>{phoneCopy(language==="ro").noTickets}</Text>
            <Text style={s.muted}>{phoneCopy(language==="ro").noTicketsHelp}</Text></View> : <Text style={[s.muted,!!renderRow && {padding:16,lineHeight:21}]}>{page.totalTickets === 0
            ? language === "ro" ? "Niciun bilet eligibil pentru această ediție." : "No eligible tickets for this event."
            : labels.empty}</Text>}
          ListFooterComponent={
            page.nextCursor ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  if (!loading.current) setCursor(page.nextCursor);
                }}
                style={{ padding: 16 }}
              >
                <Text style={{ color: colors.accent, textAlign: "center" }}>
                  {copy("validation.historyMore")}
                </Text>
              </Pressable>
            ) : undefined
          }
          renderItem={({ item }) => renderRow ? renderRow(item) : (
            <View style={s.row}>
              <View style={s.icon}>
                {item.validatedAt ? (
                  <Check size={18} color="#78d8ba" />
                ) : (
                  <Ticket size={18} color={colors.muted} />
                )}
              </View>
              <View style={s.inner}>
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={s.title}>{item.holder || labels.unnamed}</Text>
                  <Text style={s.muted}>{item.ticketType}</Text>
                </View>
                <Text style={[s.muted, item.validatedAt ? { color: colors.text } : null]}>
                  {item.validatedAt
                    ? new Date(item.validatedAt).toLocaleTimeString(language, {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : labels.new}
                </Text>
              </View>
            </View>
          )}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 10,
    marginBottom: 8,
    flexWrap: "wrap",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  inner: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 67,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "#ffffff16",
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#101012",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: colors.text, fontSize: 16, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: 14 },
});

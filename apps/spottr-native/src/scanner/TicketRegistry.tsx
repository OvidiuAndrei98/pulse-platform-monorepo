import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from "react-native";
import { Check, Ticket } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
}: {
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
  const loading = useRef(false);

  // The text may be a credential. It stays out of persistent query keys.
  useEffect(() => {
    if (!active) {
      setPage(undefined);
      setCursor(undefined);
      return;
    }
    if (previousQuery.current !== query) {
      previousQuery.current = query;
      setPage(undefined);
      if (cursor) {
        setCursor(undefined);
        return;
      }
    }
    const controller = new AbortController();
    loading.current = true;
    setFailure(undefined);
    const timer = setTimeout(
      async () => {
        try {
          const response = await scannerApi.registry(eventId, token, query.trim(), cursor, controller.signal, 30, filters);
          if (controller.signal.aborted) return;
          const { totalScanned, totalTickets } = response;
          client.setQueryData(scannerTotalsKey(userId, eventId), { totalScanned, totalTickets });
          onTotals({ totalScanned, totalTickets });
          onResult?.(response);
          setPage((previous) => cursor && previous
            ? { ...response, tickets: [...previous.tickets, ...response.tickets] }
            : response);
        } catch (error) {
          if (!controller.signal.aborted) {
            const problem = registryProblem(error, language === "ro");
            onResult?.(undefined);
            if (problem.denied) onTotals(null);
            setFailure(problem);
            setPage(undefined);
          }
        } finally {
          if (!controller.signal.aborted) loading.current = false;
        }
      },
      query && !cursor ? 300 : 0,
    );
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [client, userId, eventId, token, query, cursor, active, retry, language, onTotals, filters, onResult]);

  if (!active) return <Feedback title={copy("validation.historyOffline")} />;
  return (
    <View style={{ flex: 1, paddingHorizontal: filters ? 0 : 20 }}>
      {failure ? (
        <Feedback
          title={failure.title}
          retry={failure.denied ? undefined : () => {
            setCursor(undefined);
            setRetry((n) => n + 1);
          }}
        />
      ) : !page ? (
        <ActivityIndicator style={{ margin: 32 }} color={colors.accent} />
      ) : (
        <FlatList
          {...webListScrollProps}
          keyboardShouldPersistTaps="handled"
          data={page.tickets}
          keyExtractor={(row) => row.ticketId}
          testID="scanner-roster-list"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          ListHeaderComponent={
            filters ? page.matchedTickets != null && page.matchedTickets !== page.totalTickets ?
              <Text style={s.muted}>{copy("studioFlow.regTotal", {count:page.matchedTickets})}</Text> : undefined :
            <View style={s.header}>
              <Text style={[s.title, { fontSize: 18 }]}>{labels.all}</Text>
              <Text style={s.muted}>
                {page.totalTickets - page.totalScanned} {labels.pending}
              </Text>
            </View>
          }
          ListEmptyComponent={<Text style={s.muted}>{page.totalTickets === 0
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

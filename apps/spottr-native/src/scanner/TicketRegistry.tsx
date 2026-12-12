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
import type { RegistryPage } from "./data";

export function TicketRegistry({
  eventId,
  token,
  active,
  query,
}: {
  eventId: string;
  token: string;
  active: boolean;
  query: string;
}) {
  const { language, copy } = usePreferences();
  const labels = scannerLabels(language === "ro");
  const insets = useSafeAreaInsets();

  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState<RegistryPage>();
  const [failed, setFailed] = useState(false);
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
    setFailed(false);
    const timer = setTimeout(
      async () => {
        try {
          const response = await scannerApi.registry(eventId, token, query.trim(), cursor, controller.signal);
          if (!controller.signal.aborted)
            setPage((previous) =>
              cursor && previous
                ? { ...response, tickets: [...previous.tickets, ...response.tickets] }
                : response,
            );
        } catch {
          if (!controller.signal.aborted) {
            setFailed(true);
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
  }, [eventId, token, query, cursor, active, retry]);

  if (!active) return <Feedback title={copy("validation.historyOffline")} />;
  return (
    <View style={{ flex: 1, paddingHorizontal: 20 }}>
      {failed ? (
        <Feedback
          title={copy("feedback.loadFailed")}
          retry={() => {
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
            <View style={s.header}>
              <Text style={[s.title, { fontSize: 18 }]}>{labels.all}</Text>
              <Text style={s.muted}>
                {page.totalTickets - page.totalScanned} {labels.pending}
              </Text>
            </View>
          }
          ListEmptyComponent={<Text style={s.muted}>{labels.empty}</Text>}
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
          renderItem={({ item }) => (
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

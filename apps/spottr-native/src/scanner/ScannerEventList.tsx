import { useState } from "react";
import { View } from "react-native";
import { ScanBarcode, Ticket } from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { scannerGroups, scannerLabels, type GateEvent } from "@packages/app-core/tickets/scanner";
import { usePreferences } from "../usePreferences";
import { useAuth } from "../auth/AuthProvider";
import { OperationEventPicker } from "../dashboard/OperationEventPicker";
import { registryProblem, scannerTotalsKey } from "./data";
import { formatDate } from "../data/events";
import { scannerApi } from "./runtime";


export function ScannerEventList({ events, archive = [], active, loading, failed, offline, onSelect, onHistory, onRefresh }: {
  active: boolean;
  events: readonly GateEvent[];
  archive?: readonly GateEvent[];
  loading: boolean;
  failed: boolean;
  offline: boolean;
  onSelect: (id: string) => void;
  onHistory: (event: GateEvent) => void;
  onRefresh: () => void;
}) {
  const { copy, language } = usePreferences();
  const labels = scannerLabels(language === "ro");
  const { controller, user } = useAuth("account");
  const token = controller.getToken();
  const [search, setSearch] = useState("");
  const { live, upcoming, previous } = scannerGroups(events, archive, search, language, Date.now());
  const [hero, ...others] = live;
  const { data: totals, error, refetch } = useQuery({
    queryKey: scannerTotalsKey(user?.id, hero?.id),
    staleTime: 5000,
    refetchOnWindowFocus: false,
    enabled: active && !!hero && !!token && !offline && !failed,
    retry: false,
    queryFn: async ({ signal }) => {
      if (!hero || !token) throw new Error('Missing scanner event');
      return scannerApi.totals(hero.id, token, signal);
    },
  });
  const indicator = offline ? copy("validation.offline")
    : error ? registryProblem(error, language === "ro", true).title
    : !totals ? "…"
    : language === "ro" ? `${totals.totalScanned} din ${totals.totalTickets} intrări validate`
    : `${totals.totalScanned} of ${totals.totalTickets} entries recorded`;
  const group = (title: string, rows: GateEvent[], past = false) => ({
    title,
    rows: rows.map(event => {
      const journal = past && events.some(item => item.id === event.id);
      return {
        ...event,
        detail: [formatDate(event.startTime, language, !past),
          past ? journal ? copy("validation.offlineJournal") : labels.history : event.locationName].filter(Boolean).join(" · "),
        onPress: () => past && !journal ? onHistory(event) : onSelect(event.id),
      };
    }),
  });
  return <View testID="validation-event-list">
    <OperationEventPicker prefix="validation-event-" icon={Ticket}
      loading={loading} disabled={failed} value={search} onSearch={setSearch}
      onRefresh={() => {
        onRefresh();
        if (hero && active && !offline && !failed) void refetch({cancelRefetch:false});
      }}
      empty={failed ? "" : search.trim() ? copy("wardrobeSetup.noMatches")
        : copy(offline ? "validation.offlineUnprepared" : "validation.noAssignedEvents")}
      hero={hero && {
        ...hero, detail: hero.locationName ?? "", indicator, actionIcon: ScanBarcode,
        action: labels.open, onPress: () => onSelect(hero.id),
      }}
      sections={[group(labels.live, others), group(labels.upcoming, upcoming), group(labels.previous, previous, true)]}
    />
  </View>;
}

import React, { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { DesktopTableRow } from "./DesktopTableRow";
import { useIsFocused } from "@react-navigation/native";
import { compactTicketId, desktopCopy } from "@packages/app-core/studio/desktopEvent";
import {
  initialRegistrySelections,
  applyRegistryFilters,
  registryGroups,
  registryOptions,
  registryStatuses,
  type RegistryStatus,
  type RegistryType,
} from "@packages/app-core/studio/registry";
import { useAuth } from "../auth/AuthProvider";
import type { RegistryPage } from "../scanner/data";
import { TicketRegistry } from "../scanner/TicketRegistry";
import { Text } from "../ui/Text";
import { AppSideMenu } from "../ui/AppModal";
import { StudioFilters, StudioFilterChips } from "./StudioFilters";
import { useFlowText } from "./FlowControls";
import { flowColors as c } from "./flowTheme";

import { phonePanel } from "./AccountSections";
import { useStudioDesktop } from "./useStudioDesktop";

type Ticket = RegistryPage["tickets"][number];

export function DesktopTickets({
  event,
  editTypes,
  active = true,
}: {
  event: { id: string };
  editTypes?: () => void;
  active?: boolean;
}) {
  const phone = !useStudioDesktop();
  const { t, language } = useFlowText();
  const labels = desktopCopy(language === "ro");
  const { user, controller } = useAuth("account");
  const token = controller.getToken();
  const focused = useIsFocused();
  const [query, search] = useState("");
  const [status, tab] = useState<RegistryStatus>("all");
  const [applied, apply] = useState(initialRegistrySelections);
  const [gates, setGates] = useState<RegistryType[]>();
  const [types, setTypes] = useState<RegistryType[]>([]);
  const [total, show] = useState<Pick<RegistryPage, "totalScanned" | "totalTickets"> | null>(null);
  const [ticket, inspect] = useState<Ticket>();
  const { values, filters } = applied[status];
  const report = useCallback((page: RegistryPage | undefined) => {
    setGates(page?.gates);
    setTypes((prev) =>
      page ? [...new Map([...prev, ...registryOptions(page)].map((row) => [row.id, row])).values()] : [],
    );
  }, []);
  const selection = {
    groups: registryGroups(types, t, status, language, gates),
    values,
    onApply: (value: typeof values) => {
      apply(applyRegistryFilters(applied, status, value, gates));
    },
  };
  const stamp = (value: string) =>
    new Date(value).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });
  if (!user || !token) return null;
  return (
    <View style={{ flex: 1, gap: 16 }} testID="desktop-ticket-list">
      <View style={s.row}>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={[s.strong, { fontSize: 18 }]}>{labels.list}</Text>
          <Text style={[s.note, { flex: undefined }]}>
            {total &&
              total.totalTickets +
                " " +
                labels.tickets.toLowerCase() +
                "　·　" +
                total.totalScanned +
                " " +
                labels.checked.toLowerCase()}
          </Text>
        </View>
        <View style={{ width: "42%", maxWidth: 345, minWidth: 240 }}>
          <StudioFilters
            {...selection}
            title={t(status === "checked_in" ? "regIn" : "regTickets")}
            count={() => null}
            placeholder={labels.search}
            query={query}
            onQueryChange={search}
          />
        </View>
      </View>
      <View style={[s.row, { flexWrap: "wrap" }]}>
        {registryStatuses.map(([key, label]) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            onPress={() => tab(key)}
            accessibilityState={{ selected: status === key }}
            style={[s.tab, status === key && { backgroundColor: "#25252B" }]}
          >
            <Text style={status === key ? s.strong : [s.note, { flex: undefined }]}>{t(label)}</Text>
          </Pressable>
        ))}
        {editTypes && (
          <Pressable accessibilityRole="button" style={[s.tab, { marginLeft: "auto" }]} onPress={editTypes}>
            <Text style={[s.strong, { color: c.pink }]}>{labels.ticketTypes}</Text>
          </Pressable>
        )}
      </View>
      {Object.keys(values).length > 0 && <StudioFilterChips {...selection} />}
      <View
        style={{
          flex: 1,
          ...(phone ? phonePanel : { overflow: "hidden", borderRadius: 17, backgroundColor: "#17171C" }),
          maxHeight: total && total.totalTickets < 5 ? Math.max(180, total.totalTickets * 65 + 72) : undefined,
        }}
      >
        <View style={[s.row, { minHeight: 48, paddingHorizontal:20 }]}>
          <Text style={[s.note, { flex: 1.35 }]}>{labels.guest}</Text>
          <Text style={s.note}>{labels.type}</Text>
          <Text style={s.note}>{labels.ticket}</Text>
          <Text style={s.end}>{labels.status}</Text>
        </View>
        <TicketRegistry
          key={event.id + JSON.stringify(filters)}
          userId={user.id}
          token={token}
          eventId={event.id}
          query={query}
          onResult={report}
          active={active && focused}
          filters={filters}
          onTotals={show}
          renderRow={(row) => (
            <DesktopTableRow inset={20} style={{ gap:10, minHeight:48, paddingVertical:8 }} onPress={() => inspect(row)}>
              <View style={[s.row, { flex: 1.35 }]}>
                <View style={s.avatar}>
                  <Text style={[s.strong, { fontSize: 11 }]}>{(row.holder || "—").slice(0, 2).toUpperCase()}</Text>
                </View>
                <Text style={[s.strong, { flex: 1 }]}>{row.holder || "—"}</Text>
              </View>
              <Text style={s.note}>{row.ticketType}</Text>
              <Text style={s.note}>{compactTicketId(row.ticketId)}</Text>
              <Text style={[s.end, { color: row.validatedAt ? c.green : c.ink }]}>
                {row.validatedAt ? labels.checked : labels.unused}
              </Text>
            </DesktopTableRow>
          )}
        />
      </View>
      {ticket && (
        <AppSideMenu open title={ticket.holder || labels.guest} onClose={() => inspect(undefined)}>
          <View style={{ gap: 20 }}>
            <Text selectable style={s.strong}>
              {labels.ticket} · {ticket.ticketId}
            </Text>
            <Text style={s.strong}>
              {labels.type} · {ticket.ticketType}
            </Text>
            <Text style={s.strong}>
              {ticket.validatedAt ? labels.checked + " · " + stamp(ticket.validatedAt) : labels.unused}
            </Text>
            {ticket.kind && (
              <Text style={s.strong}>
                {t("regKind")} · {t(ticket.kind === "ticket" ? "regPaid" : "regInvite")}
              </Text>
            )}
            {ticket.source && (
              <Text style={s.strong}>
                {t("regMethod")} · {ticket.source}
              </Text>
            )}
          </View>
        </AppSideMenu>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  tab: { paddingHorizontal: 15, minHeight: 36, justifyContent: "center", borderRadius: 22, alignItems: "center" },
  strong: { fontSize: 14, color: c.ink, fontWeight: "600" },
  avatar: {
    height: 30,
    width: 30,
    borderRadius: 15,
    backgroundColor: "#30303A",
    alignItems: "center",
    justifyContent: "center",
  },
  note: { fontSize: 14, color: c.muted, flex: 1 },
  end: { textAlign: "right", minWidth: 90, fontSize: 14, color: c.muted },
});

import React, { useCallback, useState } from "react";
import { Keyboard, Pressable, StyleSheet, View } from "react-native";
import { StationCover } from "./StationCover";
import { History, ScanLine, Ticket } from "lucide-react-native";
import {
  initialRegistrySelections,
  applyRegistryFilters,
  registryGroups,
  registryOptions,
  registryStatuses,
  type RegistryStatus,
  type RegistryType,
} from "@packages/app-core/studio/registry";
import { TicketRegistry } from "../scanner/TicketRegistry";
import type { RegistryPage } from "../scanner/data";
import { Text } from "../ui/Text";
import { FlowBack, FlowButton, RoundControl, useFlowText } from "./FlowControls";
import { StudioFilters, StudioFilterTabs, StudioFilterChips } from "./StudioFilters";
import { Meter } from "./FlowHome";
import { studioTitleRow, flowColors as c, useFlowLayout } from "./flowTheme";

type Totals = Pick<RegistryPage, "totalScanned" | "totalTickets">;
type Props = {
  userId: string;
  token: string;
  active: boolean;
  eventId: string;
  title?: string;
  startTime?: string;
  locationName?: string;
  bannerUrl?: string;
  exit(): void;
  scan?(): void;
  history(): void;
  onTotals(value: Totals | null): void;
};
export function FlowRoster({
  userId,
  token,
  active,
  eventId,
  title,
  startTime,
  locationName,
  bannerUrl,
  exit,
  scan,
  history,
  onTotals,
}: Props) {
  const { t, language } = useFlowText();
  const { top, inset, pad, wide, height } = useFlowLayout();
  const [query, search] = useState("");
  const [status, tab] = useState<RegistryStatus>("all");
  const [applied, apply] = useState(initialRegistrySelections);
  const [gates, setGates] = useState<RegistryType[]>();
  const [types, setTypes] = useState<RegistryType[]>([]);
  const [totals, show] = useState<Totals>();
  const { values, filters } = applied[status];
  const report = useCallback((page: RegistryPage | undefined) => {
    setGates(page?.gates);
    if (!page) {
      show(undefined);
      setTypes([]);
      return;
    }
    show({ totalScanned: page.totalScanned, totalTickets: page.totalTickets });
    setTypes((old) => {
      const merged = new Map(old.map((item) => [item.id, item]));
      for (const entry of registryOptions(page)) merged.set(entry.id, entry);
      return [...merged.values()];
    });
  }, []);
  const selection = {
    groups: registryGroups(types, t, status, language, gates),
    values,
    onApply: (value: typeof values) => {
      apply(applyRegistryFilters(applied, status, value, gates));
    },
  };
  const progress =
    totals && active ? (
      <View testID="flow-registry-total" style={{ gap: 12 }}>
        <View style={[s.row, { alignItems: "baseline" }]}>
          <Text style={s.big}>{totals.totalScanned}</Text>
          <Text style={{ flex: 1, color: c.muted }}>
            / {totals.totalTickets} {t("admitted").toLocaleLowerCase()}
          </Text>
          <Text style={{ color: c.pink, fontWeight: "700" }}>
            {totals.totalTickets ? Math.round((totals.totalScanned * 100) / totals.totalTickets) + "%" : "—"}
          </Text>
        </View>
        <Meter value={totals.totalScanned} max={totals.totalTickets} />
      </View>
    ) : null;
  const header = (
    <View style={studioTitleRow}>
      {!wide && <FlowBack onPress={exit} />}
      <View style={{ gap: 4, flex: 1 }}>
        <Text accessibilityRole="header" style={s.title}>
          {t("regTickets")}
        </Text>
        <Text numberOfLines={1} style={{ color: c.muted }}>
          {title}
        </Text>
      </View>
      <RoundControl label={t("regLog")} icon={History} onPress={history} id="flow-registry-history" />
    </View>
  );
  const action = scan && (
    <View style={{ flexDirection: "row" }}>
      <FlowButton squircle onPress={scan} icon={ScanLine} label={t("scan")} id="flow-registry-scan" />
    </View>
  );
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: c.bg,
        paddingHorizontal: pad,
        paddingTop: top,
        paddingBottom: inset,
        flexDirection: "row",
        gap: wide ? 26 : 0,
      }}
      testID="flow-roster"
    >
      {wide && (
        <View style={{ flex: 1, gap: 18 }}>
          <View style={{ flex: 1 }}>
            <StationCover
              event={{ id: eventId, title: title ?? t("regTickets"), startTime, locationName, bannerUrl }}
            />
            <View style={{ position: "absolute", left: 16, top: 16 }}>
              <FlowBack onPress={exit} />
            </View>
          </View>
          <View style={[s.link, { backgroundColor: "#421627" }]}>
            <Ticket size={22} color={c.pink} />
            <Text style={s.text}>{t("regTickets")}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={history} style={s.link}>
            <History size={22} color={c.pink} />
            <Text style={s.text}>{t("regLog")}</Text>
          </Pressable>
        </View>
      )}
      <View style={[{ flex: 1, gap: height < 540 ? 6 : 14 }, wide && s.panel]}>
        {header}
        {height >= 540 && progress}
        <StudioFilters
          {...selection}
          title={t(status === "checked_in" ? "regIn" : "regTickets")}
          count={() => null}
          placeholder={t("regSearch")}
          query={query}
          onQueryChange={search}
        />
        <StudioFilterTabs
          options={registryStatuses.map(([value, key]) => ({ value, label: t(key) }))}
          value={status}
          onChange={(value) => {
            Keyboard.dismiss();
            tab(value);
          }}
        />
        {Object.keys(values).length > 0 && <StudioFilterChips {...selection} />}
        <TicketRegistry
          key={JSON.stringify(filters)}
          userId={userId}
          token={token}
          eventId={eventId}
          query={query}
          onResult={report}
          filters={filters}
          onTotals={onTotals}
          active={active}
        />
        {height >= 490 && action}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  panel: { backgroundColor: "#101013", borderRadius: 24, borderCurve: "continuous", padding: 24 },
  row: { flexDirection: "row", alignItems: "center", gap: 11 },
  title: { fontSize: 24, letterSpacing: -0.75, fontWeight: "700", color: c.ink },
  big: { fontSize: 38, fontWeight: "700", color: c.ink },
  text: { fontSize: 16, color: c.ink },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: c.panel,
  },
});

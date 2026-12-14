import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { CalendarDays, House, LayoutDashboard, Mail, Ticket, Megaphone, ReceiptText, ScanLine, Settings, Shirt, UsersRound, Wallet, type LucideIcon } from "lucide-react-native";
import type { WorkspacePage, workspaceOptions } from "@packages/app-core/studio/workspace";
import { StudioPicker } from "./StudioPicker";
import type { StudioFlowTab } from "@packages/app-core/studio/flow";
import { Text } from "../ui/Text";
import { useStudioDesktop } from "./useStudioDesktop";
import { FlowBrand, useFlowText } from "./FlowControls";
import { flowColors as c, studioScrollProps, useFlowLayout } from "./flowTheme";

export const RailLock = React.createContext<(locked: boolean) => void>(() => {});
export function useRailLock(locked: boolean) {
  const update = React.useContext(RailLock);
  React.useLayoutEffect(() => {
    if (!locked) return;
    update(true);
    return () => update(false);
  }, [locked, update]);
}

type RailSection = WorkspacePage | "promotions" | "finance" | "invoicing";
export type RailTarget = StudioFlowTab | RailSection;

type Props = {
  locked: boolean;
  tab: RailTarget;
  select(tab: StudioFlowTab): void;
  account: string;
  open(page: RailSection): void;
  eventId?: string;
  pages: WorkspacePage[];
  options: ReturnType<typeof workspaceOptions>;
  changeEvent(id: string): void;
};

export function StudioRail({ tab, select, account, open, eventId, pages, options, changeEvent, locked }: Props) {
  const { height, width, desktop, top, inset } = useFlowLayout();
  const wide = useStudioDesktop();
  const compact = wide && height < 810;
  const { t } = useFlowText();
  const row = (Icon: LucideIcon, label: string, press: () => void, target: RailTarget) => {
    const active = target === tab;
    return <Pressable onPress={press} disabled={locked} accessibilityRole="tab" aria-selected={active} accessibilityState={{ selected: active, disabled: locked }}
      testID={"flow-tab-" + target}
      style={({ pressed }) => [s.row, s.item, wide && { minHeight: compact ? 36 : 39, borderRadius: 13, paddingHorizontal: 10, gap: 9 }, (active || pressed) && { backgroundColor: "#37121F" }]}>
      <Icon color={active ? "#FF3766" : "#ACACBA"} size={20} strokeWidth={1.8} />
      <Text style={{ color: active ? c.ink : "#ACACBA", fontSize: wide ? 14 : 15, letterSpacing: -.38, fontWeight: active ? "600" : "500", flexShrink: 1 }}>{t(label)}</Text>
    </Pressable>;
  };
  return <ScrollView {...studioScrollProps} testID="flow-rail" style={{ width: wide ? Math.min(236, Math.max(178, Math.round(width * .16))) : desktop ? 232 : 190, flexGrow: 0, flexShrink: 0, backgroundColor: "#111115", borderTopRightRadius: wide ? 0 : 28, borderBottomRightRadius: wide ? 0 : 28, borderCurve: "continuous" }}
    contentContainerStyle={{ flexGrow: 1, paddingHorizontal: wide ? 12 : 14, gap: compact ? 2 : wide ? 5 : 6, paddingTop: compact ? Math.min(top, 18) : top, paddingBottom: Math.max(compact ? 14 : 26,inset) }}>
    <View style={[s.row, { marginLeft: 10, minHeight: 32, marginBottom: compact ? 10 : wide ? 20 : 30 }]}>
      <FlowBrand large />
    </View>
    {row(House, "overviewTitle", () => select("home"), "home")}
    {row(CalendarDays, "events", () => select("events"), "events")}
    {options.length > 0 && <>
      <Text style={[s.group, compact && {marginTop:8}]}>{t("railEvent")}</Text>
      <StudioPicker eventPicker hideLabel disabled={locked} label={t("railEvent")} placeholder={t("choose")}
        triggerStyle={{ minHeight: 48, borderRadius: 13, paddingHorizontal: 8 }} testID="flow-workspace-event"
        value={eventId ?? ""} options={options} onChange={changeEvent} />
      {pages.includes("summary") && row(LayoutDashboard, "railSummary", () => open("summary"), "summary")}
      {pages.includes("tickets") && row(Ticket, "railTickets", () => open("tickets"), "tickets")}
      {pages.includes("guests") && row(Mail, "railGuests", () => open("guests"), "guests")}
      {pages.includes("team") && row(UsersRound, "railAccess", () => open("team"), "team")}
      {pages.includes("scans") && row(ScanLine, "railScans", () => open("scans"), "scans")}
      {pages.includes("wardrobe") && row(Shirt, "wardrobe", () => open("wardrobe"), "wardrobe")}
    </>}
    <Text style={[s.group, compact && {marginTop:8}]}>{t("railOrg")}</Text>
    {row(Megaphone, "hub.promotions", () => open("promotions"), "promotions")}
    {row(Wallet, "hub.finance", () => open("finance"), "finance")}
    {row(ReceiptText, "hub.invoicing", () => open("invoicing"), "invoicing")}
    {row(Settings, "railSettings", () => select("studio"), "studio")}
    <View style={{ flex: 1 }} />
    <Pressable accessibilityRole="button" disabled={locked} testID="flow-account" onPress={() => select("studio")}
      style={[s.row, { marginHorizontal: 9, paddingTop: compact ? 12 : 25, borderTopColor: "#303037", borderTopWidth: 1, gap: 10 }]}>
      <View style={{ width: 38, height: 38, backgroundColor: "#411E2C", alignItems: "center", justifyContent: "center", borderRadius: 19 }}>
        <Text style={s.name}>{account.slice(0, 2)}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.name} numberOfLines={1}>{account}</Text>
        <Text style={{ color: c.muted, fontSize: 13 }}>{t("railRole")}</Text>
      </View>
    </Pressable>
  </ScrollView>;
}

const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  item: { minHeight: 46, paddingHorizontal: 14, borderRadius: 15, gap: 12 },
  name: { color: c.ink, fontSize: 14, fontWeight: "500" },
  group: { color: c.muted, fontWeight: "600", fontSize: 10, letterSpacing: .9, textTransform: "uppercase", marginTop: 14, marginBottom: 4, marginHorizontal: 10 },
});

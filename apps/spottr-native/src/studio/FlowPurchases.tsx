import React, { useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronRight, ReceiptText, Ticket } from "lucide-react-native";
import type { components } from "@packages/api-client/schema";
import { orderStatusKey, orderTotalBani, personalOrderSummary } from "@packages/app-core/checkout/orderHistory";
import { DISCOVERY_TIME_ZONE, productToday } from "@packages/app-core/events/discoveryFilters";
import { documentAmount, filterPurchases, purchaseFilters } from "@packages/app-core/studio/documents";
import type { StudioFilterValues } from "@packages/app-core/studio/filters";
import { useAuth } from "../auth/AuthProvider";
import { Action } from "../dashboard/common";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { useEvent } from "../data/queries";
import { useEventClock } from "../data/useEventClock";
import { useOrders } from "../data/useOrders";
import { useTickets } from "../data/useTickets";
import { TicketSheet, ticketStatus, type UserTicket } from "../profile/TicketSheet";
import { AppModal } from "../ui/AppModal";
import { EventImage, Feedback, useOpenLink } from "../ui/common";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { FlowBack, PosterTitle, useFlowText } from "./FlowControls";
import { HubNavigation } from "./FlowHub";
import { StudioFilterChips, StudioFilters } from "./StudioFilters";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Order = components["schemas"]["UserOrderResponse"];
type Props = {
  active?: boolean;
  dock?: React.ReactNode;
  open(page: "profile" | "purchases" | "promotions" | "finance" | "invoicing"): void;
  onOverview(): void;
  exit(): void;
};

function date(raw: string, language: string, clock = false) {
  const at = new Date(raw);
  const locale = language.startsWith("ro") ? "ro-RO" : "en-GB";
  const day = at.toLocaleDateString(locale, {
    day: "numeric", month: "short", year: clock ? undefined : "numeric", timeZone: DISCOVERY_TIME_ZONE,
  });
  return clock ? day + "   ·   " + at.toLocaleTimeString(locale, {
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: DISCOVERY_TIME_ZONE,
  }) : day;
}

function OrderSheet({ order, close }: { order: Order; close(): void }) {
  const { copy, language } = usePreferences("copy");
  const link = useOpenLink();
  const detail = personalOrderSummary(order);
  const money = (value: number) => documentAmount(value, language);
  const rows = [
    [copy("dashboardNav.orderedOn"), date(order.createdAt, language)],
    [copy("dashboardNav.ticketValue"), detail.base === undefined ? undefined : money(detail.base)],
    [copy("dashboardNav.feePaid"), detail.fee === undefined ? undefined : money(detail.fee)],
    [copy(detail.totalLabel), money(detail.total)],
    [copy(orderStatusKey(order.status)), order.refundedAmountBani > 0 ? order.status === "refunded"
      ? money(order.refundedAmountBani) : copy("orders.refundedAmount", { amount: money(order.refundedAmountBani) }) : ""],
  ];
  return <AppModal open onClose={close} title={order.eventTitle}>
    <Text style={s.muted}>{order.locationName}</Text>
    <Text selectable style={s.muted}>{copy("profileWallet.orderId")} · {order.id}</Text>
    <View style={[s.box, { paddingHorizontal: 15 }]}>
      {rows.map(([label, amount]) => amount !== undefined &&
        <View key={label} style={[s.line, { minHeight: 55, paddingVertical: 8, justifyContent: "space-between", flexWrap: "wrap" }]}>
          <Text style={s.muted}>{label}</Text><Text style={s.label}>{amount}</Text>
        </View>)}
    </View>
    {detail.documents.map(doc => doc.href ?
      <Action key={doc.label} secondary icon={ReceiptText} title={copy(doc.label)} onPress={() => void link.open(doc.href!)} /> :
      <Text key={doc.label} style={s.muted}>{copy(doc.label)} · {copy(doc.status)}</Text>)}
    {link.error && <Feedback compact title={copy("feedback.actionFailed")} />}
  </AppModal>;
}

function FeaturedTicket({ ticket }: { ticket: UserTicket }) {
  const { wide, desktop } = useFlowLayout();
  const { language } = useFlowText();
  const event = useEvent(ticket.eventId);
  return <View style={[s.box, { paddingHorizontal: wide ? 23 : 15, paddingVertical: wide ? 20 : 14, gap: wide ? 21 : 10,
    minHeight: wide && !desktop ? 237 : 274, justifyContent: "flex-end", marginBottom: 19 }]}>
    <EventImage style={StyleSheet.absoluteFill} fadeIn={false} fallback="neutral"
      uri={event.data?.id === ticket.eventId ? event.data.bannerUrl : undefined} />
    <LinearGradient style={StyleSheet.absoluteFill} colors={["#09090B11", "#070709D9"]} />
    <PosterTitle title={ticket.eventTitle} size={wide ? 69 : 48} />
    <Text style={[s.muted, { color: c.ink }]}>{date(ticket.startTime, language, true)}   ·   {ticket.locationName}</Text>
  </View>;
}

function Workspace({ active = true, dock, open, onOverview, exit, account }: Props & { account: string }) {
  const { wide, desktop, width, top, bottom, pad, inset, height } = useFlowLayout();
  const { language, t } = useFlowText();
  const { copy } = usePreferences("copy");
  const [query, search] = useState("");
  const [values, setValues] = useState<StudioFilterValues>({});
  const [ticketId, selectTicket] = useState<string>();
  const [orderId, selectOrder] = useState<string>();
  const list = useRef<ScrollViewInstance>(null);
  const now = useEventClock();
  const today = productToday(new Date(now));
  const tickets = useTickets(active, !!ticketId);
  const orders = useOrders(active);
  const personal = orders.isError ? [] : orders.data ?? [];
  const available = tickets.data ?? [];
  const order = personal.find(item => item.id === orderId);
  const ticket = available.find(item => item.id === ticketId);
  const groups = purchaseFilters(language, personal, values);
  const match = (draft: StudioFilterValues) => filterPurchases(available, personal, query, draft, today);
  const result = match(values);
  const featured = result.tickets[0];
  const reset = () => list.current?.scrollTo({ y: 0, animated: false });
  const filters = { values, groups, onApply: (next: StudioFilterValues) => { setValues(next); reset(); } };
  const back = useStudioBack(active, () => {
    if (ticket) selectTicket(undefined);
    else if (order) selectOrder(undefined);
    else exit();
  });
  const offset = wide ? desktop ? top : top - 6 : top + 6;
  const foot = wide ? bottom + (desktop ? 42 : 16) : inset + 5;
  const pending = orders.isPending || tickets.isPending;
  const hasFilters = !!Object.keys(values).length;
  const filtered = !!query.trim() || hasFilters;
  const row = (key: string, name: string, hint: string, amount: number, press: () => void, isTicket = false) => {
    const Icon = isTicket ? Ticket : ReceiptText;
    return <MotionPressable key={key} testID={key} onPress={press} accessibilityRole="button" style={s.line}>
      <View style={s.icon}><Icon size={20} color={c.pink} /></View>
      <View style={[s.row, s.line, { minHeight: wide && !desktop ? 88 : 102 }]}>
        <View style={{ flex: 1, gap: 7 }}>
          <Text style={[s.label, wide && { fontSize: 18 }]}>{name}</Text>
          <Text style={s.muted}>{hint}</Text>
        </View>
        {Number.isFinite(amount) && <Text style={s.amount}>{documentAmount(amount, language)}</Text>}
        <ChevronRight size={17} color={c.muted} />
      </View>
    </MotionPressable>;
  };
  return <StudioBackBoundary {...back} enabled={active}>
    <View testID="flow-purchases" style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1, flexDirection: "row", paddingHorizontal: pad, paddingTop: offset, paddingBottom: foot, gap: desktop ? 37 : 26 }}>
        {wide && <ScrollView showsVerticalScrollIndicator={false} style={{ width: Math.min(desktop ? 378 : 328, width * .31), flexGrow: 0 }}
          contentContainerStyle={{ minHeight: height - offset - foot }}>
          <HubNavigation current="purchases" account={account || t("account")} open={open} overview={onOverview} close={back.back} hideBack />
        </ScrollView>}
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={[s.line, { minHeight: wide ? 96 : 68, gap: 10, alignItems: "flex-start" }]}>
            {!wide && <FlowBack onPress={back.back} />}
            <View style={{ flex: 1, gap: 3, paddingBottom: 8 }}>
              <Text accessibilityRole="header" style={[s.heading, { fontSize: desktop ? 37 : wide ? 33 : 23 }]}>{copy("purchases.title")}</Text>
              <Text style={s.muted}>{copy("purchases.eyebrow")}</Text>
            </View>
          </View>
          <StudioFilters {...filters} title={t("personal.title")} count={draft => pending ? "loading" : match(draft).count}
            query={query} onQueryChange={term => { search(term); reset(); }} placeholder={t("ledger.search")} />
          {hasFilters && <StudioFilterChips {...filters} />}
          <ScrollView ref={list} style={{ flex: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingTop: wide && !desktop ? 36 : 50, paddingBottom: 16 }}>
            {pending && <ActivityIndicator color={c.pink} />}
            {tickets.offline && <Text style={s.muted}>{copy("tickets.offlineCopy")}</Text>}
            {tickets.storageError && <Text style={s.muted}>{copy("tickets.offlineSaveFailed")}</Text>}
            {tickets.isError && <Feedback compact title={copy("feedback.loadFailed")} retry={() => void tickets.refetch()} />}
            {featured && <>
              <Text style={[s.heading, { marginBottom: wide ? desktop ? 33 : 25 : 34 }]}>{t("personal.tickets")}</Text>
              <FeaturedTicket ticket={featured} />
              {result.tickets.map(item => row("purchase-ticket-" + item.id, item.ticketTypeName,
                item.eventTitle + "   ·   " + copy("purchases." + ticketStatus(item, now)), item.paidTotalBani, () => selectTicket(item.id), true))}
            </>}
            {orders.isError && <Feedback compact title={copy("feedback.loadFailed")} retry={() => void orders.refetch()} />}
            {!!result.orders.length && !result.featuredOrder && <>
              <Text style={[s.heading, { marginTop: featured ? 24 : 0, marginBottom: 12 }]}>{t("personal.orders")}</Text>
              {result.orders.map(item => row("order-" + item.id, item.eventTitle,
                [item.id, date(item.createdAt, language), copy(orderStatusKey(item.status))].join(" · "),
                orderTotalBani(item), () => selectOrder(item.id)))}
            </>}
            {!pending && !tickets.isError && !orders.isError && !result.count &&
              <Text accessibilityLiveRegion="polite" style={s.muted}>{filtered ? t("ledger.noMatches") : copy("purchases.noOrders")}</Text>}
          </ScrollView>
          {result.featuredOrder && <MotionPressable testID={"order-" + result.featuredOrder.id} accessibilityRole="button"
            style={[s.line, s.action]} onPress={() => selectOrder(result.featuredOrder?.id)}>
            <ReceiptText size={19} color={c.ink} /><Text style={s.label}>{t("personal.order")}</Text>
          </MotionPressable>}
        </View>
      </View>
      {wide && dock}
      {ticket && <TicketSheet tickets={available.filter(item => item.eventId === ticket.eventId)}
        initialId={ticket.id} preferUnused={false} onClose={() => selectTicket(undefined)} />}
      {order && <OrderSheet order={order} close={() => selectOrder(undefined)} />}
    </View>
  </StudioBackBoundary>;
}

export function FlowPurchases(props: Props) {
  const { user } = useAuth("account");
  if (!user || (user.role !== "organizer" && user.role !== "admin")) return <FlowBack onPress={props.exit} />;
  return <Workspace key={JSON.stringify([user.id, user.role])} account={user.username || ""} {...props} />;
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 13 },
  row: { flex: 1, gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.line },
  icon: { width: 42, height: 46, borderRadius: 13, backgroundColor: "#1C1C21", alignItems: "center", justifyContent: "center" },
  action: { justifyContent: "center", minHeight: 54, gap: 9, borderRadius: 28, backgroundColor: "#24242A" },
  box: { borderWidth: 1, borderColor: c.line, borderRadius: 21, overflow: "hidden", backgroundColor: c.panel },
  heading: { color: c.ink, fontSize: 20, fontWeight: "700", letterSpacing: -.85, flexShrink: 1 },
  label: { color: c.ink, fontSize: 16, fontWeight: "600", lineHeight: 20, letterSpacing: -.4, flexShrink: 1 },
  amount: { color: c.ink, fontSize: 14, fontWeight: "600", maxWidth: "32%", fontVariant: ["tabular-nums"] },
  muted: { color: c.muted, fontSize: 13.5, lineHeight: 18, letterSpacing: -.23, flexShrink: 1 },
});

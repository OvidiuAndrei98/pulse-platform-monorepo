import { stripeAccess } from "@packages/app-core/dashboard/financialStudio";
import { OrderRefund } from "./OrderRefund";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import {
  CalendarDays, ChartSpline, ChevronLeft, ChevronRight, Clock3, ExternalLink, ReceiptText, RefreshCw, RotateCcw, Search, Wallet, type LucideIcon,
} from "lucide-react-native";
import type { components } from "@packages/api-client/schema";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import { validOrderId, studioRevenue } from "@packages/app-core/studio/finance";
import { documentAmount, filterFinance, financeFilters, reviewState, type Collection } from "@packages/app-core/studio/documents";
import { studioFilterSelection, type StudioFilterValues } from "@packages/app-core/studio/filters";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { useAction, useDashboardQuery } from "../dashboard/common";
import type { DashboardEvent, OrganizerProfile } from "../dashboard/data";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { EventImage, Feedback, useOpenLink } from "../ui/common";
import { Text } from "../ui/Text";
import { usePreferences } from "../usePreferences";
import { FlowBack, RoundControl, useFlowText } from "./FlowControls";
import { HubNavigation } from "./FlowHub";
import { StudioFilterChips, StudioFilters } from "./StudioFilters";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Sales = components["schemas"]["OrganizerFinanceEventResponse"];
type Refund = components["schemas"]["RefundAttentionResponse"];
type Page = "revenue" | "refunds";
type Props = {
  events: readonly DashboardEvent[];
  eventId?: string;
  initialPage?: Page;
  active?: boolean;
  dock?: React.ReactNode;
  open(page: "profile" | "purchases" | "promotions" | "finance" | "invoicing"): void;
  onOverview(): void;
  onDocuments(collection?: Collection): void;
  onStripe(): void;
  exit(): void;
};

function useMoney() {
  const { language } = useFlowText();
  return (value: number | null) => value === null ? "—" : documentAmount(value, language);
}

function Breakdown({ rows, compact }: { rows: Sales[]; compact?: boolean }) {
  const { t } = useFlowText();
  const { copy } = usePreferences("copy");
  const { wide, desktop } = useFlowLayout();
  const money = useMoney();
  const tablet = wide && !desktop;
  const totals = studioRevenue(rows);
  const historic = rows.reduce((sum, item) => sum + (item.invoiceServiceFeeBani ?? 0), 0);
  const bar = totals.grossCollectedBani && totals.beforeProcessorBani != null ?
    Math.max(0, Math.min(1, totals.beforeProcessorBani / totals.grossCollectedBani)) : undefined;
  const lines = [
    { key: "gross", value: totals.grossCollectedBani },
    { key:"ticketValue",value:totals.ticketValueBani }, {key:"feeReturned",value:totals.returnedFeeBani},
    { key: "fee", value: totals.platformFeeBani == null ? null : totals.platformFeeBani - historic },
    ...(historic > 0 ? [{ key: "historic", value: historic }] : []),
    { key: "returned", value: totals.refundedBani },
  ];
  return <LinearGradient colors={["#211B25", "#2B1F29", "#60182D"]} start={{ x: 0, y: .2 }} end={{ x: 1, y: .55 }}
    style={[s.box, { padding: compact ? 14 : 19, minHeight: compact ? undefined : wide && !desktop ? 228 : 267,
      justifyContent: "space-between", gap: tablet ? 3 : 8 }]}>
    {!compact && Array.from({ length: 7 }, (_, i) => <View key={i} style={{ position: "absolute", top: -98 - i * 12,
      right: -40 - i * 12, width: 130 + i * 24, height: 130 + i * 24, borderRadius: 180, borderWidth: 1, borderColor: "#FFFFFF15" }} />)}
    <Text style={s.name}>{t("ledger.net")}</Text>
    <Text style={[s.section, { fontSize: compact ? 25 : wide ? 43 : 39, letterSpacing: -1.6, fontVariant: ["tabular-nums"] }]}>
      {money(totals.beforeProcessorBani).replace(" RON", "")}
      {totals.beforeProcessorBani !== null && <Text style={s.name}>  RON</Text>}
    </Text>
    {bar != null && !compact && <View style={{ backgroundColor: "#F786AB", borderRadius: 9, overflow: "hidden", marginVertical: 5 }}>
      <View style={{ height: 8, width: (bar * 100 + "%") as `${number}%`, backgroundColor: c.pink, borderRadius: 9 }} />
    </View>}
    {lines.map(({ key, value }) => <View key={key} style={[s.line, { gap: 8, justifyContent: "space-between" }]}>
      <Text style={s.label}>{key === "historic" ? copy("finance.invoiceServiceFee") : t("ledger." + key)}</Text>
      <Text style={s.name}>{value && ["fee","returned","historic"].includes(key) ? "−" : ""}{money(value)}</Text>
    </View>)}
    <Text style={s.label}>{t("ledger.estimated")}</Text>
  </LinearGradient>;
}

function FinanceWorkspace({ account, events, eventId, initialPage, active = true, open, onOverview, onDocuments, onStripe, exit, dock }: Props & { account: string }) {
  const { wide, desktop, top, bottom, pad, inset, height, width } = useFlowLayout();
  const { language, t } = useFlowText();
  const { copy } = usePreferences("copy");
  const money = useMoney();
  const [page, changePage] = useState(initialPage);
  const [criteria, setCriteria] = useState<Partial<Record<Page, { query: string; values: StudioFilterValues }>>>({});
  const [expanded, expand] = useState<string>();
  const [allSales, showAllSales] = useState(false);
  const [message, setMessage] = useState("");
  const list = useRef<ScrollViewInstance>(null);
  const action = useAction();
  const link = useOpenLink();
  const sales = useDashboardQuery<Sales[] | null>("/dashboard/finance", active);
  const refunds = useDashboardQuery<Refund[] | null>("/dashboard/finance/refunds-attention", active);
  const stripe = useDashboardQuery<OrganizerProfile>("/dashboard/stripe/status", active && !page);
  const access = stripeAccess(stripe.data);
  const date = (value: string) => new Date(value).toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB",
    { year: "numeric", day: "numeric", month: "short", timeZone: DISCOVERY_TIME_ZONE });
  const salesRows = (sales.isError ? [] : sales.data ?? []).filter(row => (!eventId || row.eventId === eventId) &&
    (row.ticketsSold || row.platformFeeBani || row.grossCollectedBani || row.refundedBani || row.refundsNeedingAttention));
  const refundRows = (refunds.isError ? [] : refunds.data ?? []).filter(row => (!eventId || row.eventId === eventId));
  const { query, values } = page && criteria[page] || { query: "", values: {} };
  const currentRefund = page === "refunds";
  const current = currentRefund ? refunds : sales;
  const groups = financeFilters(language, currentRefund ? refundRows : salesRows, currentRefund, values, !!eventId);
  const activeSales = filterFinance(salesRows, query, values, eventId);
  const activeRefunds = filterFinance(refundRows, query, values, eventId);
  const count = (draft: StudioFilterValues) => currentRefund ? filterFinance(refundRows, query, draft, eventId).length :
    filterFinance(salesRows, query, draft, eventId).length;
  const filtered = !!query.trim() || !!Object.keys(values).length;
  const scope = eventId && events.find(event => event.id === eventId)?.title;
  const tickets = activeSales.reduce((n, item) => n + item.ticketsSold, 0);
  const totals = studioRevenue(activeSales);
  const rest = activeSales.slice(2);
  const navigate = (next?: Page) => {
    list.current?.scrollTo({ y: 0, animated: false });
    changePage(next); expand(undefined); setMessage(""); action.clear();
  };
  const change = (query: string, values: StudioFilterValues) => {
    if (!page) return;
    setCriteria(prev => ({ ...prev, [page]: { query, values } }));
    list.current?.scrollTo({ y: 0, animated: false });
    expand(undefined); showAllSales(false);
  };
  const selection = { groups, values, onApply: (next: StudioFilterValues) => change(query, next) };
  const boundary = useStudioBack(active, () => {
    if (expanded) expand(undefined);
    else if (!page || page === initialPage) exit();
    else navigate();
  });
  const goStripe = () => {
    if (access === "setup") return onStripe();
    void action.run(() => accountApi<{ url: string }>("/dashboard/stripe/login-link", { method: "POST" }),
      undefined, result => void link.open(result.url));
  };
  const check = (item: Refund) => {
    setMessage("");
    void action.run(() => accountApi<{ requiresAttention: boolean }>(
      "/dashboard/finance/refunds-attention/" + encodeURIComponent(item.orderId) + "/reconcile", { method: "POST" }),
    undefined, result => {
      setMessage(copy(result.requiresAttention ? "refundAttention.stillPartial" : "refundAttention.fullyRefunded"));
      void refunds.refetch(); void sales.refetch();
    });
  };
  const offset = wide ? desktop ? top : top - 6 : top + 6;
  const foot = wide ? bottom + (desktop ? 42 : 16) : inset + 5;
  const title = t("ledger." + (page ?? "title"));
  const period = studioFilterSelection(groups, values).find(item => item.key === "period")?.label ?? t("ledger.anytime");
  const subtitle = scope || (current.isPending || current.isError ? "" : currentRefund ?
    t("ledger.attention", { count: activeRefunds.length }) : period + "   ·   " + t("editor.count", { count: tickets }));
  const button = (id: string, text: string, Icon: LucideIcon, press: () => void, light = false) =>
    <Pressable testID={id} accessibilityRole="button" onPress={press} disabled={action.busy}
      style={[s.line, s.button, light && { backgroundColor: "#F7F7FA" }]}>
      <Icon color={light ? c.bg : c.ink} size={19} /><Text style={[s.name, light && { color: c.bg }]}>{text}</Text>
    </Pressable>;
  const row = (id: string, icon: LucideIcon, name: string, value: string, press: () => void, color: string = c.pink) => {
    const Icon = icon;
    return <Pressable key={id} testID={"flow-finance-" + id} accessibilityRole="button" style={s.line} onPress={press}>
      <Icon size={20} color={color} />
      <View style={[s.line, s.row, { minHeight: desktop ? 68 : wide ? 59 : 68 }]}>
        <Text style={[s.name, { flex: 1 }]}>{name}</Text>
        <Text style={[s.muted, { maxWidth: "38%" }]}>{value}</Text>
        <ChevronRight color={c.muted} size={16} />
      </View>
    </Pressable>;
  };
  const feedback = current.isPending ? <ActivityIndicator color={c.pink} /> : current.isError ?
    <Feedback title={copy(currentRefund ? "refundAttention.loadFailed" : "finance.loadFailed")} retry={() => void current.refetch()} /> : null;
  const main = <>
    {feedback ?? <Breakdown rows={salesRows} />}
    <Text style={[s.section, { marginTop: wide && !desktop ? 18 : 24, marginBottom: wide && !desktop ? 12 : 23 }]}>{t("ledger.activity")}</Text>
    <View style={[s.box, { paddingHorizontal: 16 }]}>
      {row("revenue", ChartSpline, t("ledger.revenue"), feedback ? "—" : t("filter.events", { count: salesRows.length }), () => navigate("revenue"))}
      {row("refunds", RotateCcw, t("ledger.refunds"), refunds.isError || refunds.isPending ? "—" :
        t("ledger.check", { count: refundRows.length }), () => navigate("refunds"), "#FFC384")}
      {row("commission", ReceiptText, t("docs.commission"), t("ledger.monthly"), () => onDocuments("commission"))}
      {row("stripe", Wallet, t("ledger.stripe"), access === "ready" ? t("ledger.connected") : "", onStripe, c.green)}
    </View>
    {refunds.isError && <Text style={s.muted}>{copy("refundAttention.loadFailed")}</Text>}
    {link.error && <Text style={s.muted}>{copy("dashboard.stripeDashboardFailed")}</Text>}
  </>;
  const search = <>
    <Text style={[s.section, { marginTop: currentRefund ? 58 : desktop ? 51 : wide ? 40 : 48, marginBottom: currentRefund ? 24 : desktop ? 40 : 30 }]}>
      {t(currentRefund ? "ledger.issues" : "ledger.sales")}
    </Text>
    {currentRefund && validOrderId(query.trim()) ? <OrderRefund key={query.trim()} id={query.trim().toLowerCase()}/> : filtered && !count(values) && <Text style={s.muted}>{t("ledger.noMatches")}</Text>}
    {!filtered && !count(values) && <Text style={s.muted}>{copy(currentRefund ? "refundAttention.empty" : "finance.noSales")}</Text>}
    {currentRefund ? <>
      {activeRefunds.map(item => {
        const processing = reviewState(item) === "processing";
        const Icon = processing ? Clock3 : RotateCcw;
        const selected = expanded === item.orderId;
        return <View key={item.orderId}>
          <Pressable testID={"flow-refund-" + item.orderId} style={s.line} accessibilityRole="button" accessibilityState={{ expanded: selected }}
            onPress={() => expand(selected ? undefined : item.orderId)}>
            <View style={s.icon}><Icon size={20} color={c.pink} /></View>
            <View style={[s.line, s.row, { minHeight: desktop ? 104 : wide ? 88 : 102 }]}>
              <View style={{ flex: 1, gap: 7 }}>
                <Text style={s.name}>{t("docs.order")} {item.orderId.slice(0, 8).toUpperCase()}</Text>
                <Text style={s.muted}>{item.eventTitle}   ·   {money(item.customerTotalBani)}</Text>
              </View>
              <Text style={[s.label, { color: "#FFC384", maxWidth: "35%" }]}>{t(processing ? "ledger.processing" : "ledger.checkStatus")}</Text>
              <ChevronRight size={16} color={c.muted} />
            </View>
          </Pressable>
          {selected && <View style={[s.box, { padding: 16, gap: 12 }]}>
            <OrderRefund id={item.orderId}/>
            <Text style={s.name}>{item.orderId}</Text>
            <Text style={s.muted}>{copy("refundAttention.status." + item.stripeRefundStatus)} · {copy("refundAttention.updatedAt", { date: date(item.updatedAt) })}</Text>
            <Text style={s.label}>{copy("refundAttention.refunded")} · {money(item.refundedAmountBani)}</Text>
            <Text style={s.label}>{copy("refundAttention.remaining")} · {money(item.remainingAmountBani)}</Text>
            {button("flow-check-refund", copy("refundAttention.checkStripe"), RefreshCw, () => check(item))}
          </View>}
        </View>;
      })}
      <Text style={[s.muted, { marginTop: 50 }]}>{t("ledger.hint")}</Text>
    </> : <>
      {(allSales ? activeSales : activeSales.slice(0, 2)).map(item => {
        const selected = expanded === item.eventId;
        return <View key={item.eventId}>
          <Pressable testID={"flow-revenue-" + item.eventId} accessibilityRole="button" accessibilityState={{ expanded: selected }}
            style={[s.line, { marginBottom: 16 }]} onPress={() => expand(selected ? undefined : item.eventId)}>
            <View style={{ width: wide ? 120 : 72, height: wide ? desktop ? 99 : 84 : 96, borderRadius: 15, overflow: "hidden" }}>
              <EventImage style={StyleSheet.absoluteFill} uri={events.find(event => event.id === item.eventId)?.bannerUrl} fadeIn={false} fallback="neutral" />
            </View>
            <View style={{ flex: 1, gap: 10 }}>
              <Text style={s.name}>{item.eventTitle}</Text>
              <Text style={s.muted}>{date(item.startTime)}   ·   {t("editor.count", { count: item.ticketsSold })}</Text>
            </View>
            <Text style={[s.name, { maxWidth: "30%" }]}>{money(studioRevenue([item]).beforeProcessorBani)}</Text>
            <ChevronRight size={17} color={c.muted} />
          </Pressable>
          {selected && <Breakdown rows={[item]} compact />}
        </View>;
      })}
      {!!rest.length && !allSales && <Pressable testID="flow-more-revenue" accessibilityRole="button"
        onPress={() => showAllSales(true)} style={[s.box, s.line, { padding: 16, minHeight: wide && !desktop ? 60 : 70 }]}>
        <CalendarDays size={18} color={c.pink} />
        <Text style={[s.name, { flex: 1 }]}>{t("ledger.other", { count: rest.length })}</Text>
        <Text style={s.muted}>{money(studioRevenue(rest).beforeProcessorBani)}</Text>
      </Pressable>}
      {!!activeSales.length && <View style={[s.box, s.line, { padding: 16, minHeight: wide && !desktop ? 104 : 120,
        marginTop: wide && !desktop ? 26 : 30, flexWrap: "wrap" }]}>
        {[
          ["tickets", String(tickets)], ["collected", money(totals.grossCollectedBani).replace(" RON", "")],
          ["fees", money(totals.platformFeeBani).replace(" RON", "")],
        ].map(([label, amount]) => <View key={label} style={{ gap: 13, flexGrow: 1, minWidth: "25%" }}>
          <Text style={s.muted}>{t("ledger." + label)}</Text>
          <Text style={[s.section, { fontSize: wide ? 33 : 25 }]}>{amount}</Text>
        </View>)}
      </View>}
    </>}
  </>;
  return <StudioBackBoundary {...boundary} enabled={active}>
    <View testID="flow-finance" style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1, flexDirection: "row", paddingHorizontal: pad, paddingTop: offset, paddingBottom: foot, gap: desktop ? 37 : 26 }}>
        {wide && <ScrollView showsVerticalScrollIndicator={false} style={{ width: Math.min(desktop ? 378 : 328, width * .31), flexGrow: 0 }}
          contentContainerStyle={{ minHeight: height - offset - foot }}>
          <HubNavigation current="finance" account={account || t("account")} open={open} overview={onOverview} close={boundary.back} hideBack={!page && !eventId} />
        </ScrollView>}
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={[s.line, { minHeight: wide ? 96 : 68, alignItems: "flex-start", gap: 10 }]}>
            {!wide && <FlowBack onPress={boundary.back} />}
            <View style={{ flex: 1, gap: 3, paddingBottom: 8 }}>
              <Text accessibilityRole="header" style={[s.section, { fontSize: desktop ? 37 : wide ? 33 : 23 }]}>{title}</Text>
              <Text style={s.muted}>{subtitle}</Text>
            </View>
            {!page && <RoundControl label={t("docs.title")} icon={Search} id="flow-finance-search" onPress={() => onDocuments()} />}
          </View>
          {!!page && <>
            <StudioFilters {...selection} title={title} count={count} query={query} onQueryChange={value => change(value, values)}
              placeholder={t(currentRefund ? "ledger.search" : "filter.search")} />
            {!!Object.keys(values).length && <StudioFilterChips {...selection} />}
          </>}
          <ScrollView ref={list} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 16 }}>
            {page ? feedback ?? search : main}
          </ScrollView>
          {action.feedback}
          {!!message && <Text accessibilityLiveRegion="polite" style={s.label}>{message}</Text>}
          {page ? button("flow-finance-back", t("docs.finance"), ChevronLeft, () => navigate()) :
            button("flow-open-stripe", t(access !== "setup" ? "ledger.external" : "ledger.settings"), ExternalLink, goStripe, true)}
        </View>
      </View>
      {wide && dock}
    </View>
  </StudioBackBoundary>;
}

export function FlowFinance(props: Props) {
  const { user } = useAuth("account");
  if (!user || (user.role !== "organizer" && user.role !== "admin")) return <FlowBack onPress={props.exit} />;
  return <FinanceWorkspace key={JSON.stringify([user.id, user.role, props.eventId, props.initialPage])} {...props} account={user.username ?? ""} />;
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 13 },
  row: { flex: 1, borderBottomWidth: 1, borderColor: c.line, gap: 9, paddingVertical: 8 },
  icon: { width: 42, height: 46, borderRadius: 13, backgroundColor: "#1C1C21", alignItems: "center", justifyContent: "center" },
  box: { backgroundColor: c.panel, borderRadius: 19, borderWidth: 1, borderColor: c.line, overflow: "hidden" },
  section: { fontWeight: "700", fontSize: 20, color: c.ink, letterSpacing: -.85, flexShrink: 1 },
  name: { color: c.ink, fontWeight: "600", fontSize: 15.5, lineHeight: 20, letterSpacing: -.41, flexShrink: 1 },
  label: { color: "#EBE0E7", fontSize: 14, lineHeight: 19, letterSpacing: -.23, flexShrink: 1 },
  muted: { color: c.muted, fontSize: 13.5, lineHeight: 18, letterSpacing: -.23, flexShrink: 1 },
  button: { minHeight: 54, gap: 8, paddingHorizontal: 16, borderRadius: 28, justifyContent: "center", backgroundColor: "#24242A" },
});

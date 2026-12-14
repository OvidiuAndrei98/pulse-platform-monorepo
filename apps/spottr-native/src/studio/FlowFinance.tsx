import { stripeAccess } from "@packages/app-core/dashboard/financialStudio";
import { OrderRefund } from "./OrderRefund";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import {
  Files, Megaphone, ShoppingBag, Tickets, CalendarDays, ChartSpline, ChevronLeft, ChevronRight, Clock3, ExternalLink, ReceiptText, RefreshCw, RotateCcw, Search, Wallet, type LucideIcon,
} from "lucide-react-native";
import type { components } from "@packages/api-client/schema";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import { desktopLedger, ledgerSection, ledgerSections, refundNotice, refundReviewNotice, studioRevenue, validOrderId, type LedgerSection } from "@packages/app-core/studio/finance";
import { invoiceCollections, documentAmount, filterFinance, financeFilters, reviewState, type Collection } from "@packages/app-core/studio/documents";
import { studioFilterSelection, type StudioFilterValues } from "@packages/app-core/studio/filters";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { useAction, useDashboardQuery } from "../dashboard/common";
import type { DashboardEvent, OrganizerProfile } from "../dashboard/data";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { ProfileSettingsRow } from "../profile/ProfileSettingsRow";
import { profilePanel, settingsStyles } from "../profile/settingsStyles";
import { EventImage, Feedback, useOpenLink } from "../ui/common";
import { Text } from "../ui/Text";
import { AppSideMenu } from "../ui/AppModal";
import { StripeAccountPanel } from "../dashboard/StripeAccountPanel";
import { useStudioDesktop } from "./useStudioDesktop";
import { useStudioProfile } from "./FlowProfile";
import { FlowDocuments } from "./FlowDocuments";
import { d, LedgerRow, ledgerInset } from "./DesktopLedger";
import { usePreferences } from "../usePreferences";
import { FlowBack, RoundControl, useFlowText } from "./FlowControls";
import { StudioFilterChips, StudioFilters } from "./StudioFilters";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Sales = components["schemas"]["OrganizerFinanceEventResponse"];
type Refund = components["schemas"]["RefundAttentionResponse"];
type Page = "revenue" | "refunds";
type Props = {
  events: readonly DashboardEvent[];
  eventId?: string;
  initialPage?: Page;
  initialSection?: string;
  onSection?(section: string): void;
  onService?(page: "company" | "agreement" | "stripe-info"): void;
  active?: boolean;
  dock?: React.ReactNode;
  onDocuments(collection?: Collection): void;
  onAccount(page: "purchases" | "invoicing"): void;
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
    { key: "ticketValue", value: totals.ticketValueBani },
    { key: "feeReturned", value: totals.returnedFeeBani },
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
      <Text style={s.name}>{value && ["fee", "returned", "historic"].includes(key) ? "−" : ""}{money(value)}</Text>
    </View>)}
    <Text style={s.label}>{t("ledger.estimated")}</Text>
  </LinearGradient>;
}

function FinanceWorkspace({ events, eventId, initialPage, initialSection, onSection, onService, active = true, onDocuments, onAccount, onStripe, exit, dock }: Props) {
  const { wide, desktop, top, bottom, pad, inset, height, width } = useFlowLayout();
  const { language, t } = useFlowText();
  const { copy } = usePreferences("copy");
  const money = useMoney();
  const expandedLayout = useStudioDesktop();
  const [selectedTab, selectTab] = useState<LedgerSection>(() => ledgerSection(initialSection ?? initialPage));
  const tab = initialSection ? ledgerSection(initialSection) : selectedTab;
  const [phonePage, changePage] = useState(initialPage);
  const page = expandedLayout ? tab === "refunds" ? "refunds" : "revenue" : phonePage;
  const company = useStudioProfile(expandedLayout && active && tab === "stripe");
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
  // The lookup covers the entire organizer account. A matched row already owns its actions.
  const refundId = currentRefund && !eventId && !Object.keys(values).length && !activeRefunds.length && validOrderId(query.trim())
    ? query.trim().toLowerCase() : undefined;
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
    else if (expandedLayout || !page || page === initialPage) exit();
    else navigate();
  }, !!expanded || (!expandedLayout && !!page && page !== initialPage));
  const goStripe = () => {
    if (access === "setup") return onStripe();
    void action.run(() => accountApi<{ url: string }>("/dashboard/stripe/login-link", { method: "POST" }),
      undefined, result => void link.open(result.url));
  };
  const check = (item: Refund) => {
    setMessage("");
    void action.run(() => accountApi<components["schemas"]["RefundReconciliationResponse"]>(
      "/dashboard/finance/refunds-attention/" + encodeURIComponent(item.orderId) + "/reconcile", { method: "POST" }),
    undefined, result => {
      setMessage(copy(refundNotice(result)));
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
  const accountRows = (separator: boolean) => <>
    <ProfileSettingsRow icon={Tickets} title={t("hub.invoicing")} testID="flow-finance-invoicing"
      tileColor={c.pink} separator={separator} onPress={() => onAccount("invoicing")} />
    <ProfileSettingsRow icon={ShoppingBag} title={t("hub.purchases")} testID="flow-finance-purchases"
      tileColor={c.pink} separator onPress={() => onAccount("purchases")} />
  </>;
  const invoiceIcons = { buyer: Files, commission: ReceiptText, promotion: Megaphone };
  const feedback = current.isPending ? <ActivityIndicator color={c.pink} /> : current.isError ?
    <Feedback title={copy(currentRefund ? "refundAttention.loadFailed" : "finance.loadFailed")} retry={() => void current.refetch()} /> : null;
  const main = <>
    {feedback ?? <Breakdown rows={salesRows} />}
    <View style={[profilePanel, { marginTop: 16 }]}>
      <ProfileSettingsRow icon={ChartSpline} tileColor={c.pink} title={t("ledger.revenue")} testID="flow-finance-revenue"
        value={feedback ? "—" : t("filter.events", { count: salesRows.length })} onPress={() => navigate("revenue")} />
      <ProfileSettingsRow icon={Wallet} tileColor={c.green} title={t("ledger.stripe")} testID="flow-finance-stripe"
        value={access === "ready" ? t("ledger.connected") : undefined} onPress={onStripe} separator />
    </View>
    <View style={{ marginTop: 16, gap: 16, flexDirection: wide ? "row" : "column" }}>
      <View style={wide && { flex: 1 }}>
        <View style={[s.line, s.groupTitle]}>
          <Text accessibilityRole="header" style={[s.groupLabel, { flex: 1 }]}>{t("docs.invoices")}</Text>
          <RoundControl label={t("docs.title")} icon={Search} id="flow-finance-search" onPress={() => onDocuments()} />
        </View>
        <View style={profilePanel}>
          {invoiceCollections.map((kind, index) =>
            <ProfileSettingsRow key={kind} icon={invoiceIcons[kind]} tileColor={c.pink} testID={"flow-finance-" + kind}
              title={t("docs." + kind)} separator={index > 0} onPress={() => onDocuments(kind)} />)}
        </View>
      </View>
      <View style={wide && { flex: 1 }}>
        <View style={s.groupTitle}><Text accessibilityRole="header" style={s.groupLabel}>{t("ledger.payments")}</Text></View>
        <View style={profilePanel}>
          <ProfileSettingsRow icon={RotateCcw} tileColor={c.pink} title={t("ledger.refunds")} testID="flow-finance-refunds"
            value={refunds.isError || refunds.isPending ? "—" : refundRows.length ? t("ledger.check", { count: refundRows.length }) : undefined}
            onPress={() => navigate("refunds")} />
          {accountRows(true)}
        </View>
      </View>
    </View>
    {refunds.isError && <Text style={s.muted}>{copy("refundAttention.loadFailed")}</Text>}
    {access !== "setup" && <View style={{ marginTop: 16 }}>{button("flow-open-stripe", t("ledger.external"), ExternalLink, goStripe, true)}</View>}
    {link.error && <Text style={s.muted}>{copy("dashboard.stripeDashboardFailed")}</Text>}
  </>;
  const search = <>
    {!expandedLayout && <Text style={[s.section, { marginTop: currentRefund ? 58 : desktop ? 51 : wide ? 40 : 48, marginBottom: currentRefund ? 24 : desktop ? 40 : 30 }]}>
      {t(currentRefund ? "ledger.issues" : "ledger.sales")}
    </Text>}
    {refundId ? <OrderRefund key={refundId} id={refundId} /> : filtered && !count(values) && <Text style={s.muted}>{t("ledger.noMatches")}</Text>}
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
              <Text style={[s.label, { color: "#FFC384", maxWidth: "35%" }]}>{item.operationStatus === "requested" ? copy("refundAttention.rescheduled") : t(processing ? "ledger.processing" : "ledger.checkStatus")}</Text>
              <ChevronRight size={16} color={c.muted} />
            </View>
          </Pressable>
          {selected && <View style={[s.box, { padding: 16, gap: 12 }]}>
            <Text style={s.muted}>{copy(refundReviewNotice(item))}</Text>
            <OrderRefund id={item.orderId} />
            <Text style={s.name}>{item.orderId}</Text>
            <Text style={s.muted}>{copy(item.operationStatus === "requested" ? "refundAttention.rescheduled" : "refundAttention.status." + item.stripeRefundStatus)} · {copy("refundAttention.updatedAt", { date: date(item.updatedAt) })}</Text>
            <Text style={s.label}>{copy("refundAttention.refunded")} · {money(item.refundedAmountBani)}</Text>
            <Text style={s.label}>{copy("refundAttention.remaining")} · {money(item.remainingAmountBani)}</Text>
            {item.operationStatus !== "requested" && button("flow-check-refund", copy("refundAttention.checkStripe"), RefreshCw, () => check(item))}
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
  if (expandedLayout) {
    const labels = desktopLedger(language);
    const select = (section: LedgerSection) => {
      if (tab === section || action.busy) return;
      selectTab(section);
      onSection?.(section);
      expand(undefined);
      setMessage("");
      action.clear();
    };
    const banners = new Map(events.map(item => [item.id, item.bannerUrl]));
    const detail = !currentRefund && expanded ? activeSales.find(item => item.eventId === expanded) : undefined;
    const compact = width < 1040;
    const metric = (label: string, value: number | null, note: string) => <View style={[d.panel, d.float, { gap:8, paddingVertical:16, paddingHorizontal:compact ? 12 : 21 }]}>
      <Text style={d.cell}>{label}</Text>
      <Text style={[d.title, compact && { fontSize:21, lineHeight:28, letterSpacing:-.75 }]}>{money(value).replace(" RON", "")}
        {value != null && <Text style={d.caption}> RON</Text>}
      </Text>
      <Text style={d.caption}>{note}</Text>
    </View>;
    return <StudioBackBoundary {...boundary} enabled={active}>
      <View testID="flow-finance" style={{ flex:1, backgroundColor:c.bg, paddingTop:Math.max(23, top - 11), paddingHorizontal:ledgerInset(width,pad) }}>
        <View style={[d.head, { marginBottom: 20 }]}>
          <Text style={d.title} accessibilityRole="header">{t("ledger.title")}</Text>
          {scope ? <Text style={d.caption}>{scope}</Text> : tab === "revenue" && !feedback &&
            <Text style={d.caption}>{values.period ? period : labels.events}   ·   {t("editor.count", { count:tickets })}</Text>}
        </View>
        <View style={[d.line, { borderBottomWidth:1, borderColor:c.line, gap:compact ? 15 : 30, flexWrap:"wrap", marginBottom:24 }]} accessibilityRole="tablist">
          {ledgerSections.map(key => <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected:key === tab }}
            testID={"flow-finance-" + key} onPress={() => select(key)} disabled={action.busy}
            style={{ minHeight:48, justifyContent:"center", borderBottomWidth:3, borderBottomColor:key === tab ? c.pink : "transparent" }}>
            <Text style={[key === tab ? d.strong : d.cell, { fontSize:compact ? 13 : 15 }]}>
              {t(key === "invoices" ? "docs.invoices" : key === "refunds" ? "ledger.payments" : "ledger." + key)}
            </Text>
          </Pressable>)}
        </View>
        {tab === "invoices" ? <FlowDocuments inline events={events} active={active} exit={() => select("revenue")} /> :
          <ScrollView key={tab} ref={list} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flex:1 }}
            contentContainerStyle={{ paddingBottom:bottom + 12 }}>
            {tab === "stripe" ? <StripeAccountPanel loading={company.isPending} error={company.isError}
              profile={company.isError ? undefined : company.data ?? undefined} onRetry={() => void company.refetch()}
              onAgreement={() => onService?.("agreement")} onCompany={() => onService?.("company")} onStripeInfo={() => onService?.("stripe-info")} /> :
              <>
                {currentRefund && <View style={profilePanel}>{accountRows(false)}</View>}
                {feedback ?? <>
                  {!currentRefund && <View style={{ flexDirection:"row", gap:compact ? 10 : 20 }}>
                    {metric(labels.grossRevenue, totals.grossCollectedBani, labels.before)}
                    {metric(labels.fee, totals.platformFeeBani, values.period ? period : labels.events)}
                    {metric(labels.balance, totals.beforeProcessorBani, t("ledger.returned") + "   " + money(totals.refundedBani))}
                  </View>}
                  <View style={d.toolbar}>
                    <Text style={d.heading} accessibilityRole="header">{t(currentRefund ? "ledger.refunds" : "events")}</Text>
                    <View style={{ width:340, maxWidth:"100%" }}>
                      <StudioFilters {...selection} title={title} count={count} query={query} onQueryChange={value => change(value, values)}
                        placeholder={t(currentRefund ? "ledger.search" : "filter.search")} />
                    </View>
                  </View>
                  {!!Object.keys(values).length && <StudioFilterChips {...selection} wrap />}
                  {currentRefund ? search : activeSales.length ? <View style={[d.panel, d.table, compact && { paddingHorizontal:10 }]}>
                    <LedgerRow kind="sales" cells={[labels.event, labels.sold, labels.gross, labels.fee, labels.balance]} />
                    {activeSales.map(item => {
                      const sale = studioRevenue([item]);
                      return <LedgerRow key={item.eventId} kind="sales" testID={"flow-revenue-" + item.eventId}
                        onPress={() => expand(item.eventId)} cells={[
                          <View style={d.line} key="event">
                            <EventImage style={[d.photo, compact && {width:32, height:26}]} fallback="neutral" fadeIn={false} uri={banners.get(item.eventId)} />
                            <View style={d.float}>
                              <Text style={d.strong} numberOfLines={2}>{item.eventTitle}</Text>
                              <Text style={d.caption}>{new Date(item.startTime).toLocaleDateString(language === "ro" ? "ro-RO":"en-GB",
                                { timeZone:DISCOVERY_TIME_ZONE, day:"numeric", month:"short" })}</Text>
                            </View>
                          </View>,
                          item.ticketsSold, money(sale.grossCollectedBani).replace(" RON",""), money(sale.platformFeeBani).replace(" RON",""),
                          money(sale.beforeProcessorBani),
                        ]} />;
                    })}
                  </View> : <Text style={d.cell}>{filtered ? t("ledger.noMatches") : copy("finance.noSales")}</Text>}
                  {action.feedback}
                  {!!message && <Text accessibilityLiveRegion="polite" style={s.label}>{message}</Text>}
                </>}
              </>}
          </ScrollView>}
        {detail && <AppSideMenu open title={detail.eventTitle} onClose={() => expand(undefined)}>
          <Text style={d.cell}>{date(detail.startTime)} · {t("editor.count", { count:detail.ticketsSold })}</Text>
          <Breakdown rows={[detail]} compact />
        </AppSideMenu>}
      </View>
    </StudioBackBoundary>;
  }
  return <StudioBackBoundary {...boundary} enabled={active}>
    <View testID="flow-finance" style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1, flexDirection: "row", paddingHorizontal: pad, paddingTop: offset, paddingBottom: foot, gap: desktop ? 37 : 26 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={[s.line, { minHeight: wide ? 96 : 68, alignItems: "flex-start", gap: 10 }]}>
            {(!wide || page || eventId) && <FlowBack onPress={boundary.back} />}
            <View style={{ flex: 1, gap: 3, paddingBottom: 8 }}>
              <Text accessibilityRole="header" style={[s.section, { fontSize: desktop ? 37 : wide ? 33 : 23 }]}>{title}</Text>
              <Text style={s.muted}>{subtitle}</Text>
            </View>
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
          {page && button("flow-finance-back", t("docs.finance"), ChevronLeft, () => navigate())}
        </View>
      </View>
      {wide && dock}
    </View>
  </StudioBackBoundary>;
}

export function FlowFinance(props: Props) {
  const { user } = useAuth("account");
  if (!user || (user.role !== "organizer" && user.role !== "admin")) return <FlowBack onPress={props.exit} />;
  return <FinanceWorkspace key={JSON.stringify([user.id, user.role, props.eventId, props.initialPage])} {...props} />;
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 13 },
  groupLabel: { ...settingsStyles.section, marginTop: 0, marginBottom: 0 },
  groupTitle: { minHeight: 44, marginBottom: 8, justifyContent: "center" },
  row: { flex: 1, gap: 9, paddingVertical: 8 },
  icon: { width: 42, height: 46, borderRadius: 13, backgroundColor: "#1C1C21", alignItems: "center", justifyContent: "center" },
  box: { backgroundColor: c.panel, borderRadius: 19, borderWidth: 1, borderColor: c.line, overflow: "hidden" },
  section: { fontWeight: "700", fontSize: 20, color: c.ink, letterSpacing: -.85, flexShrink: 1 },
  name: { color: c.ink, fontWeight: "600", fontSize: 15.5, lineHeight: 20, letterSpacing: -.41, flexShrink: 1 },
  label: { color: "#EBE0E7", fontSize: 14, lineHeight: 19, letterSpacing: -.23, flexShrink: 1 },
  muted: { color: c.muted, fontSize: 13.5, lineHeight: 18, letterSpacing: -.23, flexShrink: 1 },
  button: { minHeight: 54, gap: 8, paddingHorizontal: 16, borderRadius: 28, justifyContent: "center", backgroundColor: "#24242A" },
});

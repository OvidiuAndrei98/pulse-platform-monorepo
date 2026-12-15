import { FlowPayments } from "./FlowPayments";
import { AccountGroup, AccountRow } from "./AccountSections";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import {
  ShoppingBag, CalendarDays, ChartSpline, ChevronRight, ReceiptText, RotateCcw, Wallet,
} from "lucide-react-native";
import type { components } from "@packages/api-client/schema";
import { DISCOVERY_TIME_ZONE } from "@packages/app-core/events/discoveryFilters";
import { brief as b } from "./EventBrief";
import { financeOverviewCopy, desktopLedger, ledgerSection, ledgerSections, studioRevenue, type LedgerSection } from "@packages/app-core/studio/finance";
import { invoiceCollections, documentAmount, filterFinance, financeFilters, type Collection } from "@packages/app-core/studio/documents";
import { studioFilterSelection, type StudioFilterValues } from "@packages/app-core/studio/filters";
import { useAuth } from "../auth/AuthProvider";
import { useDashboardQuery } from "../dashboard/common";
import type { DashboardEvent } from "../dashboard/data";
import { StudioBackBoundary, useStudioBack } from "../dashboard/StudioBack";
import { EventImage, Feedback } from "../ui/common";
import { Text } from "../ui/Text";
import { AppSideMenu } from "../ui/AppModal";
import { StripeAccountPanel } from "../dashboard/StripeAccountPanel";
import { useStudioDesktop } from "./useStudioDesktop";
import { useStudioProfile } from "./FlowProfile";
import { FlowDocuments } from "./FlowDocuments";
import { d, LedgerRow } from "./DesktopLedger";
import { usePreferences } from "../usePreferences";
import { FlowBack, useFlowText } from "./FlowControls";
import { StudioFilterChips, StudioFilters } from "./StudioFilters";
import { studioHeader, flowColors as c, useFlowLayout } from "./flowTheme";

type Sales = components["schemas"]["OrganizerFinanceEventResponse"];
type Page = "revenue" | "refunds";
type Props = {
  events: readonly DashboardEvent[];
  eventId?: string;
  initialPage?: Page;
  initialSection?: string;
  initialCollection?: Collection;
  onSection?(section: LedgerSection, collection?: Collection): void;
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

function Breakdown({ rows }: { rows: Sales[] }) {
  const { t } = useFlowText();
  const { copy } = usePreferences("copy");
  const money = useMoney();
  const totals = studioRevenue(rows);
  const historic = rows.reduce((sum, item) => sum + (item.invoiceServiceFeeBani ?? 0), 0);
  const lines = [
    { key: "gross", value: totals.grossCollectedBani },
    { key: "ticketValue", value: totals.ticketValueBani },
    { key: "feeReturned", value: totals.returnedFeeBani },
    { key: "fee", value: totals.platformFeeBani == null ? null : totals.platformFeeBani - historic },
    ...(historic > 0 ? [{ key: "historic", value: historic }] : []),
    { key: "returned", value: totals.refundedBani },
  ];
  return <View style={[b.panel, { gap: 8, padding: 14, marginBottom: 16 }]}>
    <Text style={s.name}>{t("ledger.net")}</Text>
    <Text style={[s.section, { fontSize: 25, letterSpacing: -1.6, fontVariant: ["tabular-nums"] }]}>
      {money(totals.beforeProcessorBani).replace(" RON", "")}
      {totals.beforeProcessorBani !== null && <Text style={s.name}>  RON</Text>}
    </Text>
    {lines.map(({ key, value }) => <View key={key} style={[s.line, { gap: 8, justifyContent: "space-between" }]}>
      <Text style={s.label}>{key === "historic" ? copy("finance.invoiceServiceFee") : t("ledger." + key)}</Text>
      <Text style={s.name}>{value && ["fee", "returned", "historic"].includes(key) ? "−" : ""}{money(value)}</Text>
    </View>)}
    <Text style={s.label}>{t("ledger.estimated")}</Text>
  </View>;
}

function FinanceWorkspace({ events, eventId, initialPage, initialSection, initialCollection, onSection, onService, active = true, onDocuments, onAccount, onStripe, exit, dock }: Props) {
  const { wide, desktop, top, bottom, pad, inset, width } = useFlowLayout();
  const { language, t } = useFlowText();
  const { copy } = usePreferences("copy");
  const money = useMoney();
  const expandedLayout = useStudioDesktop();
  const [selectedTab, selectTab] = useState<LedgerSection>(() => ledgerSection(initialSection ?? initialPage));
  const tab = onSection && initialSection ? ledgerSection(initialSection) : selectedTab;
  const [phonePage, changePage] = useState<Page | undefined>(
    initialPage ?? (initialSection === "refunds" || initialSection === "revenue" ? initialSection : undefined),
  );
  const page = expandedLayout ? tab === "refunds" ? "refunds" : "revenue" : phonePage ?? (eventId ? "revenue" : undefined);
  const company = useStudioProfile(expandedLayout && active && tab === "stripe");
  const [criteria, setCriteria] = useState<Partial<Record<Page, { query: string; values: StudioFilterValues }>>>({});
  const [expanded, expand] = useState<string>();
  const [allSales, showAllSales] = useState(false);
  const list = useRef<ScrollViewInstance>(null);
  const sales = useDashboardQuery<Sales[] | null>("/dashboard/finance", active);
  const date = (value: string) => new Date(value).toLocaleDateString(language === "ro" ? "ro-RO" : "en-GB",
    { year: "numeric", day: "numeric", month: "short", timeZone: DISCOVERY_TIME_ZONE });
  const salesRows = (sales.isError ? [] : sales.data ?? []).filter(row => (!eventId || row.eventId === eventId) &&
    (row.ticketsSold || row.platformFeeBani || row.grossCollectedBani || row.refundedBani || row.refundsNeedingAttention));
  const { query, values } = page && criteria[page] || { query: "", values: {} };
  const currentRefund = page === "refunds";
  const groups = financeFilters(language, salesRows, false, values, !!eventId);
  const activeSales = filterFinance(salesRows, query, values, eventId);
  const count = (draft: StudioFilterValues) => filterFinance(salesRows, query, draft, eventId).length;
  const filtered = !!query.trim() || !!Object.keys(values).length;
  const scopedEvent = eventId ? events.find(event => event.id === eventId) : undefined;
  const scope = scopedEvent?.title;
  const missingEvent = !!eventId && !scopedEvent;
  const tickets = activeSales.reduce((n, item) => n + item.ticketsSold, 0);
  const totals = studioRevenue(activeSales);
  const rest = activeSales.slice(2);
  const navigate = (next?: Page) => {
    list.current?.scrollTo({ y: 0, animated: false });
    changePage(next); expand(undefined);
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
    else if (expandedLayout || eventId || !page || page === initialPage) exit();
    else navigate();
  }, !!expanded || (!expandedLayout && !eventId && !!page && page !== initialPage));
  const foot = wide ? bottom + (desktop ? 42 : 16) : inset + 5;
  const title = t("ledger." + (currentRefund ? "payments" : page ?? "title"));
  const period = studioFilterSelection(groups, values).find(item => item.key === "period")?.label ?? t("ledger.anytime");
  const subtitle = scope || (missingEvent || currentRefund || sales.isPending || sales.isError ? "" : period + "   ·   " + t("editor.count", { count: tickets }));
  const feedback = missingEvent ? <Text style={b.sub} accessibilityLiveRegion="polite">{financeOverviewCopy(language).missingEvent}</Text> :
    sales.isPending ? <ActivityIndicator color={c.pink} /> : sales.isError ?
    <Feedback title={copy("finance.loadFailed")} retry={() => void sales.refetch()} /> : null;
  const payments = currentRefund && !missingEvent && <FlowPayments active={active} events={salesRows} eventId={eventId}
    onRefresh={() => void sales.refetch()} top={() => list.current?.scrollTo({ y: 0, animated: false })} />;
  const search = <>
    <Text style={[s.section, { marginTop: 24, marginBottom: 24 }]}>
      {t("ledger.sales")}
    </Text>
    {!count(values) && <Text style={s.muted}>{filtered ? t("ledger.noMatches") : copy("finance.noSales")}</Text>}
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
          {selected && <Breakdown rows={[item]} />}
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
  </>;
  if (!expandedLayout && !page) {
    const labels = financeOverviewCopy(language);
    const words = desktopLedger(language);
    return <StudioBackBoundary {...boundary} enabled={active}>
      <ScrollView testID="flow-finance" contentContainerStyle={[b.stack, { paddingTop: top, paddingHorizontal: pad, paddingBottom: bottom + 32 }]}>
        <View style={b.row}>
          <FlowBack onPress={boundary.back} />
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={[b.title, { fontSize: 24, lineHeight: 30 }]}>{t("ledger.title")}</Text>
            <Text style={b.sub}>{words.events}</Text>
          </View>
        </View>
        <AccountGroup>
          {feedback ?? <View testID="flow-balance" style={{ paddingVertical: 12, gap: 6 }}>
            <Text style={b.sub}>{words.balance}</Text>
            <Text style={[b.number, { fontSize: 28 }]}>{money(totals.beforeProcessorBani)}</Text>
            <View style={s.summaryLine}>
              <Text style={b.sub}>{words.grossRevenue}</Text><Text style={b.text}>{money(totals.grossCollectedBani)}</Text>
            </View>
            <View style={s.summaryLine}>
              <Text style={b.sub}>{t("ledger.returned")}</Text><Text style={b.text}>{money(totals.refundedBani)}</Text>
            </View>
          </View>}
          <AccountRow testID="flow-finance-revenue" icon={ChartSpline} title={t("ledger.revenue")} onPress={() => navigate("revenue")} />
          <AccountRow testID="flow-finance-refunds" icon={RotateCcw} title={labels.payments} onPress={() => navigate("refunds")} />
        </AccountGroup>
        <View style={[b.panel, { padding: 16 }]}>
          <View style={b.split}>
            <Text style={[b.h2, { flexShrink: 1 }]}>{labels.documents}</Text>
            <Pressable accessibilityRole="button" testID="flow-finance-search" style={s.all} onPress={() => onDocuments()}>
              <Text style={[b.link, { textAlign: "right" }]}>{labels.all} →</Text>
            </Pressable>
          </View>
          <View style={[b.row, { flexWrap: "wrap", gap: 6, paddingBottom: 8 }]}>
            {invoiceCollections.map(kind => <Pressable key={kind} accessibilityRole="button" style={s.collection}
              testID={"flow-finance-" + kind} onPress={() => onDocuments(kind)}>
              <Text style={[b.text, { fontSize: 12 }]}>{words[kind]}</Text>
            </Pressable>)}
          </View>
          <FlowDocuments inline preview active={active} events={events} exit={exit} />
        </View>
        <AccountGroup title={labels.accounts}>
          <AccountRow first testID="flow-finance-stripe" icon={Wallet} title={t("ledger.stripe")} onPress={onStripe} />
          <AccountRow testID="flow-finance-invoicing" icon={ReceiptText} title={t("hub.invoicing")} onPress={() => onAccount("invoicing")} />
          <AccountRow testID="flow-finance-purchases" icon={ShoppingBag} title={t("hub.purchases")} onPress={() => onAccount("purchases")} />
        </AccountGroup>
      </ScrollView>
    </StudioBackBoundary>;
  }
  if (expandedLayout) {
    const labels = desktopLedger(language);
    const select = (section: LedgerSection) => {
      if (tab === section) return;
      selectTab(section);
      onSection?.(section);
      expand(undefined);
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
      <View testID="flow-finance" style={{ flex:1, backgroundColor:c.bg, paddingTop: top, paddingHorizontal: pad }}>
        <View style={d.head}>
          <View style={{ gap: 4 }}>
            <Text style={b.title} accessibilityRole="header">{t("ledger.title")}</Text>
            {scope && (tab === "revenue" || tab === "refunds") ? <Text style={d.caption}>{scope}</Text> : tab === "revenue" && !feedback &&
              <Text style={d.caption}>{values.period ? period : labels.events} · {t("editor.count", { count:tickets })}</Text>}
          </View>
          <View style={[b.row, { flexWrap: "wrap" }]}>
            {(["purchases", "invoicing"] as const).map(key => {
              const Icon = key === "invoicing" ? ReceiptText : ShoppingBag;
              return <Pressable key={key} testID={"flow-finance-" + key} accessibilityRole="button"
                onPress={() => onAccount(key)} style={b.pill}>
                <Icon size={16} color={c.ink} /><Text style={b.text}>{t("hub." + key)}</Text>
              </Pressable>;
            })}
          </View>
        </View>
        <View style={[d.line, { borderBottomWidth:1, borderColor:c.line, gap:compact ? 15 : 30, flexWrap:"wrap", marginBottom:24 }]} accessibilityRole="tablist">
          {ledgerSections.map(key => <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected:key === tab }}
            testID={"flow-finance-" + key} onPress={() => select(key)}
            style={{ minHeight:48, justifyContent:"center", borderBottomWidth:3, borderBottomColor:key === tab ? c.pink : "transparent" }}>
            <Text style={[key === tab ? d.strong : d.cell, { fontSize:compact ? 13 : 15 }]}>
              {t(key === "invoices" ? "docs.invoices" : key === "refunds" ? "ledger.payments" : "ledger." + key)}
            </Text>
          </Pressable>)}
        </View>
        {tab === "invoices" ? <FlowDocuments inline events={events} active={active} exit={() => select("revenue")}
          collection={initialCollection} onCollectionChange={onSection ? kind => onSection("invoices", kind) : undefined} /> :
          <ScrollView key={tab} ref={list} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flex:1 }}
            contentContainerStyle={{ paddingBottom:bottom + 12 }}>
            {tab === "stripe" ? <StripeAccountPanel loading={company.isPending} error={company.isError}
              profile={company.isError ? undefined : company.data ?? undefined} onRetry={() => void company.refetch()}
              onAgreement={() => onService?.("agreement")} onCompany={() => onService?.("company")} onStripeInfo={() => onService?.("stripe-info")} /> :
              <>
                {payments || feedback || <>
                  <View style={{ flexDirection:"row", gap:compact ? 10 : 20 }}>
                    {metric(labels.grossRevenue, totals.grossCollectedBani, labels.before)}
                    {metric(labels.fee, totals.platformFeeBani, values.period ? period : labels.events)}
                    {metric(labels.balance, totals.beforeProcessorBani, t("ledger.returned") + "   " + money(totals.refundedBani))}
                  </View>
                  <View style={d.toolbar}>
                    <Text style={d.heading} accessibilityRole="header">{t("events")}</Text>
                    <View style={{ width:340, maxWidth:"100%" }}>
                      <StudioFilters {...selection} title={title} count={count} query={query} onQueryChange={value => change(value, values)}
                        placeholder={t("filter.search")} />
                    </View>
                  </View>
                  {!!Object.keys(values).length && <StudioFilterChips {...selection} wrap />}
                  {activeSales.length ? <View style={[d.panel, d.table]}>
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

                </>}
              </>}
          </ScrollView>}
        {detail && <AppSideMenu open title={detail.eventTitle} onClose={() => expand(undefined)}>
          <Text style={d.cell}>{date(detail.startTime)} · {t("editor.count", { count:detail.ticketsSold })}</Text>
          <Breakdown rows={[detail]} />
        </AppSideMenu>}
      </View>
    </StudioBackBoundary>;
  }
  return <StudioBackBoundary {...boundary} enabled={active}>
    <View testID="flow-finance" style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1, flexDirection: "row", paddingHorizontal: pad, paddingTop: top, paddingBottom: foot, gap: desktop ? 37 : 26 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={studioHeader}>
            {(!wide || page || eventId) && <FlowBack onPress={boundary.back} />}
            <View style={{ flex: 1, gap: 4 }}>
              <Text accessibilityRole="header" style={[s.section, { fontSize: desktop ? 37 : wide ? 33 : 23 }]}>{title}</Text>
              {!!subtitle && <Text style={s.muted}>{subtitle}</Text>}
            </View>
          </View>
          {!!page && !currentRefund && !missingEvent && <>
            <StudioFilters {...selection} title={title} count={count} query={query} onQueryChange={value => change(value, values)}
              placeholder={t("filter.search")} />
            {!!Object.keys(values).length && <StudioFilterChips {...selection} />}
          </>}
          <ScrollView ref={list} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 16 }}>
            {payments || feedback || search}
          </ScrollView>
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
  summaryLine: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 6 },
  all: { minHeight: 44, justifyContent: "center", maxWidth: "48%" },
  collection: { ...b.pill, flexGrow: 1, minHeight: 40, paddingHorizontal: 9 },
  box: { backgroundColor: c.panel, borderRadius: 19, borderWidth: 1, borderColor: c.line, overflow: "hidden" },
  section: { fontWeight: "700", fontSize: 20, color: c.ink, letterSpacing: -.85, flexShrink: 1 },
  name: { color: c.ink, fontWeight: "600", fontSize: 15.5, lineHeight: 20, letterSpacing: -.41, flexShrink: 1 },
  label: { color: "#EBE0E7", fontSize: 14, lineHeight: 19, letterSpacing: -.23, flexShrink: 1 },
  muted: { color: c.muted, fontSize: 13.5, lineHeight: 18, letterSpacing: -.23, flexShrink: 1 },
});

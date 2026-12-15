import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react-native";
import {
  PaymentFeed, PAYMENT_PAGE_SIZE, STUDIO_PAYMENTS_PATH, paymentCopy, paymentDate,
  paymentFields, paymentFilters, type StudioPayment, type StudioPaymentPage,
} from "@packages/app-core/studio/payments";
import type { components } from "@packages/api-client/schema";
import { refundCopy, refundNotice, validOrderId } from "@packages/app-core/studio/finance";
import { accountApi } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { AppModal, AppSideMenu } from "../ui/AppModal";
import { Feedback } from "../ui/common";
import { Text } from "../ui/Text";
import { d, LedgerRow } from "./DesktopLedger";
import { DesktopTableRow } from "./DesktopTableRow";
import { OrderRefund } from "./OrderRefund";
import { StudioFilterChips, StudioFilters } from "./StudioFilters";
import { useFlowText } from "./FlowControls";
import { useStudioDesktop } from "./useStudioDesktop";
import { flowColors as c, useFlowLayout } from "./flowTheme";

type Props = {
  events: Parameters<typeof paymentFilters>[1];
  active: boolean;
  eventId?: string;
  compact?: boolean;
  top(): void;
  onRefresh(): void;
};

function Status({ item }: { item: ReturnType<typeof paymentFields> }) {
  return <View style={[d.line, { gap: 7 }]}>
    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: item.color }} />
    <Text style={[d.caption, { color: item.color, flexShrink: 1 }]}>{item.status}</Text>
  </View>;
}

function Details({ item, close, changed }: { item: StudioPayment; close(): void; changed(message: string): void }) {
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const desktop = useStudioDesktop();
  const labels = paymentCopy(language);
  const fields = paymentFields(item, language);
  const [busy, checking] = useState(false);
  const [message, notify] = useState("");
  const lock = useRef(false);
  const check = async () => {
    if (lock.current || !fields.canReconcile) return;
    lock.current = true;
    checking(true);
    notify("");
    try {
      const result = await accountApi<components["schemas"]["RefundReconciliationResponse"]>(
        "/dashboard/finance/refunds-attention/" + encodeURIComponent(item.orderId) + "/reconcile", { method: "POST" });
      changed(copy(refundNotice(result)));
    } catch {
      notify(copy("refundAttention.checkFailed"));
    } finally {
      lock.current = false;
      checking(false);
    }
  };
  const facts = fields.facts;
  if (fields.refund) facts.push([labels.refund, copy("refundAttention.status." + item.stripeRefundStatus)]);
  const content = <View testID="payment-details" style={{ gap: desktop ? 16 : 12 }}>
    <View style={{ gap: 6 }}>
      <View style={d.line}><Status item={fields} />{item.stripeLivemode === false && <Text style={d.caption}>{labels.test}</Text>}</View>
      <Text style={d.title}>{fields.amount}</Text>
      <Text style={d.heading}>{item.eventTitle}</Text>
    </View>
    <View style={{ backgroundColor: "#121216", borderRadius: 18, paddingHorizontal: 15, paddingTop: 12, paddingBottom: 4 }}>
      <View style={{ gap: 5, paddingBottom: 13 }}>
        <Text style={d.caption}>{labels.id}</Text>
        <Text style={d.strong} selectable>{item.orderId}</Text>
      </View>
      {facts.map(([name, value]) => <View key={name} style={[d.line, d.row, { minHeight: desktop ? 40 : 37 }]}>
        <Text style={[d.caption, { maxWidth: "48%" }]}>{name}</Text>
        <Text style={[d.strong, d.float, { textAlign: "right" }]} selectable>{value}</Text>
      </View>)}
    </View>
    {!!item.errorMessage && <Text style={[d.cell, { color: "#FFC384" }]}>{copy("refundAttention.operationError", { message: item.errorMessage })}</Text>}
    {fields.reviewNotice && <Text style={d.caption}>{copy(fields.reviewNotice)}</Text>}
    {fields.canReconcile && <View style={{ gap: 10 }}>
      <Pressable testID="flow-check-refund" accessibilityRole="button" disabled={busy} onPress={check} style={[s.check, d.line]}>
        <RefreshCw color={c.ink} size={17} />
        <Text style={d.strong}>{copy(busy ? "refundAttention.checking" : "refundAttention.checkStripe")}</Text>
      </Pressable>
      {!!message && <Text style={d.strong} accessibilityLiveRegion="polite">{message}</Text>}
      <Text style={d.caption}>{t("ledger.hint")}</Text>
    </View>}
    <OrderRefund id={item.orderId} action={fields.refundAction}
      onSubmitted={() => changed(refundCopy(language.startsWith("ro")).sent)} />
  </View>;
  return desktop ? <AppSideMenu open title={labels.details} onClose={() => { if (!lock.current) close(); }}>{content}</AppSideMenu> :
    <AppModal open presentation="sheet" title={labels.details} onClose={() => close()} dismissible={!busy}>{content}</AppModal>;
}

export function FlowPayments({ compact, events, eventId, active, top, onRefresh }: Props) {
  const { t, language } = useFlowText();
  const { width } = useFlowLayout();
  const desktop = useStudioDesktop();
  const table = desktop && width >= 1040;
  const labels = paymentCopy(language);
  const [feed] = useState(() => new PaymentFeed((body, signal) =>
    accountApi<StudioPaymentPage>(STUDIO_PAYMENTS_PATH, { method: "POST", body, signal }), eventId));
  const { page, index, total, values, query, error, busy, reviewing } = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getSnapshot);
  const [selected, select] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const visible = useRef(false);
  const rows = page?.items ?? [];
  const item = rows.find(row => row.orderId === selected);
  const filtered = !!query.trim() || !!Object.keys(values).length;
  const first = index * PAYMENT_PAGE_SIZE;
  const selection = { groups: paymentFilters(language, events, values, reviewing, !!eventId), values, onApply: feed.apply };
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(undefined), 5500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    visible.current = active;
    if (active) feed.refresh();
    return () => { visible.current = false; feed.stop(); };
  }, [active, feed]);
  const changed = (id: string, message: string) => {
    if (!visible.current) return;
    select(current => current === id ? undefined : current);
    setNotice(message);
    feed.refresh();
    onRefresh();
  };
  return <View style={{ gap: 16 }}>
    <View style={[d.head, { marginBottom: 0 }]}>
      {!compact&&<View style={[s.switcher, !desktop && { width: "100%" }]}>
        {[false, true].map(review => {
          const chosen = review === reviewing;
          return <Pressable key={String(review)} accessibilityRole="button" accessibilityState={{ selected: chosen }}
            accessibilityLabel={review ? labels.attention : labels.all}
            testID={review ? "payments-attention" : "payments-all"} onPress={() => feed.showReview(review)}
            style={[s.option, chosen && { backgroundColor: "#36363D" }]}>
            <Text style={[d.caption, chosen && { color: c.ink }, { textAlign: "center" }]}>{review ? labels.review : labels.all}</Text>
          </Pressable>;
        })}
      </View>}
      <View style={{ width: desktop && !compact ? (table ? 365 : 320) : "100%", maxWidth: "100%" }}>
        <StudioFilters {...selection} count={feed.count} onPreview={feed.previewCount} onRetry={feed.previewCount}
          onCancelPreview={feed.cancelPreview} title={labels.title} query={query} onQueryChange={feed.search} placeholder={compact ? labels.id : labels.search} />
      </View>
    </View>
    {!!Object.keys(values).length && <StudioFilterChips {...selection} wrap />}
    {!!notice && <Text accessibilityLiveRegion="polite" style={d.cell}>{notice}</Text>}
    {error ? <Feedback title={labels.failed} retry={feed.refresh} /> : !page ? <ActivityIndicator color={c.pink} /> :
      !rows.length ? <View style={[d.panel, { padding: 22, gap: 16 }]}>
        <Text style={d.cell}>{filtered ? t("ledger.noMatches") : reviewing ? labels.clear : labels.empty}</Text>
        {!eventId && !reviewing && !Object.keys(values).length && validOrderId(query.trim()) &&
          <OrderRefund key={query} id={query.trim().toLowerCase()} onSubmitted={feed.refresh} />}
      </View> : <View style={[d.panel, d.table]}>
        {table && <LedgerRow kind="payments" cells={[compact?labels.order:labels.event, compact?labels.tickets:labels.order, reviewing ? labels.updated : labels.date, labels.status, labels.amount]} />}
        {rows.map((row, i) => {
          const field = paymentFields(row, language);
          const date = paymentDate(reviewing ? row.updatedAt : row.purchasedAt, language);
          const props = { testID: "flow-refund-" + row.orderId, onPress: () => { if (!busy) select(row.orderId); } };
          return table ? <LedgerRow kind="payments" key={row.orderId} {...props} cells={[
            <Text key="name" style={d.strong} numberOfLines={2}>{compact?"#"+field.shortId:row.eventTitle}</Text>, compact ? String(row.ticketCount) : "#" + field.shortId, date,
            <Status item={field} key="state" />, <Text key="amount" style={[d.strong, { textAlign: "right" }]}>{field.amount}</Text>,
          ]} /> : <DesktopTableRow key={row.orderId} {...props} inset={14} first={i === 0} style={{ gap: 10, paddingVertical: 15 }}>
            <View style={[d.float, { gap: 5 }]}>
              <Text style={d.strong} numberOfLines={2}>{compact?"#"+field.shortId:row.eventTitle}</Text>
              <Text style={d.caption}>{compact ? labels.tickets+" · "+row.ticketCount : "#"+field.shortId}</Text><Text style={d.caption}>{date}</Text>
            </View>
            <View style={{ alignItems: "flex-end", gap: 7, maxWidth: "44%" }}>
              <Text style={d.strong}>{field.amount}</Text><Status item={field} />
            </View>
            <ChevronRight size={15} color={c.muted} />
          </DesktopTableRow>;
        })}
        {(index > 0 || !!page.nextCursor) && <View style={[d.line, d.row, { paddingHorizontal: 14 }]}>
          <Text style={[d.cell, d.float]}>{first + 1}–{first + rows.length} {labels.of} {total?.toLocaleString(language)}</Text>
          {([false, true] as const).map(next => {
            const Icon = next ? ChevronRight : ChevronLeft;
            const disabled = busy || (next ? !page.nextCursor : !index);
            return <Pressable key={String(next)} testID={next ? "payments-next" : "payments-prev"} disabled={disabled}
              accessibilityLabel={next ? labels.next : labels.previous} accessibilityRole="button"
              onPress={() => { top(); if (next) feed.next(); else feed.previous(); }} style={[s.arrow, disabled && { opacity: .38 }]}>
              <Icon color={c.ink} size={18} />
            </Pressable>;
          })}
        </View>}
      </View>}
    {active && item && <Details key={item.orderId} item={item} close={() => select(undefined)}
      changed={message => changed(item.orderId, message)} />}
  </View>;
}

const s = StyleSheet.create({
  switcher: { flexDirection: "row", width: 246, padding: 4, borderRadius: 25, backgroundColor: "#1C1C21" },
  option: { minHeight: 38, flex: 1, justifyContent: "center", alignItems: "center", borderRadius: 22, paddingHorizontal: 8 },
  check: { minHeight: 46, justifyContent: "center", backgroundColor: "#333339", borderRadius: 24 },
  arrow: { width: 42, height: 42, borderRadius: 22, backgroundColor: "#292930", alignItems: "center", justifyContent: "center" },
});

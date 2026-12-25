import React, { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View, type TextInputInstance } from "react-native";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Download,
  BadgePercent,
  Mail,
  Pencil,
  ScanLine,
  Ticket,
  Users,
} from "lucide-react-native";
import { refundCopy } from "@packages/app-core/studio/finance";
import {
  exportOrders,
  orderCopy,
  orderFields,
  orderFilters,
  orderRange,
  orderStock,
  type OrderEvent,
} from "@packages/app-core/studio/eventOrders";
import {
  PaymentFeed,
  STUDIO_PAYMENTS_PATH,
  type PaymentReader,
  type StudioPayment,
} from "@packages/app-core/studio/payments";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import { accountApi } from "../auth/AuthProvider";
import { exportReport } from "../admin/exportClientErrors";
import { Feedback } from "../ui/common";
import { Text } from "../ui/Text";
import { MotionPressable } from "../ui/MotionPressable";
import { brief as b } from "./briefStyles";
import { phonePanel, PhoneAccountGroup, PhoneAccountRow } from "./AccountSections";
import { settingsStyles } from "../profile/settingsStyles";
import { useStudioDesktop } from "./useStudioDesktop";
import { StudioFilterChips, StudioFilters } from "./StudioFilters";
import { useFlowText } from "./FlowControls";
import { flowColors as colors } from "./flowTheme";
import { OrderRefund } from "./OrderRefund";

import { teamInitials } from "@packages/app-core/studio/desktopEvent";
import { phoneCopy, type PhonePage } from "@packages/app-core/studio/phoneEvent";
import { AppModal } from "../ui/AppModal";
import { LinearGradient } from "expo-linear-gradient";
type Props = {
  phone?(target:PhonePage):void;
  focusSearch?:boolean;
  types?:boolean;
  event: OrderEvent;
  stamp: string;
  data?: StudioOperations;
  active: boolean;
  refresh(): void;
  top(): void;
  invites(): void;
  edit?: () => void;
  children: ReactNode;
};
type Copy = ReturnType<typeof orderCopy>;
const read: PaymentReader = (body, signal) => accountApi(STUDIO_PAYMENTS_PATH, { method: "POST", body, signal });
const accent = "#ff6587",
  mint = "#65dfb9";
const palette = [
  ["#442332", "#ffabc2"],
  ["#243342", "#a6dbff"],
  ["#332c46", "#d4beff"],
  ["#153633", "#81f5d1"],
  ["#423020", "#ffd9a1"],
] as const;

function Badge({ label, ok }: { label: string; ok: boolean }) {
  return (
    <View style={[s.badge, ok && { backgroundColor: "#102e27" }]}>
      <View style={[s.dot, { backgroundColor: ok ? mint : "#d6d6de" }]} />
      <Text style={[s.badgeLabel, ok && { color: mint }]}>{label}</Text>
    </View>
  );
}

function OrderRow({
  item,
  language,
  c,
  width,
  index,
  open,
  toggle,
  changed,
  separate,
}: {
  separate?:boolean;
  item: StudioPayment;
  language: string;
  c: Copy;
  width: number;
  index: number;
  open: boolean;
  toggle(): void;
  changed(): void;
}) {
  const row = orderFields(item, language);
  const mobile = width <= 670;
  const avatar = separate || width > 780 || (mobile && width > 355);
  const [backgroundColor, color] = palette[index % palette.length]!;
  const Scan = row.all ? CircleCheck : ScanLine;
  const amount = <Text style={b.text}>{row.value}</Text>;
  const badge = <Badge ok={row.paid} label={row.status} />;
  const scan = (
    <View style={[b.row, { gap: mobile ? 4 : 7 }]}>
      {row.checked !== "—" && <Scan size={mobile ? 14 : 16} color={row.all ? mint : colors.muted} />}
      <Text style={[b.sub, row.all && { color: mint }]}>{row.checked}</Text>
    </View>
  );
  const buyer = (
    <View style={[b.row, { flex: 1.35 }]}>
      {avatar && (
        <View style={[b.avatar, { backgroundColor, borderWidth: 0 }]}>
          <Text style={{ color, fontSize: 12, fontWeight: "700" }}>{separate ? teamInitials(row.name) : row.initials}</Text>
        </View>
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={b.text}>{row.name}</Text>
        <Text style={s.small}>{row.id}</Text>
      </View>
    </View>
  );
  const details=open && (
        <View style={s.detail} testID="order-detail">
          <View style={[{ gap: 14 }, !mobile && b.columns]}>
            <View style={[{ gap: 7 }, !mobile && { flex: 1 }]}>
              {!separate && <Text selectable style={b.text}>
                {c.orderTitle} {row.id}
              </Text>}
              <Text style={[s.small, { marginBottom: 6 }]}>
                {row.date}
                {item.stripeLivemode === false && " · " + c.test}
              </Text>
              {[
                ...row.lines,
                ...(row.discount ? [{ label: c.discount, price: "−" + row.discount }] : []),
                { label: c.value, price: row.value },
                ...(row.refunded ? [{ label: c.refundedAmount, price: row.refunded }] : []),
              ].map((line, i) => (
                <View key={i} style={b.row}>
                  <Text style={[b.sub, { flex: 1 }]}>{line.label}</Text>
                  <Text style={b.text}>{line.price}</Text>
                </View>
              ))}
            </View>
            <View style={[s.admissions, !mobile && { flex: 1 }]}>
              {row.tickets.map((ticket, i) => (
                <View key={i} style={[b.row, { minHeight: 44 }, !!i && b.border]}>
                  <Ticket size={16} color={colors.muted} />
                  <Text style={[b.text, { flex: 1 }]}>
                    {c.ticket} {i + 1}
                    {row.lines.length > 1 && " · " + ticket.name}
                  </Text>
                  {ticket.checked && !row.cancelled && <CircleCheck size={15} color={mint} />}
                  <Text style={[b.sub, ticket.checked && !row.cancelled && { color: mint }]}>
                    {row.cancelled ? c.void : ticket.checked ? c.checked : c.waiting}
                  </Text>
                </View>
              ))}
            </View>
          </View>
          {row.action && (
            <View style={!mobile && { alignSelf: "flex-end", minWidth: 245, maxWidth: "100%" }}>
              <OrderRefund id={item.orderId} action={row.action} prepareLabel={c.start} onSubmitted={changed} />
            </View>
          )}
        </View>
  );
  return (
    <View style={(!!index || !mobile) && b.border}>
      <Pressable
        onPress={toggle}
        testID="order-row"
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [s.row, { gap: mobile ? 9 : 14 }, (open || pressed) && { backgroundColor: "#1d1d23" }]}
      >
        {mobile ? (
          <View style={{ flex: 1, gap: 5 }}>
            <View style={b.row}>
              {buyer}
              <View style={s.amount}>
                {amount}
                {badge}
              </View>
            </View>
            <View style={[b.row, avatar && { paddingLeft: 44 }]}>
              <Text style={[s.small, { flex: 1 }]}>{row.kind}</Text>
              {scan}
            </View>
          </View>
        ) : (
          <>
            {buyer}
            <Text style={[s.kind, { color: "white", fontSize: 14 }]}>{row.kind}</Text>
            <View style={s.price}>{amount}</View>
            <View style={s.scans}>{scan}</View>
            <View style={s.status}>{badge}</View>
          </>
        )}
        {separate ? <ChevronRight size={17} color={colors.muted}/> : <ChevronDown size={17} color={colors.muted} style={open ? { transform: [{ rotate: "180deg" }] } : undefined} />}
      </Pressable>
      {open && (separate ? <AppModal open title={c.orderTitle+" "+row.id} onClose={toggle}>
        <View style={phonePanel}><View style={[b.split,{padding:16}]}><Text style={[b.text,{flex:1}]}>{row.name}</Text>
          <Text style={b.sub}>{row.status} · {row.checked}</Text></View>{details}</View>
      </AppModal> : details)}
    </View>
  );
}

function TicketStock({
  event,
  data,
  invites,
  edit,
  language,
  width,
  c,
  orders,
  attendees,
}: Pick<Props, "event" | "data" | "invites" | "edit"> & {
  language: string;
  width: number;
  c: Copy;
  orders(id: string): void;
  attendees(): void;
}) {
  const stock = orderStock(event, data, language);
  const phone = !useStudioDesktop();
  const panel = phone ? phonePanel : b.panel;
  const small = width <= 355;
  const grid = width > 980;
  return (
    <View style={b.stack} testID="order-stock">
      <View style={[panel, s.summary]}>
        {stock.summary.map((m, i) => (
          <View
            key={m.label}
            style={[
              s.metric,
              { paddingHorizontal: width < 670 ? 11 : 20 },
              !!i && s.divider,
              small && i === 2 && s.last,
            ]}
          >
            <Text style={[b.sub, width < 670 && { fontSize: 11 }]}>{m.label}</Text>
            <Text style={[b.number, { fontSize: width < 670 ? 20 : 26 }]}>
              {m.value} <Text style={s.small}>{m.suffix}</Text>
            </Text>
          </View>
        ))}
      </View>
      {!stock.types.length && (phone
        ? <PhoneAccountGroup><Text style={[b.sub, {padding: 20, textAlign: "center"}]}>{c.noTypes}</Text></PhoneAccountGroup>
        : <Text style={b.sub}>{c.noTypes}</Text>)}
      <View style={[{ gap: 14 }, grid && { flexDirection: "row", flexWrap: "wrap" }]}>
        {stock.types.map((type) => (
          <View key={type.id} style={[panel, s.sale, grid && { width: "32%" }]}>
            <View style={b.row}>
              {(phone ? width > 310 : !small) && (
                <View style={phone ? settingsStyles.settingsTile : b.icon}>
                  <Ticket size={18} color={phone ? colors.pink : accent} />
                </View>
              )}
              <View style={{ gap: 3, flex: 1 }}>
                <Text style={[b.text, { fontSize: 16 }]}>{type.name}</Text>
                <Text style={s.small}>
                  {type.price} / {c.unit}
                </Text>
              </View>
              <Badge ok={!!type.left} label={type.stock} />
            </View>
            <View style={{ gap: 8 }}>
              <View style={[b.split, { minHeight: 20 }]}>
                <Text style={b.sub}>
                  <Text style={b.text}>{type.sold ?? "—"}</Text> / {type.capacity} {c.sold}
                </Text>
                <Text style={b.text}>{type.percent}%</Text>
              </View>
              <View style={b.track}>
                <View
                  style={{ height: 5, width: (type.percent + "%") as `${number}%`, backgroundColor: colors.pink }}
                />
              </View>
            </View>
            <View style={[b.split, b.border, { paddingTop: 8 }]}>
              <Text style={s.small}>{type.checked}</Text>
              {type.sold !== 0 && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => orders(type.id)}
                  style={s.link}
                  testID="orders-by-type"
                >
                  <Text style={b.link}>{c.see}</Text>
                  <ArrowRight color={accent} size={15} />
                </Pressable>
              )}
            </View>
          </View>
        ))}
      </View>
      {phone ? <PhoneAccountGroup>
        <PhoneAccountRow first testID="orders-invites" icon={Mail} title={c.invites}
          detail={stock.invitations} onPress={invites} />
      </PhoneAccountGroup> : (
        <MotionPressable
          accessibilityRole="button"
          onPress={invites}
          testID="orders-invites"
          style={[b.panel, b.row, { padding: 14 }]}
        >
          <View style={b.icon}>
            <Mail size={18} color={accent} />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={b.text}>{c.invites}</Text>
            <Text style={s.small}>{stock.invitations}</Text>
          </View>
          <ChevronRight size={17} color={colors.muted} />
        </MotionPressable>
      )}
      <View style={[b.row, { flexWrap: "wrap", justifyContent: "flex-end", gap: 18 }]}>
        <Pressable accessibilityRole="button" onPress={attendees} style={s.link} testID="orders-people">
          <Users size={16} color={accent} />
          <Text style={b.link}>{c.people}</Text>
        </Pressable>
        {edit && (
          <Pressable accessibilityRole="button" style={s.link} onPress={edit}>
            <Pencil size={15} color={accent} />
            <Text style={b.link}>{c.edit}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function EventOrders({ phone:visit, focusSearch, types, event, active, top, refresh, edit, invites, data, stamp, children }: Props) {
  const phone = !useStudioDesktop();
  const { language } = useFlowText();
  const c = orderCopy(language);
  const [width, measure] = useState(350);
  const [feed] = useState(() => new PaymentFeed(read, event.id, true));
  const { page, index, total, orderTotal, values, query, busy, error } = useSyncExternalStore(
    feed.subscribe,
    feed.getSnapshot,
    feed.getSnapshot,
  );
  const [tab, select] = useState<"orders" | "types" | "people">(types?"types":"orders");
  const words=phoneCopy(c.ro);
  const [searching, setSearching] = useState(false);
  const canFocus = !!focusSearch && (orderTotal != null ? orderTotal > 0 : (data?.totalTicketsSold ?? 0) > 0);
  const showOrders = !!orderTotal || !!visit && orderTotal == null;
  const stock=orderStock(event,data,language);
  const [sold,,revenue]=stock.summary;
  const searchRef=useRef<TextInputInstance>(null);
  const requested=useRef(false);
  React.useLayoutEffect(()=>{
    if (!active || !focusSearch) {requested.current=false;return;}
    if (!canFocus || requested.current || !searchRef.current) return;
    requested.current=true;
    searchRef.current.focus();
  },[active,canFocus,focusSearch]);
  const [expanded, expand] = useState<string>();
  const visible = useRef(false);
  const exporting = useRef<AbortController | null>(null);
  const [progress, update] = useState<"busy" | "error">();
  const mobile = width <= 670;
  const selection = { groups: orderFilters(language, event), values, onApply: feed.apply };
  const filtered = !!query.trim() || !!Object.keys(values).length;
  useEffect(() => {
    visible.current = active;
    if (active) feed.refresh();
    return () => {
      visible.current = false;
      feed.stop();
      exporting.current?.abort();
    };
  }, [feed, active]);
  async function download() {
    if (exporting.current) return;
    const controller = new AbortController();
    exporting.current = controller;
    update("busy");
    try {
      const csv = await exportOrders(read, feed.currentQuery(), language, controller.signal);
      await exportReport(csv, () => !controller.signal.aborted);
      update(undefined);
    } catch {
      update(controller.signal.aborted ? undefined : "error");
    } finally {
      exporting.current = null;
    }
  }
  const [notice, setNotice] = useState<string>();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(undefined), 5500);
    return () => clearTimeout(timer);
  }, [notice]);
  function onRefundSubmitted() {
    if (!visible.current) return;
    setNotice(refundCopy(c.ro).sent);
    change("orders");
    feed.apply(feed.getSnapshot().values);
    refresh();
  }
  function change(next: typeof tab) {
    select(next);
    expand(undefined);
    top();
  }
  return (
    <View testID="event-orders" style={b.stack} onLayout={(e) => measure(e.nativeEvent.layout.width)}>
      {visit && !types && !searching && <>
        <LinearGradient style={[phonePanel,{padding:18,gap:6}]} colors={["#212024","#521629"]} start={{x:0,y:0}} end={{x:1,y:1}}>
          <Text style={b.sub}>{c.ro?"Venit din bilete":"Ticket revenue"}</Text>
          <Text style={b.title}>{revenue?.value} <Text style={b.text}>{revenue?.suffix}</Text></Text>
          <Text style={b.sub}>{words.fees}</Text>
          <View style={b.split}><Text style={b.text}>{sold?.value} {sold?.suffix} {c.sold}</Text>
            <Text style={b.sub}>{orderTotal??"—"} {c.orders.toLowerCase()}</Text></View>
        </LinearGradient>
        <View style={b.row}>{([
          [Ticket,c.types,"types","order-tab-types"],[Mail,words.guests,"guests","orders-invites"],[BadgePercent,words.codes,"codes","orders-codes"]
        ] as const).map(([Icon,label,key,id])=><MotionPressable key={key} accessibilityRole="button" testID={id}
          style={[phonePanel,{flex:1,minHeight:84,gap:9,padding:7,alignItems:"center",justifyContent:"center"}]} onPress={()=>visit(key)}>
          <Icon color={accent} size={22}/><Text style={[b.text,{fontSize:13,textAlign:"center"}]}>{label}</Text></MotionPressable>)}</View>
      </>}
      <View style={b.split}>
        {visit ? tab==="orders" && <Text style={b.h2}>{c.orders}</Text> : <View style={{ flex: 1, gap: 3 }}>
          <Text
            accessibilityRole="header"
            style={[b.title, mobile && { fontSize: width < 350 ? 22 : 24, lineHeight: 29 }]}
          >
            {c.title}
          </Text>
          <Text style={b.sub}>
            {event.title} · {stamp}
          </Text>
        </View>}
        {tab === "orders" && showOrders && (
          <MotionPressable
            accessibilityRole="button"
            accessibilityLabel={c.download}
            testID="order-export"
            style={[b.pill, mobile && { width: 44, minHeight: 44, paddingHorizontal: 0 }]}
            disabled={busy || progress === "busy" || !page?.items.length}
            onPress={download}
          >
            {progress === "busy" ? <ActivityIndicator color="white" /> : <Download size={18} color="white" />}
            {!mobile && <Text style={b.text}>{c.export}</Text>}
          </MotionPressable>
        )}
      </View>
      {!visit && <View style={[b.tabs, width < 350 && { gap: 12 }]} accessibilityRole="tablist">
        {(["orders", "types"] as const).map((key) => {
          const current = tab === key || (tab === "people" && key === "types");
          const count = key === "orders" ? orderTotal : (event.ticketTypes?.length ?? 0);
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              testID={"order-tab-" + key}
              accessibilityState={{ selected: current }}
              style={[b.tab, b.row, { gap: 6 }, current && { borderBottomColor: colors.pink }]}
              onPress={() => change(key)}
            >
              <Text style={[current ? b.text : b.sub, width < 350 && { fontSize: 13 }]}>{c[key]}</Text>
              {count != null && (
                <View style={[s.count, current && { backgroundColor: "#ff315530" }]}>
                  <Text style={[s.small, current && { color: "#ff93a8" }]}>{count}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>}
      {visit && types && tab==="orders" && <Pressable accessibilityRole="button" style={s.link} onPress={()=>change("types")}><ChevronLeft size={17} color={accent}/><Text style={b.link}>{c.types}</Text></Pressable>}
      {tab === "people" ? (
        <>
          <Pressable accessibilityRole="button" style={s.link} onPress={() => change("types")}>
            <ChevronLeft color={accent} size={17} />
            <Text style={b.link}>{c.types}</Text>
          </Pressable>
          {children}
        </>
      ) : tab === "types" ? (
        <TicketStock
          {...{ event, data, edit, invites, c, language, width }}
          attendees={() => change("people")}
          orders={(ticketTypeId) => {
            feed.filterOrders(ticketTypeId);
            change("orders");
          }}
        />
      ) : (
        <>
          {(showOrders || filtered) && (
            <>
              <StudioFilters
                {...selection}
                showLabel={!mobile}
                resultLabel={c.showOrders}
                count={feed.count}
                onPreview={feed.previewCount}
                onRetry={feed.previewCount}
                onCancelPreview={feed.cancelPreview}
                title={c.orders}
                query={query}
                onQueryChange={feed.search}
                searchRef={searchRef} onFocusChange={visit ? setSearching : undefined} placeholder={mobile && !visit ? c.compact : c.search}
              />
              <StudioFilterChips {...selection} wrap />
            </>
          )}
          {!!notice && (
            <Text accessibilityLiveRegion="polite" style={b.sub}>
              {notice}
            </Text>
          )}
          {progress === "error" && (
            <Text accessibilityLiveRegion="polite" style={b.sub}>
              {c.exportFailed}
            </Text>
          )}
          {error ? (
            <Feedback title={c.failed} retry={feed.refresh} />
          ) : !page ? (
            <ActivityIndicator color={colors.pink} />
          ) : !page.items.length ? (
            <View style={[phone ? [phonePanel, { paddingHorizontal: 16 }] : b.panel, b.stack, { alignItems: "center", paddingVertical: 48 }]}>
              <Ticket size={22} color={accent} />
              <Text style={b.h2}>{filtered ? c.noMatch : c.empty}</Text>
              <Pressable
                accessibilityRole="button"
                style={s.link}
                onPress={filtered ? feed.clear : () => change("types")}
              >
                <Text style={b.link}>{filtered ? c.clear : c.seeTypes}</Text>
                <ArrowRight size={16} color={accent} />
              </Pressable>
            </View>
          ) : (
            <View>
              <View style={[phone ? phonePanel : b.panel, { padding: 0, overflow: "hidden" }]}>
                {!mobile && (
                  <View style={[s.row, { minHeight: 42, paddingVertical: 8 }]}>
                    {[c.buyer, c.tickets, c.value, c.valid, c.pay].map((label, i) => (
                      <Text key={label} style={[s.small, [{ flex: 1.35 }, s.kind, s.price, s.scans, s.status][i]]}>
                        {label}
                      </Text>
                    ))}
                    <View style={{ width: 17 }} />
                  </View>
                )}
                {page.items.map((item, i) => (
                  <OrderRow
                    key={item.orderId}
                    {...{ item, c, language, width }}
                    index={i}
                    separate={!!visit}
                    open={expanded === item.orderId}
                    toggle={() => expand(expanded === item.orderId ? undefined : item.orderId)}
                    changed={onRefundSubmitted}
                  />
                ))}
              </View>
              <View style={[b.split, { minHeight: 56 }]}>
                <Text style={[s.small, { flex: 1 }]}>
                  {orderRange(index, feed.pageSize, total ?? page.items.length, language)}
                </Text>
                {!!(index || page.nextCursor) && (
                  <View style={b.row}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={c.previous}
                      disabled={busy || !index}
                      style={[s.arrow, !index && { opacity: 0.42 }]}
                      onPress={() => {
                        change("orders");
                        feed.previous();
                      }}
                    >
                      <ChevronLeft size={18} color="white" />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={c.next}
                      disabled={busy || !page.nextCursor}
                      testID="order-next"
                      style={[s.arrow, !page.nextCursor && { opacity: 0.42 }]}
                      onPress={() => {
                        change("orders");
                        feed.next();
                      }}
                    >
                      <ChevronRight size={18} color="white" />
                    </Pressable>
                  </View>
                )}
              </View>
            </View>
          )}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#292930",
    borderRadius: 18,
    paddingVertical: 4,
    paddingHorizontal: 8,
    maxWidth: 112,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeLabel: { flexShrink: 1, fontSize: 12, fontWeight: "600", color: "#d6d6de" },
  small: { fontSize: 12, lineHeight: 16, color: "#b1b1bd" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 68,
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 14,
  },
  amount: { alignItems: "flex-end", gap: 5, maxWidth: "46%" },
  kind: { flex: 1 },
  price: { flex: 0.8, minWidth: 95 },
  scans: { flex: 0.65, minWidth: 68 },
  status: { flex: 0.6, minWidth: 108 },
  detail: { padding: 14, gap: 6 },
  admissions: { backgroundColor: "#1e1e24", borderRadius: 12, paddingHorizontal: 12 },
  link: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36 },
  summary: { paddingHorizontal: 0, paddingVertical: 16, flexDirection: "row", flexWrap: "wrap", rowGap: 14 },
  metric: { flex: 1, gap: 5 },
  divider: { borderLeftColor: "#2b2b32", borderLeftWidth: 1 },
  last: {
    flexBasis: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#2b2b32",
    borderLeftWidth: 0,
  },
  sale: { gap: 18, padding: 16 },
  count: {
    paddingHorizontal: 5,
    borderRadius: 12,
    backgroundColor: "#ffffff12",
    minWidth: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  arrow: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#141418",
    borderWidth: 1,
    borderColor: "#2b2b32",
  },
});

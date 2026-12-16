import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Pressable, AppState, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import {
  ChevronLeft, RefreshCw, ChevronRight, CircleAlert, Clock3, Files, FileText, Megaphone, ReceiptText,
  Search, Settings, SlidersHorizontal, Tickets, type LucideIcon,
} from "lucide-react-native";
import {
  DocumentFeed, documentAmount, documentDate, documentFilters, documentNumber, documentStatus, type Collection,
  invoiceCollections,
} from "@packages/app-core/studio/documents";
import { desktopLedger, STUDIO_DOCUMENTS_PATH, type StudioDocument, type StudioDocumentPage } from "@packages/app-core/studio/finance";
import { accountApi, useAuth } from "../auth/AuthProvider";
import type { DashboardEvent } from "../dashboard/data";
import { StudioPages } from "./StudioPages";
import { usePreferences } from "../usePreferences";
import { EventImage, useOpenLink } from "../ui/common";
import { MotionPressable } from "../ui/MotionPressable";
import { Text } from "../ui/Text";
import { PhoneAccountGroup, PhoneAccountRow } from "./AccountSections";
import { useStudioDesktop } from "./useStudioDesktop";
import { AppSideMenu, AppModal } from "../ui/AppModal";
import { d, LedgerRow } from "./DesktopLedger";
import { SettingsBack } from "./SettingsBack";
import { FlowBack, PosterTitle, useFlowText } from "./FlowControls";
import { StudioFilterChips, StudioFilters } from "./StudioFilters";
import { studioHeader, flowColors as c, useFlowLayout } from "./flowTheme";

type Props = {
  preview?: boolean;
  inline?: boolean;
  collection?: Collection;
  onCollectionChange?(kind?: Collection): void;
  openCollection?(kind: Collection): void;
  active?: boolean;
  dock?: React.ReactNode;
  events?: readonly DashboardEvent[];
  open?(page: "profile" | "purchases" | "promotions" | "finance" | "invoicing"): void;
  exit(): void;
};

function documentProvider(item: StudioDocument) {
  return item.provider === "oblio" ? "Oblio" : "SmartBill";
}

export function collectionIcon(kind: Collection) {
  return kind === "buyer" ? Tickets : kind === "commission" ? Files : Megaphone;
}

function DocumentLine({ item, onPress, phone, first }: {
  item: StudioDocument; onPress(): void; phone: boolean; first: boolean;
}) {
  const { t, language } = useFlowText();
  const { wide, desktop } = useFlowLayout();
  const state = documentStatus(item.status);
  const Icon = state === "issued" ? ReceiptText : state === "pending" ? Clock3 : CircleAlert;
  const number = documentNumber(item);
  const order = item.orderId && t("docs.order") + " " + item.orderId.slice(0, 8);
  const date = documentDate(item, language);
  const caption = item.kind === "credit_note" ? [t("docs.credit"), documentProvider(item)] :
    [item.eventTitle, number ? order : documentAmount(item.amountBani, language), item.periodStart || item.campaignPlan];
  const color = state === "issued" ? c.green : state === "review" ? "#FF4774" : "#FFBB70";
  if (phone) {
    const requested = state !== "issued" && date ? t("docs.requested") + " · " + date : "";
    return <PhoneAccountRow first={first} testID={"flow-document-" + item.id} icon={Icon}
      title={number || order || t("docs." + item.collection)}
      detail={[caption.filter(Boolean).join(" · "), requested].filter(Boolean).join("\n")}
      value={t("docs." + state)} valueColor={color} onPress={onPress} />;
  }
  return <MotionPressable accessibilityRole="button" testID={"flow-document-" + item.id}
    style={[s.line, { gap: 14 }]} onPress={onPress}>
    <View style={s.documentIcon}><Icon size={21} color={c.pink} strokeWidth={1.8} /></View>
    <View style={[s.line, s.row, { minHeight: desktop ? 102 : wide ? 88 : 102 }]}>
      <View style={{ flex: 1, gap: 7 }}>
        <Text style={[s.name, wide && { fontSize: 18 }]}>{number || order || t("docs." + item.collection)}</Text>
        <Text style={s.muted}>{caption.filter(Boolean).join("   ·   ")}</Text>
        {state !== "issued" && !!date && <Text style={s.muted}>{t("docs.requested")} · {date}</Text>}
      </View>
      <Text style={[s.status, { color }]}>
        {t("docs." + state)}
      </Text>
      <ChevronRight size={17} color="#898994" />
    </View>
  </MotionPressable>;
}

function DocumentDetail({ item, event, feed, pending }: { item: StudioDocument; event?: DashboardEvent; feed: DocumentFeed; pending?: React.RefObject<boolean> }) {
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const { wide } = useFlowLayout();
  const link = useOpenLink();
  const [retry, setRetry] = useState<"idle" | "busy" | "sent" | "error">("idle");
  const lock = useRef(false);
  const resend = async () => {
    if (lock.current || !item.invoiceId || !item.canRetry || item.collection !== "buyer") return;
    lock.current = true;
    if (pending) pending.current = true;
    setRetry("busy");
    try {
      await accountApi("/dashboard/invoicing/invoices/" + encodeURIComponent(item.invoiceId) + "/retry", { method: "POST" });
      setRetry("sent");
    } catch { setRetry("error"); }
    finally { if (pending) pending.current = false; }
    feed.refresh();
  };
  const credit = item.kind === "credit_note";
  const links = [
    ...(credit && (item.originalDocumentUrl || item.originalNumber) ? [{
      title: [item.originalSeries, item.originalNumber].filter(Boolean).join(" "), label: t("docs.original"),
      url: item.originalDocumentUrl, amount: undefined, state: "issued", Icon: ReceiptText,
    }] : []),
    { title: documentNumber(item), label: t(credit ? "docs.credit" : "docs.invoice"), url: item.documentUrl,
      amount: documentAmount(item.amountBani, language), state: documentStatus(item.status), Icon: FileText },
  ];
  return <View style={{ gap: wide ? 28 : 33 }}>
    {item.eventTitle && <View style={[s.cover, { minHeight: wide ? 165 : 190 }]}>
      <EventImage style={StyleSheet.absoluteFill} uri={event?.bannerUrl} fadeIn={false} fallback="neutral" />
      <LinearGradient style={StyleSheet.absoluteFill} colors={["#07070922", "#070709EB"]} />
      <PosterTitle title={item.eventTitle} size={wide ? 56 : 49} />
      {!!item.orderId && <Text style={s.muted}>{t("docs.order")} {item.orderId}</Text>}
    </View>}
    <Text style={s.section}>{t("docs.documents")}</Text>
    <View style={s.group}>
      {links.map(({ title, label, url, amount, state, Icon }) =>
        <MotionPressable key={label} accessibilityRole={url ? "link" : "text"} disabled={!url}
          style={[s.line, { gap: 14, paddingHorizontal: 15 }]} onPress={() => url && void link.open(url)}>
          <Icon color={c.green} size={20} />
          <View style={[s.line, s.row, { minHeight: wide ? 86 : 100 }]}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.name}>{title || label}</Text>
              <Text style={s.muted}>{label} · {t("docs." + state)}</Text>
              {!!url && <Text style={s.pink}>{t("docs.open")}</Text>}
            </View>
            {!!amount && <Text style={s.muted}>{amount}</Text>}
          </View>
        </MotionPressable>)}
    </View>
    <View style={{ gap: 8 }}>
      <Text style={s.muted}>{[documentProvider(item), item.status === "issued" ? t("docs.date") : t("docs.requested"),
        documentDate(item, language) || "—"].join("   ·   ")}</Text>
      {credit && !!item.originalDocumentUrl && <Text style={s.muted}>{t("docs.originalHint")}</Text>}
      {link.error && <Text style={s.muted}>{copy("feedback.loadFailed")}</Text>}
      {retry === "sent" && <Text style={s.muted}>{copy("invoicing.retryQueued")}</Text>}
      {retry === "error" && <Text style={s.muted}>{t("docs.retryFailed")}</Text>}
      {item.canRetry && item.invoiceId && item.collection === "buyer" && retry === "idle" &&
        <MotionPressable accessibilityRole="button" style={s.button} onPress={() => void resend()}>
          <Text style={s.name}>{copy("invoicing.retry")}</Text>
        </MotionPressable>}
      {retry === "busy" && <ActivityIndicator color={c.pink} />}
    </View>
  </View>;
}

export function FlowDocuments(props: Props) {
  const { user } = useAuth("account");
  if (!user || (user.role !== "organizer" && user.role !== "admin")) return <FlowBack onPress={props.exit} />;
  return <DocumentWorkspace key={JSON.stringify([user.id, user.role, props.onCollectionChange ? "inline" : props.collection])}
    {...props} />;
}

function DocumentWorkspace({ exit, preview, inline, active = true, dock, open, events, collection: initial, onCollectionChange, openCollection }: Props) {
  const { wide, desktop, top, bottom, pad, width, inset, height } = useFlowLayout();
  const phone = !useStudioDesktop();
  const { t, language } = useFlowText();
  const { copy } = usePreferences("copy");
  const [tab, selectTab] = useState(initial);
  const collection = inline && !onCollectionChange ? tab : initial;
  const [feeds] = useState(() => new Map<Collection | undefined, DocumentFeed>());
  if (!feeds.has(collection)) feeds.set(collection, new DocumentFeed(collection, (body, signal) =>
    accountApi<StudioDocumentPage>(STUDIO_DOCUMENTS_PATH, { method: "POST", body, signal })));
  const feed = feeds.get(collection)!;
  const { query, values, page, busy, error, providers, recent } = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getSnapshot);
  const list = useRef<ScrollViewInstance>(null);
  const opener = useRef<() => void>(null);
  const [id, select] = useState<string>();
  const retryPending = useRef(false);
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  const item = page?.items.find(doc => doc.id === id);
  const groups = documentFilters(language, collection, providers, values);
  const filtered = Object.keys(values).length > 0;
  const criteria = filtered || !!query.trim();
  const matched = t("docs.matched", { count: page?.total ?? 0 });
  const documentTitle = (doc: StudioDocument) =>
    [t(doc.kind === "credit_note" ? "docs.credit" : "docs.invoice"), documentNumber(doc)].join(" ");
  const heading = item ? documentTitle(item) : t("docs." + (collection ?? "title"));
  const subtitle = criteria && page ? matched : t("docs." + (collection ? collection + "Hint" : "hint"));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", state => setForeground(state === "active"));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (active && foreground) feed.refresh();
    return feed.stop;
  }, [feed, active, foreground]);
  useEffect(() => {
    if (!active || !foreground || busy || error || page?.nextCursor || (page?.items.length ?? 0) > 25 ||
      !page?.items.some(doc => documentStatus(doc.status) === "pending")) return;
    const timer = setTimeout(feed.refresh, 10000);
    return () => clearTimeout(timer);
  }, [active, foreground, feed, page, busy, error]);
  const reset = () => list.current?.scrollTo({ y: 0, animated: false });
  const search = (value: string) => { reset(); feed.search(value); };
  const filters = { values, groups, onApply: (next: typeof values) => { reset(); feed.apply(next); } };
  const goTo = (kind: Collection) => openCollection?.(kind);
  const footer = (label: string, Icon: LucideIcon, press: () => void) =>
    <MotionPressable accessibilityRole="button" style={[s.line, s.button]} testID="flow-documents-footer" onPress={press}>
      <Icon size={20} color={c.ink} /><Text style={s.name}>{t(label)}</Text>
    </MotionPressable>;
  const foot = wide ? bottom + (desktop ? 42 : 16) : inset + 5;
  const titleStyle = [s.title, wide && { fontSize: desktop ? 37 : 33, lineHeight: 47 }];
  const header = (back: () => void, title: string, hint: string) => <View style={studioHeader}>
    <SettingsBack onPress={back} />
    <View style={{ flex: 1, gap: 4 }}>
      <Text accessibilityRole="header" style={titleStyle}>{title}</Text>
      {!!hint && <Text style={[s.muted, wide && { fontSize: 15.5, lineHeight: 20 }]}>{hint}</Text>}
    </View>
  </View>;
  const recentVisible = !criteria && recent.length > 0;
  if (preview) {
    const Detail = wide ? AppSideMenu : AppModal;
    return <View>
      {page?.items.slice(0, 5).map((doc, index) =>
        <PhoneAccountRow key={doc.id} first={index === 0} testID={"flow-preview-" + doc.id} icon={ReceiptText}
          title={t(doc.kind === "credit_note" ? "docs.credit" : "docs.invoice") + " " + documentNumber(doc)}
          detail={doc.eventTitle || documentProvider(doc)} value={documentAmount(doc.amountBani, language)}
          onPress={() => select(doc.id)} />)}
      {error && <Pressable onPress={feed.refresh} accessibilityRole="button" style={s.notice}>
        <Text style={s.pink}>{t("docs.failed")} · {t("retry")}</Text>
      </Pressable>}
      {busy && !page && <ActivityIndicator style={s.notice} color={c.pink} />}
      {!error && page?.total === 0 && <Text style={[s.notice, s.muted]}>{t("docs.empty")}</Text>}
      {item && <Detail open title={heading} onClose={() => { if (!retryPending.current) select(undefined); }}>
        <DocumentDetail key={item.id} item={item} feed={feed} pending={retryPending} event={events?.find(e => e.id === item.eventId)} />
      </Detail>}
    </View>;
  }
  if (inline) {
    const labels = desktopLedger(language);
    const kind = width < 1000 ? "narrowInvoices" : "invoices";
    return <View style={{ flex:1 }} testID="flow-documents">
      <View style={[d.toolbar, { marginTop: 1 }]}>
        <View style={[d.line, { gap:3, flexWrap:"wrap" }]}>
          {[undefined, ...invoiceCollections].map(kind =>
            <Pressable key={kind || "all"} accessibilityRole="button" accessibilityState={{ selected:kind === collection }}
              testID={"flow-finance-" + (kind || "all")} onPress={() => {
                reset();
                if (onCollectionChange) onCollectionChange(kind);
                else selectTab(kind);
                select(undefined);
              }}
              style={{ minHeight:38, borderRadius:22, justifyContent:"center", paddingHorizontal:width < 1000 ? 10 : 18,
                backgroundColor:kind === collection ? "#27272C" : "transparent" }}>
              <Text style={kind === collection ? d.strong : d.cell}>{kind ? labels[kind] : labels.all}</Text>
            </Pressable>)}
          <Pressable accessibilityRole="button" accessibilityLabel={t("docs.refresh")} disabled={busy} onPress={feed.refresh}
            style={{ width:42,height:42,alignItems:"center",justifyContent:"center" }}>
            <RefreshCw size={15} color={c.muted} />
          </Pressable>
        </View>
        <View style={{ width:width < 1000 ? "100%" : 390, maxWidth:"100%" }}>
          <StudioFilters {...filters} title={t("docs.invoices")} query={query} onQueryChange={search} placeholder={labels.search}
            opener={opener} count={feed.count} onPreview={feed.previewCount} onRetry={feed.previewCount} onCancelPreview={feed.cancelPreview} />
        </View>
      </View>
      {filtered && <StudioFilterChips {...filters} wrap />}
      <ScrollView ref={list} testID="flow-documents-list" showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        style={{ flex:1 }} contentContainerStyle={{ paddingBottom:bottom+12, gap:12 }}>
        {recentVisible && <View style={[d.line, {flexWrap:"wrap"}]}>
          {recent.map(value => <MotionPressable key={value} accessibilityRole="button" style={s.plain} onPress={() => search(value)}>
            <Text style={d.cell}>{value}</Text></MotionPressable>)}
          <MotionPressable accessibilityRole="button" style={s.plain} onPress={feed.clearRecent}><Text style={s.pink}>{t("filter.clear")}</Text></MotionPressable>
        </View>}
        {error && <Pressable onPress={feed.refresh} accessibilityRole="button"><Text style={d.cell}>{t("docs.failed")} · {t("retry")}</Text></Pressable>}
        {!!page?.items.length && <View style={[d.panel,d.table]}>
          <LedgerRow kind={kind} cells={[t("docs.invoice"),labels.type,labels.event,t("docs.order"),labels.date,labels.status]} />
          {page.items.map(doc => {
            const status = documentStatus(doc.status);
            const number = documentNumber(doc) || documentAmount(doc.amountBani, language);
            return <LedgerRow kind={kind} key={doc.id} testID={"flow-document-" + doc.id}
              onPress={() => { feed.remember(); select(doc.id); }}
              color={status === "issued" ? "#50edcb" : status === "review" ? "#FF587c" : "#FFD080"}
              cells={[
                <View style={[d.line,width < 1000 && { gap:6 }]} key="invoice">
                  <ReceiptText color={c.pink} size={16} /><Text style={[d.strong, d.float]}>{number}</Text>
                </View>,
                labels[doc.collection] + (doc.kind === "credit_note" ? " · " + t("docs.credit") : ""),
                doc.eventTitle || doc.periodStart || doc.campaignPlan || "—", doc.orderId?.slice(0,8) || "—",
                documentDate(doc, language) || "—", t("docs." + status),
              ]} />;
          })}
        </View>}
        {busy && <ActivityIndicator color={c.pink} />}
        {!busy && !error && page?.total === 0 && <Text style={d.cell}>
          {t(page.unfilteredTotal ? "docs.noMatches" : collection === "commission" ? "docs.emptyMonth" : "docs.empty")}
        </Text>}
        {page?.nextCursor && !busy && <MotionPressable accessibilityRole="button" testID="flow-documents-more" style={s.button} onPress={feed.more}>
          <Text style={s.name}>{t("docs.more")}</Text>
        </MotionPressable>}
      </ScrollView>
      {item && <AppSideMenu open title={heading} onClose={() => { if (!retryPending.current) select(undefined); }}>
        <DocumentDetail key={item.id} item={item} feed={feed} pending={retryPending} event={events?.find(e => e.id === item.eventId)} />
      </AppSideMenu>}
    </View>;
  }
  const refresh = !busy && <MotionPressable accessibilityRole="button" onPress={feed.refresh} style={s.plain}>
    <Text style={s.pink}>{t(error ? "retry" : "docs.refresh")}</Text>
  </MotionPressable>;
  const clear = <MotionPressable accessibilityRole="button" style={s.plain} onPress={feed.clearRecent}>
    <Text style={s.pink}>{t("filter.clear")}</Text>
  </MotionPressable>;
  // Keep the list and its feed mounted under the document during an interactive Back.
  const other = invoiceCollections.filter(kind => kind !== collection);
  return <StudioPages<{ documentId?: string }> initial={{}} exit={exit}>
    {({ current, push, back }) => {
      const doc = current.documentId ? page?.items.find(row => row.id === current.documentId) : undefined;
      const entries = !current.documentId && page?.items.map((row, index) =>
        <DocumentLine key={row.id} item={row} first={index === 0} phone={phone}
          onPress={() => { feed.remember(); push({ documentId: row.id }); }} />);
      return <View style={{ flex: 1, backgroundColor: c.bg }} testID={current.documentId ? "flow-document-detail" : "flow-documents"}>
        <View style={{ flex: 1, paddingHorizontal: pad, paddingTop: top, paddingBottom: foot }}>
          {current.documentId ? <>
            {header(back, doc ? documentTitle(doc) : heading,
              doc && !doc.eventTitle && doc.orderId ? t("docs.order") + " " + doc.orderId : "")}
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 20 }} showsVerticalScrollIndicator={false}>
              {doc ? <DocumentDetail item={doc} feed={feed} event={events?.find(e => e.id === doc.eventId)} /> :
                <Text accessibilityLiveRegion="polite" style={s.muted}>{t("docs.failed")}</Text>}
            </ScrollView>
            {footer("docs.back", ChevronLeft, back)}
          </> : <>
            {header(back, heading, subtitle)}
            <StudioFilters {...filters} title={heading} query={query} onQueryChange={search}
              placeholder={t("docs." + (collection === "promotion" || collection === "commission" ? collection + "Search" : "search"))}
              opener={opener} count={feed.count} onPreview={feed.previewCount} onRetry={feed.previewCount} onCancelPreview={feed.cancelPreview} />
            {filtered && <View style={{ marginTop: 16 }}><StudioFilterChips {...filters} /></View>}
            <ScrollView ref={list} testID="flow-documents-list" showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={{ flex: 1 }}
              contentContainerStyle={{ paddingTop: 16, paddingBottom: 14 }}>
              {recentVisible && (phone ? <PhoneAccountGroup title={t("docs.searches")} action={clear}>
                {recent.map((value, i) => <PhoneAccountRow key={value} first={i === 0} testID={"flow-search-recent-" + i}
                  title={value} icon={Search} onPress={() => search(value)} />)}
              </PhoneAccountGroup> : <>
                <View style={[s.line, { justifyContent: "space-between" }]}>
                  <Text style={s.section}>{t("docs.searches")}</Text>
                  {clear}
                </View>
                {recent.map(value => <MotionPressable accessibilityRole="button" key={value} onPress={() => search(value)} style={[s.line, s.row]}>
                  <Search size={19} color={c.pink} /><Text style={s.name}>{value}</Text>
                </MotionPressable>)}
              </>)}
              {phone ? <PhoneAccountGroup live title={t(criteria ? "docs.documents" : "docs.recent")} action={refresh}>
                {entries}
              </PhoneAccountGroup> : <View style={[s.line, { justifyContent: "space-between", gap: 8, minHeight: 44, marginBottom: 7 }]}>
                <Text accessibilityLiveRegion="polite" style={s.section}>
                  {criteria ? wide && page ? matched : t("docs.documents") : t("docs.recent")}
                </Text>
                {refresh}
              </View>}
              {error && <Text style={s.muted}>{t("docs.failed")}</Text>}
              {!phone && entries}
              {busy && (!page || page.nextCursor) && <ActivityIndicator color={c.pink} />}
              {!error && page?.total === 0 && <View style={{ gap: 14, paddingVertical: 18 }}>
                <Text style={s.name}>{t(page.unfilteredTotal ? "docs.noMatches" : collection === "commission" ? "docs.emptyMonth" : "docs.empty")}</Text>
                {!page.unfilteredTotal && collection === "commission" && <Text style={s.muted}>{t("docs.previous")}</Text>}
              </View>}
              {page?.nextCursor && !busy && <MotionPressable accessibilityRole="button" testID="flow-documents-more" style={s.button} onPress={feed.more}>
                <Text style={s.name}>{t("docs.more")}</Text>
              </MotionPressable>}
              {!criteria && (phone ? <View style={{ marginTop: 16 }}>
                <PhoneAccountGroup title={t("docs.other")}>
                  {other.map((kind, i) => <PhoneAccountRow key={kind} first={i === 0} testID={"flow-documents-" + kind}
                    icon={collectionIcon(kind)} title={t("docs." + kind)} onPress={() => goTo(kind)} />)}
                </PhoneAccountGroup>
              </View> : <View style={{ gap: 19, marginTop: 33 }}>
                <Text style={s.section}>{t("docs.other")}</Text>
                <View style={[s.group, wide && { flexDirection: "row" }]}>
                  {other.map(kind => {
                    const Icon = collectionIcon(kind);
                    return <MotionPressable key={kind} testID={"flow-documents-" + kind} accessibilityRole="button" onPress={() => goTo(kind)}
                      style={[s.line, { gap: 14, minHeight: wide ? 66 : 56, paddingHorizontal: 16 }, wide && { flex: 1 }]}>
                      <Icon color={c.pink} size={20} /><Text style={[s.name, { flex: 1 }]}>{t("docs." + kind)}</Text>
                      <ChevronRight size={16} color={c.muted} />
                    </MotionPressable>;
                  })}
                </View>
              </View>)}
            </ScrollView>
            {filtered ? footer("docs.edit", SlidersHorizontal, () => opener.current?.()) :
              collection === "buyer" ? footer("docs.settings", Settings, () => open ? open("invoicing") : exit()) :
              collection === "promotion" && open ? footer("docs.promotionHint", Files, () => open("promotions")) :
              footer("docs.finance", ChevronLeft, back)}
          </>}
        </View>
        {wide && dock}
      </View>;
    }}
  </StudioPages>;
}

const s = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center" },
  title: { color: c.ink, fontSize: 23, lineHeight: 29, letterSpacing: -.92, fontWeight: "700" },
  section: { color: c.ink, fontSize: 19, lineHeight: 24, letterSpacing: -.8, fontWeight: "700", flexShrink: 1 },
  name: { color: c.ink, fontSize: 15.5, lineHeight: 20, fontWeight: "600", letterSpacing: -.45, flexShrink: 1 },
  muted: { color: c.muted, fontSize: 13, lineHeight: 17, letterSpacing: -.2, flexShrink: 1 },
  row: { flex: 1, minHeight: 48, borderBottomWidth: 1, borderColor: c.line, gap: 10, paddingVertical: 9 },
  documentIcon: { width: 42, height: 46, borderRadius: 13, backgroundColor: "#1C1C21", alignItems: "center", justifyContent: "center" },
  status: { fontWeight: "600", fontSize: 13, letterSpacing: -.24 },
  notice: { padding: 16 },
  plain: { minHeight: 44, justifyContent: "center", paddingHorizontal: 3 },
  pink: { color: "#FF3663", fontSize: 14, fontWeight: "600" },
  group: { backgroundColor: c.panel, borderRadius: 21, borderCurve: "continuous", borderWidth: 1, borderColor: c.line, overflow: "hidden" },
  cover: { overflow: "hidden", justifyContent: "flex-end", borderCurve: "continuous", borderRadius: 22, padding: 18, gap: 15 },
  button: { minHeight: 54, gap: 8, borderRadius: 28, paddingHorizontal: 18, justifyContent: "center", alignItems: "center", backgroundColor: "#24242A" },
});

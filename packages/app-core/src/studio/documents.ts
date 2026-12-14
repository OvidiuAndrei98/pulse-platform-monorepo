import { DISCOVERY_TIME_ZONE, productMidnight, productToday, shiftCalendarDay, validCalendarDay } from "../events/discoveryFilters";
import { isVisibleTransaction, orderTotalBani } from "../checkout/orderHistory";
import type { StudioDocument, StudioDocumentPage, StudioDocumentQuery } from "./finance";
import { normalizeStudioSearch, type StudioFilterGroup, type StudioFilterValues } from "./filters";

type Provider = StudioDocument["provider"];
export type Collection = StudioDocument["collection"];
export const invoiceCollections = ["buyer", "commission", "promotion"] as const satisfies readonly Collection[];

export function invoiceCollection(value: string | null) {
  return invoiceCollections.find(collection => collection === value);
}

export type DocumentCount = number | "loading" | "error";
export type ReadDocuments = (body: StudioDocumentQuery, signal: AbortSignal) => Promise<StudioDocumentPage>;

export function documentFilters(language: string, collection: Collection | undefined, providers: readonly Provider[],
  values: StudioFilterValues, today = productToday()): StudioFilterGroup[] {
  const ro = language.startsWith("ro");
  const all = { value: "", label: ro ? "Toate" : "All" };
  const previous = shiftCalendarDay(today.slice(0, 7) + "-01", -1);
  const name = (day: string) => {
    const month = new Date(day + "T12:00:00Z").toLocaleDateString(ro ? "ro-RO" : "en-GB", {
      timeZone: DISCOVERY_TIME_ZONE, month: "long", year: previous.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
    });
    return month.charAt(0).toUpperCase() + month.slice(1);
  };
  const range = values.period === "custom" && values.from && values.to ? values.from + " – " + values.to : undefined;
  const groups: StudioFilterGroup[] = [
    { key: "period", label: ro ? "Perioadă" : "Period", options: [
      { value: "", label: ro ? "Oricând" : "All time" }, { value: "month", label: name(today) },
      { value: "previous", label: name(previous) }, { value: "custom", label: range ?? (ro ? "Interval" : "Date range") },
    ] },
    { key: "state", label: ro ? "Stare" : "Status", options: [all,
      { value: "issued", label: ro ? "Emise" : "Issued" },
      { value: "pending", label: ro ? "În curs" : "Pending" },
      { value: "needs_review", label: ro ? "De verificat" : "Review" },
    ] },
  ];
  if (!collection || collection === "buyer") groups.push({
    key: "kind", label: ro ? "Tip document" : "Document type", options: [all,
      { value: "invoice", label: ro ? "Facturi" : "Invoices" },
      { value: "credit_note", label: ro ? "Stornări" : "Credit notes" },
    ],
  });
  if (providers.length || values.provider) groups.push({
    key: "provider", label: ro ? "Furnizor" : "Provider",
    options: [{ value: "", label: ro ? "Toți" : "All" }, ...["oblio", "smartbill"]
      .filter(id => values.provider === id || providers.some(provider => provider === id))
      .map(value => ({ value, label: value === "oblio" ? "Oblio" : "SmartBill" }))],
  });
  return groups;
}

export function studioPeriod(values: StudioFilterValues, today = productToday()) {
  const start = today.slice(0, 7) + "-01";
  switch (values.period) {
    case "month": return { from: start, until: shiftCalendarDay(start, 32).slice(0, 7) + "-01" };
    case "previous": return { from: shiftCalendarDay(start, -1).slice(0, 7) + "-01", until: start };
    case "custom":
      if (!validCalendarDay(values.from) || !validCalendarDay(values.to) || values.to < values.from) return null;
      return { from: values.from, until: shiftCalendarDay(values.to, 1) };
    default: return {};
  }
}

export function documentQuery(collection: Collection | undefined, query: string, values: StudioFilterValues,
  today = productToday()): StudioDocumentQuery | null {
  const period = studioPeriod(values, today);
  if (!period) return null;
  const body: StudioDocumentQuery = { ...period };
  if (collection) body.collection = collection;
  const term = query.trim().replace(/\s+/g, " ");
  if (term) body.query = term;
  if (values.state === "issued" || values.state === "pending" || values.state === "needs_review") body.state = values.state;
  if (values.kind === "invoice" || values.kind === "credit_note") body.kind = values.kind;
  if (values.provider === "oblio" || values.provider === "smartbill") body.provider = values.provider;
  return body;
}

type Revenue = { eventId: string; eventTitle: string; startTime: string };
type Refund = { eventId: string; eventTitle: string; updatedAt: string; orderId: string; operationStatus: string };

/** Transaction dates are unavailable for aggregate sales. Always label the event date and refund update date. */
export function financeFilters(language: string, rows: readonly (Revenue | Refund)[], refunds: boolean,
  values: StudioFilterValues, scoped = false, today = productToday()): StudioFilterGroup[] {
  const ro = language.startsWith("ro");
  const all = { value: "", label: ro ? "Toate" : "All" };
  const dates = documentFilters(language, undefined, [], values, today)[0]!;
  const groups = [{ ...dates, label: refunds ? ro ? "Ultima actualizare" : "Last updated" : ro ? "Data evenimentului" : "Event date" }];
  if (refunds) groups.push({ key: "state", label: ro ? "Stare" : "Status", options: [all,
    { value: "processing", label: ro ? "În procesare" : "Processing" },
    { value: "review", label: ro ? "De verificat" : "Review" },
  ] });
  if (!scoped && rows.length) {
    const options = new Map<string, string>();
    for (const row of rows) {
      const day = "startTime" in row && Number.isFinite(Date.parse(row.startTime)) ? productToday(new Date(row.startTime)) : undefined;
      options.set(row.eventId, [row.eventTitle, day].filter(Boolean).join(" · "));
    }
    const labels = new Map<string, number>();
    for (const name of options.values()) labels.set(name, (labels.get(name) ?? 0) + 1);
    groups.push({ key: "eventId", label: ro ? "Eveniment" : "Event", options: [all, ...[...options].map(([value, name]) =>
      ({ value, label: labels.get(name) === 1 ? name : name + " · " + value.slice(0, 8) }))] });
  }
  return groups;
}

export function reviewState(row: Refund) {
  return ["pending", "processing", "stripe_pending"].includes(row.operationStatus) ? "processing" : "review";
}

export function filterFinance<T extends Revenue | Refund>(rows: readonly T[], query: string, values: StudioFilterValues,
  eventId?: string, today = productToday()): T[] {
  const range = studioPeriod(values, today);
  if (!range) return [];
  const from = range.from ? Date.parse(productMidnight(range.from)) : -Infinity;
  const until = range.until ? Date.parse(productMidnight(range.until)) : Infinity;
  const term = normalizeStudioSearch(query);
  return rows.filter(row => {
    if (eventId && row.eventId !== eventId || values.eventId && row.eventId !== values.eventId) return false;
    if ("orderId" in row && values.state && reviewState(row) !== values.state) return false;
    const at = Date.parse("startTime" in row ? row.startTime : row.updatedAt);
    if (values.period && !(at >= from && at < until)) return false;
    return !term || [row.eventTitle, row.eventId, "orderId" in row ? row.orderId : ""]
      .some(value => normalizeStudioSearch(value).includes(term));
  });
}

type PersonalOrder = Revenue & {
  id: string; status: string; paymentAttemptedAt?: string; orderTotalBani?: number; paidTotalBani: number; refundedAmountBani: number;
};
type PersonalTicket = Revenue & { id: string; orderId?: string; ticketTypeName: string };
const purchaseState = (order: PersonalOrder) => {
  if (order.status === "refunded" || order.refundedAmountBani > 0) return "refunded";
  if (order.status === "completed") return orderTotalBani(order) ? "paid" : "free";
  return ["failed", "canceled"].includes(order.status) ? "failed" : "pending";
};

export function purchaseFilters(language: string, orders: readonly PersonalOrder[], values: StudioFilterValues): StudioFilterGroup[] {
  const ro = language.startsWith("ro");
  const filters = [
    { value: "paid", label: ro ? "Plătite" : "Paid" },
    { value: "refunded", label: ro ? "Rambursate" : "Refunded" },
    { value: "free", label: ro ? "Gratuite" : "Free" },
    { value: "failed", label: ro ? "Eșuate sau anulate" : "Failed or canceled" },
    { value: "pending", label: ro ? "Neconfirmate" : "Unconfirmed" },
  ];
  const groups: StudioFilterGroup[] = [];
  const available = new Set<string>(orders.filter(isVisibleTransaction).map(purchaseState));
  const states = filters.filter(option => available.has(option.value) || option.value === values.state);
  if (states.length) groups.push({ key: "state", label: ro ? "Starea comenzii" : "Order status",
    options: [{ value: "", label: ro ? "Toate" : "All" }, ...states] });
  const custom = values.period === "custom" && values.from && values.to ? values.from + " – " + values.to : undefined;
  groups.push({ key: "period", label: ro ? "Data evenimentului" : "Event date", options: [
    { value: "", label: ro ? "Toate datele" : "All dates" },
    { value: "upcoming", label: ro ? "Viitoare" : "Upcoming" },
    { value: "past", label: ro ? "Trecute" : "Past" },
    { value: "custom", label: custom ?? (ro ? "Interval" : "Date range") },
  ] });
  return groups;
}

/** Match only personal transactions and tickets. Never infer ownership from a shared event title or edition. */
export function filterPurchases<T extends PersonalTicket, O extends PersonalOrder>(
  tickets: readonly T[], orders: readonly O[], query: string, values: StudioFilterValues, today = productToday(),
) {
  const range = studioPeriod(values, today);
  const midnight = Date.parse(productMidnight(today));
  const lower = values.period === "upcoming" ? midnight : range?.from ? Date.parse(productMidnight(range.from)) : -Infinity;
  const upper = values.period === "past" ? midnight : range?.until ? Date.parse(productMidnight(range.until)) : Infinity;
  const term = normalizeStudioSearch(query);
  const matches = (item: PersonalOrder | PersonalTicket) => {
    if (!range) return false;
    const when = Date.parse(item.startTime);
    if (values.period && !(when >= lower && when < upper)) return false;
    return !term || [item.eventTitle, item.eventId, item.id, ...("ticketTypeName" in item ? [item.ticketTypeName, item.orderId ?? ""] : [])]
      .some(value => normalizeStudioSearch(value).includes(term));
  };
  const mine = orders.filter(isVisibleTransaction);
  const byId = new Map(mine.map(order => [order.id, order]));
  const stateMatches = (order?: O) => !values.state || !!order && purchaseState(order) === values.state;
  const orderFor = (ticket: T) => {
    const candidate = ticket.orderId ? byId.get(ticket.orderId) : undefined;
    return candidate?.eventId === ticket.eventId ? candidate : undefined;
  };
  const matchingTickets = tickets.filter(ticket => matches(ticket) && stateMatches(orderFor(ticket)));
  const matchingOrders = mine.filter(order => matches(order) && stateMatches(order));
  const featuredOrder = matchingOrders.length === 1 && matchingTickets.length &&
    matchingTickets.every(ticket => orderFor(ticket) === matchingOrders[0]) ? matchingOrders[0] : undefined;
  return {
    tickets: matchingTickets,
    orders: matchingOrders,
    featuredOrder,
    count: matchingTickets.length + (featuredOrder ? 0 : matchingOrders.length),
  };
}

export function documentNumber(item: Pick<StudioDocument, "series" | "number">) {
  return [item.series, item.number].filter(Boolean).join(" ");
}

export function documentStatus(status: StudioDocument["status"]) {
  return status === "issued" ? "issued" : status === "failed" || status === "needs_review" ? "review" : "pending";
}

export function documentDate(item: StudioDocument, language: string) {
  const timestamp = item.status === "issued" ? item.issuedAt : item.createdAt;
  if (!timestamp || !Number.isFinite(Date.parse(timestamp))) return "";
  return new Date(timestamp).toLocaleDateString(language.startsWith("ro") ? "ro-RO" : "en-GB",
    { day: "numeric", month: "short", year: "numeric", timeZone: DISCOVERY_TIME_ZONE });
}

export function documentAmount(amountBani: number, language: string) {
  return (amountBani / 100).toLocaleString(language.startsWith("ro") ? "ro-RO" : "en-GB", {
    minimumFractionDigits: amountBani % 100 ? 2 : 0, maximumFractionDigits: 2,
  }) + " RON";
}

type Snapshot = {
  query: string;
  values: StudioFilterValues;
  page?: StudioDocumentPage;
  providers: readonly Provider[];
  recent: readonly string[];
  busy: boolean;
  error: boolean;
  preview?: { key: string; total: DocumentCount };
};

/** One instance for each mounted (account, role, collection) list. No persisted search terms or shared document cache. */
export class DocumentFeed {
  private snapshot: Snapshot = { query: "", values: {}, providers: [], recent: [], busy: true, error: false };
  private readonly subscribers = new Set<() => void>();
  private current?: AbortController;
  private preview?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  private countTimer?: ReturnType<typeof setTimeout>;
  constructor(readonly collection: Collection | undefined, private readonly read: ReadDocuments) {}
  getSnapshot = () => this.snapshot;
  subscribe = (notify: () => void) => {
    this.subscribers.add(notify);
    return () => { this.subscribers.delete(notify); };
  };
  private update(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.subscribers.forEach(notify => notify());
  }
  private denied(error: unknown, key?: string) {
    const status = (error as { status?: number } | null)?.status;
    if (status !== 401 && status !== 403 && status !== 404) return false;
    this.stop();
    this.update({ query: "", values: {}, busy: false, error: true, page: undefined, providers: [], recent: [],
      preview: key ? { key, total: "error" } : undefined });
    return true;
  }
  stop = () => {
    clearTimeout(this.timer);
    this.current?.abort();
    this.cancelPreview();
  };
  cancelPreview = () => {
    clearTimeout(this.countTimer);
    this.preview?.abort();
  };
  search = (value: string) => {
    const query = Array.from(value).slice(0, 160).join("");
    if (query === this.snapshot.query) return;
    this.stop();
    this.update({ query, page: undefined, preview: undefined, error: false, busy: true });
    this.timer = setTimeout(this.refresh, 250);
  };
  apply = (values: StudioFilterValues) => {
    if (!studioPeriod(values)) return;
    this.stop();
    this.update({ values, page: undefined, preview: undefined });
    this.refresh();
  };
  remember = () => {
    const term = this.snapshot.query.trim();
    if (!term || !this.snapshot.page?.total) return;
    const different = this.snapshot.recent.filter(q => normalizeStudioSearch(q) !== normalizeStudioSearch(term));
    this.update({ recent: [term, ...different].slice(0, 5) });
  };
  clearRecent = () => this.update({ recent: [] });
  refresh = () => { void this.load(); };
  more = () => {
    const { page, busy } = this.snapshot;
    if (page?.nextCursor && !busy) void this.load(page.nextCursor);
  };
  private async load(cursor?: string) {
    clearTimeout(this.timer);
    this.current?.abort();
    const { signal } = this.current = new AbortController();
    const { query, values, page } = this.snapshot;
    const body = documentQuery(this.collection, query, values);
    if (!body) return;
    this.update({ busy: true, error: false });
    try {
      // Revalidate the previously visible depth when returning from an external invoice.
      // The service accepts at most 100 records per request.
      const depth = cursor ? 25 : Math.max(25, page?.items.length ?? 0);
      let result = await this.read({ ...body, cursor, limit: Math.min(100, depth) }, signal);
      if (signal.aborted) return;
      const rows = cursor && page ? [...page.items, ...result.items] : [...result.items];
      while (!cursor && rows.length < depth && (page?.items.length ?? 0) > 100 && result.nextCursor && result.items.length) {
        const next = result.nextCursor;
        result = await this.read({ ...body, cursor: next, limit: Math.min(100, depth - rows.length) }, signal);
        if (signal.aborted) return;
        rows.push(...result.items);
        if (result.nextCursor === next) break;
      }
      const items = [...new Map(rows.map(item => [[item.collection, item.kind, item.id].join("/"), item])).values()];
      this.update({ page: { ...result, items }, providers: result.providers, busy: false });
    } catch (error) {
      if (!signal.aborted && !this.denied(error)) this.update({ error: true, busy: false, page });
    }
  }
  count = (values: StudioFilterValues): DocumentCount => {
    const { preview } = this.snapshot;
    if (!studioPeriod(values)) return 0;
    return preview?.key === JSON.stringify(values) ? preview.total : "loading";
  };
  previewCount = (values: StudioFilterValues) => {
    this.cancelPreview();
    const body = documentQuery(this.collection, this.snapshot.query, values);
    if (!body) return;
    const key = JSON.stringify(values);
    const { signal } = this.preview = new AbortController();
    this.update({ preview: { key, total: "loading" } });
    this.countTimer = setTimeout(async () => {
      try {
        const { total } = await this.read({ ...body, countOnly: true }, signal);
        if (!signal.aborted) this.update({ preview: { key, total } });
      } catch (error) {
        if (!signal.aborted && !this.denied(error, key)) this.update({ preview: { key, total: "error" } });
      }
    }, 250);
  };
}

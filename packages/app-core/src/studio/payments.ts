import type { components, paths } from "@packages/api-client/schema";
import { DISCOVERY_TIME_ZONE } from "../events/discoveryFilters";
import { translate } from "../i18n/translate";
import { financeFilters, studioPeriod, type DocumentCount } from "./documents";
import { refundReviewNotice, type RefundAction } from "./finance";
import type { StudioFilterValues } from "./filters";

export const STUDIO_PAYMENTS_PATH = "/dashboard/finance/payments/search" satisfies keyof paths;
export const PAYMENT_PAGE_SIZE = 25;
export type StudioPayment = components["schemas"]["StudioPayment"];
type Query = components["schemas"]["StudioPaymentQuery"];
export type StudioPaymentPage = components["schemas"]["StudioPaymentPage"];
type Page = StudioPaymentPage;
export type PaymentReader = (body: Query, signal: AbortSignal) => Promise<Page>;

export function paymentCopy(language: string) {
  return language.startsWith("ro") ? {
    title: "Plăți", all: "Toate plățile", attention: "Rambursări de verificat", event: "Eveniment", order: "Comandă",
    date: "Data plății", updated: "Ultima actualizare", status: "Stare", amount: "Sumă", details: "Detalii plată",
    search: "Eveniment sau ID comandă", empty: "Nu există plăți pentru bilete.", clear: "Nu ai rambursări de verificat.", failed: "Nu am putut încărca plățile.",
    previous: "Pagina anterioară", next: "Pagina următoare", of: "din", fee: "Comision SPOTTR",
    refunded: "Rambursată", processing: "În procesare", review: "De verificat", partial: "Rambursată parțial", paid: "Plătită",
    tickets: "Bilete", refund: "Rambursare", test: "Test", total: "Total plătit", id: "ID comandă",
    refundedAmount: "Sumă rambursată", balance: "Sumă rămasă", unknown: "Neconfirmată", issue: "Eroare", buyer: "Cumpărător",
  } : {
    title: "Payments", all: "All payments", attention: "Refunds to review", event: "Event", order: "Order",
    date: "Payment date", updated: "Last updated", status: "Status", amount: "Amount", details: "Payment details",
    search: "Event or order ID", empty: "No ticket payments yet.", clear: "No refunds need review.", failed: "Couldn’t load payments.",
    previous: "Previous page", next: "Next page", of: "of", fee: "SPOTTR fee",
    refunded: "Refunded", processing: "Processing", review: "Needs review", partial: "Partially refunded", paid: "Paid",
    tickets: "Tickets", refund: "Refund", test: "Test", total: "Total paid", id: "Order ID",
    refundedAmount: "Refunded amount", balance: "Remaining amount", unknown: "Unconfirmed", issue: "Error", buyer: "Buyer",
  };
}

export function needsReview(state?: string) {
  return state === "attention" || state === "review" || state === "processing";
}

export function paymentFilters(language: string, events: readonly { eventId: string; eventTitle: string; startTime: string }[],
  values: StudioFilterValues, reviewing: boolean, scoped = false) {
  const copy = paymentCopy(language);
  const groups = financeFilters(language, events, true, values, scoped);
  groups[0]!.label = reviewing ? copy.updated : copy.date;
  if (!reviewing) groups[1]!.options = (["", "paid", "refunded", "partial"] as const)
    .map(value => ({ value, label: copy[value || "all"] }));
  return groups;
}

export function paymentDate(iso: string, language: string) {
  const at = new Date(iso);
  if (!Number.isFinite(+at)) return "—";
  return at.toLocaleString(language.startsWith("ro") ? "ro-RO" : "en-GB", {
    timeZone: DISCOVERY_TIME_ZONE, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function paymentFields(item: StudioPayment, language: string) {
  const copy = paymentCopy(language);
  const money = (value: number) => (value / 100).toLocaleString(language.startsWith("ro") ? "ro-RO" : "en-GB",
    { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " RON";
  const known = item.status !== "refunded" || item.refundedAmountBani === item.customerTotalBani;
  const requested = item.operationStatus === "requested";
  // This is only an entry to the live quote. The server decides eligibility.
  const refundAction: RefundAction = item.stripeRefundStatus !== "none" || item.refundedAmountBani !== 0 ? "details"
    : requested ? "approve" : item.status === "paid" ? "start" : "details";
  const review = needsReview(item.status);
  const refund = item.status !== "paid" && !requested;
  const facts = [
    [copy.date, paymentDate(item.purchasedAt, language)],
    [copy.tickets, String(item.ticketCount)],
    ...(item.buyerEmail ? [[copy.buyer, item.buyerEmail]] : []),
    [copy.fee, money(item.platformFeeBani)],
  ];
  if (refund || requested) facts.push([copy.updated, paymentDate(item.updatedAt, language)]);
  if (refund) facts.push(
    [copy.refundedAmount, known ? money(item.refundedAmountBani) : copy.unknown],
    [copy.balance, known ? money(Math.max(0, item.customerTotalBani - item.refundedAmountBani)) : copy.unknown]);
  return { facts, refund, refundAction, amount: money(item.customerTotalBani), shortId: item.orderId.slice(0, 8).toUpperCase(),
    canReconcile: review && !requested, reviewNotice: review ? refundReviewNotice(item) : undefined,
    status: requested ? translate(language.startsWith("ro") ? "ro" : "en", "refundAttention.rescheduled") : copy[item.status],
    color: item.status === "paid" ? "#55E4BE" : review ? "#FFC384" : "#B9B9C4" };
}

type Snapshot = {
  query: string; values: StudioFilterValues; reviewing: boolean; busy: boolean; error: boolean;
  orderTotal?: number; page?: Page; index: number; total?: number; preview?: { key: string; count: DocumentCount };
};

// Per account and event. Keep only the current page and a stack of opaque boundaries.
export class PaymentFeed {
  private snapshot: Snapshot = { query: "", values: {}, reviewing: false, busy: true, error: false, index: 0 };
  private readonly subscribers = new Set<() => void>();
  private cursors: string[] = [];
  private current?: AbortController;
  private preview?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  private countTimer?: ReturnType<typeof setTimeout>;
  constructor(private readonly read: PaymentReader, private readonly eventId?: string, private readonly orderView = false) {}
  get pageSize() { return this.orderView ? 7 : PAYMENT_PAGE_SIZE; }
  currentQuery = () => this.body(this.snapshot.values);
  getSnapshot = () => this.snapshot;
  subscribe = (notify: () => void) => {
    this.subscribers.add(notify);
    return () => { this.subscribers.delete(notify); };
  };
  private update(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.subscribers.forEach(notify => notify());
  }
  cancelPreview = () => {
    this.preview?.abort();
    clearTimeout(this.countTimer);
  };
  stop = () => {
    this.current?.abort();
    clearTimeout(this.timer);
    this.cancelPreview();
  };
  private body(values: StudioFilterValues): Query {
    const orderFilters = this.orderView ? {
      orderView: true, ticketTypeId: values.ticketTypeId || undefined, access: values.access as Query["access"] || undefined,
    } : {};
    return { ...orderFilters, ...studioPeriod(values), query: this.snapshot.query.trim() || undefined,
      state: (values.state || (this.snapshot.reviewing ? "attention" : undefined)) as Query["state"],
      eventId: this.eventId || values.eventId || undefined };
  }
  private reset(query: string, values: StudioFilterValues, reviewing = this.snapshot.reviewing) {
    this.stop();
    this.cursors = [];
    this.update({ query, values, reviewing, page: undefined, total: undefined, index: 0, busy: true, error: false, preview: undefined });
  }
  showReview = (reviewing: boolean) => {
    if (reviewing === this.snapshot.reviewing) return;
    const values = { ...this.snapshot.values };
    delete values.state;
    this.reset(this.snapshot.query, values, reviewing);
    this.refresh();
  };
  search = (value: string) => {
    const query = Array.from(value).slice(0, 160).join("");
    if (query === this.snapshot.query) return;
    this.reset(query, this.snapshot.values);
    this.timer = setTimeout(this.refresh, 300);
  };
  apply = (values: StudioFilterValues) => {
    if (!studioPeriod(values)) return;
    this.reset(this.snapshot.query, values);
    this.refresh();
  };
  filterOrders = (ticketTypeId: string) => {
    this.reset("", { ticketTypeId });
    this.refresh();
  };
  clear = () => {
    this.reset("", {});
    this.refresh();
  };
  refresh = () => { void this.load(this.snapshot.index); };
  next = () => {
    if (!this.snapshot.busy && this.snapshot.page?.nextCursor) void this.load(this.snapshot.index + 1);
  };
  previous = () => {
    if (!this.snapshot.busy && this.snapshot.index) void this.load(this.snapshot.index - 1);
  };
  private async load(index: number) {
    this.stop();
    const { signal } = this.current = new AbortController();
    const { values, page, total } = this.snapshot;
    const cursor = index > this.snapshot.index ? page?.nextCursor : this.cursors[index - 1];
    this.update({ busy: true, error: false, preview: undefined });
    try {
      const result = await this.read({ ...this.body(values), cursor, limit: this.pageSize }, signal);
      if (signal.aborted) return;
      if (!Array.isArray(result?.items) || result.items.length > this.pageSize) throw new Error("Invalid payment page");
      if (index && !result.items.length) { void this.load(0); return; }
      this.cursors.length = index;
      if (cursor) this.cursors[index - 1] = cursor;
      if (this.orderView && !this.snapshot.query.trim() && !Object.keys(values).length && result.total !== undefined) {
        this.snapshot = { ...this.snapshot, orderTotal: result.total };
      }
      this.update({ page: result, total: result.total ?? total, index, busy: false });
    } catch {
      if (!signal.aborted) this.update({ page: undefined, total: index ? total : undefined, busy: false, error: true });
    }
  }
  count = (values: StudioFilterValues): DocumentCount => {
    const key = JSON.stringify(values);
    const { preview, total } = this.snapshot;
    if (key === JSON.stringify(this.snapshot.values) && total !== undefined) return total;
    return preview?.key === key ? preview.count : "loading";
  };
  previewCount = (values: StudioFilterValues) => {
    this.cancelPreview();
    if (!studioPeriod(values) || typeof this.count(values) === "number") return;
    const key = JSON.stringify(values);
    const { signal } = this.preview = new AbortController();
    this.update({ preview: { key, count: "loading" } });
    this.countTimer = setTimeout(async () => {
      try {
        const { total } = await this.read({ ...this.body(values), countOnly: true }, signal);
        if (!signal.aborted) this.update({ preview: { key, count: total ?? "error" } });
      } catch (error) {
        if (signal.aborted) return;
        const denied = [401,403,404].includes((error as { status?: number })?.status ?? 0);
        if (denied) { this.stop(); this.update({ page: undefined, error: true, total: undefined, busy: false }); }
        this.update({ preview: { key, count: "error" } });
      }
    }, 250);
  };
}

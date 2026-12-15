import type { components } from "@packages/api-client/schema";
import { paymentCopy, paymentDate, paymentFields, type PaymentReader, type StudioPayment } from "./payments";
import type { StudioFilterGroup } from "./filters";
import type { StudioOperations } from "./operations";

type TicketType = Pick<
  components["schemas"]["TicketTypeResponse"],
  "id" | "name" | "priceRon" | "capacity" | "ticketsSold"
>;
export type OrderEvent = { id: string; title: string; ticketTypes?: readonly TicketType[] | null };

export function orderCopy(language: string) {
  const ro = language.startsWith("ro");
  const p = paymentCopy(language);
  return {
    ...p,
    ro,
    title: ro ? "Bilete și comenzi" : "Tickets and orders",
    orders: ro ? "Comenzi" : "Orders",
    showOrders: (count: number) => (ro ? "Arată " : "Show ") + orderCount(count, ro),
    types: ro ? "Tipuri de bilete" : "Ticket types",
    buyer: ro ? "Cumpărător" : "Buyer",
    search: ro ? "Caută după nume sau numărul comenzii" : "Search by name or order number",
    compact: ro ? "Nume sau ID" : "Name or ID",
    export: ro ? "Exportă" : "Export",
    download: ro ? "Exportă comenzile" : "Export orders",
    exportFailed: ro
      ? "Exportul nu a putut fi finalizat. Încearcă din nou."
      : "Couldn't export orders. Please try again.",
    type: ro ? "Tip de bilet" : "Ticket type",
    pay: ro ? "Plată" : "Payment",
    access: ro ? "Acces" : "Admission",
    valid: ro ? "Validate" : "Checked in",
    value: ro ? "Valoare bilete" : "Ticket value",
    unit: ro ? "bilet" : "ticket",
    ticket: ro ? "Bilet" : "Ticket",
    currency: ro ? "lei" : "RON",
    checked: ro ? "Validat" : "Checked in",
    waiting: ro ? "Nevalidat" : "Not checked in",
    void: ro ? "Anulat" : "Cancelled",
    noSales: ro ? "Nicio vânzare" : "No sales",
    sale: ro ? "Bilete vândute" : "Tickets sold",
    sold: ro ? "vândute" : "sold",
    available: ro ? "Disponibile" : "Available",
    soldOut: ro ? "Epuizat" : "Sold out",
    see: ro ? "Vezi comenzile" : "View orders",
    invites: ro ? "Invitații" : "Invitations",
    issued: ro ? "emise" : "issued",
    scanned: ro ? "validate" : "checked in",
    edit: ro ? "Editează tipurile" : "Edit ticket types",
    people: ro ? "Participanți" : "Attendees",
    empty: ro ? "Încă nu ai comenzi" : "No orders yet",
    noMatch: ro ? "Nicio comandă găsită" : "No matching orders",
    clear: ro ? "Șterge căutarea și filtrele" : "Clear search and filters",
    seeTypes: ro ? "Vezi tipurile de bilete" : "View ticket types",
    noTypes: ro ? "Nu ai tipuri de bilete." : "No ticket types yet.",
    start: ro ? "Pregătește rambursarea" : "Prepare refund",
    discount: ro ? "Reducere" : "Discount",
    filters: ro ? "Filtre" : "Filters",
    booked: ro ? "Rezervată" : "Booked",
    orderTitle: ro ? "Comanda" : "Order",
    failed: ro ? "Nu am putut încărca comenzile." : "Couldn't load orders.",
  };
}

export function orderFilters(language: string, event: OrderEvent): StudioFilterGroup[] {
  const c = orderCopy(language);
  const any = { value: "", label: c.ro ? "Toate" : "All" };
  return [
    {
      key: "ticketTypeId",
      label: c.type,
      options: [any, ...(event.ticketTypes ?? []).map((t) => ({ value: t.id, label: t.name }))],
    },
    {
      key: "state",
      label: c.pay,
      options: [
        any,
        ...(["paid", "booked", "refunded", "partial", "processing", "review"] as const).map((value) => ({
          value,
          label: c[value],
        })),
      ],
    },
    {
      key: "access",
      label: c.access,
      options: [
        any,
        { value: "unused", label: c.ro ? "Fără intrări" : "None checked in" },
        { value: "partial", label: c.ro ? "Parțial" : "Some checked in" },
        { value: "full", label: c.ro ? "Toate validate" : "All checked in" },
      ],
    },
  ];
}

function format(n: number, ro: boolean) {
  return n.toLocaleString(ro ? "ro-RO" : "en-GB", { maximumFractionDigits: 2 });
}

export function orderStock(event: OrderEvent, data: StudioOperations | undefined, language: string) {
  const c = orderCopy(language);
  const scans = data?.eventId === event.id ? data.scans : undefined;
  const types = (event.ticketTypes ?? []).map((t) => {
    const stats = scans?.byType?.find((item) => item.ticketTypeId === t.id);
    const sold = scans?.byType ? (stats?.sold ?? 0) : t.ticketsSold;
    const left = sold == null ? undefined : Math.max(0, t.capacity - sold);
    const count = scans?.byType ? (stats?.validated ?? 0) : undefined;
    return {
      id: t.id,
      name: t.name,
      price: format(t.priceRon, c.ro) + " " + c.currency,
      sold,
      capacity: t.capacity,
      left,
      percent: sold && t.capacity ? Math.min(100, Math.round((100 * sold) / t.capacity)) : 0,
      stock:
        left == null
          ? "—"
          : left === 0
            ? c.soldOut
            : left + " " + (c.ro ? (left === 1 ? "disponibil" : "disponibile") : "available"),
      checked:
        sold === 0 ? c.noSales : count == null ? "—" : count + " " + (c.ro && count === 1 ? "validat" : c.scanned),
    };
  });
  const sum = (key: "sold" | "left" | "capacity") =>
    types.some((t) => t[key] == null)
      ? "—"
      : format(
          types.reduce((n, t) => n + (t[key] ?? 0), 0),
          c.ro,
        );
  const revenue = scans && data?.totalRevenueBani;
  const summary = [
    { label: c.sale, value: sum("sold"), suffix: "/ " + sum("capacity") },
    { label: c.available, value: sum("left"), suffix: "" },
    {
      label: c.value,
      value: revenue == null ? "—" : format(revenue / 100, c.ro),
      suffix: revenue == null ? "" : c.currency,
    },
  ];
  const invites = scans?.invitations;
  return {
    types,
    summary,
    invitations: invites ? invites.issued + " " + c.issued + " · " + invites.used + " " + c.scanned : "—",
  };
}

export function orderFields(item: StudioPayment, language: string) {
  const c = orderCopy(language);
  const payment = paymentFields(item, language);
  const money = (bani?: number) => (bani == null ? "—" : format(bani / 100, c.ro) + " " + c.currency);
  const lines = item.lines ?? [];
  const tickets = lines.flatMap((line) => line.validations.map((checked) => ({ name: line.name, checked })));
  const used = tickets.filter((t) => t.checked).length;
  const count = item.ticketCount;
  const cancelled = item.status === "refunded";
  const complete = tickets.length === count && count > 0;
  const name = item.buyerName?.trim() || c.buyer;
  const booked = item.customerTotalBani === 0 && item.status === "paid";
  const discount =
    lines.reduce((n, line) => n + line.quantity * line.unitPriceRon * 100, 0) - (item.ticketValueBani ?? 0);
  const action = payment.refundAction;
  return {
    name,
    id: "#" + payment.shortId,
    date: paymentDate(item.purchasedAt, language),
    initials: name
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => Array.from(s)[0])
      .join("")
      .toUpperCase(),
    status: booked ? c.booked : payment.status,
    paid: item.status === "paid",
    tickets,
    used,
    complete,
    cancelled,
    all: complete && count === used && !cancelled,
    checked: cancelled || !complete ? "—" : used + " / " + count,
    value: money(item.ticketValueBani),
    discount: item.ticketValueBani != null && discount > 0 ? money(discount) : undefined,
    refunded: payment.refund
      ? cancelled && item.refundedAmountBani !== item.customerTotalBani
        ? c.unknown
        : money(item.refundedAmountBani)
      : undefined,
    kind:
      lines.map((line) => line.quantity + " × " + line.name).join(" · ") ||
      String(count) + " " + c.tickets.toLowerCase(),
    lines: lines.map((line) => ({
      label: line.quantity + " × " + line.name,
      price: money(line.unitPriceRon * 100) + " / " + c.unit,
    })),
    action: !booked && (action !== "start" || (complete && !used)) ? action : undefined,
  };
}

export function orderRange(index: number, size: number, total: number, language: string) {
  const c = orderCopy(language);
  const range = total > size ? index * size + 1 + "–" + Math.min(total, (index + 1) * size) + " " + c.of + " " : "";
  return range + orderCount(total, c.ro);
}

function orderCount(total: number, ro: boolean) {
  if (!ro) return total === 1 ? "1 order" : total + " orders";
  if (total === 1) return "1 comandă";
  const withDe = total > 0 && (total % 100 >= 20 || total % 100 === 0);
  return total + (withDe ? " de comenzi" : " comenzi");
}

// Always quote cells and neutralize spreadsheet formulas, including leading control characters.
function csvRow(cells: string[]) {
  return cells
    .map((value) => {
      const clean = value.replace(/[\u0000-\u001f]/g, " ").trim();
      return '"' + (/^[=+@-]/.test(clean) ? "'" : "") + clean.replace(/"/g, '""') + '"';
    })
    .join(",");
}

export async function exportOrders(
  read: PaymentReader,
  query: components["schemas"]["StudioPaymentQuery"],
  language: string,
  signal: AbortSignal,
) {
  if (!query.eventId || !query.orderView) throw new Error("Missing event");
  const c = orderCopy(language);
  const rows = [csvRow([c.id, c.date, c.buyer, c.tickets, c.value, c.valid, c.pay])];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await read({ ...query, cursor, limit: 50 }, signal);
    if (signal.aborted || (page.nextCursor && !page.items.length)) throw new Error("Export interrupted");
    for (const item of page.items) {
      if (item.eventId !== query.eventId || seen.has(item.orderId) || item.ticketValueBani == null)
        throw new Error("Invalid order page");
      seen.add(item.orderId);
      const f = orderFields(item, language);
      rows.push(csvRow([item.orderId, f.date, f.name, f.kind, f.value, f.checked, f.status]));
    }
    cursor = page.nextCursor;
  } while (cursor);
  return "\ufeff" + rows.join("\r\n");
}

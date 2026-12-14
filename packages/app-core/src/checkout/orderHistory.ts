type OrderSummary = { status: string; invoiceRequested: boolean; orderTotalBani?: number; paidTotalBani: number };

export function rescheduledDate(value: string, language: string) {
  return new Date(value).toLocaleDateString(language.startsWith("ro") ? "ro-RO" : "en-GB", {
    timeZone: "Europe/Bucharest", day: "numeric", month: "short", year: "numeric",
  });
}

export function isVisibleTransaction(order: { status: string; paymentAttemptedAt?: string }) {
  return isConfirmedPurchase(order) || (typeof order.paymentAttemptedAt === 'string' && Number.isFinite(Date.parse(order.paymentAttemptedAt)));
}

/** Creating a checkout / PaymentIntent only reserves tickets. Neither a quoted
 * amount nor an invoice request proves that the purchase was completed. */
export function isConfirmedPurchase(order: Pick<OrderSummary, 'status'>) {
  return order.status === 'completed' || order.status === 'refunded';
}

export function isInvoiceOrder(order: Pick<OrderSummary, 'status' | 'invoiceRequested'>) {
  return order.invoiceRequested === true && isConfirmedPurchase(order);
}

export function orderTotalBani(order: Pick<OrderSummary, 'orderTotalBani' | 'paidTotalBani'>) {
  // Older APIs exposed the quoted total under paidTotalBani, even before payment.
  // Keep rolling upgrades readable; status remains the authority for invoices.
  return order.orderTotalBani ?? order.paidTotalBani;
}

export function orderStatusKey(status: string, stripeRefundStatus?: string) {
  if (status === 'completed' && stripeRefundStatus === 'pending') return 'orders.refundPending';
  switch (status) {
    case 'completed': return 'orders.completed';
    case 'refunded': return 'orders.refunded';
    case 'failed': return 'orders.failed';
    case 'canceled': return 'orders.canceled';
    default: return 'orders.unconfirmed';
  }
}

export function invoiceStatusKey(status?: string) {
  if (status === 'dispatching') return 'processing';
  return status && ['pending', 'processing', 'issued', 'failed', 'needs_review'].includes(status) ? status : 'pending';
}

// ListUserOrders returns pre-fee ticket revenue in RON and the checkout quote
// in bani. Keep discount/rounding decisions on the server.
export function personalOrderSummary(order: OrderSummary & {
  totalAmountRon: number; refundedAmountBani: number;
  invoiceDocumentUrl?: string; refundInvoiceDocumentUrl?: string;
  invoiceStatus?: string; refundInvoiceStatus?: string;
}) {
  const total = orderTotalBani(order);
  const base = order.totalAmountRon * 100;
  const hasBreakdown = Number.isSafeInteger(base) && base >= 0 && total >= base;
  const documents: { label:string; href?:string; status:string }[] = [];
  const documentUrl = (value?: string) => {
    if (!value) return;
    try { const url = new URL(value); if (url.protocol === "https:") return url.href; } catch { return; }
  };
  if (isInvoiceOrder(order)) {
    documents.push({ label:"profileWallet.invoice", href:documentUrl(order.invoiceDocumentUrl),
      status:"orders.invoiceStatus." + invoiceStatusKey(order.invoiceStatus) });
    if (order.status === "refunded" || order.refundedAmountBani > 0) {
      documents.push({ label:"orders.storno", href:documentUrl(order.refundInvoiceDocumentUrl),
        status:"orders.refundInvoiceStatus." + invoiceStatusKey(order.refundInvoiceStatus) });
    }
  }
  return {
    total, base:hasBreakdown ? base : undefined, fee:hasBreakdown ? total - base : undefined,
    totalLabel:isConfirmedPurchase(order) ? "orders.paidTotal" : "orders.orderTotal",
    documents,
  };
}

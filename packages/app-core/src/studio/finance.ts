import type { components, paths } from "@packages/api-client/schema";
import { rescheduledDate } from "../checkout/orderHistory";
import { stripeAccess } from "../dashboard/financialStudio";

export const ledgerSections = ["revenue", "invoices", "stripe", "refunds"] as const;
export type LedgerSection = typeof ledgerSections[number];

export function ledgerSection(view?: string | null): LedgerSection {
  return ledgerSections.find(key => key === view) ?? "revenue";
}

export function financeOverviewCopy(language: string) {
  return language.startsWith("ro") ? {
    documents: "Documente recente", all: "Toate documentele",
    payments: "Plăți și rambursări", billing: "Plăți și documente", accounts: "Cont și achiziții",
    missingEvent: "Acest eveniment nu este disponibil în contul tău.",
    providers: "Furnizor de facturare", buyerHistory: "Facturile cumpărătorilor",
    setup: "Alege furnizorul pentru a configura emiterea facturilor după plată.",
    active: "Activă", paused: "În pauză", series: "Seria", setupProvider: "Configurează",
    delivery: "Trimitere prin e-mail", eInvoice: "RO e-Factura",
  } : {
    documents: "Recent documents", all: "All documents",
    payments: "Payments and refunds", billing: "Payments and documents", accounts: "Account and purchases",
    missingEvent: "This event is unavailable in your account.",
    providers: "Invoicing provider", buyerHistory: "Buyer invoices",
    setup: "Choose a provider to set up automatic invoicing after payment.",
    active: "Active", paused: "Paused", series: "Series", setupProvider: "Set up",
    delivery: "Email delivery", eInvoice: "RO e-Factura",
  };
}

export function invoiceProviders(language: string, saved?: components["schemas"]["InvoicingSettingsResponse"]) {
  const words = financeOverviewCopy(language);
  return (["oblio", "smartbill"] as const).map(provider => {
    const current = saved?.connected && saved.provider === provider;
    const delivery = [words.delivery, ...(provider === "oblio" ? [words.eInvoice] : [])];
    return {
      provider,
      title: provider === "oblio" ? "Oblio" : "SmartBill",
      detail: current ? [saved.accountEmail, saved.seriesName && words.series + " " + saved.seriesName].filter(Boolean).join(" · ")
        : delivery.join(" · "),
      value: current ? (saved.enabled ? words.active : words.paused) : words.setupProvider,
      active: !!current && saved.enabled,
    };
  });
}

export function desktopLedger(language: string) {
  return language.startsWith("ro") ? {
    event: "Eveniment", sold: "Vândute", all: "Toate", events: "Toate evenimentele", fee: "Comision SPOTTR",
    gross: "Brut", grossRevenue: "Venit brut", before: "Înainte de comisioane",
    balance: "Sold estimat", type: "Tip", status: "Stare", date: "Dată",
    buyer: "Cumpărător", commission: "SPOTTR", promotion: "Promovare",
    campaign: "Campanii", period: "Perioadă", placement: "Poziționare", search: "Factură, comandă sau eveniment",
    password: "Parolă și acces", signedIn: "Conectat", searchCampaigns: "Caută campanii",
  } : {
    event: "Event", sold: "Sold", all: "All", events: "All events", fee: "Spottr fee",
    gross: "Gross", grossRevenue: "Gross revenue", before: "Before fees",
    balance: "Estimated balance", type: "Type", status: "Status", date: "Date",
    buyer: "Buyer", commission: "Spottr", promotion: "Promotion",
    campaign: "Campaigns", period: "Period", placement: "Placement", search: "Invoice, order or event",
    password: "Password & access", signedIn: "Signed in", searchCampaigns: "Search campaigns",
  };
}
type Schemas = components["schemas"];
export type StudioDocument = Schemas["StudioDocument"];
export type StudioDocumentQuery = Schemas["StudioDocumentQuery"];
export type StudioDocumentPage = Schemas["StudioDocumentPage"];
export const STUDIO_DOCUMENTS_PATH = "/dashboard/finance/documents/search" satisfies keyof paths;

type Revenue = Pick<
  Schemas["OrganizerFinanceEventResponse"],
  | "ticketValueBani"
  | "returnedFeeBani"
  | "grossCollectedBani"
  | "refundedBani"
  | "platformFeeBani"
  | "refundsNeedingAttention"
>;

function sumBani(rows: readonly Revenue[], key: keyof Revenue) {
  let total = 0;
  for (const row of rows) {
    const value = row[key];
    if (value == null || !Number.isSafeInteger(value) || value < 0) return null;
    total += value;
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
}

/** Call with the complete matching event set. Never deduct invoice service
 * fees a second time or treat an unreported processor cost as zero. */
export function studioRevenue(rows: readonly Revenue[]) {
  const grossCollectedBani = sumBani(rows, "grossCollectedBani");
  const refundedBani = sumBani(rows, "refundedBani");
  const platformFeeBani = sumBani(rows, "platformFeeBani");
  const beforeProcessorBani =
    grossCollectedBani == null ||
    refundedBani == null ||
    refundedBani > grossCollectedBani ||
    platformFeeBani == null ||
    rows.some((row) => row.refundsNeedingAttention > 0)
      ? null
      : grossCollectedBani - refundedBani - platformFeeBani;
  // The order ledger does not record Stripe's processor fees or bank payouts.
  return {
    ticketValueBani: sumBani(rows, "ticketValueBani"),
    returnedFeeBani: sumBani(rows, "returnedFeeBani"),
    grossCollectedBani,
    refundedBani,
    platformFeeBani,
    beforeProcessorBani,
    processorFeeBani: null,
    estimatedPayoutBani: null,
  };
}

export type RefundQuote = Schemas["RefundQuote"];
type Reconciliation = Schemas["RefundReconciliationResponse"];

// A fee review can keep a fully refunded order in the attention queue.
export function refundNotice(result: Reconciliation) {
  const { customerTotalBani: total, refundedAmountBani: paid, refundStatus, requiresAttention } = result;
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(paid) || paid < 0 ||
      paid > total || typeof requiresAttention !== "boolean") return "refundAttention.checkDetails";
  if (refundStatus === "succeeded" && paid === total) {
    return requiresAttention ? "refundAttention.fullReview" : "refundAttention.fullyRefunded";
  }
  if (refundStatus === "partial" && paid > 0 && paid < total)
    return requiresAttention ? "refundAttention.stillPartial" : "refundAttention.ticketsReturned";
  if (refundStatus === "pending") return "refundAttention.pendingReview";
  if (refundStatus === "failed") return "refundAttention.failedReview";
  return "refundAttention.checkDetails";
}

export function refundReviewNotice(item: Schemas["RefundAttentionResponse"] | Schemas["StudioPayment"]) {
  if (item.operationStatus === "requested") return "refundAttention.rescheduleRequest";
  return refundNotice({
    requiresAttention: true,
    refundStatus: item.stripeRefundStatus,
    refundedAmountBani: item.refundedAmountBani,
    customerTotalBani: item.customerTotalBani,
  });
}

export function refundErrorMessage(error: unknown, ro: boolean) {
  if (error && typeof error === "object" && "status" in error && error.status === 403) {
    return ro ? "Contul tău nu are permisiunea pentru această operațiune." : "Your account does not have permission for this action.";
  }
  return refundCopy(ro).unavailable;
}

export type RefundDraft = {
  reason: string;
  confirmed: boolean;
  evidence: string;
};
export const emptyRefundDraft: RefundDraft = {
  reason: "",
  confirmed: false,
  evidence: "",
};
export const validOrderId = (id: string) => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);

export type RefundAction = "start" | "approve" | "details";

export function refundEntry(action: RefundAction, ro: boolean, organizer: boolean, quote?: RefundQuote) {
  const t = refundCopy(ro);
  const readOnly = !organizer && action !== "details";
  const primary = !quote && !readOnly && action !== "details";
  const label = primary ? (action === "approve" ? t.reviewRequest : t.start) : quote ? t.refresh : t.open;
  let hint: string | undefined;
  if (readOnly) hint = t.readOnly;
  else if (quote && !quote.eligible && quote.customerStatus === "none" && !quote.customerReturnedBani) {
    hint = quote.refundKind === "rescheduled" && action !== "approve" ? t.needRequest : t.notEligible;
  }
  const preview = action !== "details" && organizer && !!quote?.eligible && !quote.resume;
  return { primary, label, hint, preview };
}

function isFeeRecovery(q: RefundQuote) {
  return q.refundKind === "technical" && q.resume && q.customerReturnedBani === q.grossBani;
}

export function refundDecision(
  q: RefundQuote | undefined,
  draft: RefundDraft,
  admin: boolean,
): Schemas["RefundDecision"] | Schemas["CostDecision"] | null {
  const reason = draft.reason.trim();
  if (!q?.eligible || !draft.confirmed || reason.length < 3 || reason.length > 320) return null;
  const body: Schemas["RefundDecision"] = { revision: q.revision, reason, confirmed: true };
  if (q.refundKind === "buyer" || q.refundKind === "technical" || q.refundKind === "rescheduled") {
    const amount = q.refundBani;
    if (amount == null || !Number.isSafeInteger(amount) || amount <= 0 ||
      (q.customerReturnedBani !== 0 && !isFeeRecovery(q)) || q.grossBani !== amount + (q.refundKind === "buyer" ? q.feeBani : 0)) return null;
    body.expectedRefundBani = amount;
  }
  if (!admin) return q.refundKind === "technical" ? null : body;
  const evidence = draft.evidence.trim();
  if (q.refundKind !== "technical" || evidence.length < 5 || evidence.length > 160) return null;
  return { ...body, evidence, responsibility: "spottr", technicalRefund: true } satisfies Schemas["CostDecision"];
}

export function refundCopy(ro: boolean) {
  return ro
    ? {
        rescheduled: "Eveniment reprogramat",
        rescheduledConfirm: "Aprob rambursarea integrală pentru reprogramare. Toate biletele din comandă se invalidează, iar Spottr păstrează comisionul.",
        approve: "Aprobă rambursarea",
        balance: "Soldul organizatorului după rambursare",
        resume: "Reia cererea existentă",
        open: "Detalii rambursare",
        start: "Inițiază rambursarea",
        reviewRequest: "Verifică cererea de rambursare",
        refresh: "Reîncarcă detaliile",
        readOnly: "În Studio, contul de administrator poate verifica plățile pentru propriile evenimente. Doar organizatorul poate iniția o rambursare aici.",
        needRequest: "Pentru o reprogramare, cumpărătorul trebuie să solicite rambursarea din istoricul comenzilor înainte de aprobare.",
        notEligible: "Rambursarea din Studio este indisponibilă pentru această comandă. Verifică starea plății și dacă vreun bilet a fost validat.",
        admin: "Verifică rambursarea",
        technical: "Eroare tehnică Spottr",
        feeResume: "Reia restituirea comisionului",
        feeConfirm: "Clientul a primit toată suma. Confirm doar restituirea comisionului rămas către organizator.",
        incident: "Referință unică a incidentului pentru această comandă, fără date personale",
        technicalConfirm: "Confirm eroarea Spottr, rambursarea integrală și invalidarea biletelor. Spottr suportă procesarea.",
        buyerConfirm: "Confirm renunțarea clientului și invalidarea tuturor biletelor. Taxa de ticketing rămâne la Spottr.",
        buyer: "Renunțare la cererea clientului",
        ticketRefund: "Rambursează biletele",
        toBuyer: "Rambursare client",
        retained: "Comision Spottr reținut",
        external: "Rambursare din Stripe",
        feeHistory: "Comision restituit organizatorului",
        feeKept: "Comision păstrat de Spottr",
        feeCheck: "Verificarea comisionului a început",
        order: "ID comandă",
        tickets: "Bilete",
        gross: "Total plătit de client",
        paid: "Restituit clientului",
        target: "De restituit organizatorului în total",
        returned: "Comision deja restituit",
        pending: "În curs de confirmare",
        loss: "Diferență nerecuperată",
        organizer: "Organizator",
        review: "În verificare",
        spottr: "Spottr",
        reason: "Motiv (minimum 3 caractere)",
        submit: "Rambursează comanda",
        confirm: "Confirm rambursarea integrală și invalidarea biletelor",
        hint: "Soldul trebuie să acopere debitul brut. Dacă fondurile sunt insuficiente, rambursarea poate rămâne în așteptare. Spottr păstrează comisionul.",
        unavailable:
          "Operațiune indisponibilă sau date modificate. Reîncarcă detaliile înainte de a continua.",
        sent: "Cerere înregistrată. Verifică starea înainte de orice altă acțiune.",
        history: "Istoric",
        customer: "Client",
        settlement: "Comision",
      }
    : {
        rescheduled: "Event rescheduled",
        rescheduledConfirm: "I approve a full refund for the date change. All tickets in the order will be invalidated and Spottr keeps the fee.",
        approve: "Approve refund",
        balance: "Organizer balance after refund",
        resume: "Resume existing request",
        open: "Refund details",
        start: "Start refund",
        reviewRequest: "Review refund request",
        refresh: "Reload details",
        readOnly: "Admins can check payments for their own events in Studio. Only organizers can start a refund here.",
        needRequest: "For a date change, the buyer must request a refund from order history before approval.",
        notEligible: "This order is unavailable for a Studio refund. Check the payment status and whether a ticket has been scanned.",
        admin: "Review refund",
        technical: "Spottr technical error",
        feeResume: "Retry fee return",
        feeConfirm: "The buyer was refunded in full. I confirm only the remaining fee return to the organizer.",
        incident: "Unique incident reference for this order, without personal data",
        technicalConfirm: "I confirm a Spottr error, full refund and ticket invalidation. Spottr covers processing.",
        buyerConfirm: "I confirm the buyer requested cancellation and all tickets will be invalidated. Spottr retains the ticketing fee.",
        buyer: "Buyer requested cancellation",
        ticketRefund: "Refund tickets",
        toBuyer: "Buyer refund",
        retained: "Spottr fee retained",
        external: "Refund from Stripe",
        feeHistory: "Fee returned to organizer",
        feeKept: "Fee retained by Spottr",
        feeCheck: "Fee review started",
        order: "Order ID",
        tickets: "Tickets",
        gross: "Total paid by buyer",
        paid: "Returned to buyer",
        target: "Total fee return target",
        returned: "Fee already returned",
        pending: "Pending confirmation",
        loss: "Unrecovered difference",
        organizer: "Organizer",
        review: "Under review",
        spottr: "Spottr",
        reason: "Reason (at least 3 characters)",
        submit: "Refund order",
        confirm: "Confirm full refund and ticket invalidation",
        hint: "The balance must cover the gross debit. Insufficient funds can leave the refund pending. Spottr retains the fee.",
        unavailable: "Unavailable or details changed. Reload the details before proceeding.",
        sent: "Request recorded. Check its status before taking further action.",
        history: "History",
        customer: "Customer",
        settlement: "Fee",
      };
}

export function refundControls(q: RefundQuote, ro: boolean) {
  const t = refundCopy(ro);
  const technical = q.refundKind === "technical";
  const buyer = q.refundKind === "buyer";
  const rescheduled = q.refundKind === "rescheduled";
  return {
    evidence: t.incident,
    confirm: isFeeRecovery(q) ? t.feeConfirm : technical ? t.technicalConfirm : rescheduled ? t.rescheduledConfirm : buyer ? t.buyerConfirm : t.confirm,
    submit: isFeeRecovery(q) ? t.feeResume : q.resume ? t.resume : rescheduled ? t.approve : buyer ? t.ticketRefund : t.submit,
  };
}

export function refundLines(q: RefundQuote, ro: boolean, admin: boolean, inPaymentDetails = false) {
  const t = refundCopy(ro);
  const money = (v?: number) =>
    v == null
      ? t.pending
      : (v / 100).toLocaleString(ro ? "ro-RO" : "en-GB", { minimumFractionDigits: 2 }) + " RON";
  const states: Record<string, string> = {
    resume: t.resume,
    none: ro ? "Nesolicitată" : "Not requested",
    pending: t.pending,
    waiting_customer: t.pending,
    waiting_cost: t.pending,
    pending_cost: ro ? "Se verifică taxa de procesare" : "Processing cost under review",
    adjusting: ro ? "Se ajustează comisionul" : "Fee adjustment in progress",
    review: t.review,
    customer_failed: ro ? "Eșuată" : "Failed",
    failed: ro ? "Eșuată" : "Failed",
    partial: ro ? "Parțială" : "Partial",
    settled: ro ? "Reglat" : "Settled",
    succeeded: ro ? "Confirmată" : "Succeeded",
    shortfall: t.loss,
    reversed: t.review,
    organizer: t.organizer,
    spottr: t.spottr,
    stripe_dashboard: "Stripe",
    event_cancellation: ro ? "Anulare" : "Cancellation",
    studio: "Studio",
    rescheduled: t.rescheduled,
  };
  const buyer = q.refundKind === "buyer";
  const technical = q.refundKind === "technical";
  const rescheduled = q.refundKind === "rescheduled";
  const dates = [q.originalStartTime, q.currentStartTime]
    .filter((date): date is string => !!date && Number.isFinite(Date.parse(date)))
    .map(date => rescheduledDate(date, ro ? "ro" : "en"));
  const balance = q.refundBani == null || q.targetBani == null ? undefined
    : q.grossBani - q.feeBani - q.refundBani + q.targetBani;
  let customerStatus = states[q.customerStatus] ?? t.review;
  if (rescheduled && q.eligible && !q.resume && q.customerStatus === "none") {
    customerStatus = ro ? "Cerere primită, așteaptă aprobarea" : "Request received, awaiting approval";
  } else if (buyer && q.customerStatus === "partial" && q.customerReturnedBani === q.refundBani && q.feeStatus === "settled") {
    customerStatus = states.succeeded ?? t.review;
  }
  const details = [
    ...(technical ? [t.technical, t.target + " · " + money(q.targetBani)]
      : q.targetBani === 0 ? [t.retained + " · " + money(q.feeBani)] : [t.settlement + " · " + t.review]),
    ...(q.returnedBani ? [t.returned + " · " + money(q.returnedBani)] : []),
    ...(balance != null ? [t.balance + " · " + money(balance)] : []),
  ];
  // The payment drawer already shows the order, event, tickets and gross.
  // Keep the live refund amount and the financial impact next to confirmation.
  const reason = buyer ? [t.buyer] : rescheduled ? [t.rescheduled, ...(dates.length === 2 ? [dates.join(" → ")] : [])] : [];
  const amount = q.refundBani != null ? [t.toBuyer + " · " + money(q.refundBani)] : [];
  if (inPaymentDetails && !admin && q.eligible && !q.resume && q.customerReturnedBani === 0 && !q.history.length) {
    return [...reason, ...amount, ...details, ...(buyer ? [] : [t.hint])];
  }
  const history = q.history.map(line => {
    const parts = line.split(" · ");
    const [kind, state, value] = parts;
    // The ledger stores the cumulative amount credited back, not the original fee.
    if (kind === "fee" && value === "0.00 RON" && (state === "settled" || state === "review")) {
      return [state === "settled" ? t.feeKept : t.feeCheck, ...parts.slice(3)].join(" · ");
    }
    const labels: Record<string, string> = { customer: t.customer, fee: t.feeHistory, ...states };
    return parts.map((part, i) => i < 2 && Object.hasOwn(labels, part) ? labels[part] : part).join(" · ");
  });
  if (history.length) history.unshift(t.history);
  const external = q.source === "stripe_dashboard" && q.reason === "external";
  if (inPaymentDetails && !admin && external && q.customerStatus === "succeeded" && q.customerReturnedBani === q.grossBani) {
    return [t.external, t.paid + " · " + money(q.customerReturnedBani), ...details, ...history];
  }
  return [
    q.eventTitle,
    q.orderId,
    ...(admin && q.paymentReference ? [q.paymentReference] : []),
    t.tickets + " · " + q.tickets,
    ...reason,
    t.customer + " · " + customerStatus,
    t.gross + " · " + money(q.grossBani),
    ...amount,
    t.paid + " · " + money(q.customerReturnedBani),
    ...details,
    external ? t.external : [states[q.source], q.reason].filter(Boolean).join(" · "),
    ...(q.eligible && !admin && !buyer ? [t.hint] : []),
    ...history,
  ];
}

type StripeProfile = Pick<Schemas["OrganizerProfile"],
  "companyName" | "verificationStatus" | "isVerified" | "stripeAccountId" | "stripeChargesEnabled" |
  "stripePayoutsEnabled" | "stripeReconnectRequired" | "organizerAgreementVersion">;

/** An account can exist before Stripe enables either capability. */
export function studioStripeAccount(profile: StripeProfile | undefined, agreementVersion: string) {
  const verified = !!profile?.isVerified && profile.verificationStatus === "approved";
  const access = stripeAccess(profile);
  const linked = access !== "setup";
  const reconnect = linked && !!profile?.stripeReconnectRequired;
  const accepted = profile?.organizerAgreementVersion === agreementVersion;
  const active = accepted && access === "ready";
  const status = !verified
    ? profile?.verificationStatus === "pending" ? "pending" : profile?.verificationStatus === "rejected" ? "rejected" : "missing"
    : !accepted ? "agreement" : reconnect ? "reconnect" : active ? "active" : linked ? "incomplete" : "connect";
  // An existing account can still open its history while new sales are blocked.
  const action = !verified ? "company" : !accepted ? "agreement" : active || reconnect ? "open" : linked ? "resume" : "connect";
  return { verified, access, linked, reconnect, accepted, active, status, action, name: profile?.companyName?.trim() || undefined } as const;
}

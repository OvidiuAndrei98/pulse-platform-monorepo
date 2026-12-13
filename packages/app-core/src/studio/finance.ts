import type { components, paths } from "@packages/api-client/schema";
import { stripeAccess } from "../dashboard/financialStudio";

export const ledgerSections = ["revenue", "invoices", "stripe", "refunds"] as const;
export type LedgerSection = typeof ledgerSections[number];

export function ledgerSection(view?: string | null): LedgerSection {
  return ledgerSections.find(key => key === view) ?? "revenue";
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
export type RefundDraft = {
  reason: string;
  confirmed: boolean;
  cost: string;
  evidence: string;
  payer: "" | "organizer" | "spottr";
};
export const emptyRefundDraft: RefundDraft = {
  reason: "",
  confirmed: false,
  payer: "",
  cost: "",
  evidence: "",
};
export const validOrderId = (id: string) => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);

export function refundDecision(
  q: RefundQuote | undefined,
  draft: RefundDraft,
  admin: boolean,
): Schemas["RefundDecision"] | Schemas["CostDecision"] | null {
  const reason = draft.reason.trim();
  if (!q?.eligible || !draft.confirmed || reason.length < 3 || reason.length > 320) return null;
  const body: Schemas["RefundDecision"] = { revision: q.revision, reason, confirmed: true };
  if (!admin) return body;
  const evidence = draft.evidence.trim();
  if (!draft.payer || evidence.length < 5 || evidence.length > 160) return null;
  const costBani = draft.cost === "" ? undefined : Number(draft.cost);
  if (costBani == null ? draft.payer !== "spottr" : !/^\d+$/.test(draft.cost) || costBani > 2147483647)
    return null;
  return { ...body, evidence, responsibility: draft.payer, costBani } satisfies Schemas["CostDecision"];
}

export function refundCopy(ro: boolean) {
  return ro
    ? {
        resume: "Reia cererea existentă",
        open: "Detalii rambursare",
        admin: "Verifică decontul",
        order: "ID comandă",
        tickets: "Bilete",
        gross: "Debit brut pentru rambursarea integrală",
        paid: "Restituit clientului",
        fee: "Comision inițial",
        cost: "Procesare eligibilă",
        target: "De restituit organizatorului în total",
        returned: "Comision deja restituit",
        net: "Debit net la atingerea țintei",
        pending: "În curs de confirmare",
        loss: "Diferență nerecuperată",
        organizer: "Organizator",
        review: "În verificare",
        spottr: "Spottr",
        payer: "Procesare suportată de",
        reason: "Motiv (minimum 3 caractere)",
        evidence: "Referință unică din raportul Stripe, fără date personale",
        amount: "Cost verificat în bani, după corecții",
        submit: "Rambursează comanda",
        save: "Salvează decizia",
        confirm: "Confirm rambursarea integrală și invalidarea biletelor",
        checked: "Am verificat plata, contul, mediul, moneda și dovada",
        hint: "Soldul trebuie să acopere debitul brut. Dacă fondurile sunt insuficiente, rambursarea poate rămâne în așteptare. Comisionul se reglează separat după confirmare.",
        unavailable:
          "Operațiune indisponibilă sau date modificate. Reîncarcă detaliile înainte de a continua.",
        sent: "Cerere înregistrată. Verifică starea înainte de orice altă acțiune.",
        history: "Istoric",
        customer: "Client",
        settlement: "Comision",
      }
    : {
        resume: "Resume existing request",
        open: "Refund details",
        admin: "Review settlement",
        order: "Order ID",
        tickets: "Tickets",
        gross: "Gross debit for full refund",
        paid: "Returned to buyer",
        fee: "Original fee",
        cost: "Eligible processing cost",
        target: "Total fee return target",
        returned: "Fee already returned",
        net: "Net debit at target",
        pending: "Pending confirmation",
        loss: "Unrecovered difference",
        organizer: "Organizer",
        review: "Under review",
        spottr: "Spottr",
        payer: "Processing paid by",
        reason: "Reason (at least 3 characters)",
        evidence: "Unique Stripe report reference, no personal data",
        amount: "Verified net processing cost in bani",
        submit: "Refund order",
        save: "Save decision",
        confirm: "Confirm full refund and ticket invalidation",
        checked: "I verified payment, account, mode, currency and evidence",
        hint: "The balance must cover the gross debit. Insufficient funds can leave the refund pending. Fee adjustments follow separately after confirmation.",
        unavailable: "Unavailable or details changed. Reload the details before proceeding.",
        sent: "Request recorded. Check its status before taking further action.",
        history: "History",
        customer: "Customer",
        settlement: "Fee",
      };
}

export function refundLines(q: RefundQuote, ro: boolean, admin: boolean) {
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
    pending_cost: t.pending,
    adjusting: t.pending,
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
  };
  return [
    q.eventTitle,
    q.orderId,
    ...(admin && q.paymentReference ? [q.paymentReference] : []),
    t.tickets + " · " + q.tickets,
    t.customer + " · " + (states[q.customerStatus] ?? t.review),
    t.gross + " · " + money(q.grossBani),
    t.paid + " · " + money(q.customerReturnedBani),
    t.settlement + " · " + (states[q.feeStatus] ?? t.review),
    t.fee + " · " + money(q.feeBani),
    t.payer + " · " + (states[q.responsibility] ?? t.review),
    ...(admin || q.responsibility !== "spottr" ? [t.cost + " · " + money(q.costBani)] : []),
    t.target + " · " + money(q.targetBani),
    t.returned + " · " + money(q.returnedBani),
    t.net +
      " · " +
      money(q.targetBani == null ? undefined : q.grossBani - Math.max(q.targetBani, q.returnedBani ?? 0)),
    ...(admin ? [t.loss + " · " + money(q.shortfallBani)] : []),
    [states[q.source], q.reason].filter(Boolean).join(" · "),
    t.hint,
    ...(q.history.length
      ? [
          t.history,
          ...q.history.map((line) =>
            line
              .split(" · ")
              .map((part, i) =>
                i < 2
                  ? (({ customer: t.customer, fee: t.settlement, ...states } as Record<string, string>)[
                      part
                    ] ?? part)
                  : part,
              )
              .join(" · "),
          ),
        ]
      : []),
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

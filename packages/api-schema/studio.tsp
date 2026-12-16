namespace Pulse;

model VenuePrediction {
  placeId: string;
  name: string;
  description: string;
}

model VenueDetails {
  placeId: string;
  name: string;
  lat: float64;
  lng: float64;
}

model StudioEntryReport {
  @doc("Each temporary gate link has its own ID. Unassigned entries have no recorded gate.")
  gates: { id: string; name: string; total: int64; recent: int64; }[];
  @doc("15 equal time buckets over entryMinutes, oldest first. Rejections are counted only since recordedSince.")
  @minItems(15)
  @maxItems(15)
  minutes: int32[];
  total: int64;
  duplicates: int64 | null;
  refusals: int64 | null;
  recordedSince?: utcDateTime;
}

model StudioScans {
  @doc("Current issued tickets by type, excluding invitations and reversed orders.")
  byType?: { ticketTypeId: string; sold: int64; validated: int64; }[];
  @doc("Confirmed entries in 24 consecutive 150-second windows ending at asOf, oldest first.")
  hour?: int64[];
  @doc("60 wall-clock minutes, oldest first, ending with the partial minute containing asOf. Accepted offline entries use their scan time. Group by clock multiples of five for the 12-bar hourly chart.")
  @minItems(60)
  @maxItems(60)
  clockMinutes?: int64[];
  invitations?: { issued: int64; used: int64; };
  @doc("Non-revoked scanner links that have not expired.")
  links?: int64;
  @doc("Eligible issued tickets and active invitations.")
  totalTickets: int64;
  totalScanned: int64;
  @doc("Most recent eligible admission in this edition, without credentials or identities.")
  latest?: { at: utcDateTime; ticketType: string; } | null;
  @doc("Confirmed entries in the last fifteen consecutive 60-second windows ending at asOf, oldest first.")
  @minItems(15)
  @maxItems(15)
  minutes: int32[];
  @doc("Start of coverage for recorded rejections. Historical editions without coverage have null totals.")
  recordedSince?: utcDateTime;
  @doc("Duplicate attempts recorded since recordedSince.")
  duplicates: int64 | null;
  @doc("Rejected attempts other than duplicates. Excludes technical failures.")
  refusals: int64 | null;
  @doc("Active accounts assigned to validation, excluding the owner and temporary links. Does not indicate presence.")
  staff: int64;
  @doc("Assigned validation staff active on this station in the last 75 seconds.")
  online?: int64;
  report?: StudioEntryReport;
}

model StudioCloakroom {
  @doc("Open capacity plus property still held in disabled zones. Subtract occupied and reserved to get assignable slots.")
  capacity: int64;
  @doc("Slots holding stored property. Reservations are counted separately.")
  occupied: int64;
  reserved: int64;
  storedItems: int64;
  zones: int64;
  staff: int64;
}

model StudioSocialImpact {
  @doc("Explicit event shares sent to friend groups.")
  shares: int64;
  @doc("Distinct friend groups in which the edition was proposed.")
  groups: int64;
  @doc("Distinct people explicitly going, independent of tickets and admission.")
  confirmations: int64;
  @doc("One attribution per paid ticket, using the buyer's latest group share or affirmative outing response in the 7 days before checkout.")
  attributedTickets: int64 | null;
  attributedRevenueBani: int64 | null;
}

model StudioOperations {
  @doc("Distinct active staff assigned at entry or cloakroom, excluding the organizer.")
  members?: int64;
  eventId: string;
  asOf: utcDateTime;
  totalTicketsSold: int64;
  @doc("Completed ticket revenue after discounts, excluding refunded orders and service fees. External checkout is unknown.")
  totalRevenueBani: int64 | null;
  scans: StudioScans;
  cloakroom: StudioCloakroom;
  social: StudioSocialImpact;
}

alias StudioDocumentCollection = "buyer" | "commission" | "promotion";
alias StudioDocumentProvider = "oblio" | "smartbill";
alias StudioDocumentKind = "invoice" | "credit_note";

model StudioOrderLine {
  ticketTypeId: string;
  name: string;
  quantity: int32;
  unitPriceRon: int32;
  @doc("One flag per actually issued ticket. No ticket credentials or holder identities.")
  validations: boolean[];
}

model StudioPaymentQuery {
  @doc("Event owner order register. Requires eventId. Includes free bookings and searches buyer names instead of event titles.")
  orderView?: boolean;
  @doc("Only for orderView. Matches entire orders containing this type.")
  ticketTypeId?: string;
  @doc("Only for orderView. Applies to eligible issued tickets in the whole order.")
  access?: "unused" | "partial" | "full";
  @maxLength(160) query?: string;
  @doc("booked matches only free reservations in orderView. paid excludes them.")
  state?: "booked" | "attention" | "review" | "processing" | "paid" | "refunded" | "partial";
  eventId?: string;
  @doc("Bucharest days, inclusive start and exclusive end. Review filters use the last refund update, otherwise the payment date.")
  from?: plainDate;
  until?: plainDate;
  @maxLength(256) cursor?: string;
  @minValue(1) @maxValue(50) limit?: int32;
  countOnly?: boolean;
}

model StudioPayment {
  @doc("Only in orderView. Ticket total after discounts, excluding customer fees.")
  ticketValueBani?: int64;
  buyerName?: string;
  lines?: StudioOrderLine[];
  orderId: string;
  eventId: string;
  eventTitle: string;
  purchasedAt: utcDateTime;
  updatedAt: utcDateTime;
  ticketCount: int64;
  customerTotalBani: int64;
  platformFeeBani: int64;
  refundedAmountBani: int64;
  status: "paid" | "refunded" | "partial" | "processing" | "review";
  stripeRefundStatus: RefundAttentionResponse.stripeRefundStatus;
  @doc("Only on orders under review. A request after rescheduling is not a Stripe refund.")
  operationStatus?: RefundAttentionResponse.operationStatus;
  stripeLivemode?: boolean;
  @doc("Available for orders requiring refund review only.")
  buyerEmail?: string;
  errorMessage?: string;
}

model StudioPaymentPage {
  items: StudioPayment[];
  @doc("Exact match count on the first page and for count-only queries.")
  total?: int64;
  nextCursor?: string;
}

model StudioDocumentQuery {
  collection?: StudioDocumentCollection;
  @maxLength(160) query?: string;
  @doc("Pending includes processing and dispatching. Needs review includes failed documents.")
  state?: "issued" | "pending" | "needs_review";
  kind?: StudioDocumentKind;
  provider?: StudioDocumentProvider;
  eventId?: string;
  @doc("Inclusive start of a Europe/Bucharest calendar day. Issued documents use issue date, others use request date.")
  from?: plainDate;
  @doc("Exclusive start of a Europe/Bucharest calendar day.")
  until?: plainDate;
  @maxLength(256) cursor?: string;
  @minValue(1) @maxValue(100) limit?: int32;
  countOnly?: boolean;
}

model StudioDocument {
  id: string;
  collection: StudioDocumentCollection;
  kind: StudioDocumentKind;
  provider: StudioDocumentProvider;
  status: "pending" | "processing" | "dispatching" | "issued" | "failed" | "needs_review";
  createdAt: utcDateTime;
  issuedAt?: utcDateTime;
  series?: string;
  number?: string;
  @doc("RON in bani, including the customer ticketing fee on buyer documents. Credit notes are negative.")
  amountBani: int64;
  documentUrl?: string;
  orderId?: string;
  eventId?: string;
  eventTitle?: string;
  @doc("Billing invoice ID accepted by the existing retry endpoint, including retries of its credit note.")
  invoiceId?: string;
  originalSeries?: string;
  originalNumber?: string;
  originalDocumentUrl?: string;
  campaignId?: string;
  campaignPlan?: string;
  periodStart?: plainDate;
  periodEnd?: plainDate;
  transactionCount?: int32;
  canRetry: boolean;
}

model StudioDocumentPage {
  items: StudioDocument[];
  total: int64;
  @doc("Document count in the requested collection without search or filters.")
  unfilteredTotal: int64;
  @doc("Providers in the entire authorized collection, including disconnected providers.")
  providers: StudioDocumentProvider[];
  nextCursor?: string;
}

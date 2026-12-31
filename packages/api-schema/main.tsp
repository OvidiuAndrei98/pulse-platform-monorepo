import "@typespec/http";
import "@typespec/rest";
import "@typespec/openapi3";
import "./wardrobe.tsp";
import "./outings.tsp";
import "./groups.tsp";
import "./event-feed.tsp";
import "./studio.tsp";
import "./venues.tsp";

using TypeSpec.Http;
using TypeSpec.Rest;

@service
@server("https://api.pulse-app.local/v1", "Local development server")
namespace Pulse;

model ApiError {
  message: string;
}
@error
model RetiredFeatureResponse {
  @statusCode statusCode:410;
  error:string;
  destination?:string;
}

model User {
  id: string;
  username: string;
  email: string;
  role: "user" | "organizer" | "admin";
  avatarUrl?: string;
  bio?: string;
  showAttendancePublicly: boolean;
  createdAt: utcDateTime;
}

model CurrentUser extends User {
  hasPassword: boolean;
}

model UserMinResponse {
  id: string;
  username: string;
  avatarUrl?: string;
}

model BillingDetails {
  type: "individual" | "company";
  name: string;
  taxId: string;
  registrationNumber: string;
  address: string;
  city: string;
  county: string;
  sector: string;
  country: string;
}

model SavedBillingDetailsResponse {
  details?: BillingDetails;
}

// --- MODELELE UNIFICATE (ALINIATE CU GO / POSTGRESQL) ---

model TicketGroupOffer {
  @minValue(2) @maxValue(8) size: int32;
  @doc("Choose a fixed total or a percentage, never both. Whole RON per group.")
  totalPriceRon?: int32;
  discountPercent?: int32;
  startsAt: utcDateTime;
  endsAt: utcDateTime;
  @doc("Number of groups, independent of the shared stock in people.")
  limit: int32;
  perOrder: int32;
  individualSales: boolean;
}

model TicketAccessPolicy {
  startsAt: utcDateTime;
  endsAt: utcDateTime;
  @doc("Number of tickets, including every member of a group.")
  limit: int32;
  perOrder: int32;
}

model TicketOfferInput {
  groupOffer?: TicketGroupOffer;
  accessPolicy?: TicketAccessPolicy;
  @doc("Write only. Omit to keep the current secret on edit.")
  accessCode?: string;
  clearGroupOffer?: boolean;
  clearAccessPolicy?: boolean;
}

model TicketTypeResponse {
  groupOffer?: TicketGroupOffer;
  @doc("Groups reserved or sold from this type.")
  groupCount?: int32;
  accessPolicy?: TicketAccessPolicy;
  @doc("Access windows for this edition. One ticket grants a single admission in any assigned session.")
  sessionIds?: string[];
  id: string;
  name: string;
  priceRon: int32;
  capacity: int32;
  startSales: utcDateTime;
  endSales: utcDateTime;
  description?: string;

  // Vizibil DOAR pentru organizator în dashboard (MapFromDBListEventsWithStats / MapFromDBGetEventWithStats)
  ticketsSold?: int32;
}

model Artist {
  id: string;
  name: string;
  imageUrl: string;
  stage?: string;
  performanceTime?: string;
  spotifyUrl?: string;
  isHeadliner: boolean;
  source: "SPOTIFY" | "MANUAL";
}

model ArtistInput {
  name: string;
  imageUrl?: string;
  stage?: string;
  performanceTime?: string;
  spotifyUrl?: string;
  isHeadliner?: boolean;
  source: "SPOTIFY" | "MANUAL";
}

model SpotifyArtistResponse {
  id: string;
  name: string;
  imageUrl: string;
  genres: string[];
  spotifyUrl: string;
}

model EventStatsResponse {
  totalCheckIns: int64;

  // Vizibil public când utilizatorul este autentificat (MapFromDBListEvents / MapFromDBGetEvent)
  userHasCheckedIn?: boolean;
  isFavorited?: boolean;

  // Vizibile DOAR pentru organizator în dashboard
  totalTicketsSold?: int64;
  totalTicketsScanned?: int64;

  totalRevenueRon?: int64;
  interestedCount?: int64;
  goingCount?: int64;
  ticketHolderCount?: int64;
}

model FriendEventActivityResponse {
  id: string;
  username: string;
  avatarUrl?: string;
  status: "interested" | "going" | "has_ticket";
}

model EventSocialResponse {
  interestedCount: int64;
  goingCount: int64;
  ticketHolderCount: int64;
  ticketsSoldCount: int64;
  manualGoingCount: int64;
  currentUserStatus: "none" | "interested" | "going" | "has_ticket";
  friends: FriendEventActivityResponse[];
}

model UpdateEventRsvpPayload {
  status: "interested" | "going";
}

model PublicProfileResponse {
  id: string;
  username: string;
  avatarUrl?: string;
  bio?: string;
  preferredLanguage: "en" | "ro";
  role: "user" | "organizer" | "admin";
  organizerName?: string;
  organizerVerified: boolean;
  relationship: "none" | "self" | "pending_sent" | "pending_received" | "friends";
  friendRequestId?: string;
  followsOrganizer: boolean;
  followerCount: int64;
  eventCount: int64;
  ticketsSoldCount: int64;
}

model EventAttendeeResponse extends PublicProfileResponse {
  attendanceStatus: "going" | "has_ticket";
}

model SocialFeedItemResponse {
  activityType: "friend_ticket" | "friend_going" | "organizer_event" | "organizer_update";
  occurredAt: utcDateTime;
  actorId: string;
  actorUsername: string;
  actorAvatarUrl?: string;
  eventId: string;
  eventTitle: string;
  eventBannerUrl?: string;
  eventStartTime: utcDateTime;
  eventEndTime?: utcDateTime;
  eventLocation?: string;
  eventCity?: string;
  organizerName?: string;
  organizerUpdateId?: string;
  organizerUpdateImageUrl?: string;
  organizerUpdateCaption?: string;
}

model OrganizerEventUpdateResponse {
  id: string;
  eventId: string;
  organizerId: string;
  eventTitle: string;
  imageUrl: string;
  caption?: string;
  createdAt: utcDateTime;
  expiresAt: utcDateTime;
}

model CreateOrganizerEventUpdatePayload {
  imageUrl: string;
  caption?: string;
}

model NotificationFriend {
  id: string;
  username: string;
  avatarUrl?: string | null;
}

model EventChangeSummary {
  ro: string;
  en: string;
}

model NotificationResponse {
  venueAction?: "claim" | "invitation" | "request" | "edition" | "club";
  venueId?: string;
  venueObjectId?: string;
  eventChange?: EventChangeSummary;
  groupId?:string;
  outingPlanId?:string;
  id: string;
  type: string;
  title: string;
  body: string;
  eventId?: string;
  actorId?: string;
  actorUsername?: string;
  actorAvatarUrl?: string;
  isRead: boolean;
  createdAt: utcDateTime;
  activityAt: utcDateTime;
  activityVersion: int64;
  friendRequestId?: string;
  eventTitle?: string;
  eventImageUrl?: string;
  friendCount?: int64;
  friends?: NotificationFriend[];
}

model PasswordResetRequest {
  email: string;
}

model PasswordResetPayload {
  token: string;
  newPassword: string;
}

model MessageResponse {
  message: string;
}

model NotificationListResponse {
  items: NotificationResponse[];
  unreadCount: int64;
  readSnapshot?: string;
}

model SafetyGroupMemberResponse {
  userId: string;
  username: string;
  avatarUrl?: string;
  status: "pending" | "accepted";
}

model SafetyGroupMessageResponse {
  id: string;
  senderId: string;
  senderUsername: string;
  senderAvatarUrl?: string;
  kind: "message" | "help" | "help_resolved" | "system";
  content: string;
  createdAt: utcDateTime;
}

model EligibleSafetyFriendResponse {
  userId: string;
  username: string;
  avatarUrl?: string;
}

model EventSafetyGroupResponse {
  meetingPoint?: string;
  id: string;
  eventId: string;
  eventTitle: string;
  eventLocation: string;
  startTime: utcDateTime;
  endTime: utcDateTime;
  expiresAt: utcDateTime;
  ownerId: string;
  currentMemberStatus: "pending" | "accepted";
  canSendHelp: boolean;
  currentUserNeedsHelp: boolean;
  members: SafetyGroupMemberResponse[];
  messages: SafetyGroupMessageResponse[];
}

model EventSafetyGroupEnvelopeResponse {
  canCreate: boolean;
  ticketValidated: boolean;
  group?: EventSafetyGroupResponse;
  eligibleFriends: EligibleSafetyFriendResponse[];
}

model CreateEventSafetyGroupPayload {
  friendIds: string[];
}

model SafetyGroupInviteResponsePayload {
  status: "accepted" | "declined";
}

model SafetyGroupMessagePayload {
  content: string;
}

model CreatedResourceResponse {
  id: string;
}

model SuccessResponse {
  success: boolean;
}

model EventSession {
  @doc("Stable UUID within the edition. Keep when adjusting hours.")
  id: string;
  @doc("Declared Europe/Bucharest program day (YYYY-MM-DD), including early morning exceptions.")
  date: string;
  startTime: utcDateTime;
  endTime: utcDateTime;
  lastEntryAt?: utcDateTime;
  cancelled?: boolean;
}

model EventProgram {
  mode: "single" | "continuous" | "daily";
  @maxItems(128) sessions: EventSession[];
}

model EventResponse {
  venueId?:string;
  venueDesign?:VenueRenderSpec;
  locationDisputed?:boolean;
  association?:VenueAssociationPrivate;
  hasLockedTickets?: boolean;
  @doc("Inclusive door opening. Omitted on legacy editions with no explicit admission window.")
  accessStartsAt?: utcDateTime;
  @doc("Exclusive last entry, in addition to the ticket's session restrictions.")
  accessEndsAt?: utcDateTime;
  @doc("Organizer views only. Unexpired offline lists prepared with the current schedule.")
  preparedPackCount?: int64;
  program?: EventProgram;
  @doc("Legacy overlap shown for information only. No confirmed access session on the requested night.")
  checkProgram?: boolean;
  giftPurchasesAvailable?:boolean;
  commissionRateBps?: int32;
  commissionPerTicketBani?: int32;
  commissionPerOrderBani?: int32;
  id: string;
  organizerId: string;
  title: string;
  description?: string;
  category: string;
  status: string;
  bannerUrl?: string;
  locationSelection?: LocationSelection;
  locationAddress?: string;
  googlePlaceId: string;
  locationName: string;
  city: string;
  vibe: string;
  organizerAbsorbsServiceFee: boolean;
  vatPercentage?: float64;
  externalTicketUrl?: string;
  latitude?: decimal;
  longitude?: decimal;
  startTime: utcDateTime;
  endTime: utcDateTime;
  publishAt?: utcDateTime;
  isLive: boolean;
  createdAt: utcDateTime;
  @doc("Organizer views only. Last saved edit, omitted for historical editions without a recorded save.")
  updatedAt?: utcDateTime;

  // Răspunsul include întotdeauna colecțiile dedicate, controlate intern prin pointeri în Go
  ticketTypes: TicketTypeResponse[];
  @doc("Organizer views only. Echo this opaque configuration revision when editing. Inventory holds are checked separately under lock.")
  ticketTypesRevision?: string;
  lineup: Artist[];

  stats: EventStatsResponse;
}

// --------------------------------------------------------

model CheckIn {
  id: string;
  eventId: string;
  userId: string;
  checkInTime: utcDateTime;
}

model Comment {
  id: string;
  content: string;
  createdAt: utcDateTime;
  username: string;
  avatarUrl?: string;
}

model OrganizerProfile {
  stripeReconnectRequired?: boolean;
  id: string;
  userId: string;
  companyName: string;
  cui: string;
  fiscalAddress: string;
  isVerified: boolean;
  verificationStatus: "pending" | "approved" | "rejected";
  caenCode?: string;
  stripeAccountId?: string;
  stripeChargesEnabled: boolean;
  stripePayoutsEnabled: boolean;
  stripeDetailsSubmitted: boolean;
  organizerAgreementVersion?: string;
  organizerAgreementAcceptedAt?: utcDateTime;
  createdAt: utcDateTime;
}

model StripeAccountLinkResponse {
  url: string;
}

model UserTicketResponse {
  bannerUrl?: string;
  walletProviders?: ("apple" | "google")[];
  accessStartsAt?: utcDateTime;
  accessEndsAt?: utcDateTime;
  admissionBlocked?:boolean;
  sessionIds?: string[];
  transferBlocked?: boolean;
  transferDeadline?: utcDateTime;
  assignedRecipientId?: string;
  ticketPriceBani: int64;
  ticketingFeeBani: int64;
  paidTotalBani: int64;
  vatPercentage?: float64;
  vatAmountBani?: int64;
  id: string;
  @doc("The completed order that issued this ticket. Present on updated API versions; match this identifier to checkout confirmation instead of matching only the event.")
  orderId?: string;
  eventId: string;
  validationHash: string;
  @doc("Online manual admission credential, visible only in the current holder's eligible ticket.")
  manualCode?: string;
  isValidated: boolean;
  validatedAt?: utcDateTime;
  ticketTypeName: string;
  eventTitle: string;
  locationName: string;
  startTime: utcDateTime;
  endTime: utcDateTime;
  priceRon: int32;
  organizerCompanyName: string;
  organizerCui: string;
  organizerFiscalAddress: string;
}

// --- REQUEST BODY PAYLOADS ---

model UserRegisterPayload {
  username: string;
  email: string;
  password: string;
  requestOrganizerRole?: boolean;
  companyName?: string;
  cui?: string;
}

model OrganizerVerificationRequest {
  userId: string;
  username: string;
  email: string;
  cui: string;
  companyName: string;
  fiscalAddress?: string;
  verificationStatus: "pending" | "approved" | "rejected";
  submittedAt: utcDateTime;
  updatedAt: utcDateTime;
  verifiedAt?: utcDateTime;
  stripeAccountId?: string;
  stripeChargesEnabled: boolean;
  stripePayoutsEnabled: boolean;
  stripeDetailsSubmitted: boolean;
  stripeChargeType?: string;
}

model ReviewOrganizerVerificationPayload {
  status: "approved" | "rejected";
}

model CreateEventCancellationPayload {
  reason: string;
  evidenceUrl?: string;
}

model ReviewEventCancellationPayload {
  adminNote?: string;
}

model ApproveEventCancellationPayload {
  ...ReviewEventCancellationPayload;
  feePolicy: "retain";
}

model EventCancellationRequestResponse {
  id: string;
  eventId: string;
  organizerId: string;
  eventTitle?: string;
  organizerEmail?: string;
  companyName?: string;
  previousEventStatus: string;
  reason: string;
  evidenceUrl?: string;
  status: "pending" | "refunding" | "completed" | "rejected" | "failed";
  feePolicy?: "retain" | "refund";
  adminNote?: string;
  startTime?: utcDateTime;
  orderCount?: int64;
  ticketCount?: int64;
  customerTotalBani?: int64;
  platformFeeBani?: int64;
  alreadyRefundedBani?: int64;
  expressOrders?: int64; settledFees?: int64;
  succeededRefunds?: int64;
  pendingRefunds?: int64;
  failedRefunds?: int64;
  createdAt: utcDateTime;
  updatedAt: utcDateTime;
}

model UserLoginPayload {
  email: string;
  password: string;
}

model CreateEventPayload {
  @doc("Send both limits or neither. New editions default to show start and end.")
  accessStartsAt?: utcDateTime;
  accessEndsAt?: utcDateTime;
  program?: EventProgram;
  title: string;
  description?: string;
  category: string;
  bannerUrl?: string;
  locationSelection?: LocationSelection;
  locationAddress?: string;
  googlePlaceId: string;
  locationName: string;
  city: string;
  vibe: string;
  organizerAbsorbsServiceFee?: boolean;
  vatPercentage?: 0 | 11 | 21;
  externalTicketUrl?: string;
  latitude: decimal;
  longitude: decimal;
  startTime: utcDateTime;
  endTime: utcDateTime;
  status: "draft" | "scheduled" | "published";
  publishAt?: utcDateTime;
  ticketTypes?: CreateTicketTypePayload[];
  lineup?: ArtistInput[];
}

model UpdateEventPayload {
  @doc("Omission preserves the saved schedule, including legacy access. Send both limits and expectedUpdatedAt when changing it.")
  accessStartsAt?: utcDateTime;
  accessEndsAt?: utcDateTime;
  @doc("Omitting preserves the saved program. Send single with no sessions to explicitly choose one party.")
  program?: EventProgram;
  id?: string;
  @doc("Echo updatedAt exactly from the organizer edition, or null when absent. A concurrent editor save returns HTTP 409 EVENT_CONFIGURATION_CHANGED. Omit only for older clients.")
  expectedUpdatedAt?: utcDateTime | null;
  title: string;
  description?: string;
  category: string;
  bannerUrl?: string;
  locationSelection?: LocationSelection;
  locationAddress?: string;
  googlePlaceId: string;
  locationName: string;
  city: string;
  vibe: string;
  organizerAbsorbsServiceFee?: boolean;
  vatPercentage?: 0 | 11 | 21;
  externalTicketUrl?: string;
  latitude: decimal;
  longitude: decimal;
  startTime: utcDateTime;
  endTime: utcDateTime;
  status: "draft" | "scheduled" | "published";
  publishAt?: utcDateTime;
  ticketTypes?: UpdateTicketTypePayload[];
  @doc("Revision read from the organizer event. A stale revision rejects the entire edit with HTTP 409.")
  ticketTypesRevision?: string;
  @doc("Explicit removals require a matching revision and unused inventory. Omitting a ticket type never deletes it.")
  removedTicketTypeIds?: string[];
  lineup?: ArtistInput[];
}

model CreateInvitationPayload {
  label: string;
  ticketTypeId: string;
  @minValue(1)
  @maxValue(100)
  quantity?: int32;
}

model CreatePromoCodePayload {
  code: string;
  discountPercent: int32;
  maxRedemptions?: int32;
  startsAt?: utcDateTime;
  endsAt?: utcDateTime;
}

model PromoCodeResponse {
  id: string;
  code: string;
  discountPercent: int32;
  maxRedemptions?: int32;
  redemptionsCount: int32;
  startsAt?: utcDateTime;
  endsAt?: utcDateTime;
  active: boolean;
  createdAt: utcDateTime;
}

model PromotionPlanResponse {
  @doc("True when checkout accepts expectedTotalBani and verifies it before reserving the campaign.")
  acceptsExpectedTotal?: boolean;
  @doc("Configured checkout reservation duration. Actual availability depends on server reconciliation.")
  reservationSeconds?: int32;
  id: "one_day" | "thu_sat" | "full_week";
  placement: "home_banner" | "feed";
  name: string;
  description: string;
  amountRon: int32;
  days: int32;
}

model CreatePromotionCheckoutPayload {
  eventId: string;
  client?: "native" | "native-preview";
  @doc("Total shown to the organizer. If the catalog price differs, checkout returns PROMOTION_PRICE_CHANGED before reserving a campaign.")
  expectedTotalBani?: int64;
  plan: "one_day" | "thu_sat" | "full_week";
  placement: "home_banner" | "feed";
  startDate: string;
  billingDetails: PromotionBillingDetailsPayload;
}

model PromotionBillingDetailsPayload {
  registrationNumber?: string;
  address: string;
  city: string;
  county: string;
  sector?: string;
  country: string;
}

model PromotionCheckoutResponse {
  checkoutUrl: string;
  campaignId: string;
}

model PromotionReconciliationResponse {
  campaignId: string;
  status: "pending_payment" | "scheduled" | "active" | "completed" | "cancelled";
  checkoutUrl?: string;
}

model PromotionCampaignResponse {
  id: string;
  eventId: string;
  eventTitle: string;
  plan: "one_day" | "thu_sat" | "full_week";
  placement: "home_banner" | "feed";
  status: "pending_payment" | "scheduled" | "active" | "completed" | "cancelled";
  startsAt: utcDateTime;
  endsAt: utcDateTime;
  amountRon: int32;
  impressionsCount: int64;
  clicksCount: int64;
  ctr: decimal;
  createdAt: utcDateTime;
  invoiceStatus?: "pending" | "processing" | "dispatching" | "issued" | "failed" | "needs_review";
  invoiceSeries?: string;
  invoiceNumber?: string;
  invoiceDocumentUrl?: string;
  invoiceIssuedAt?: utcDateTime;
  invoiceRefundStatus?: "none" | "pending" | "partial" | "full" | "failed" | "needs_review";
  invoiceRefundedRon?: float64;
  attentionRequired: boolean;
  attentionReason?: string;
}

model PromotionInvoiceAttentionResponse {
  id: string;
  campaignId: string;
  eventTitle: string;
  organizerId: string;
  customerEmail: string;
  amountRon: float64;
  paymentIntentId?: string;
  invoiceStatus?: string;
  refundStatus?: string;
  refundedAmountRon: float64;
  reason: string;
  createdAt: utcDateTime;
  updatedAt: utcDateTime;
}

model PromotedEventResponse {
  campaignId: string;
  placement: "home_banner" | "feed";
  endsAt?: utcDateTime;
  event: EventResponse;
}

model HomeGenrePreferences {
  /** Ordered music category IDs. An empty list means no account preference has been set. */
  @maxItems(4) genres: string[];
  /** Remembered featured genre. Older or unset preferences may have no choice. */
  largeGenreId?: string | null;
  /** True after a confirmed personalization with the current editor. */
  customized?: boolean;
}

model HomeGenreUpdate {
  /** Distinct Discover music IDs in display order. */
  @minItems(2) @maxItems(4) genres: string[];
  /** Pass null to clear a remembered choice. With three genres the second is the fallback. */
  largeGenreId?: string | null;
  /** Current editors send true. Legacy writers copy only the ordered list. */
  customized?: true;
}

model PromotionAvailabilityResponse {
  capacity: int32;
  availableSlots: int32;
}

model TrackPromotionMetricPayload {
  metric: "impression" | "click";
  viewerKey: string;
}

model InvitationTicketResponse {
  id: string;
  label: string;
  validationHash: string;
  ticketType?: string;
  status: "active" | "used" | "revoked";
  createdAt?: utcDateTime;
  batchId: string;
  batchIndex: int32;
}

model SubmitOrganizerProfilePayload {
  cui: string;
  companyName: string;
  organizerAgreementVersion: string;
}

model AcceptOrganizerAgreementPayload {
  version: string;
}

model CreateTicketTypePayload {
  ...TicketOfferInput;
  sessionIds?: string[];
  name: string;
  priceRon: int32;
  capacity: int32;
  startSales: utcDateTime;
  endSales: utcDateTime;
  description?: string;
  eventId?: string;
}

model UpdateTicketTypePayload {
  ...TicketOfferInput;
  sessionIds?: string[];
  @doc("Existing ID for edits. Omit only when adding a new type.")
  id?: string;
  name: string;
  priceRon: int32;
  capacity: int32;
  startSales: utcDateTime;
  endSales: utcDateTime;
  description?: string;
  eventId?: string;
}

model UserOrderResponse {
  @doc("Only the original buyer can ask the organizer to approve a refund after a date change.")
  rescheduleRefund?: "available" | "requested";
  ticketRecipients?: OrderTicketRecipient[];
  @doc("Present only after Stripe reports a submitted payment attempt, never just from opening checkout.")
  paymentAttemptedAt?: utcDateTime;
  id: string;
  status: string;
  totalAmountRon: int32;
  @doc("Quoted checkout total including customer fees, in bani. Does not prove payment. Present on updated API versions.")
  orderTotalBani?: int64;
  @doc("Legacy alias for orderTotalBani. Also populated before payment; use status to determine whether a purchase completed.")
  paidTotalBani: int64;
  refundedAmountBani: int64;
  stripeRefundStatus: string;
  createdAt: utcDateTime;
  stripePaymentIntentId?: string;
  eventId: string;
  eventTitle: string;
  locationName: string;
  startTime: utcDateTime;
  invoiceRequested: boolean;
  invoiceStatus?: string;
  invoiceSeries?: string;
  invoiceNumber?: string;
  invoiceDocumentUrl?: string;
  invoiceIssuedAt?: utcDateTime;
  refundInvoiceStatus?: string;
  refundInvoiceSeries?: string;
  refundInvoiceNumber?: string;
  refundInvoiceDocumentUrl?: string;
  refundInvoiceIssuedAt?: utcDateTime;
}
model OrderTicketRecipient { ticketId?: string; name: string; status: "self" | "processing" | "pending" | "accepted" | "declined" | "cancelled" | "expired"; }

model CheckoutTicketItemPayload {
  ticketTypeId: string;
  @doc("Number of people including all group members, max 8 per tier.")
  quantity: int32;
  groupCount?: int32;
  unlockToken?: string;
}

model TicketUnlockResponse {
  ticket: TicketTypeResponse;
  unlockToken: string;
  expiresAt: utcDateTime;
}

model BillingDetailsPayload {
  type: "individual" | "company";
  name: string;
  taxId?: string;
  registrationNumber?: string;
  address: string;
  city: string;
  county: string;
  sector?: string;
  country: string;
}

model CreateCheckoutSessionPayload {
  buyerRefundPolicy?: "ticket-only-v1";
  outing?: OutingPurchase;
  expectedPlatformFeeBani?: int64;
  expectedTotalBani?: int64;
  email: string;
  items: CheckoutTicketItemPayload[];
  promoCode?: string;
  billingDetails: BillingDetailsPayload;
  @doc("Omit for hosted web checkout. native uses the app return. native_sheet uses PaymentSheet and requires Idempotency-Key. native_web returns to an approved browser preview origin.")
  client?: "native" | "native_sheet" | "native_web";
  @doc("Required for native_web and only accepted with that client. Must be an origin approved by the payment API.")
  returnOrigin?: string;
}

model ValidatePromoCodePayload {
  code: string;
}

model PromoCodeValidationResponse {
  code: string;
  discountPercent: int32;
}

model CheckoutSessionResponse {
  checkoutUrl: string;
  orderId: string;
  sessionId: string;
}

model NativePaymentSheetResponse {
  mode: "payment_sheet";
  orderId: string;
  paymentIntentId: string;
  @doc("Sensitive payment capability. Keep only in memory; never put it in URLs, logs, navigation state or persistent storage.")
  paymentIntentClientSecret: string;
  stripeAccountId: string;
  publishableKey: string;
  expiresAt: utcDateTime;
}

model NativePaymentSheetPayload {
  orderId: string;
  eventId: string;
  paymentIntentId: string;
  paymentIntentClientSecret: string;
}

model RecoverCheckoutPayload { orderId:string; eventId:string; action?:"check"|"cancel"; }
model RecoverCheckoutResponse {
  status:"pending"|"completed"|"failed"|"refunded";
  orderId:string;
  paymentAttempted:boolean;
  checkout?: CheckoutSessionResponse|NativePaymentSheetResponse;
  recoveryReason?:"outing_changed"|"review_recipients";
}

model BookFreeTicketPayload {
  outing?:OutingPurchase;
  items: CheckoutTicketItemPayload[];
}

model BookFreeTicketResponse {
  orderId: string;
  alreadyBooked: boolean;
}

@error
model CheckoutConflictResponse {
  @statusCode statusCode: 409;
  error: string;
  @doc("Bounded recovery guidance for OUTING_RECIPIENTS_CHANGED; absence supports older servers. Never means a payment can be retried automatically.")
  reason?: "review_recipients" | "outing_changed" | "additional_ticket_confirmation" | "pending_access" | "existing_payment" | "access_unknown" | "already_has_access";
  @doc("Only the authenticated purchaser's existing unclosed order, when reason is existing_payment. Never a friend's order or payment capability.")
  orderId?: string;
}

model ReconcileCheckoutPayload {
  sessionId: string;
  eventId: string;
}

model ReconcileCheckoutResponse {
  status: "pending" | "completed" | "failed" | "refunded";
  orderId: string;
  @doc("Whether Stripe has observed a submitted payment attempt. Opening the payment form alone is not an attempt.")
  paymentAttempted?: boolean;
}

// --- REQUESTS RESPONSE PAYLOADS ---

model TicketValidationResponse {
  reason?: string;
  gateLabel?: string;
  replayed?: boolean;
	@doc("Only valid confirms a new admission. Invitations can also be revoked or invalid.")
	status: "valid" | "already_validated" | "revoked" | "invalid";
	holder?: string;
	eventId?: string;
	invitationLabel?: string;
	ticketId: string;
	ticketType: string;
	eventTitle: string;
	validatedAt: utcDateTime;
}

model TicketValidationError {
  error: string;
  @doc("Known QR for a different edition. No other edition or ticket details are returned.")
  code?: "TICKET_WRONG_EVENT";
}

model TicketRegistryItem {
  ticketId: string;
  ticketType: string;
  ticketTypeId?: string;
  kind?: "ticket" | "invitation";
  source?: "online" | "offline";
  holder: string;
  validatedAt?: utcDateTime;
}

model TicketRegistryType {
  id: string;
  name: string;
}

model TicketRegistryResponse {
  @doc("Named scanner links used by eligible admissions. Present on registry pages supporting gate, scope and time filters.")
  gates?: TicketRegistryType[];
  totalTickets: int32;
  totalScanned: int32;
  @doc("Total across all pages matching the text and filters. Omitted on totalsOnly requests.")
  matchedTickets?: int32;
  @doc("Distinct types in the authorized edition's eligible roster, independent of filters or pagination. Omitted on totalsOnly requests.")
  ticketTypes?: TicketRegistryType[];
  tickets: TicketRegistryItem[];
  nextCursor?: string;
}

model TicketRegistryRequest {
  gateId?: string;
  scope?: "mine";
  from?: utcDateTime;
  until?: utcDateTime;
  @maxLength(64) query?: string;
  status?: "all" | "checked_in" | "unused";
  ticketTypeId?: string;
  kind?: "ticket" | "invitation";
  source?: "online" | "offline";
  @minValue(1) @maxValue(100) limit?: int32;
  @maxLength(36) cursor?: string;
}

model OfflineTicketSnapshot {
  kind?: "ticket" | "invitation";
  windows?: { startsAt: utcDateTime; endsAt: utcDateTime }[];
  gate?: int32;
  ticketId: string;
  validationHash: string;
  ticketType: string;
}

model OfflineValidationSnapshotResponse {
  formatVersion?: int32;
  deviceId?: string;
  gate?: int32;
  gates?: int32;
  snapshotId: string;
  eventId: string;
  eventTitle: string;
  generatedAt: utcDateTime;
  expiresAt: utcDateTime;
  ticketCount: int32;
  tickets: OfflineTicketSnapshot[];
}

model OfflineTicketScanPayload {
  clientScanId: string;
  validationHash: string;
  scannedAt: utcDateTime;
}

model SyncOfflineTicketScansPayload {
  snapshotId: string;
  deviceId: string;
  scans: OfflineTicketScanPayload[];
}

model OfflineTicketSyncResult {
  clientScanId: string;
  status: "accepted" | "already_validated" | "invalid" | "wrong_event";
  @doc("Revoked invitations retain the invalid status for older offline journals.")
  reason?: "revoked" | "attempt_mismatch";
  ticketId?: string;
  ticketType?: string;
  eventTitle?: string;
  validatedAt?: utcDateTime;
}

model SyncOfflineTicketScansResponse {
  results: OfflineTicketSyncResult[];
}

model ValidationEventResponse {
  accessStartsAt?: utcDateTime;
  accessEndsAt?: utcDateTime;
  id: string;
  bannerUrl?: string;
  title: string;
  startTime: utcDateTime;
  endTime: utcDateTime;
  status: string;
  locationName: string;
  canManage: boolean;
}

model ValidationStaffResponse {
  id: string;
  username: string;
  email: string;
  createdAt: utcDateTime;
  online?: boolean;
}

model AddValidationStaffPayload {
  email: string;
}

model ScannerAccessResponse {
  id: string;
  label: string;
  startsAt: utcDateTime;
  endsAt: utcDateTime;
  revokedAt?: utcDateTime;
  createdAt: utcDateTime;
}

model CreateScannerAccessPayload {
  label: string;
  startsAt: utcDateTime;
  endsAt: utcDateTime;
}

model CreateScannerAccessResponse extends ScannerAccessResponse {
  url: string;
}

model CreateScannerSessionPayload {
  token: string;
}

model ScannerSessionResponse {
  accessStartsAt?: utcDateTime;
  accessEndsAt?: utcDateTime;
  sessionToken: string;
  label: string;
  eventTitle: string;
  locationName: string;
  expiresAt: utcDateTime;
}

model OrganizerFinanceEventResponse {
  eventId: string;
  eventTitle: string;
  startTime: utcDateTime;
  @doc("Gross customer charges in bani including the ticket fee and subsequently refunded orders.")
  ticketValueBani?: int64;
  returnedFeeBani?: int64;
  grossCollectedBani?: int64;
  @doc("Recorded customer refunds in bani. Missing when historical refund amounts are incomplete.")
  refundedBani?: int64;
  grossRevenueRon: int64;
  customerTicketingFeeBani: int64;
  platformFeeBani: int64;
  invoiceServiceFeeBani?: int64;
  ticketsSold: int64;
  refundsNeedingAttention: int64;
}

model RefundQuote {
  refundKind?: "buyer" | "technical" | "standard" | "rescheduled";
  originalStartTime?: utcDateTime;
  currentStartTime?: utcDateTime;
  refundBani?: int64;
  paymentReference?: string; resume?: boolean;
  orderId: string; eventTitle: string; tickets: int64; eligible: boolean;
  grossBani: int64; feeBani: int64; customerReturnedBani: int64;
  costBani?: int64; targetBani?: int64; returnedBani?: int64; shortfallBani: int64;
  responsibility: string; source: string; reason: string; customerStatus: string;
  feeStatus: string; revision: string; history: string[];
}
model RefundDecision {
  expectedRefundBani?: int64;
  revision: string; reason: string; confirmed: boolean;
}
model CostDecision extends RefundDecision {
  technicalRefund: true;
  responsibility: "spottr"; evidence: string;
}
model RefundAttentionResponse {
  orderId: string;
  eventId: string;
  eventTitle: string;
  organizerId: string;
  organizerEmail?: string;
  companyName?: string;
  buyerEmail: string;
  customerTotalBani: int64;
  refundedAmountBani: int64;
  remainingAmountBani: int64;
  platformFeeBani: int64;
  platformFeeStatus: "earned" | "refund_pending" | "refunded" | "needs_review";
  stripeRefundStatus: "none" | "pending" | "partial" | "succeeded" | "failed" | "requires_action";
  refundOrigin: "event_cancellation" | "stripe_dashboard" | "studio" | "rescheduled";
  operationStatus: "requested" | "pending" | "processing" | "stripe_pending" | "succeeded" | "failed" | "needs_review";
  errorMessage?: string;
  ticketCount: int64;
  stripeLivemode: boolean;
  stripeEnvironment?: string;
  purchasedAt: utcDateTime;
  updatedAt: utcDateTime;
}

model RefundReconciliationResponse {
  requiresAttention: boolean;
  refundStatus: "none" | "pending" | "partial" | "succeeded" | "failed" | "requires_action";
  refundedAmountBani: int64;
  customerTotalBani: int64;
}

model PlatformCommissionInvoiceResponse {
  id: string;
  provider: "oblio" | "smartbill";
  status: "pending" | "processing" | "issued" | "failed" | "needs_review";
  transactionCount: int32;
  totalFeeBani: int64;
  series?: string;
  number?: string;
  documentUrl?: string;
  periodStart: string;
  periodEnd: string;
  issuedAt?: utcDateTime;
  createdAt: utcDateTime;
}

model InvoicingSettingsPayload {
  provider: "oblio" | "smartbill";
  enabled: boolean;
  accountEmail: string;
  apiToken?: string;
  companyVatCode: string;
  seriesName: string;
  vatName: string;
  vatPercentage: float64;
  sendEmail: boolean;
  sendToSpv: boolean;
}

model InvoicingSettingsResponse {
  connected: boolean;
  provider?: "oblio" | "smartbill";
  enabled: boolean;
  accountEmail?: string;
  companyVatCode?: string;
  seriesName?: string;
  vatName?: string;
  vatPercentage: float64;
  sendEmail: boolean;
  sendToSpv: boolean;
  credentialsConfigured: boolean;
}

model InvoicingProviderOptionsPayload {
  provider: "oblio" | "smartbill";
  accountEmail: string;
  apiToken?: string;
  companyVatCode: string;
}

model InvoicingSeriesOption {
  name: string;
  default: boolean;
}

model InvoicingVATRateOption {
  name: string;
  percentage: float64;
  default: boolean;
}

model InvoicingProviderOptionsResponse {
  series: InvoicingSeriesOption[];
  vatRates: InvoicingVATRateOption[];
}

model BillingInvoiceResponse {
  id: string;
  orderId: string;
  provider: "oblio" | "smartbill";
  status: "pending" | "processing" | "dispatching" | "issued" | "failed" | "needs_review";
  attemptCount: int32;
  series?: string;
  number?: string;
  documentUrl?: string;
  errorMessage?: string;
  issuedAt?: utcDateTime;
  createdAt: utcDateTime;
  customerName: string;
  customerEmail: string;
  totalAmountRon: int32;
  eventTitle: string;
  refundStatus?: "pending" | "processing" | "issued" | "failed" | "needs_review";
  refundSeries?: string;
  refundNumber?: string;
  refundDocumentUrl?: string;
  refundErrorMessage?: string;
}

// --- ENDPOINTS / RUTE ---

@route("/auth")
interface AuthOperations {
  @summary("Înregistrare utilizator nou")
  @post
  @route("/register")
  register(@body payload: UserRegisterPayload): {
    @statusCode statusCode: 201;
    @body user: User;
  };

  @summary("Autentificare utilizator")
  @post
  @route("/login")
  login(@body payload: UserLoginPayload): {
    @statusCode statusCode: 200;
    token: string;
  };

  @summary("Trimite linkul de resetare a parolei")
  @post
  @route("/forgot-password")
  forgotPassword(@body payload: PasswordResetRequest): MessageResponse;

  @summary("Reseteaza parola folosind tokenul primit pe email")
  @post
  @route("/reset-password")
  resetPassword(@body payload: PasswordResetPayload): MessageResponse;
}

@route("/tickets")
interface TicketWallet {
  @get @route("/{id}/wallet")
  issueWalletPass(@path id: string, @query provider: "apple" | "google"): { url: string; } | {
    @statusCode statusCode: 400 | 401 | 403 | 404 | 409 | 429 | 503;
    @body response: ApiError;
  };
}
@route("/users")
interface UserOperations {
  @summary("Obține profilul utilizatorului curent")
  @get
  @route("/me")
  getMe(): CurrentUser;

  @summary("Actualizează profilul curent")
  @put
  @route("/me")
  updateMe(
    @body profile: {
      username?: string;
      bio?: string;
      preferredLanguage?: "en" | "ro";
      showAttendancePublicly?: boolean;
    },
  ): CurrentUser;

  @summary("Sterge definitiv contul utilizatorului curent")
  @delete
  @route("/me")
  deleteMe(@body payload: { confirmation: string; currentPassword?: string }): {
    @statusCode statusCode: 204;
  };

  @summary("Obține biletele utilizatorului curent")
  @post
  @route("/me/avatar")
  uploadAvatar(): CurrentUser;

  @get
  @route("/me/tickets")
  getUserTickets(): UserTicketResponse[];

  @get
  @route("/me/orders")
  getUserOrders(): UserOrderResponse[];

  @doc("Notify the organizer only. No payment or ticket changes until Studio approval.")
  @post @route("/me/orders/{id}/reschedule-refund")
  requestRescheduleRefund(@path id: string, @body body: { confirmed: boolean; startTime: utcDateTime }): { requested: boolean };

  @summary("Obține evenimentele salvate ale utilizatorului curent")
  @get
  @route("/me/saved-events")
  getSavedEvents(): EventResponse[];

  @get
  @route("/me/hidden-categories")
  listHiddenCategories(): string[];

  @useAuth(BearerAuth)
  @get
  @route("/me/home-genres")
  getHomeGenres(): HomeGenrePreferences;

  /** Replaces only the authenticated user's Home genre preferences. */
  @useAuth(BearerAuth)
  @put
  @route("/me/home-genres")
  saveHomeGenres(@body payload: HomeGenreUpdate): HomeGenrePreferences;

  @post
  @route("/me/hidden-categories")
  hideEventCategory(@body payload: { category: string }): {
    @statusCode statusCode: 204;
  };

  @delete
  @route("/me/hidden-categories/{category}")
  showEventCategory(@path category: string): {
    @statusCode statusCode: 204;
  };

  @get
  @route("/me/billing-details")
  getBillingDetails(): SavedBillingDetailsResponse;

  @put
  @route("/me/billing-details")
  saveBillingDetails(@body payload: BillingDetails): BillingDetails;

  @delete
  @route("/me/billing-details")
  deleteBillingDetails(): {
    @statusCode statusCode: 204;
  };
}

@route("/notifications")
interface NotificationOperations {
  @get
  list(): NotificationListResponse;

  @post
  @route("/read-all")
  markAllRead(@body observation: { snapshot: string; }): {
    success: boolean;
  };

  @post
  @route("/{id}/read")
  markRead(@path id: string, @body observation: { activityVersion: int64; }): {
    success: boolean;
  };
}

@route("/profiles")
interface ProfileOperations {
  @get
  @route("/search")
  search(@query q: string, @query kind?: "people" | "organizers"): PublicProfileResponse[];

  @get
  @route("/{id}")
  get(@path id: string): PublicProfileResponse;
}

@route("/checkout")
interface CheckoutOperations {
  @summary("Recupereaza doar checkout-ul propriu existent, dupa verificarea autentificarii si a starii Stripe; nu creeaza o plata noua")
  @post @route("/recover")
  recover(@body payload: RecoverCheckoutPayload): RecoverCheckoutResponse;
  @summary("Reconciliaza o sesiune Stripe platita cand webhookul Connect intarzie")
  @post
  @route("/reconcile")
  reconcile(@body payload: ReconcileCheckoutPayload): ReconcileCheckoutResponse;

  @summary("Verifica PaymentSheet pe server; confirmarea din aplicatie nu emite singura bilete")
  @post
  @route("/payment-sheet/reconcile")
  reconcilePaymentSheet(@body payload: NativePaymentSheetPayload): ReconcileCheckoutResponse;

  @summary("Anuleaza PaymentIntent inainte de eliberarea rezervarii; o plata reusita simultan este reconciliata")
  @post
  @route("/payment-sheet/cancel")
  cancelPaymentSheet(@body payload: NativePaymentSheetPayload): ReconcileCheckoutResponse;
}

@route("/events")
interface EventOperations {
  @summary("Listă completă de evenimente publice (suportă filtrare după categorie, isLive, geolocație pentru hartă și ID specific)")
  @get
  listEvents(
    @maxLength(120) @query q?: string,
    @query category?: string,
    @query city?: string,
    /** Canonical Romanian venue city for local Home, applied before pagination. */
    @query homeCity?: string,
    @query vibe?: string,
    @query startsAfter?: utcDateTime,
    @doc("Selected outing night in Europe/Bucharest, using [06:00, next local 06:00), applied before pagination.")
    @query nightDate?: string,
    @doc("Also include checkProgram advisories for legacy multi-day overlaps.")
    @query includeUnconfirmed?: boolean,
    @query startsBefore?: utcDateTime,
    @query isLive?: boolean,
    @query latMin?: decimal,
    @query latMax?: decimal,
    @query lonMin?: decimal,
    @query lonMax?: decimal,
    @query organizerId?: string,
    @query page?: int32,
  ): {
    @header("X-Spottr-Home-City") homeCity?: string;
    @body events: EventResponse[];
  };

  @summary("Salvează un eveniment în favorite")
  @post
  @route("/{id}/favorite")
  saveEvent(@path id: string): {
    @statusCode statusCode: 204;
  };

  @summary("Elimină un eveniment din favorite")
  @delete
  @route("/{id}/favorite")
  removeSavedEvent(@path id: string): {
    @statusCode statusCode: 204;
  };

  @summary("Obține intenția curentă, contoarele sociale și activitatea prietenilor")
  @get
  @route("/{id}/social")
  getSocial(@path id: string): EventSocialResponse;

  @summary("Setează statusul Interested sau Going")
  @put
  @route("/{id}/rsvp")
  setRsvp(@path id: string, @body payload: UpdateEventRsvpPayload): EventSocialResponse;

  @summary("Elimină statusul Interested sau Going")
  @delete
  @route("/{id}/rsvp")
  removeRsvp(@path id: string): EventSocialResponse;

  @get
  @route("/{id}/attendees")
  getAttendees(@path id: string): EventAttendeeResponse[];

  @summary("Retired event conversation: always returns 410")
  #deprecated "Event conversations are retired. Use explicitly accepted permanent friend groups."
  @get
  @route("/{id}/safety-group")
  getSafetyGroup(@path id: string): RetiredFeatureResponse;

  @summary("Retired event conversation: always returns 410")
  #deprecated "Event conversations are retired; this endpoint never creates a group."
  @post
  @route("/{id}/safety-group")
  createSafetyGroup(
    @path id: string,
    @body payload: CreateEventSafetyGroupPayload,
  ): RetiredFeatureResponse;

  @summary("Retired event conversation: always returns 410")
  #deprecated "Event conversations are retired."
  @post
  @route("/{id}/safety-group/invite")
  inviteSafetyGroup(
    @path id: string,
    @body payload: CreateEventSafetyGroupPayload,
  ): RetiredFeatureResponse;

  @summary("Retired event conversation: always returns 410")
  #deprecated "Event conversations are retired."
  @post
  @route("/{id}/safety-group/respond")
  respondSafetyGroup(
    @path id: string,
    @body payload: SafetyGroupInviteResponsePayload,
  ): RetiredFeatureResponse;

  @summary("Retired event conversation: always returns 410")
  #deprecated "Event conversations are retired."
  @post
  @route("/{id}/safety-group/messages")
  sendSafetyGroupMessage(
    @path id: string,
    @body payload: SafetyGroupMessagePayload,
  ): RetiredFeatureResponse;

  @summary("Retired event conversation: always returns 410")
  #deprecated "Event conversations are retired."
  @post
  @route("/{id}/safety-group/help")
  sendSafetyGroupHelp(
    @path id: string,
    @body payload: SafetyGroupMessagePayload,
  ): RetiredFeatureResponse;

  @summary("Retired event conversation: always returns 410")
  #deprecated "Event conversations are retired."
  @post
  @route("/{id}/safety-group/help-resolved")
  resolveSafetyGroupHelp(
    @path id: string,
    @body payload: SafetyGroupMessagePayload,
  ): RetiredFeatureResponse;

  @summary("Detalii eveniment public după ID (folosește în spate clauza unificată ListEvents din DB)")
  @get
  @route("/{id}")
  getEventByID(@path id: string): EventResponse;

  @post
  @route("/{id}/tickets/unlock")
  unlockTicket(@path id: string, @body payload: {code: string}): TicketUnlockResponse;

  @summary("Creeaza o sesiune Stripe Checkout pentru biletele selectate")
  @post
  @route("/{id}/tickets/purchase")
  createCheckoutSession(
    @path id: string,
    @body payload: CreateCheckoutSessionPayload,
    @header("Idempotency-Key") idempotencyKey?: string,
  ): {
    @statusCode statusCode: 201;
    @body checkout: CheckoutSessionResponse | NativePaymentSheetResponse;
  } | CheckoutConflictResponse;

  @summary("Rezerva direct un bilet gratuit pentru utilizatorul autentificat")
  @post
  @route("/{id}/tickets/book")
  bookFreeTicket(
    @path id: string,
    @body payload: BookFreeTicketPayload,
    @header("Idempotency-Key") idempotencyKey?: string,
  ): BookFreeTicketResponse | CheckoutConflictResponse;

  @summary("Verifica un cod promo disponibil pentru eveniment")
  @post
  @route("/{id}/promo-code/validate")
  validatePromoCode(
    @path id: string,
    @body payload: ValidatePromoCodePayload,
  ): PromoCodeValidationResponse;

  @summary("Ștergere eveniment")
  @delete
  @route("/{id}")
  deleteEvent(@path id: string): {
    @statusCode statusCode: 204;
  };

  @summary("Check-in la un eveniment live")
  @post
  @route("/{id}/check-in")
  checkIn(@path id: string): {
    @statusCode statusCode: 200;
    success: boolean;
  };

  @summary("Adaugă un comentariu")
  @post
  @route("/{id}/comments")
  addComment(
    @path id: string,
    @body content: {
      content: string;
    },
  ): Comment;

  @summary("Obține comentariile unui eveniment")
  @get
  @route("/{id}/comments")
  getComments(@path id: string, @query page?: int32): Comment[];

  @summary("Obține lista de prieteni acceptați care merg la acest eveniment")
  @get
  @route("/{id}/friends")
  getFriendsGoingToEvent(@path id: string): UserMinResponse[];
}

@route("/friends")
interface FriendOperations {
  @summary("Lista de prieteni acceptați")
  @get
  listFriends(): PublicProfileResponse[];

  @summary("Trimite cerere de prietenie")
  @post
  @route("/request/{userId}")
  sendRequest(@path userId: string): {
    @statusCode statusCode: 201;
  };

  @summary("Acceptă sau refuză o cerere de prietenie")
  @put
  @route("/request/{userId}")
  respondToRequest(
    @path userId: string,
    @body action: {
      status: "accepted" | "declined";
      notificationId?: string;
      requestId?: string;
    },
  ): {
    @statusCode statusCode: 200;
    @body body: { relationship: "none" | "friends"; removedNotificationIds: string[]; };
  };

  @summary("Elimina un prieten")
  @delete
  @route("/{userId}")
  removeFriend(@path userId: string): {
    @statusCode statusCode: 200;
    relationship: "none";
  };

  @post
  @route("/connect/{userId}")
  connect(@path userId: string): {
    @statusCode statusCode: 200;
    relationship: "friends";
  };

  @summary("Obține cererile de prietenie primite")
  @get
  @route("/requests")
  getFriendRequests(): PublicProfileResponse[];
}

@route("/spotify")
interface SpotifyOperations {
  @get
  @route("/search")
  searchArtists(@query q: string): SpotifyArtistResponse[];
}

@route("/organizers")
interface OrganizerSocialOperations {
  @post
  @route("/{userId}/follow")
  follow(@path userId: string): {
    followsOrganizer: boolean;
  };

  @delete
  @route("/{userId}/follow")
  unfollow(@path userId: string): {
    followsOrganizer: boolean;
  };
}

@route("/organizers")
interface OrganizerUpdatePublicOperations {
  @get
  @route("/{id}/updates")
  listActiveUpdates(@path id: string): OrganizerEventUpdateResponse[];
}

@route("/events")
interface EventUpdatePublicOperations {
  @get
  @route("/{id}/updates")
  listActiveUpdates(@path id: string): OrganizerEventUpdateResponse[];
}

@route("/feed")
interface FeedOperations {
  @get
  list(): SocialFeedItemResponse[];
}

@route("/promotions")
interface PromotionPublicOperations {
  @get
  @route("/active")
  listActive(@query homeCity?: string): {
    @header("X-Spottr-Home-City") homeCity?: string;
    @body promotions: PromotedEventResponse[];
  };

  @post
  @route("/{id}/track")
  track(@path id: string, @body payload: TrackPromotionMetricPayload): {
    @statusCode statusCode: 204;
  };
}

@route("/dashboard")
interface DashboardOperations {
  @get
  @useAuth(BearerAuth)
  @route("/places/autocomplete")
  searchVenues(@query q: string, @query session: string, @query language?: "en" | "ro"): VenuePrediction[];

  @get
  @useAuth(BearerAuth)
  @route("/places/details")
  getVenueDetails(@query placeId: string, @query session: string, @query language?: "en" | "ro"): VenueDetails;

  @get
  @route("/promotions/plans")
  listPromotionPlans(): PromotionPlanResponse[];

  @get
  @route("/promotions")
  listPromotionCampaigns(): PromotionCampaignResponse[];

  @get
  @route("/promotions/availability")
  getPromotionAvailability(
    @query plan: "one_day" | "thu_sat" | "full_week",
    @query startDate: string,
  ): PromotionAvailabilityResponse;

  @post
  @route("/promotions/checkout")
  createPromotionCheckout(
    @header("Idempotency-Key") idempotencyKey?: string,
    @body payload: CreatePromotionCheckoutPayload,
  ): {
    @statusCode statusCode: 201;
    @body response: PromotionCheckoutResponse;
  };

  @post
  @route("/promotions/{id}/reconcile")
  reconcilePromotionCheckout(@path id: string): PromotionReconciliationResponse;

  @get
  @route("/finance")
  @summary("Situația financiară a evenimentelor organizatorului, bazată pe comenzi finalizate")
  getFinance(): OrganizerFinanceEventResponse[];

  @post
  @route("/finance/payments/search")
  @doc("Organizer ticket payments and the refund review queue. Scoped by the signed-in organizer before pagination.")
  searchPayments(@body payload: StudioPaymentQuery): StudioPaymentPage | {
    @statusCode statusCode: 400 | 401 | 403 | 413 | 429 | 500 | 503;
    @body response: {error: string};
  };

  @post
  @route("/finance/documents/search")
  @doc("Search the authenticated organizer's documents, including separate credit notes. Matching counts cover all pages.")
  searchDocuments(@body payload: StudioDocumentQuery): StudioDocumentPage | {
    @statusCode statusCode: 400 | 401 | 403 | 413 | 429 | 500 | 503;
    @body response: {error: string};
  };

  @get @route("/finance/orders/{id}/refund") previewRefund(@path id:string): RefundQuote;
  @post @route("/finance/orders/{id}/refund") refundOrder(@path id:string, @body body:RefundDecision): RefundQuote;

  @get
  @route("/finance/refunds-attention")
  @summary("Refundurile parțiale sau neclare care necesită verificare pentru organizator")
  listRefundsRequiringAttention(): RefundAttentionResponse[];

  @post
  @route("/finance/refunds-attention/{id}/reconcile")
  @summary("Reîncarcă statusul refundului direct din Stripe și îl reconciliază")
  reconcileRefundRequiringAttention(@path id: string): RefundReconciliationResponse;

  @get
  @route("/finance/invoices")
  @summary("Facturile lunare emise de SPOTTR pentru comisioanele organizatorului")
  getPlatformCommissionInvoices(): PlatformCommissionInvoiceResponse[];

  @get
  @route("/invoicing/settings")
  getInvoicingSettings(): InvoicingSettingsResponse;

  @post
  @route("/invoicing/options")
  getInvoicingProviderOptions(@body payload: InvoicingProviderOptionsPayload): InvoicingProviderOptionsResponse;

  @put
  @route("/invoicing/settings")
  saveInvoicingSettings(@body payload: InvoicingSettingsPayload): InvoicingSettingsResponse;

  @delete
  @route("/invoicing/settings")
  disconnectInvoicing(): {
    @statusCode statusCode: 204;
  };

  @get
  @route("/invoicing/invoices")
  listBillingInvoices(): BillingInvoiceResponse[];

  @post
  @route("/invoicing/invoices/{id}/retry")
  retryBillingInvoice(@path id: string): {
    @statusCode statusCode: 202;
    status: "pending";
  };

  @post
  @route("/organizer/profile")
  @summary("Trimite datele pentru un profil nou sau existent de organizator (Validare ANAF)")
  submitProfile(@body payload: SubmitOrganizerProfilePayload): OrganizerProfile;

  @get
  @route("/organizer/profile/{id}")
  @summary("Preia profilul privat al organizatorului curent; administratorii pot consulta orice profil")
  getProfile(@path id: string): OrganizerProfile;

  @post
  @route("/organizer/agreement")
  @summary("Inregistreaza acceptarea acordului pentru organizatori")
  acceptOrganizerAgreement(@body payload: AcceptOrganizerAgreementPayload): OrganizerProfile;

  @summary("Creeaza sau reia onboarding-ul Stripe Connect pentru organizatorul curent")
  @post
  @route("/stripe/account-link")
  createStripeAccountLink(@query client?: "native" | "native-preview"): StripeAccountLinkResponse;

  @summary("Actualizeaza starea Stripe Connect a organizatorului curent")
  @get
  @route("/stripe/status")
  getStripeAccountStatus(): OrganizerProfile;

  @summary("Creeaza un link temporar catre Stripe Express Dashboard al organizatorului curent")
  @post
  @route("/stripe/login-link")
  createStripeLoginLink(): StripeAccountLinkResponse;

  @summary("Inchide si deconecteaza contul Stripe Express al organizatorului curent")
  @delete
  @route("/stripe/account")
  disconnectStripeAccount(): {
    @statusCode statusCode: 204;
  };

  @summary("Creare eveniment nou (doar Organizatori/Admini)")
  @post
  @route("/events")
  createEvent(@body event: CreateEventPayload): {
    @statusCode statusCode: 201;
    @body created: EventResponse;
  };

  @get
  @route("/events")
  @summary("Obține lista de evenimente ale organizatorului curent (cu statistici agregate complete)")
  getOrganizerEvents(): EventResponse[];

  @post
  @route("/events/{id}")
  @summary("Editează un eveniment existent (doar Organizatori/Admini)")
  editEvent(@path id: string, @body event: UpdateEventPayload): EventResponse;

  @get
  @route("/events/{id}")
  @summary("Obține detaliile administrative complete ale unui singur eveniment din dashboard (GetEventWithStats)")
  getEventWithStats(@path id: string): EventResponse;

  @get
  @route("/events/{id}/operations")
  @summary("Operațiunile și impactul agregat ale unei ediții, exclusiv pentru organizatorul ei")
  getStudioOperations(@path id: string, @query entryMinutes?: 15 | 30 | 60, @query gateId?: string, @query result?: "duplicates" | "refusals"): StudioOperations;

  @delete
  @route("/events/{id}")
  @summary("Șterge un eveniment (doar Organizatori/Admini)")
  deleteEvent(@path id: string): {
    @statusCode statusCode: 204;
  };

  @get
  @route("/events/{id}/updates")
  getEventUpdates(@path id: string): OrganizerEventUpdateResponse[];

  @post
  @route("/events/{id}/updates")
  createEventUpdate(
    @path id: string,
    @body payload: CreateOrganizerEventUpdatePayload,
  ): {
    @statusCode statusCode: 201;
    @body response: OrganizerEventUpdateResponse;
  };

  @delete
  @route("/events/{id}/updates/{updateId}")
  deleteEventUpdate(@path id: string, @path updateId: string): {
    @statusCode statusCode: 204;
  };

  @summary("Creare tip de bilet pentru un eveniment")
  @post
  @route("/events/{id}/ticket-types")
  createTicketType(
    @path id: string,
    @body ticketType: CreateTicketTypePayload,
  ): {
    @statusCode statusCode: 201;
    @body response: {
      status: "success";
    };
  };

  @get
  @route("/events/{id}/invitations")
  listInvitations(@path id: string): InvitationTicketResponse[];

  @post
  @route("/events/{id}/invitations")
  createInvitation(@path id: string, @body payload: CreateInvitationPayload): {
    @statusCode statusCode: 201;
    @body response: InvitationTicketResponse[];
  };

  @get
  @route("/events/{id}/cancellation-request")
  getEventCancellationRequest(@path id: string):
    | EventCancellationRequestResponse
    | { @statusCode statusCode: 204 };

  @post
  @route("/events/{id}/cancellation-request")
  createEventCancellationRequest(
    @path id: string,
    @body payload: CreateEventCancellationPayload,
  ): {
    @statusCode statusCode: 201;
    @body response: EventCancellationRequestResponse;
  };

  @delete
  @route("/events/{id}/invitations/{invitationId}")
  revokeInvitation(@path id: string, @path invitationId: string): {
    @statusCode statusCode: 204;
  };

  @delete
  @route("/events/{id}/invitations/{invitationId}/permanent")
  deleteInvitation(@path id: string, @path invitationId: string): {
    @statusCode statusCode: 204;
  };

  @get
  @route("/events/{id}/promo-codes")
  listPromoCodes(@path id: string): PromoCodeResponse[];

  @post
  @route("/events/{id}/promo-codes")
  createPromoCode(@path id: string, @body payload: CreatePromoCodePayload): {
    @statusCode statusCode: 201;
    @body response: { id: string };
  };

  @delete
  @route("/events/{id}/promo-codes/{promoId}")
  deactivatePromoCode(@path id: string, @path promoId: string): {
    @statusCode statusCode: 204;
  };

}

@route("/dashboard/ticket-validation")
interface TicketValidationOperations {
  @get
  @route("/events/{id}/tickets/stream")
  @doc("Authenticated, bounded event stream with full entry counts and a per-stream cursor.")
  streamAdmissions(@path id: string): { @header contentType: "text/event-stream"; @body response: string; } | { @statusCode statusCode: 401 | 403 | 404 | 429 | 503; @body response: ApiError; };

  @post
  @route("/events/{id}/tickets/search")
  @doc("Admission roster for the owner and assigned staff. Search by holder or exact code. No credentials in URLs or results.")
  searchValidationTickets(@path id: string, @body payload: TicketRegistryRequest,
    @doc("Return authorized event totals with an empty ticket list, without searching holders.")
    @query totalsOnly?: boolean,
    @doc("Optional Studio order. Unused admissions first, then newest validations, with ticket ID as the tie-breaker. Keep the same order while paging.")
    @query order?: "admission"): TicketRegistryResponse | {
    @statusCode statusCode: 400 | 401 | 403 | 404 | 429 | 500 | 503;
    @body response: ApiError;
  };

  @post
  @route("/events/{id}/tickets/validate-code")
  @doc("Online admission by short code. Uses the same single-use validation as QR scans.")
  validateManualTicket(@path id: string, @body payload: { @maxLength(24) code: string; attemptId?: string }): TicketValidationResponse | {
    @statusCode statusCode: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503;
    @body response: ApiError;
  };

  @post
  @route("/events/{id}/presence")
  @doc("Refresh the authenticated staff member's assigned station while it is in use.")
  touchStudioStation(@path id: string, @body payload: { station: "entry" | "desk" }): void;

  @get
  @route("/events/{id}/scans")
  @doc("Validated tickets for an event the authenticated account owns or is assigned to scan. Mine is always the authenticated account. Results are newest first; pass nextCursor to load older scans.")
  listValidationScans(
    @path id: string,
    @query scope?: "all" | "mine",
    @query gateId?: string,
    @query midnight?: "before" | "after",
    @query ticketTypeId?: string,
    @query kind?: "ticket" | "invitation",
    @query source?: "online" | "offline",
    @doc("Inclusive start of the validation interval.") @query from?: utcDateTime,
    @doc("Exclusive end of the validation interval.") @query until?: utcDateTime,
    @query @minValue(1) @maxValue(100) limit?: int32,
    @query @maxLength(256) cursor?: string,
  ): ValidationScanHistoryResponse | {
    @statusCode statusCode: 400 | 401 | 403 | 404 | 429 | 500;
    @body response: ApiError;
  };

  @get
  @route("/events/{id}/my-scans")
  @doc("Legacy personal history: the most recent 20 validated tickets, with the total personal count.")
  listMyValidationScans(@path id: string): ValidationScanHistoryResponse;

  @get
  @route("/events")
  listValidationEvents(): ValidationEventResponse[];

  @get
  @route("/events/{id}/staff")
  listValidationStaff(@path id: string): ValidationStaffResponse[];

  @post
  @route("/events/{id}/staff")
  addValidationStaff(@path id: string, @body payload: AddValidationStaffPayload): {
    @statusCode statusCode: 204;
  };

  @delete
  @route("/events/{id}/staff/{userId}")
  removeValidationStaff(@path id: string, @path userId: string): {
    @statusCode statusCode: 204;
  };

  @post
  @route("/events/{id}/offline-snapshot")
  createOfflineSnapshot(@path id: string, @query version?: int32, @query deviceId?: string, @query gate?: int32, @query gates?: int32):
    | {
        @statusCode statusCode: 200;
        @body response: OfflineValidationSnapshotResponse;
      }
    | {
        @statusCode statusCode: 400 | 403 | 404 | 500;
        @body response: ApiError;
      };

  @post
  @route("/events/{id}/offline-sync")
  syncOfflineScans(
    @path id: string,
    @body payload: SyncOfflineTicketScansPayload,
  ):
    | {
        @statusCode statusCode: 200;
        @body response: SyncOfflineTicketScansResponse;
      }
    | {
        @statusCode statusCode: 400 | 403 | 404 | 500;
        @body response: ApiError;
      };

  @get
  @route("/events/{id}/quick-access")
  listScannerAccess(@path id: string): ScannerAccessResponse[];

  @post
  @route("/events/{id}/quick-access")
  createScannerAccess(
    @path id: string,
    @body payload: CreateScannerAccessPayload,
  ): {
    @statusCode statusCode: 201;
    @body response: CreateScannerAccessResponse;
  };

  @delete
  @route("/events/{id}/quick-access/{accessId}")
  revokeScannerAccess(@path id: string, @path accessId: string): {
    @statusCode statusCode: 204;
  };

  @post
  @route("/events/{id}/tickets/validate")
  validateTicket(
    @path id: string,
    @body ticket: {
      validationHash: string;
      attemptId?: string;
    },
  ):
    | {
        @statusCode statusCode: 200;
        @body response: TicketValidationResponse;
      }
    | {
        @statusCode statusCode: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503;
        @body response: TicketValidationError;
      };
}

model ValidationScanHistoryResponse {
  archived?: boolean;
  gates?: { id: string; name: string; }[];
  totalScans: int64;
  scans: ValidationScanHistoryItem[];
  nextCursor?: string;
}

model ValidationScanHistoryItem {
  ticketId: string;
  ticketType: string;
  ticketTypeId?: string;
  kind?: "ticket" | "invitation";
  source?: "online" | "offline";
  validatedAt: string;
  scannedBy: ValidationScanActor;
}

model ValidationScanActor {
  userId?: string;
  scannerAccessId?: string;
  name: string;
  kind: "user" | "access" | "unknown";
}

model CommissionTerms { @minValue(0) @maxValue(10000) rateBps: int32; @minValue(0) @maxValue(100000) perTicketBani: int32; @minValue(0) @maxValue(100000) perOrderBani?: int32; }
model CommissionStandard extends CommissionTerms { revision: int64; }
model OrganizerCommission { organizerId: string; companyName: string; email: string; override: CommissionTerms | null; revision: int64; }
model CommissionSettings { standard: CommissionStandard; organizers: OrganizerCommission[]; }
model SetStandardCommissionPayload extends CommissionStandard { basis: "per_order" | "per_ticket"; }
model SetOrganizerCommissionPayload { basis: "per_order" | "per_ticket" | "inherit"; override: CommissionTerms | null; revision: int64; }
model CommissionSaved { saved: boolean; }
model OrganizerDirectorySearch { search: string; status: string; after: string; }
model OrganizerDirectoryItem {
  userId: string; companyName: string; cui: string; username: string; email: string;
  verificationStatus: string; accountActive: boolean; stripeStatus: string; createdAt: string; updatedAt: string;
}
model OrganizerDirectoryPage { items: OrganizerDirectoryItem[]; nextCursor: string; }
model OrganizerDirectoryEvent { id: string; title: string; startTime: string; status: string; location: string; }
model OrganizerDirectoryDetail extends OrganizerDirectoryItem {
  fiscalAddress: string; verifiedAt: string; stripeAccountId: string; stripeChargesEnabled: boolean; stripePayoutsEnabled: boolean; stripeDetailsSubmitted: boolean;
  agreementVersion: string; agreementAcceptedAt: string;
  standard: CommissionStandard; commissionOverride: CommissionTerms | null; commissionRevision: int64;
  eventCount: int64; upcomingCount: int64; liveRefundsAttention: int64; testRefundsAttention: int64; unknownRefundsAttention: int64;
  recentEvents: OrganizerDirectoryEvent[];
}
model AdminAccess {
  environment: string;
  state: string;
  role: string;
  @doc("Only set for the isolated prelaunch staging console. Other deployments require MFA.")
  stagingSession?: boolean;
  expires?: string;
  sensitiveUntil?: string;
  permissions: string[];
}

model AdminFilter {
  view: string;
  id?: string;
  term?: string;
  scope?: string;
  environment?: string;
  severity?: string;
  domain?: string;
  organizer?: string;
  event?: string;
  assignee?: string;
  start?: string;
  end?: string;
  currency?: string;
  page?: int32;
}

model AdminTransition {
  action: string;
  id: string;
  revision: int32;
  reason?: string;
  until?: string;
  value?: string;
  options?: Record<string>;
}

model AdminFact {
  key: string;
  value: string;
}

model AdminEntry {
  id: string;
  kind: string;
  title: string;
  state: string;
  environment?: string;
  severity?: string;
  time?: string;
  owner?: string;
  event?: string;
  organizer?: string;
  revision?: int32;
  facts?: AdminFact[];
  destination?: string;
  target?: string;
}

model AdminDataset {
  checkedAt: string;
  heartbeat?: string;
  rows: AdminEntry[];
  more?: boolean;
  unavailable?: string[];
  csv?: string;
}

@route("/admin")
interface AdminOperations {
  @post @route("/access") adminAccess(@body body: { code?: string }): AdminAccess;
  @post @route("/inspect") adminInspect(@body body: AdminFilter): AdminDataset;
  @post @route("/transition") adminTransition(@body body: AdminTransition): AdminDataset;
  @post @route("/organizer-directory") searchOrganizerDirectory(@body payload: OrganizerDirectorySearch): OrganizerDirectoryPage;
  @get @route("/organizer-directory/{id}") getOrganizerDirectoryDetail(@path id: string): OrganizerDirectoryDetail;
  @get @route("/commissions") getCommissions(): CommissionSettings;
  @put @route("/commissions/standard") setStandardCommission(@body payload: SetStandardCommissionPayload): CommissionSaved;
  @put @route("/organizers/{id}/commission") setOrganizerCommission(@path id: string, @body payload: SetOrganizerCommissionPayload): CommissionSaved;
  @get
  @route("/organizers")
  listOrganizerVerifications(): OrganizerVerificationRequest[];

  @patch
  @route("/organizers/{id}/verification")
  reviewOrganizerVerification(
    @path id: string,
    @body payload: ReviewOrganizerVerificationPayload,
  ): OrganizerProfile;

  @get
  @route("/event-cancellations")
  listEventCancellationRequests(): EventCancellationRequestResponse[];

  @post
  @route("/event-cancellations/{id}/approve")
  approveEventCancellation(
    @path id: string,
    @body payload: ApproveEventCancellationPayload,
  ): {
    @statusCode statusCode: 202;
    @body response: { status: "refunding" };
  };

  @post
  @route("/event-cancellations/{id}/reject")
  rejectEventCancellation(
    @path id: string,
    @body payload: ReviewEventCancellationPayload,
  ): { @statusCode statusCode: 204 };

  @post
  @route("/event-cancellations/{id}/retry")
  retryEventCancellation(@path id: string): {
    @statusCode statusCode: 202;
    @body response: { status: "refunding" };
  };

  @get @route("/refunds/{id}/cost") reviewCost(@path id:string): RefundQuote;
  @post @route("/refunds/{id}/cost") confirmCost(@path id:string, @body body:CostDecision): RefundQuote;
  @get
  @route("/refunds-attention")
  listRefundsRequiringAttention(): RefundAttentionResponse[];

  @post
  @route("/refunds-attention/{id}/reconcile")
  reconcileRefundRequiringAttention(@path id: string): RefundReconciliationResponse;

  @get
  @route("/promotion-invoices-attention")
  listPromotionInvoicesRequiringAttention(): PromotionInvoiceAttentionResponse[];
}

@route("/ticket-validation/quick-access")
interface QuickScannerOperations {
  @post
  @route("/session")
  createScannerSession(@body payload: CreateScannerSessionPayload): ScannerSessionResponse;

  @post
  @route("/validate-code")
  validateManualTicket(@body payload: { @maxLength(24) code: string; attemptId?: string }): TicketValidationResponse | {
    @statusCode statusCode: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503;
    @body response: ApiError;
  };

  @post
  @route("/validate")
  validateTicket(
    @body ticket: {
      validationHash: string;
      attemptId?: string;
    },
  ):
    | {
        @statusCode statusCode: 200;
        @body response: TicketValidationResponse;
      }
    | {
        @statusCode statusCode: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503;
        @body response: TicketValidationError;
      };
}

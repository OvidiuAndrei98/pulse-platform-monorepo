# Native ticket payments

Hosted Stripe Checkout remains the default. Native apps request `client: "native_sheet"`
on the existing ticket purchase endpoint and must send a UUID `Idempotency-Key`.
Only the platform API creates the PaymentIntent, charges the persisted price and fee,
and issues tickets after server-side verification.

## Ticket commission

The standard commission is **5.5% of the discounted ticket subtotal plus
1.50 RON once per paid order**. The API rounds the percentage component up
to the nearest ban. Free bookings and automatic invoicing add no fee.

The [Express order fee migration](internal/database/migrations/20261213010000_express_order_fees.sql)
sets this standard. Admins can update it later. Negotiated rates take precedence,
including existing agreements that charge a fixed amount per ticket. The API
stores the applied rate, fee basis and amounts on each order. Changes to the
standard leave existing orders unchanged.

For every new paid checkout, both clients must send `expectedTotalBani` (the
amount the buyer pays) and `expectedPlatformFeeBani` (the full commission).
The buyer either pays the fee on top of the subtotal or the organizer covers
it from the proceeds. For two 50 RON tickets bought together at the standard
rate, the commission is 7 RON in either case.

| Fee paid by | Buyer pays | `expectedTotalBani` | `expectedPlatformFeeBani` |
| --- | ---: | ---: | ---: |
| Buyer | 107 RON | 10700 | 700 |
| Organizer | 100 RON | 10000 | 700 |

Deploy both clients alongside the API. If either amount is missing or differs
from the server calculation, the API returns HTTP 409 `CHECKOUT_PRICE_CHANGED`
before reserving tickets or creating a Stripe payment. Paid sales also require
an eligible Stripe Express account and acceptance of organizer agreement
version `2026-12-13`. If either check fails, the API returns HTTP 409
`STRIPE_EXPRESS_REQUIRED`.

## Deploy before releasing the native build

1. Apply `internal/database/migrations/20261011190000_native_payment_sheets.sql` before
   deploying the updated API and its reconciliation worker.
2. Configure `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY` from the **same Stripe
   platform account and mode**. Use a test pair for staging. The backend checks the
   key prefixes/modes before reserving stock; the deployment owner must also verify
   that both keys belong to the same account. Do not expose the secret key to the app.
3. Deliver connected-account Snapshot events to `/api/v1/stripe/connect/webhook`
   with `STRIPE_CONNECT_WEBHOOK_SECRET`. Keep `payment_intent.succeeded`,
   `payment_intent.canceled`, `payment_intent.payment_failed`,
   `payment_intent.processing`, `payment_intent.requires_action`, hosted Checkout,
   refund and access revocation events enabled. Send account status changes to
   the platform Thin destination `/api/v1/stripe/connect/v2/webhook` using
   `STRIPE_CONNECT_V2_WEBHOOK_SECRET`. See the [full destination matrix](../engineering/stripe-accounts-v2.md).
4. Run the API reconciliation worker. A native payment reservation expires after
   30 minutes, but stock is released only after Stripe confirms cancellation. A
   processing payment or unknown provider result stays reserved for reconciliation.
5. Rebuild the native app with Stripe React Native and test on physical iOS/Android
   devices. Web/Expo Go alone cannot validate PaymentSheet, bank-app/3DS returns or
   native Apple Pay/Google Pay configuration. Wallet setup is separate from cards.

## Native app setup

Transaction visibility requires `20261014220000_checkout_payment_attempts.sql`.
Reservations and Stripe intents remain internal until Stripe reports submission
evidence (processing/authentication, a charge, or a declined payment). The native
and hosted reconciliation paths record this idempotently; merely opening or
closing the form does not create a visible SPOTTR transaction. Completed/refunded
legacy orders remain visible. Invoice creation still requires a completed live
payment and enabled organizer invoicing. The invoice is attached asynchronously
to the same transaction; no invoice is issued for pending/failed attempts.

On explicit native checkout retry, the API distinguishes an unsubmitted intent
from a submitted/unknown result. Only a confirmed cancellation of the old intent
allows a new purchase; a concurrent successful payment is fulfilled instead.
Missing attempt evidence in an older API response is treated as unknown.

The card PaymentSheet uses the account and publishable key returned by the API;
there is no Stripe secret key or hardcoded connected account in the app. Web
continues to use hosted Checkout. Native screen styling is dark with the SPOTTR
pink accent; the library supplies the payment controls and bank authentication.

Optional wallet settings are documented in `apps/spottr-native/.env.sample`:

- `SPOTTR_NATIVE_APPLE_MERCHANT_ID`: an Apple Merchant ID with the Stripe payment
  processing certificate configured. Without it, Apple Pay is not requested.
- `SPOTTR_NATIVE_GOOGLE_PAY_ENABLED=true`: enable only for a configured Google Pay
  build. The API's Stripe public-key mode selects test versus production mode.

The current backend explicitly enables card payments. Link and other payment
methods are not enabled by this integration.

After installing dependencies on the Mac, run
`pnpm --filter @apps/spottr-native prebuild:ios` and
`pnpm --filter @apps/spottr-native ios`. For Android, use
`pnpm --filter @apps/spottr-native android`. A Metro reload of an old installed
binary cannot add Stripe, Keyboard Controller or Haptics native modules.

Before presenting Stripe, native checkout commits recovery context to Expo
SecureStore (iOS Keychain / Android Keystore-backed storage). Records are scoped
by API URL and stable account ID, with a separate guest scope, and contain no
card data, billing details or copied login tokens. In-memory capabilities are
cleared when the account changes; returning to the same account restores only
its own records using the current login token.

After a cold start and auth hydration, the app reconciles saved orders quietly
from the main tabs. Pending/offline/missing responses never open a payment screen
on startup and remain recoverable. Checks also run on foreground/tab return,
with a bounded batch and per-order cooldown instead of continuous polling.
Active event links, checkout and scanner screens take precedence. Only an
API-confirmed completed order opens the success sheet over its event, once; an
explicit checkout's existing success handoff prevents a duplicate presentation.
Checkout waits for storage hydration before allowing another purchase of the
same event. Explicit cancellation uses the existing server state machine, so a
cancellation race can still show success. Failed/refunded orders are removed
only after server confirmation; successful orders remain recoverable until their
confirmation is dismissed. A failed secure-storage cleanup remains retryable.

Ticket creation, the completed order state and the purchase notification commit
in one database transaction. A database error rolls that transaction back; it
does not erase the reserved order or the bound Stripe payment. Webhook retries
and the API reconciliation worker retry fulfillment independently of the app.
Duplicate confirmation deliveries reuse the completed order without issuing
extra tickets. Email delivery has its own durable retry worker after commit, so
an email-provider failure does not remove or delay access to an issued QR code.

Recovery applies to payments started with this client version. Older terminated
sessions have no saved capability; server reconciliation/webhooks and My tickets
(or the guest ticket email) remain their recovery path. Uninstalling or clearing
device storage is not guaranteed to preserve local recovery.

## Contract and recovery

Creation returns `mode: "payment_sheet"`, `orderId`, `paymentIntentId`,
`paymentIntentClientSecret`, `stripeAccountId`, `publishableKey` and an ISO8601
`expiresAt`. The SDK must use the returned connected account. Card entry belongs
to Stripe; no card details should pass through the SPOTTR API.

`POST /api/v1/checkout/payment-sheet/reconcile` and `/cancel` accept the exact
`orderId`, `eventId`, `paymentIntentId` and `paymentIntentClientSecret`. The secret is
the guest payment capability. Send it only over HTTPS in the request body and
exclude it from logs, analytics, URLs, navigation state and ordinary storage.
The native recovery journal may persist it only through SecureStore with
`WHEN_UNLOCKED_THIS_DEVICE_ONLY`, one small item per order; there is no
AsyncStorage/localStorage fallback. A failed journal write prevents presenting
Stripe and attempts server cancellation. Responses use `Cache-Control: no-store`.

Both endpoints return the committed order state: `pending`, `completed`, `failed`
or `refunded`. A successful SDK dismissal or redirect alone is not payment proof.
If cancellation races payment confirmation, reconciliation returns the actual
state and can complete the order instead of canceling it. A failed card attempt
is retryable and does not release inventory. Existing durable email, invoice and
refund handling runs after the same transaction used by hosted Checkout.

Creation retries reuse the same order and Stripe idempotency key. Client secrets
are not saved in the idempotency response JSON. If Stripe creation remains
uncertain, the reservation is quarantined in `checkout_reservation_reviews`;
do not manually release it until the external PaymentIntent is identified and
confirmed canceled, or paid and bound for fulfillment/refund review. Reusing a
different idempotency key is not recovery for an uncertain original payment.

## Regression tests

Run `go test ./internal/payments ./internal/router`. Integration tests additionally
require `ISOLATION_TEST_DATABASE_URL` pointing to a fully migrated database named
`spottr_security_test` on `127.0.0.1`; their guard refuses any other host/database.
They use only a local mock Stripe server, including concurrent success/cancel,
repeated callbacks, exact-account/capability validation, unknown cancellation,
expiry, retryable failures and idempotent creation. Real Stripe test-mode payments,
3DS, cancellation and refunds remain necessary before deployment.

Native regression tests: `pnpm --filter @apps/spottr-native test`. The recovery
tests simulate process restart, changed login tokens/accounts, guests, missing
or corrupt storage, concurrent writes, offline/ambiguous results and native Back.
The UI tests execute the actual startup/confirmation components with simulated
native views, storage and API responses. On a real device, start a Stripe **test**
payment, terminate the app before confirmation, then reopen it; verify pending,
paid, canceled and offline outcomes, including return from bank authentication.

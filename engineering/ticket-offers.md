# Ticket access and group offers

## Rollout

1. Run `api/db/access_schedule_impact.sql` as a read-only query on the target before changing old editions. It lists future and ongoing editions, unassigned admissions, early shifts and prepared lists. Review these with the organizer before setting new access times.
2. Apply Goose migrations in timestamp order. `20261228100000` introduces nullable admission times. `20261228110000` adds optional tier configuration and immutable order terms. Both preserve existing rows. Regenerate sqlc and API clients using the project tasks.
3. Ensure every catalog reader and checkout worker runs the new API before enabling offer writes in Studio. An older API can return protected tiers publicly and cannot enforce the new limits. Purge old public event data when changing visibility. Never cache unlocked responses, purchase secrets or grant tokens in shared storage. A tier previously published as public can remain visible in downloaded copies.
4. Keep clients with older contracts on individual public tiers. New authorization requirements and quantity limits apply on the server to all clients. Roll back to an offer-aware API if needed. The offers migration refuses downgrade with configured products, secrets or historical terms. Preserve accepted orders and their prices during recovery.

## Admission

All intervals include opening and exclude closing. Store instants as `timestamptz` and display event times in Europe/Bucharest. Reject nonexistent wall times. The editor offers both UTC offsets for repeated admission hours. On a new event the API defaults both limits to the show times. On edit omission preserves both saved limits. Both fields must be supplied together when setting an interval. An active session must overlap the event gate interval.

Old editions with both limits absent retain the pre-migration rules. Unassigned tickets have no lower bound and expire at closing. Session-specific admissions must also be within their assigned session and its last-entry deadline. Explicit admission times narrow all admissions. The earlier of the session and event cutoffs also closes new reservations. Staff preparation may begin up to 24 hours before explicit opening. Legacy shifts retain the show-time minimum. Staff authorization alone never permits early admission.

A schedule edit marks prepared snapshots with their first change time and notifies staff and affected ticket accounts. Reconcile pending scans and prepare a fresh list before using it again. An offline device cannot learn about a new restriction until it reconnects.

## Checkout

- Each order item is one tier. `quantity` counts people, including groups. `groupCount` counts packages. Remaining individual quantity equals `quantity - groupCount × size`. The current checkout allows 2–8 per group, at most 8 people per tier and 16 per paid order. Protected-tier quotas count all people on the tier, including existing reservations and sales before activation.
- Recheck actor, scope, validity period, stock, price and quotas under the usual event and tier locks. Check the database clock again after waiting for other tiers or a promo. Count pending and completed groups with the same status rule used for occupied seats. A failed reservation releases both. A late payment that cannot reacquire all inventory goes to refund review. Confirmed full refunds release seats through the existing refund path. A partial refund under review retains the reservation.
- Paid groups use an integer RON fixed total or a percentage discount of 1–99. Compute the percentage in integer bani and round once per package to the nearest whole RON, half up, matching the existing integer-RON order subtotal. Split each group evenly in bani. Give one extra ban to each of the first remaining members. For 100 RON split three ways the amounts are 3334, 3333 and 3333 bani. Append individual prices after the grouped units. The ticket projection assigns these values in stable ticket UUID order within each tier. Buyer fees keep the existing cumulative weighted allocation. Stripe and invoice lines derive from the same amount array.
- Preserve the original unit list price in Studio and show the actual discounted order value. The order item records `offer_terms`, `group_count` and `unit_amounts_bani` at reservation. Legacy orders keep the unit-price calculation. Apply the existing per-person or per-order fee schedule. A group already has a negotiated price, so a basket containing a group cannot apply a promo code. Individual sales including code-protected sales may use the existing promo flow.

## Code lifecycle

`POST /events/{id}/tickets/unlock` receives the code in the request body. Access codes are case sensitive and trimmed. The lookup uses a dedicated event-scoped keyed digest. Replacing the code changes its generation and invalidates outstanding grants. Coordinate signing-key rotation with organizers because stored digests cannot be recovered or migrated without the original code. Re-enter affected codes after a key change.

Successful unlock returns one tier and a signed bearer valid for at most 15 minutes within the current policy and event. Each grant has a random identifier. The signing key binds the event, tier and code generation. Signed-in buyers must use the same account. Guest buyers carry possession-based grants in the current client session. Never pass grants in URLs, log them or retain them in draft storage. Unlock does not reserve inventory. At most six tries per actor and event and fifteen per IP are allowed in ten minutes. Code-ineligible requests return a generic refusal. Purchase grants have no authority at the scanner.

## Reproducible checks

The PostgreSQL tests require a migrated, isolated local `spottr_ticket_test` database through `TICKET_TEST_DATABASE_URL`. Run `go test -count=1 -run 'TestAdmissionWindow|TestCommercialOffer' ./internal/events ./internal/payments` from `api`. The fixtures use synthetic Stripe objects and local refund observations. Run the core ticket-offers and accessSchedule tests with tsx. For both editor clients start Next on 8085, supply an Expo Web export through `SPOTTR_WEB_DIST` and run `node apps/pulse-app/scripts/studio-offers.browser.cjs`. Its fetch fixtures intercept API calls. Physical devices, real provider credentials and deployed caches require separate checks.

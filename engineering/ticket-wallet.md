# SPOTTR Wallet

The admission is the existing ticket. A pass projects one credential for its current holder. Saving again reuses its provider serial. A transfer rotates the credential. The old serial returns an inactive pass with no replacement barcode or manual code. A phone may still display an old pass until its next update. Admission always follows the scanner decision.

## Local checks

- Both providers default to disabled. The API omits unconfigured actions. Run the Next development server and open `/dev/wallet-preview` for the synthetic Romanian layout. The button is disabled and the payload cannot be admitted. Production returns 404.
- From `api`, run `go test -count=1 -v ./internal/ticketwallet` with OpenSSL on PATH. Use a disposable migrated `spottr_ticket_test` database on 127.0.0.1 via `TICKET_TEST_DATABASE_URL` for the lifecycle test. Check for skipped tests. The signing test makes a temporary issuer and certificate. Neither is trusted by iOS.
- The customer journey starts in the purchase confirmation or My tickets. Email links to the authenticated account. A guest claims purchases through the existing verified address flow. An order ID by itself confers no pass access.

## Apple rollout

1. After enrollment, register a [Pass Type ID and certificate](https://developer.apple.com/help/account/capabilities/create-wallet-identifiers-and-certificates/). Generate the CSR and store the private key in the server secret store. Obtain the matching WWDR intermediate. Configure the API and delivery worker with read-only mounted PEM paths `WALLET_PASS_CERT`, `WALLET_PASS_KEY`, `WALLET_WWDR_CERT`. The process needs key read permission and the OpenSSL executable. Never ship these files or paths in a client bundle.
2. Set `WALLET_PASS_TYPE_ID`, `WALLET_TEAM_ID`, `PUBLIC_API_URL` (public HTTPS origin) and `WALLET_PASS_SECRET` (stable random server secret of at least 32 bytes). Keep the secret across certificate renewals. It authenticates existing serials. Rotate certificates before expiry by mounting the replacement pair and matching intermediate together, restarting API and worker, then checking an existing registration and a newly issued pass. Retain the old pair securely until verification completes.
3. Configure HTTPS routing for `/api/v1/wallet/download` and the [pass update service](https://developer.apple.com/documentation/walletpasses/adding-a-web-service-to-update-passes) under `/api/v1/wallet/apple/v1/`. Allow authorization headers, GET, POST and DELETE. Disable caches and redact queries, authorization, registration identifiers and bodies from logs. Allow outbound HTTPS to APNs. This is separate from application push notifications and Apple Pay.
4. Use the [official localized badges](https://developer.apple.com/wallet/add-to-apple-wallet-guidelines/) as local assets on web. Set `NEXT_PUBLIC_APPLE_WALLET_BADGE_RO` and `NEXT_PUBLIC_APPLE_WALLET_BADGE_EN` before building. Build the iOS app including the Expo module `SpottrWallet` for the PassKit action. Expo Go cannot load this custom module.
5. Enable `SPOTTR_APPLE_WALLET=1` on an isolated environment first. Confirm the provider appears, repeated requests return one serial, the download expires in two minutes, the response is signed and registration returns 201 and then 200. Follow the acceptance run below before widening availability.

## Google rollout

Configure a Google Wallet issuer, enable the API and authorize a dedicated service account for this issuer. Mount its JSON outside the repository at `WALLET_GOOGLE_ACCOUNT_FILE`. Set `WALLET_GOOGLE_ISSUER`, `PUBLIC_APP_URL` (HTTPS) and `SPOTTR_GOOGLE_WALLET=1` independently of Apple. Check [event ticket classes and objects](https://developers.google.com/wallet/tickets/events), [web saving](https://developers.google.com/wallet/tickets/events/web) and [brand assets](https://developers.google.com/wallet/tickets/events/resources/brand-guidelines). Start in Demo Mode using authorized test accounts. Request [publishing access](https://developers.google.com/wallet/tickets/events/test-and-go-live/request-publishing-access) before general use.

## Acceptance and rollback

Use synthetic accounts and a test event. In Safari and a signed iPhone build save one ticket twice. Check the system sheet, RO and EN text, event, venue, doors, time zone and barcode. Repeat on Android with a Google test account. Change the schedule, check a registered device receives the update, present the barcode and then repeat via the app and PDF. Expect one admission and duplicates. Transfer a second unused ticket. Check rejection of the old pass and code, a separate serial for the recipient and no new code on the old phone. Test refund, cancellation, device unregistration and offline display. Confirm the Spottr QR remains available when issuance fails.

Monitor due rows, attempts and revisions in `ticket_wallet_passes` without exporting tokens or barcodes. Delivery uses leases and bounded retries. Investigate rows still due at eight attempts. After correcting the provider error, requeue only affected active revisions under operational controls. Disable the affected provider flag and restart both processes to stop issuance and delivery. Keep pass records, device registrations, event migrations and the original secret. Reconcile pending updates before reactivation. Turning a flag off cannot erase passes already on phones.

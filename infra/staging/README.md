# SPOTTR staging

Staging is intentionally small and reuses the production VPC, Application Load
Balancer, ECS cluster, and RDS **instance**. It does not reuse production data,
credentials, webhooks, media, or Stripe Connect accounts.

## Isolation boundary

The staging API must have its own:

- PostgreSQL database and login (`spottr_staging` / `spottr_staging_api`);
- Secrets Manager secret;
- Stripe sandbox secret key and three sandbox webhook signing secrets;
- Stripe Connect accounts created while the API uses the sandbox key;
- S3 bucket;
- ECS task definition, service, target group, log group, and hostname;
- JWT and invoicing encryption keys.

Do not point staging at the production database even temporarily. Finance,
inventory, organizer Connect IDs, refunds, and several background workers are
database-backed; mixing environments would make test activity visible to the
live application.

## Low-cost operating model

Keep the staging ECS service at desired count `0` when it is not in use. Start
one task only for a test session. The existing ALB and RDS instance continue to
carry their normal cost; staging adds Fargate runtime only while its task is
running, plus small S3, CloudWatch Logs, Secrets Manager, and target-group usage.

The initial environment uses:

- API: `https://api-staging.spottr.ro`;
- web app: `https://dev.spottr.ro`, deployed by Vercel from the persistent
  `staging` branch with
  `NEXT_PUBLIC_API_URL=https://api-staging.spottr.ro/api/v1`;
- API CORS origin: the exact local or hosted staging web origin selected during
  deployment.

The Vercel domain and environment variable must be scoped to the `staging`
branch. Do not point a production deployment at the staging API.

The Next.js configuration also treats `VERCEL_GIT_COMMIT_REF=staging` as a
fail-safe and injects the staging API URL when `NEXT_PUBLIC_API_URL` was not
configured. This does not replace the explicit Vercel variable; it prevents a
mis-scoped Preview variable from silently sending staging traffic to the live
API.

## Safety defaults

- `EVENT_BANNER_GC_ENABLED=false` for the first deployment;
- platform commission invoicing disabled;
- a dedicated staging Resend credential; never reuse the production key;
- every staging email is forcibly redirected to `contact@code-lab.ro`, with
  the intended recipient shown in the subject;
- a dedicated media bucket;
- Stripe keys beginning with `sk_test_` only;
- ECS desired count `0` by default;
- no secret values in task-definition environment variables or repository
  files; ECS injects them from Secrets Manager.

## Deployment order

1. Discover and record the existing VPC, private subnets, ECS task security
   group, HTTPS listener, ALB DNS/hosted-zone IDs, RDS endpoint, and task roles.
   After `aws login`, run:

   ```powershell
   ./infra/staging/Get-SpottrAwsInventory.ps1 |
     Set-Content -Encoding utf8 ./infra/staging/aws-inventory.local.json
   ```

   Keep the generated inventory local; it is ignored by Git and contains no
   secret values.
2. Create the staging Secrets Manager secret and dedicated S3 bucket.
3. Create the staging PostgreSQL login/database from a one-off maintenance task.
4. Run all Goose migrations against `spottr_staging`.
5. Create the staging target group, listener rule, DNS record, task definition,
   and ECS service with desired count `0`.
6. Put the Stripe sandbox key and sandbox webhook signing secrets in the staging
   secret. Never copy their live equivalents.
7. Scale staging to one task, wait for a healthy target, and run smoke tests.
8. Scale it back to zero after testing.

The CloudFormation parameter defaults were captured from the existing AWS
account on 2026-09-29 so the staging service inherits the established network
boundary. Run the inventory script again and compare those defaults before a
future deployment if production networking has changed.

## Current DNS records

DNS for `spottr.ro` is hosted outside Route53. Add these CNAME records in the
same DNS control panel that owns the current `api.spottr.ro` record:

| Purpose | Name | Target |
| --- | --- | --- |
| ACM validation | `_0b3ab458a20c9c48c862e6ab4b760775.api-staging.spottr.ro` | `_73860ccd237d40cf4a682d7ed2441355.wzccmgtwzk.acm-validations.aws` |
| Staging API | `api-staging.spottr.ro` | `pulse-api-alb-754245481.eu-central-1.elb.amazonaws.com` |

Some DNS panels want only the host portion (`_0b3ab...api-staging` and
`api-staging`) and automatically append `.spottr.ro`. Do not append a second
copy of the domain. Keep the ACM validation record permanently so AWS can renew
the certificate.

## CloudFormation

The template is `infra/cloudformation/staging-api.yml`. It defaults to zero API
tasks and creates no production-data access. Deploy it only after the ACM
certificate reports `ISSUED`:

```powershell
aws cloudformation deploy `
  --region eu-central-1 `
  --stack-name spottr-staging-api `
  --template-file ./infra/cloudformation/staging-api.yml `
  --capabilities CAPABILITY_NAMED_IAM `
  --parameter-overrides `
    ApiImageUri=959222626220.dkr.ecr.eu-central-1.amazonaws.com/pulse-api@sha256:8c32745525cb0e4a97437dcf8205606e8f1c444e840f587a4d8c87e8d48a0280
```

After deployment, use the stack output task definitions to run the database
bootstrap once and Goose migrations after every backend release. Do not start
the API service until both tasks have exited with code zero and the Stripe
sandbox secrets have been configured.

```powershell
./infra/staging/Invoke-SpottrStagingTask.ps1 -Mode BootstrapDatabase
./infra/staging/Invoke-SpottrStagingTask.ps1 -Mode Migrate
```

Start staging for a test session, inspect it, and stop it afterwards:

```powershell
task staging:start
task staging:status
task staging:stop
```

Every successful `staging:start` refreshes a one-time EventBridge Scheduler
action that scales the staging API to zero after four hours. The stop action is
created before ECS is started, so a scheduling failure leaves staging off. A
manually issued `staging:stop` also removes the stale schedule. Scheduler
failures are retried and sent to an encrypted SQS dead-letter queue; the
approximate queued-message count is shown by `staging:status`.

## Routine deployments

Frontend changes are deployed by Vercel whenever a committed change is pushed
to the persistent `staging` branch. Vercel must keep
`NEXT_PUBLIC_API_URL=https://api-staging.spottr.ro/api/v1` scoped to that
branch.

For API changes, commit everything on `staging`, start Docker Desktop, log in
to AWS, and run:

```powershell
task deploy:staging
```

The task invokes `infra/staging/Deploy-SpottrStagingApi.ps1` using Windows
PowerShell on Windows or PowerShell 7 (`pwsh`) on macOS/Linux. On macOS,
install it first with `brew install --cask powershell`. The same prerequisite
applies to `staging:start`, `staging:stop`, `staging:status`, and
`deploy:production`. If PowerShell is missing, the task stops with an explicit
error.

The script refuses dirty worktrees, non-`staging` branches, unexpected AWS
accounts, concurrent deploys, unstable services, and any autoscaling or
scheduled action that could restart the service during migrations. Its AWS
account, stack, cluster, service, repository, and URLs are fixed in the script
and cannot be redirected with command-line parameters.

It runs the Go tests, builds a `staging-<git-sha>` image, pushes it to ECR,
resolves its immutable digest, updates only the `spottr-staging-api` stack, and
then explicitly scales `pulse-api-staging-service` to zero even if
CloudFormation had an empty changeset. Goose runs only after ECS reports zero
desired, running, and pending tasks. The script then starts one task with a
four-hour automatic stop, verifies
that task uses the task definition produced by the stack, checks the staging
health endpoint, and records the verified commit and image digest in SSM at
`/spottr/deployments/staging/verified-commit`. Production accepts only that
exact verified commit. The script never updates `pulse-api-service`.

The marker proves that the deploy, migrations, ECS revision checks, and health
endpoint completed. It does not claim that every product flow or database
integration test ran; perform the required checkout, webhook, refund, email,
and invoicing smoke tests in staging before promoting a risky release.

The staging deployment lock is
`/spottr/deploy-locks/api-staging`. A clean success releases it automatically.
If staging changed before a failure, the lock is intentionally retained. Check
CloudFormation, ECS tasks/events, the migration task, and CloudWatch logs
before restoring the service; delete the lock only after confirming no deploy
is still active.

Database bootstrap is a one-time environment operation and is not part of a
routine deploy. Goose migrations are applied on every API deploy before the
new staging API starts.

## Start staging from SPOTTR Home

The optional `spottr-staging-wake` stack is independent of the API, database
and SPOTTR accounts. Deploy it separately from the API, only with approval.
It creates an admin-managed Cognito pool, a public client without a secret,
one JWT-protected HTTP API route, and a Lambda with a scoped execution role.
There is no public signup. Membership in this dedicated pool grants start
access independently of any app or AWS console role. Restrict enrollment to
approved operators and disable their access here as part of offboarding.

From the repository root with an authenticated AWS CLI in the staging account
and Node 24, use the commands below. The helper assembles the template with
the tested Lambda source. Never upload the placeholder YAML on its own.

```powershell
node infra/staging/wake/manage.cjs validate
node infra/staging/wake/manage.cjs deploy
node infra/staging/wake/manage.cjs config
```

The last two commands print the public API ID and client ID. Copy both lines
to `apps/spottr-native/.env.local` for staging only. Keep the existing
`EXPO_PUBLIC_API_URL=https://api-staging.spottr.ro/api/v1`. Restart Metro or
rebuild the installed app for the new configuration. Expo Go still requires
Metro. An installed Release build includes the JS bundle.

The Next.js Vercel `staging` branch includes the two public stack identifiers
in `apps/pulse-app/next.config.ts`. If the stack is replaced, update the pair
or override both in Vercel Preview scoped to `staging`. For local tests set
the pair in `apps/pulse-app/.env.local`. Map
`EXPO_PUBLIC_STAGING_WAKE_API_ID` to `NEXT_PUBLIC_STAGING_WAKE_API_ID` and
`EXPO_PUBLIC_STAGING_WAKE_CLIENT_ID` to `NEXT_PUBLIC_STAGING_WAKE_CLIENT_ID`.
The original Expo names also work if already set in the web build environment.
Incomplete or invalid overrides disable the action. The hosted defaults are
never used for local builds, other branches or production.
Vercel cannot read a developer's native .env.local. Rebuild after setting
the variables. No new operator enrollment or Go deployment is required.

Web Home offers the action for catalog HTTP 502 or 503 only on the staging
API and a gateway-approved web origin (dev.spottr.ro or http://localhost
ports 8081–8083). Browser preflight errors may hide the status when the
load balancer has no targets. In that case the web client requires a 502
or 503 from the same-origin `/_spottr/staging-health` rewrite to the fixed
staging health URL. An offline browser, unrelated request failures and
missing IDs keep normal retry. Operator authentication and start go directly
to the existing services, never through the health rewrite.

Enroll one approved mailbox at a time. The CLI suppresses the invitation.
The operator requests the one-time code in the app. No AWS credentials or
operator addresses belong in the app configuration.

```powershell
$env:SPOTTR_WAKE_OPERATOR_EMAIL = Read-Host "Approved operator email"
node infra/staging/wake/manage.cjs enroll
```

To revoke access, set the same variable to the address being revoked and
run `node infra/staging/wake/manage.cjs disable`. The Lambda checks the current
account status on every start. No user pool data is copied into SPOTTR.

Native Home offers **Start server** when the configured staging event catalog returns
HTTP 503. It does not interpret a loss of connectivity as a stopped service.
The normal retry is available without operator sign-in. A start requires a
fresh code from the approved mailbox. The control route accepts no body,
target, or runtime parameters. It checks the deployment lock before inspecting
ECS and again before scaling. A running or starting task keeps its deadline.
Only a fully stopped staging service gets a task. The existing Scheduler role,
schedule name, queue and UTC four-hour stop match `task staging:start`.
The Lambda can create and read that schedule. A recent matching stop can
survive an interrupted start. A stale/conflicting schedule requires operator
review with `task staging:status`. Do not run manual capacity changes during
deployment or while another operator is starting/stopping the service.

After acknowledgement the app checks health every five seconds in foreground
for up to three minutes. A timeout allows another health check without another
start request. Closing the sheet cancels local checks, leaving an already
accepted start in effect. The app reloads failed queries when healthy.

### Verification

```powershell
node --test infra/staging/wake/index.test.cjs
Set-Location apps/spottr-native
node --import ./node_modules/tsx/dist/loader.mjs --test tests/staging-wake.test.ts
```

For browser fixtures use a separate shell with the staging API URL and the
following **synthetic** IDs. The test intercepts the requests locally.

```powershell
$env:EXPO_PUBLIC_STAGING_WAKE_API_ID = 'abc123test'
$env:EXPO_PUBLIC_STAGING_WAKE_CLIENT_ID = 'testclientid12345678'
node node_modules/expo/bin/cli export --platform web --output-dir artifacts/staging-wake-web
$env:SPOTTR_WEB_DIST = '../artifacts/staging-wake-web'
node tests/browser-staging-wake.cjs
```

After an approved deployment, verify an unsigned POST is rejected. Wait for a
normal stopped window before a real start. Check the deadline with
`task staging:status`, the device's return to Home, and the next automatic
stop. Do not interrupt an active staging session for a test.

## Native push notifications

Push is optional and disabled until the server and mobile credentials are configured.
The existing notification inbox keeps working without it. Browser push is not part of
this integration; browser previews exercise the inbox and navigation only.

iOS remote push requires paid Apple Developer Program membership and APNs credentials.
A free Xcode Personal Team can keep testing the in-app inbox, but cannot enable APNs.
Leave the push project unset for that build so the push entitlement is not added.

1. Link the native app to an Expo/EAS project. Put its public UUID in
   `apps/spottr-native/.env.local` as `EXPO_PUBLIC_EAS_PROJECT_ID` (or use the EAS
   project already saved in `app.json`). Use a separate project/app identity for staging.
2. Configure APNs credentials for the iOS bundle ID and FCM v1 credentials for the
   Android package in that Expo project. On Android also set
   `SPOTTR_NATIVE_GOOGLE_SERVICES_FILE` to the matching Firebase client configuration.
   Never put the Firebase service-account key or Expo access token in the app.
3. Enable enhanced push security in Expo. Create a Secrets Manager secret named
   `spottr/staging/expo-push` with the Expo access token as its plain-text value.
   This is separate from the Stripe/SMTP secret; do not overwrite that secret.
4. Deploy the API and the `20261013120000_notification_push.sql` migration using
   `Deploy-SpottrStagingApi.ps1 -ExpoPushProjectId <project-uuid>
   -ExpoPushAccessTokenSecretArn <secret-arn>`. Later deployments preserve omitted
   parameters. For a local API use `EXPO_PUSH_PROJECT_ID` / `EXPO_PUSH_ACCESS_TOKEN`.
5. Rebuild the native binary (prebuild + Xcode/Android build), sign with a profile
   that supports push, log in and choose **Enable notifications** in the bell panel.
   A JavaScript reload cannot add native modules or Apple push entitlements.

The DB trigger queues only newly created notifications for enabled devices. Workers
claim batches with leases and `SKIP LOCKED`, send through Expo, check delivery receipts,
and disable devices reported as `DeviceNotRegistered`. Jobs are retained seven days;
delivery retries stop after 24 hours or the notification's earlier expiry. Check queue
state counts and API logs before enabling production. A provider timeout can produce
a duplicate OS banner: transport delivery is at least once, not exactly once.

Revocation uses a random credential kept in SecureStore; a failed offline logout is
retried before registering another account. The server cannot learn about logout while
the phone is disconnected. Push previews contain generic text, not ticket QR codes,
names or group messages. Taps are checked against the current account and project,
then resolved through the authenticated API. Safety push expires quickly and must not
be treated as a guaranteed or immediate emergency channel.

Before release verify real devices: permission accept/deny, background/killed app,
cold-start taps, logout/account switch, permission revoked in Settings, expired group
notification, offline reconnect, and APNs/FCM credentials in the release-signed build.
Automated delivery tests use a local fake Expo server and an isolated PostgreSQL DB;
they never send notifications to people.

## Stripe sandbox secrets

Native PaymentSheet additionally requires the **publishable** sandbox key from
the same Stripe platform account. It is an ordinary CloudFormation parameter,
separate from the integration secret. Set it during a staging API deployment:

```powershell
$stripePublishableKey = Read-Host "Stripe sandbox publishable key (pk_test_...)"
./infra/staging/Deploy-SpottrStagingApi.ps1 -StripePublishableKey $stripePublishableKey
```

Omitting the parameter on later `task deploy:staging` runs preserves its existing
value. An empty value disables native PaymentSheet while hosted Checkout remains
available. The API deployment applies the native payment migration before starting
the new API. A frontend reload or an Xcode rebuild alone does not update the
server at `api-staging.spottr.ro`. See [native payment deployment](../../api/PAYMENT_SHEET.md)
for the required Connect webhook events and device checks.

Open `pulse-api/app-staging` in AWS Secrets Manager and edit its key/value
pairs. Keep these values out of Git, shell scripts, tickets and chat.

- `STRIPE_SECRET_KEY` for the sandbox API key beginning with `sk_test_`
- `STRIPE_WEBHOOK_SECRET` for the platform Snapshot destination
- `STRIPE_CONNECT_WEBHOOK_SECRET` for the connected-accounts Snapshot destination
- `STRIPE_CONNECT_V2_WEBHOOK_SECRET` for the platform Accounts v2 Thin destination
- `INVOICING_ENCRYPTION_KEY` for a separate base64-encoded 32-byte key
- `SMTP_PASSWORD` for a dedicated Resend API key for staging
- `GOOGLE_MAPS_API_KEY` for server-side venue autocomplete and details (optional)

After saving the Maps key alongside the existing values, enable its ECS reference
once with `./infra/staging/Deploy-SpottrStagingApi.ps1 -GoogleMapsKeyConfigured true`
from a clean staging checkout. Later deployments preserve the setting. To remove
the reference, deploy with `-GoogleMapsKeyConfigured false` before deleting the key.

Create a separate sending-only API key in Resend, then store it without putting
the value in command history:

```powershell
./infra/staging/Set-SpottrStagingSmtpPassword.ps1
```

The staging task definition uses `smtp.resend.com:587`, authenticates as
`resend`, and sends from `SPOTTR Staging <staging@spottr.ro>`. The verified
`spottr.ro` domain must authorize that sender. `SMTP_RECIPIENT_OVERRIDE` is
fixed to `contact@code-lab.ro`, so activation, password reset, ticket, and
reconciliation emails generated for any test address are delivered only to
that inbox. Their subject starts with `[STAGING -> intended@example.com]`.

Generate the invoicing key in Windows PowerShell and paste the output directly
into Secrets Manager:

```powershell
$bytes = New-Object byte[] 32
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try {
  $rng.GetBytes($bytes)
  [Convert]::ToBase64String($bytes)
} finally {
  $rng.Dispose()
  [Array]::Clear($bytes, 0, $bytes.Length)
}
```

Set up three Stripe destinations in the same sandbox. Use the exact
[event lists and cutover checks](../../engineering/stripe-accounts-v2.md).

| Source | Format | URL |
| --- | --- | --- |
| Your account | Snapshot | `https://api-staging.spottr.ro/api/v1/stripe/webhook` |
| Connected accounts | Snapshot | `https://api-staging.spottr.ro/api/v1/stripe/connect/webhook` |
| Your account | Thin | `https://api-staging.spottr.ro/api/v1/stripe/connect/v2/webhook` |

Keep both Snapshot destinations for payment and refund events. Remove
`account.updated` from the connected Snapshot subscription at cutover.
Keep `account.application.deauthorized` there. Select the Accounts v2
notifications on the platform Thin destination.

Add the new key to the existing JSON secret in Secrets Manager before the
first deployment that enables the ECS reference. Preserve every other key.
Run the deployment from a clean `staging` branch at the repository root.

```powershell
./infra/staging/Deploy-SpottrStagingApi.ps1 -StripeAccountsWebhookConfigured true
```

Omitting the parameter on later stack updates preserves the setting. The
parameter only controls secret injection. Without its own secret the Thin
handler returns 503. Confirm the new task revision and test actual deliveries
from a connected sandbox account on all three destinations.

## Local web app against staging

The API redirects Stripe Checkout to `https://dev.spottr.ro`. The same API
can still be used during local UI development with:

```powershell
$env:NEXT_PUBLIC_API_URL = "https://api-staging.spottr.ro/api/v1"
pnpm.cmd --filter @apps/pulse-app dev
```

Because CORS uses an exact origin allow-list, localhost is not accepted by the
hosted staging configuration. Temporarily pass a different `StagingAppUrl`
CloudFormation parameter only for an intentional local-only test session.

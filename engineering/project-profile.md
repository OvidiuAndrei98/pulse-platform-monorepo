# SPOTTR project profile

## Product and acceptance

SPOTTR is a nightlife and ticketing platform in Romanian and English. Attendees
discover events, organize outings, buy and receive tickets, and show a QR at
entry. Organizers publish and promote events, manage orders and invoices, and
check guests in. Staff and admins have separate permissions. Acceptance follows
the user's current request and any explicit platform scope.

Use the [SPOTTR design system](../docs/design-system.md) and existing platform
components as the design baseline. Check desktop and mobile browser layouts
where affected. For native interactions, check iOS and Android in the relevant
runtime. Chrome or Expo Web does not verify Liquid Glass, native gestures,
PaymentSheet, camera access or physical device performance. There is no declared
browser-version matrix, accessibility certification or numeric performance/SEO
budget in this profile. Verify the requirements of the changed journey.

## Repository map

| Area | Owner and entry point |
| --- | --- |
| Next.js web | `apps/pulse-app/src/app` for routes and `src/features` for flows. Read [its scoped instructions](../apps/pulse-app/AGENTS.md). |
| Expo / React Native | `apps/spottr-native/index.ts` and `src/App.tsx` for startup and navigation. Sessions, platform adapters and screens live in this app. |
| Shared domain and UI contracts | `packages/app-core` for transport-independent rules, `packages/browser-core` for DOM adapters, `packages/design-system/tokens.json` for UI tokens. See the [architecture boundaries](../docs/shared-code-architecture.md). |
| Go API | `api/cmd/app.go` for wiring, `api/cmd/local` for local startup and `api/internal` for domain handlers and workers. |
| HTTP contract | `packages/api-schema/*.tsp` → `packages/api-client/src/openapi.json` → `schema.d.ts`. |
| PostgreSQL | `api/internal/database/migrations` for Goose migrations and `api/db/queries` for SQL. `sqlc.yaml` defines generation into `api/db/generated`. |
| Integrations | Stripe under `api/internal/payments` and `api/internal/promotions`, invoicing under `api/internal/invoicing`, push under `api/internal/notifications`. Use each existing handler and worker boundary. |
| Verification | Go tests beside the implementation, shared tests under `packages/app-core/tests`, web tests in `apps/pulse-app/scripts`, Expo tests and Chrome fixtures in `apps/spottr-native/tests`. See [Spottr checks](../.github/workflows/spottr-checks.yml). |

## Development and checks

Commands run from the repository root except where indicated. These entry points
come from the manifests, Taskfile and CI. Task presence is distinct from a
successful run. Record actual outcomes with each change. Use Node 24, the pnpm
version in `package.json`, Go from `api/go.mod`, and Task 3.50 from `mise.toml`.

| Purpose | Command | Prerequisites and effects |
| --- | --- | --- |
| Install locked JS dependencies | `pnpm install --frozen-lockfile` | Package registry and matching pnpm. Writes dependencies locally. |
| Start Next.js | `task dev:frontend` | Default port 3000. For agent QA use `node tools/dev-next.cjs --hostname 127.0.0.1 --port 8084` or the next free allowed port. Syncs map assets. |
| Start Expo Web for agent QA | `pnpm --filter @apps/spottr-native run web:codex` | Port 8083. Check listeners first. Syncs map assets. |
| Start Go API locally | `task dev:backend` | Default port 8080. Confirm the runtime database and integration settings point to the intended environment before starting. |
| Check boundaries and types | `node --test tools/check-architecture.test.cjs` and `node tools/check-architecture.cjs`; `pnpm --filter @packages/app-core typecheck`; `pnpm --filter @apps/spottr-native typecheck`; `pnpm --filter @apps/pulse-app exec next typegen` then `pnpm --filter @apps/pulse-app exec tsc --noEmit` | Next type generation writes to its build cache. Native uses the TypeScript version in its own manifest. |
| Unit tests | `pnpm run test:core`, `pnpm --filter @apps/pulse-app test`, `pnpm --filter @apps/spottr-native test` | Use the package's focused runner and test path for targeted regressions. |
| API tests | `go test -p 1 -count=1 ./...` from `api/` | For database-dependent coverage, configure only the test DSNs required by the relevant suites. Follow the create/migrate steps in CI on disposable PostgreSQL. Some tests skip without a DSN. |
| Browser checks | `pnpm --filter @apps/spottr-native run export:web` followed by the matching `test:*` script, e.g. `pnpm --filter @apps/spottr-native run test:checkout` | Chrome harness serves the export locally and uses fixtures. Next browser scenarios live in `apps/pulse-app/scripts`. Read each harness for its origin and fixtures. |
| Build | `pnpm --filter @apps/pulse-app build`; `pnpm --filter @apps/spottr-native run export:web` | Check the required environment for the target. Expo web export differs from Android and signed iOS builds. |
| Generate contracts | `pnpm run codegen` for TypeSpec and TS; `task db:generate` for sqlc | Rewrites tracked generated outputs. Review and verify affected consumers. |
| Test a migration | `go run github.com/pressly/goose/v3/cmd/goose@v3.20.0 -dir internal/database/migrations postgres "$env:ISOLATION_TEST_DATABASE_URL" up` from `api/` in PowerShell | Use an explicitly verified disposable database and the relevant integration or upgrade suite. |

On Windows in environments where shims are absent, use the installed Go, Task and
Node executables from mise. For TypeScript without a pnpm shim, invoke
`node node_modules/typescript/bin/tsc --noEmit -p apps/pulse-app/tsconfig.json`
and `node apps/spottr-native/node_modules/typescript/bin/tsc --noEmit -p apps/spottr-native/tsconfig.json`
from the root.

## Environments and data

- User sessions own ports 8081 and 8082. Agent QA uses 8083 for Expo Web and 8084
  upward as needed. Check the checkout and listener before reuse. See [root rules](../AGENTS.md).
- Isolate concurrent checkouts by database, service name and artifact path.
  Before a reset, verify the target is disposable and the reset is authorized.
  Clean up only the records and files created for the current run.
- Use the [isolated simulator](../docs/simulator/README.md) for multi-role runs
  with synthetic accounts and simulated external payments. Its documented ports
  are 8090 for the console, 8091 for the API and 55437 for PostgreSQL.
- Use [.env.sample](../.env.sample) to identify configuration names. Keep real
  values in ignored local environment files or the approved deployment secret
  store. Paths under `.dev/` and `api/.tmp/` are local scratch space. Use
  synthetic browser fixtures and share sanitized evidence only.
- Starting a service, migrating data, changing staging capacity, enabling a public
  tunnel and deploying are separate operations. Check the actual target and
  authorization for each.

## Releases and compatibility

- The documented Next.js deployments are branch-scoped in Vercel. The API has
  separate [staging](../infra/staging/README.md) and [production](../infra/production/README.md)
  procedures for AWS. The production runbook requires the exact commit to pass
  staging. Follow it when authorized. Verify the intended base before reviewing a
  diff. `origin/HEAD` points to `main`, and the staging runbook uses `staging`.
- Web, API and installed mobile binaries can update independently. Check the
  actual consumers and keep compatible reads/writes where versions overlap.
- Keep Goose migrations in timestamp order. Use disposable data to verify
  upgrades and recovery. See the Go integration and upgrade jobs in
  [Spottr checks](../.github/workflows/spottr-checks.yml) for the existing checks.
- Use the [change description template](../templates/change-description.md) where
  no more specific review format applies.

## Invariants that matter here

Server handlers own permissions and validation. PostgreSQL owns transactional
consistency. Price, availability, payment confirmation and ticket ownership stay
authoritative on the API. Check idempotency, concurrent calls and delayed webhooks
when changing checkout or ticketing. Keep app-level cache keys, request
cancellation and stale-response guards scoped to the current account and
resource. Use the existing integration owners for timeouts and retry limits.

### Home

Deploy the API before releasing web or native clients that depend on city
filtering. Both clients require `X-Spottr-Home-City` to match `homeCity` on
`/api/v1/events` and `/api/v1/promotions/active`. Preserve the header through
proxies. The API scopes results before pagination and promotion selection.
For campaigns sold with global exposure, honor the purchased period or agree
on a change with the organizer before narrowing the audience.

[City resolution](../packages/app-core/src/events/homeCity.ts) runs on the
device. Closing the initial picker without choosing a city selects București.
The [WGS84 polygons](../packages/app-core/src/events/homeCityBoundaries.json)
come from [geo-spatial.org and ANCPI](https://www.geo-spatial.org/descarcare/date/administrative-boundaries/).
For updates, use the [simplified LAU data with Bucharest merged](https://services.geo-spatial.org/data/administrative_boundaries/lau/ro_admin_lau_simplified_bucharest_merged_polygon.geojson).
Match municipalities by SIRUTA, preserve multipolygons and interior rings,
and round coordinates to five decimal places.

### Studio

[Polling intervals](../packages/app-core/src/dashboard/polling.ts) apply to
visible screens. Dashboard refreshes every 15 seconds from one hour before a
published event until it ends, and every 60 seconds otherwise. Promotions
use the faster interval while payment is pending. The wardrobe desk refreshes
every 5 seconds and the staff event chooser waits at least 15 seconds.

Scans and custody changes refresh immediately. `totalsOnly=true` requests
scanner counts without ticket details. `includeAudit=false` skips reading the
wardrobe log while keeping audit writes. The API checks permissions for each
operation independently of these display options.

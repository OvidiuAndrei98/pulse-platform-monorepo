# Engineering invariants

Apply these to the boundaries changed by the task. Record actual implementation owners, limits, and exceptions in [project profile](project-profile.md). Sections for absent capabilities require no new architecture.

## Data access and permissions

Enforce permissions on the server for the requested operation and loaded resource. UI visibility is not authorization. Where organizations, tenants, or user-owned records exist, scope reads, lists, search, writes, exports, and jobs to the authorized owner. Do not trust an owner ID supplied by the client without checking it.

## Contracts and persistence

Distinguish omitted update fields from explicit clearing when the product supports both. Preserve transaction boundaries and optimistic concurrency rules. Check repeat saves and concurrent edits where relevant.

Choose API and migration compatibility from the deployed release model. When old writers remain active, new schema must accept their writes. Separate destructive cleanup from the rollout that removes its last consumer. Test migration order and meaningful data preservation on a disposable database; do not edit previously applied migrations as a repair strategy.

## Failures and caches

Keep failures, successful empty results, and partial results distinct. Do not cache incomplete data as complete. Cache keys and invalidation must match identity, permissions, relevant inputs, and the actual reader. Preserve cancellation and stale-response guards.

## Integrations and async work

Bound work, payloads, concurrency, and execution time using actual service limits. Retry only failures and operations for which retries are safe; honor rate limits. External side effects, payment events, and repeated webhooks need the project's deduplication/idempotency strategy where duplicates can cause harm.

If workers can overlap, prevent canceled or superseded runs from overwriting current results. Preserve durable progress and recovery behavior where provided. Verify webhook authenticity and callback targets through the existing integration owner.

## Untrusted input and secrets

Validate external input at its boundary. Use parameterized database access. Render untrusted content safely, and apply file size/type and resource limits to upload or parsing flows. Keep secrets and private customer content out of diagnostic artifacts. Follow actual data paths when evaluating risk.

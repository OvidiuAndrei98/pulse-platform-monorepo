---
name: agency-implement-feature
description: Implement new application or website behavior using repository conventions, observable acceptance criteria, and proportionate validation.
---

# Implement a feature

Read root and nearest scoped `AGENTS.md`, then [project profile](../../../engineering/project-profile.md). Define the requested observable behavior and meaningful failure cases. Resolve routine choices from existing code; ask about product decisions only when they materially affect the outcome.

For multi-session or cross-layer work, maintain a local plan as directed by root instructions. Trace the existing owner and affected consumers before introducing a new path.

Change only the layers required: contract sources and generated consumers, persistence/migrations, domain behavior, frontend, and configuration. Choose order from dependencies and the actual release model. Apply [invariants](../../../engineering/invariants.md) to the boundaries involved. Do not impose a backend, multi-tenancy, or cloud infrastructure on a project that does not need them.

Test observable acceptance and meaningful failures using [validation](../../../engineering/validation.md). Check UI changes with [UI verification](../../../engineering/ui-verification.md). Report completed behavior, actual evidence, and remaining limitations. Follow existing authorization for delivery actions.

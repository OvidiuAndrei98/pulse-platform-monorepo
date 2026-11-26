---
name: agency-fix-bug
description: Investigate and fix a reported defect, regression, error, or failing test in an application or website, with evidence that the fix addresses the cause.
---

# Fix a bug

Capture expected behavior, observed behavior, and the smallest trigger. Read repository instructions and [project profile](../../../engineering/project-profile.md); trace from the entry point to the code that owns the decision. Compare a working scenario when useful.

For a reproducible logic or interaction defect, create a focused regression test and confirm it fails for the reported reason before applying the fix. If the fix already exists, use an isolated copy or carefully reverse only your own patch to demonstrate failure; preserve other edits. For low-impact visual/content issues, a reproducible rendered check can be proportionate. State when reproduction is blocked.

Fix the cause at its owner and preserve relevant [invariants](../../../engineering/invariants.md). Stub boundaries only, not the logic under test. Re-run the reproduction and applicable [validation](../../../engineering/validation.md); use [UI verification](../../../engineering/ui-verification.md) for UI behavior.

Report the cause, change, before/after evidence, and anything unverified. Do not substitute an easier scenario for an unavailable real dependency without saying so.

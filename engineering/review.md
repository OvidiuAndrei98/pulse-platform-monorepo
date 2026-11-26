# Review guidance

Establish the review target before drawing conclusions. Use the requested base, commit, PR/MR, or paths. If no base is given, inspect repository configuration; do not assume a branch name. Distinguish committed changes, staged changes, unstaged changes, and relevant untracked files.

Read surrounding owners, callers, consumers, guards, and tests. Compare with behavior before the change and the acceptance criteria. Check applicable [invariants](invariants.md).

Report actionable findings with file and line, concrete trigger, incorrect result, and impact-based priority. Explain why existing guards do not prevent the failure. Separate regressions from pre-existing issues and unconfirmed questions. No findings is a valid outcome; omit speculative redesigns and style preferences.

Focus on the changed boundaries: authorization and ownership, input handling, migration compatibility, transaction/concurrency behavior, stale UI state, error recovery, external side effects, and tests that cannot detect the claimed bug. Generated files and lockfiles can expose real runtime or dependency changes; review their source and relevant output rather than dismissing them wholesale.

For UI changes, consider empty/loading/error states, keyboard access, focus, repeated actions, refresh, and mobile layout where affected. For secrets or security concerns, trace a real failure path and report sanitized evidence.

Review is read-only unless fixes are also requested. Report findings first, then verification gaps and assumptions. Use a separate reviewer only if available and authorized; do not require a particular agent role.

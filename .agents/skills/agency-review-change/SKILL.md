---
name: agency-review-change
description: Review a diff, commit, branch, or pull/merge request for actionable defects using surrounding code and evidence. Remain read-only unless fixes are requested.
---

# Review a change

Establish the target from the request and repository configuration. Follow [review guidance](../../../engineering/review.md), root/scoped instructions, and the applicable [invariants](../../../engineering/invariants.md). Include acceptance criteria from the task plan when present.

Read callers, guards, consumers, and relevant tests around the diff. Check that failures are introduced by the change and can occur under supported conditions. Review generated output and dependency changes when they affect behavior.

Return findings ordered by impact, each with file/line, trigger, incorrect result, and supporting reasoning. Separate confirmed defects from unresolved questions and pre-existing issues. Report checks and gaps honestly; zero findings is valid.

Do not modify files as part of a review unless fixes are requested. An independent reviewer is optional when available and authorized; this workflow does not depend on a named subagent or provider-specific configuration.

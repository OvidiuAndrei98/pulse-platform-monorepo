---
name: agency-finish-task
description: Prepare completion, a technical handoff, or a pull/merge request description by checking scope, actual validation results, and remaining work.
---

# Finish or hand off work

Compare the final diff and relevant new files with the request and task plan. Identify unrelated existing edits and preserve them. Remove only your own unintended debugging or changes.

Run the applicable checks from [validation](../../../engineering/validation.md), using actual commands from [project profile](../../../engineering/project-profile.md). Report actual outcomes and skipped checks with reasons; builds, unit tests, browser runs, and deployed checks prove different things.

For unfinished work, write `.dev/handoff.md` using [handoff template](../../../templates/handoff.md), including what is done, what remains, and the next concrete verification step. Keep plans current. Move durable decisions to shared documentation without secrets.

For a PR/MR, use the repository's configured template or adapt [change description](../../../templates/change-description.md). Lead with the problem and resulting behavior, then relevant verification and rollout implications. Do not claim completion while acceptance remains unmet.

Perform commits, pushes, PR/MR creation, merge, deployment, or external communication only within the user's authorized scope. Do not stage unrelated work. Return a concise self-contained status with material limitations.

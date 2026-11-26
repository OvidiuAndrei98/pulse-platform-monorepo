# Working in SPOTTR

Read the [project profile](engineering/project-profile.md) for repository owners,
commands and environment boundaries. Read the nearest scoped `AGENTS.md` for the
area you change. Use verified repository facts when a capability is undocumented.

## Working rules

- Identify the observable outcome and relevant failure cases. Extend existing code owners and conventions.
- Preserve unrelated edits and format only touched files. Keep the change within the request.
- Change contract sources first and regenerate their clients. Verify affected consumers and rollout compatibility.
- Apply the relevant [invariants](engineering/invariants.md) when changing permissions, data, caches, migrations, payments or background work.
- Use [validation](engineering/validation.md) to choose proportionate checks. Report the checks actually run and distinguish fixtures, local behavior, physical devices and deployed behavior.
- Keep credentials and private user data out of code and evidence. Local work does not authorize a commit, push, shared data mutation or deployment.

## Local development ports

- Keep ports 8081 and 8082 available for the user's existing Expo/browser/iPhone sessions. Do not launch agent-owned servers on these ports.
- Use **8083** for the agent's main React Native/Expo web preview. The `web:codex` script selects this port explicitly.
- Use **8084 and above** for additional agent-owned servers. Check listeners first and reuse an existing matching agent server instead of creating duplicates.
- Do not stop or restart the user's servers to resolve an agent port conflict. If an agent port belongs to another process, use the next free port in the agent range.
- Browser QA defaults to `http://localhost:8083`. A read-only check of a user/phone session may use its actual port explicitly when needed for the user's task.

## Agency workflows

Use the matching repository skill from `.agents/skills/` when the task calls for it.

| Task | Skill |
| --- | --- |
| Implement behavior | `$agency-implement-feature` |
| Diagnose and fix a bug | `$agency-fix-bug` |
| Review a change | `$agency-review-change` |
| Verify UI behavior | `$agency-validate-ui` |
| Close or hand off work | `$agency-finish-task` |

For work spanning sessions or several interacting layers, maintain a local plan
under `.dev/plans/` using the [plan template](templates/plan.md). If that work
is paused or blocked, record how to resume in `.dev/handoff.md` using the
[handoff template](templates/handoff.md). Keep durable technical context in
`engineering/` and area-specific exceptions in the closest `AGENTS.md`.

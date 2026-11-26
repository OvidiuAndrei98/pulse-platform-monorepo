# Validation

Select checks from [project profile](project-profile.md) according to what changed. Do not invent commands or treat an unavailable check as passed. Keep validation separate from formatting, dependency updates, migrations against shared data, and deployment.

| Change | Evidence to collect |
| --- | --- |
| Application logic | Relevant static checks and focused tests of changed behavior and meaningful failure paths |
| Contract / HTTP | Validate source contract, regenerate outputs, check consumers, exercise affected request/response |
| Persistence | Test relevant queries and constraints; apply migrations on disposable data with required version compatibility |
| UI interaction | Frontend checks/build and changed browser flow; see [UI verification](ui-verification.md) |
| Content / visual adjustment | Appropriate build, rendered inspection, links, responsive and accessibility checks for affected content |
| Integration / async work | Boundary fixture or sandbox scenario, errors, repeated execution, cancellation where applicable |
| CI / local tooling | Run the changed entry point in an isolated target; inspect permissions and side effects |
| Instructions / skills | Validate frontmatter and local links; exercise discovery and a representative task when available |

Prefer tests that assert observable outcomes. Stub unavailable boundaries, not the decision being tested. For reproducible bugs, demonstrate that a regression test fails for the reported reason without the fix. If an automated test is disproportionate for a low-impact content or style change, use and report a concrete rendered check.

Run the focused checks first, then applicable required CI checks. Broaden testing when remaining uncertainty justifies it. A missing environment dependency should narrow the verification claim, not silently change the scenario.

Report the actual command, result, and skipped portions with reasons. State which evidence is a unit test, integration test, browser run, build, or deployed check. Keep exit statuses when capturing logs. Review the final diff and exclude secrets from evidence.
